export interface ManagedResponseOptions {
  controller: AbortController;
  cleanup: () => void;
  onError?: (error: unknown) => void;
}

/**
 * Keeps an upstream abort controller alive for the full lifetime of a streamed
 * response. Cleanup runs exactly once when the stream completes, errors, or is
 * cancelled by the downstream consumer.
 */
export function manageResponseStream(
  response: Response,
  options: ManagedResponseOptions,
): Response {
  const { controller, cleanup } = options;
  const reader = response.body?.getReader();

  if (!reader) {
    cleanup();
    return response;
  }

  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    cleanup();
  };

  const body = new ReadableStream<Uint8Array>({
    async pull(streamController) {
      try {
        const result = await reader.read();
        if (result.done) {
          streamController.close();
          finish();
          return;
        }
        streamController.enqueue(result.value);
      } catch (error) {
        options.onError?.(error);
        streamController.error(error);
        finish();
      }
    },
    async cancel(reason) {
      controller.abort(reason);
      try {
        await reader.cancel(reason);
      } finally {
        finish();
      }
    },
  });

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
