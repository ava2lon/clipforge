import { StudioEditor } from "@/features/editor/studio-editor";

type PageProps = { params: Promise<{ id: string }> };

export default async function StudioEditorPage({ params }: PageProps) {
  const { id } = await params;
  return <StudioEditor jobId={id} />;
}
