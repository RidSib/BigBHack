#!/usr/bin/env bash
set -euo pipefail

# Fab16 + VectorReel deployment script for Google Cloud Run + Firestore + GCS
# Usage:
#   ./deploy-gcp.sh                 # Deploy backend + frontend to Cloud Run
#   ./deploy-gcp.sh --backend-only  # Deploy only backend (if hosting frontend on Vercel)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -f "${ROOT_DIR}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${ROOT_DIR}/.env"
  set +a
fi

PROJECT_ID="${GCP_PROJECT_ID:-}"
if [[ -z "${PROJECT_ID}" || "${PROJECT_ID}" == "your-gcp-project-id" ]]; then
  echo "Error: Set GCP_PROJECT_ID in your environment or .env before running deploy-gcp.sh" >&2
  exit 1
fi
REGION="${GCP_REGION:-europe-west3}"
BUCKET_NAME="${GCP_STORAGE_BUCKET:-${PROJECT_ID}-fab16-assets}"
BACKEND_SERVICE="${BACKEND_SERVICE:-fab16-backend}"
FRONTEND_SERVICE="${FRONTEND_SERVICE:-fab16-frontend}"
REQUIRE_AUTH="${FAB16_REQUIRE_AUTH:-0}"
BACKEND_ONLY=0

if [[ "${1:-}" == "--backend-only" ]]; then
  BACKEND_ONLY=1
fi

echo "==> Target GCP Project: ${PROJECT_ID} (${REGION})"
gcloud config set project "${PROJECT_ID}" >/dev/null

echo "==> Enabling required GCP services (Cloud Run, Cloud Build, Artifact Registry, Firestore, Storage)..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  firestore.googleapis.com \
  storage.googleapis.com \
  --project "${PROJECT_ID}"

echo "==> Ensuring Google Cloud Storage bucket gs://${BUCKET_NAME} exists..."
if ! gcloud storage buckets describe "gs://${BUCKET_NAME}" --project "${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${BUCKET_NAME}" \
    --project "${PROJECT_ID}" \
    --location "${REGION}" \
    --uniform-bucket-level-access
fi

echo "==> Ensuring Firestore Native database exists..."
if ! gcloud firestore databases describe --database="(default)" --project "${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud firestore databases create \
    --database="(default)" \
    --location="${REGION}" \
    --type=firestore-native \
    --project "${PROJECT_ID}" || true
fi

# Build Cloud Run backend env vars file safely (YAML avoids comma/escaping issues)
BACKEND_ENV_FILE="$(mktemp -t fab16-backend-env.XXXXXX.yaml)"
CLOUDBUILD_FILE="$(mktemp -t fab16-frontend-build.XXXXXX.yaml)"
FRONTEND_ENV_FILE="$(mktemp -t fab16-frontend-env.XXXXXX.yaml)"
trap 'rm -f "${BACKEND_ENV_FILE}" "${CLOUDBUILD_FILE}" "${FRONTEND_ENV_FILE}"' EXIT

cat > "${BACKEND_ENV_FILE}" <<EOF
GCP_PROJECT_ID: "${PROJECT_ID}"
GCP_FIRESTORE_ENABLED: "1"
GCP_STORAGE_BUCKET: "${BUCKET_NAME}"
FAB16_REQUIRE_AUTH: "${REQUIRE_AUTH}"
GEMINI_MODEL: "${GEMINI_MODEL:-gemini-4-hydrogen}"
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-}"
CLERK_SECRET_KEY: "${CLERK_SECRET_KEY:-}"
GEMINI_API_KEY: "${GEMINI_API_KEY:-}"
TAVILY_API_KEY: "${TAVILY_API_KEY:-}"
GRADIUM_API_KEY: "${GRADIUM_API_KEY:-}"
GRADIUM_VOICE_ID: "${GRADIUM_VOICE_ID:-YTpq7expH9539ERJ}"
ESPRESSO_API_KEY: "${ESPRESSO_API_KEY:-}"
ESPRESSO_BASE_URL: "${ESPRESSO_BASE_URL:-https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1}"
ZERNIO_API_KEY: "${ZERNIO_API_KEY:-}"
CLICKHOUSE_HOST: "${CLICKHOUSE_HOST:-}"
CLICKHOUSE_PORT: "${CLICKHOUSE_PORT:-8443}"
CLICKHOUSE_USER: "${CLICKHOUSE_USER:-default}"
CLICKHOUSE_PASSWORD: "${CLICKHOUSE_PASSWORD:-}"
CLICKHOUSE_DATABASE: "${CLICKHOUSE_DATABASE:-default}"
EOF

