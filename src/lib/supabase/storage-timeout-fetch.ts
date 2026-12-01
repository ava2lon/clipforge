export interface StorageFetchTimeoutOptions {
  /** Timeout for Storage metadata and object-management requests. */
  requestTimeoutMs?: number;
  /** Timeout for uploads up to the large-file threshold. */
  smallUploadTimeoutMs?: number;
  /** Timeout for uploads larger than the threshold. */
  largeUploadTimeoutMs?: number;
  largeFileThresholdBytes?: number;
}

const DEFAULT_OPTIONS: Required<StorageFetchTimeoutOptions> = {
  requestTimeoutMs: 30_000,
  smallUploadTimeoutMs: 90_000,
  largeUploadTimeoutMs: 5 * 60_000,
  largeFileThresholdBytes: 5 * 1024 * 1024,
};

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== "undefined" && input instanceof Request) return input.method.toUpperCase();
  return "GET";
}

function requestSignal(input: RequestInfo | URL, init?: RequestInit): AbortSignal | undefined {
  if (init?.signal) return init.signal;
  if (typeof Request !== "undefined" && input instanceof Request) return input.signal;
  return undefined;
}

function bodySize(input: RequestInfo | URL, init?: RequestInit): number {
  const body = init?.body ?? (typeof Request !== "undefined" && input instanceof Request ? input.body : null);
  if (typeof Blob !== "undefined" && body instanceof Blob) return body.size;

  const headers = new Headers(init?.headers ?? (typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined));
  const length = Number(headers.get("content-length"));
  return Number.isFinite(length) && length > 0 ? length : 0;
}

/**
 * Applies deadlines only to Supabase Storage requests. Uploads are never retried:
 * an interrupted signed upload must be reconciled or restarted with a fresh path,
 * not replayed blindly.
 */
export function createStorageTimeoutFetch(
  fetchImplementation: typeof fetch = fetch,
  options: StorageFetchTimeoutOptions = {},
): typeof fetch {
  const config = { ...DEFAULT_OPTIONS, ...options };

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = requestUrl(input);
    if (!/\/storage\/v1\//i.test(url)) return fetchImplementation(input, init);

    const method = requestMethod(input, init);
    const size = bodySize(input, init);
    const isUpload = (method === "POST" || method === "PUT") && size > 0;
    const timeoutMs = isUpload
      ? size > config.largeFileThresholdBytes
        ? config.largeUploadTimeoutMs
        : config.smallUploadTimeoutMs
      : config.requestTimeoutMs;

    const upstreamSignal = requestSignal(input, init);
    if (upstreamSignal?.aborted) {
      throw upstreamSignal.reason ?? new DOMException("Storage request aborted.", "AbortError");
    }

    const controller = new AbortController();
    const onAbort = () => controller.abort(upstreamSignal?.reason);
    upstreamSignal?.addEventListener("abort", onAbort, { once: true });

    const timeout = setTimeout(() => {
      controller.abort(new DOMException("Supabase Storage request timed out.", "TimeoutError"));
    }, timeoutMs);

    try {
      return await fetchImplementation(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
      upstreamSignal?.removeEventListener("abort", onAbort);
    }
  };
}
