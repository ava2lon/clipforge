export default function DocsPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8">
      <h1 className="text-4xl font-semibold">Developer docs</h1>
      <p className="mt-4 leading-7 text-muted-foreground">
        Connect the Vercel frontend to Supabase for auth, database, and signed storage URLs. Route video
        jobs to a FastAPI gateway that enqueues stateless Redis workers for transcription, scoring, subtitle
        rendering, and FFmpeg exports.
      </p>
    </main>
  );
}
