import { ResourceDetail } from "@/features/marketplace/resource-detail";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export default async function MarketplaceResourcePage({ params }: { params: Promise<{ resourceId: string }> }) {
  const { resourceId } = await params;
  return <ResourceDetail resourceId={decodeURIComponent(resourceId)} />;
}
