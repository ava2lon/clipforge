import { expect, test } from "@playwright/test";
import { createStorageTimeoutFetch } from "../src/lib/supabase/storage-timeout-fetch";

function hangingFetch(calls: { count: number; signal?: AbortSignal }): typeof fetch {
  return async (_input, init) => {
    calls.count += 1;
    calls.signal = init?.signal ?? undefined;
    return new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) {
        reject(new Error("Expected the Storage fetch to receive an AbortSignal."));
        return;
      }
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  };
}

test.describe("Supabase Storage request deadlines", () => {
  test("passes non-Storage requests through without changing their options", async () => {
    let calls = 0;
    let receivedSignal: AbortSignal | null | undefined;
    const fetcher = createStorageTimeoutFetch(async (_input, init) => {
      calls += 1;
      receivedSignal = init?.signal;
      return new Response("ok");
    });

    const response = await fetcher("https://example.test/api/upload", { method: "POST" });

    expect(await response.text()).toBe("ok");
    expect(calls).toBe(1);
    expect(receivedSignal).toBeUndefined();
  });

  test("applies the large-upload deadline and does not retry a timed-out upload", async () => {
    const calls: { count: number; signal?: AbortSignal } = { count: 0 };
    const fetcher = createStorageTimeoutFetch(hangingFetch(calls), {
      requestTimeoutMs: 100,
      smallUploadTimeoutMs: 100,
      largeUploadTimeoutMs: 15,
      largeFileThresholdBytes: 4,
    });

    const upload = fetcher(
      "https://project.supabase.co/storage/v1/object/upload/sign/source-ingestion-buffers/user/file.mp4",
      { method: "PUT", body: new Blob(["large payload"]) },
    );

    await expect(upload).rejects.toMatchObject({ name: "TimeoutError" });
    expect(calls.count).toBe(1);
    expect(calls.signal?.aborted).toBe(true);
  });

  test("propagates caller cancellation and removes the timeout wrapper", async () => {
    const calls: { count: number; signal?: AbortSignal } = { count: 0 };
    const fetcher = createStorageTimeoutFetch(hangingFetch(calls), {
      requestTimeoutMs: 100,
      smallUploadTimeoutMs: 100,
      largeUploadTimeoutMs: 100,
    });
    const caller = new AbortController();

    const upload = fetcher(
      "https://project.supabase.co/storage/v1/object/upload/sign/brand-assets/user/logo.png",
      { method: "POST", body: new Blob(["logo"]), signal: caller.signal },
    );
    caller.abort(new DOMException("Component disposed.", "AbortError"));

    await expect(upload).rejects.toMatchObject({ name: "AbortError" });
    expect(calls.count).toBe(1);
    expect(calls.signal?.aborted).toBe(true);
  });
});