echo "==> Deploying ${BACKEND_SERVICE} to Cloud Run (gen2 + GCS persistent /app/data mount)..."
gcloud run deploy "${BACKEND_SERVICE}" \
  --quiet \
  --source "${ROOT_DIR}/backend" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --platform managed \
  --execution-environment gen2 \
  --allow-unauthenticated \
  --memory 4Gi \
  --cpu 2 \
  --timeout 3600 \
  --min-instances 1 \
  --max-instances 5 \
  --no-cpu-throttling \
  --add-volume "name=fab16-data,type=cloud-storage,bucket=${BUCKET_NAME}" \
  --add-volume-mount "volume=fab16-data,mount-path=/app/data" \
  --env-vars-file "${BACKEND_ENV_FILE}"

BACKEND_URL="$(gcloud run services describe "${BACKEND_SERVICE}" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --format 'value(status.url)')"

echo "==> Backend live at: ${BACKEND_URL}"

echo "==> Ensuring Cloud Scheduler job (every 4h YouTube & Instagram -> ClickHouse sync)..."
gcloud services enable cloudscheduler.googleapis.com --project "${PROJECT_ID}" >/dev/null 2>&1 || true
if gcloud scheduler jobs describe fab16-social-sync --location "${REGION}" --project "${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud scheduler jobs update http fab16-social-sync \
    --location "${REGION}" \
    --project "${PROJECT_ID}" \
    --schedule "0 */4 * * *" \
    --uri "${BACKEND_URL}/api/brands/analytics/social/sync" \
    --http-method POST >/dev/null 2>&1 || true
else
  gcloud scheduler jobs create http fab16-social-sync \
    --location "${REGION}" \
    --project "${PROJECT_ID}" \
    --schedule "0 */4 * * *" \
    --uri "${BACKEND_URL}/api/brands/analytics/social/sync" \
    --http-method POST >/dev/null 2>&1 || true
fi

if [[ "${BACKEND_ONLY}" == "1" ]]; then
  echo ""
  echo "Backend-only mode complete. Set these in Vercel for your frontend:"
  echo "  NEXT_PUBLIC_API_URL=${BACKEND_URL}"
  echo "  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-<your-pk>}"
  echo "  CLERK_SECRET_KEY=<your-sk>"
  echo "  NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in"
  echo "  NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up"
  exit 0
fi

AR_REPO="${REGION}-docker.pkg.dev/${PROJECT_ID}/cloud-run-source-deploy"
IMAGE_TAG="${AR_REPO}/${FRONTEND_SERVICE}:latest"
cat > "${CLOUDBUILD_FILE}" <<EOF
steps:
  - name: "gcr.io/cloud-builders/docker"
    args:
      - "build"
      - "--build-arg"
      - "NEXT_PUBLIC_API_URL=${BACKEND_URL}"
      - "--build-arg"
      - "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-}"
      - "--build-arg"
      - "NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in"
      - "--build-arg"
      - "NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up"
      - "-t"
      - "${IMAGE_TAG}"
      - "."
images:
  - "${IMAGE_TAG}"
EOF

echo "==> Building ${FRONTEND_SERVICE} container image with NEXT_PUBLIC_API_URL=${BACKEND_URL}..."
gcloud builds submit "${ROOT_DIR}/frontend" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --config "${CLOUDBUILD_FILE}"

cat > "${FRONTEND_ENV_FILE}" <<EOF
NEXT_PUBLIC_API_URL: "${BACKEND_URL}"
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-}"
CLERK_SECRET_KEY: "${CLERK_SECRET_KEY:-}"
NEXT_PUBLIC_CLERK_SIGN_IN_URL: "/sign-in"
NEXT_PUBLIC_CLERK_SIGN_UP_URL: "/sign-up"
EOF

echo "==> Deploying ${FRONTEND_SERVICE} to Cloud Run..."
gcloud run deploy "${FRONTEND_SERVICE}" \
  --quiet \
  --image "${IMAGE_TAG}" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --memory 1Gi \
  --cpu 1 \
  --port 3000 \
  --env-vars-file "${FRONTEND_ENV_FILE}"

FRONTEND_URL="$(gcloud run services describe "${FRONTEND_SERVICE}" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --format 'value(status.url)')"

echo ""
echo "=========================================================="
echo "  Fab16 Deployed Successfully!"
echo "  Frontend: ${FRONTEND_URL}"
echo "  Backend:  ${BACKEND_URL}"
echo "  MCP URL:  ${BACKEND_URL}/mcp"
echo "=========================================================="
