import { redirect } from "next/navigation";

export default async function LegacyReelRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/vectorreel/r/${id}`);
}
