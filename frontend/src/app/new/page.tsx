import BlueprintStudio from "../../components/fab16/BlueprintStudio";

export const dynamic = "force-dynamic";

export default async function NewBrandPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const params = await searchParams;
  return <BlueprintStudio initialQuery={params.q || ""} />;
}
