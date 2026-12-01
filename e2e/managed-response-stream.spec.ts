import { expect, test } from "@playwright/test";
import { manageResponseStream } from "../src/lib/server/managed-response-stream";

test.describe("managed upstream binary response streams", () => {
  test("keeps response bytes and headers intact, then releases the timeout", async () => {
    const controller = new AbortController();
    let cleaned = 0;
    const upstream = new Response(new Uint8Array([1, 2, 3, 4]), {
      status: 206,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Range": "bytes 0-3/8",
        "Content-Length": "4",
      },
    });

    const proxied = manageResponseStream(upstream, {
      controller,
      cleanup: () => { cleaned += 1; },
    });

    expect(proxied.status).toBe(206);
    expect(proxied.headers.get("content-range")).toBe("bytes 0-3/8");
    expect(proxied.headers.get("content-type")).toBe("video/mp4");
    expect(Array.from(new Uint8Array(await proxied.arrayBuffer()))).toEqual([1, 2, 3, 4]);
    expect(cleaned).toBe(1);
    expect(controller.signal.aborted).toBe(false);
  });

  test("aborts the upstream request and releases resources when the client cancels", async () => {
    const controller = new AbortController();
    let cleaned = 0;
    let upstreamCancelled = false;
    const upstream = new Response(new ReadableStream<Uint8Array>({
      pull() {
        return new Promise(() => undefined);
      },
      cancel() {
        upstreamCancelled = true;
      },
    }));

    const proxied = manageResponseStream(upstream, {
      controller,
      cleanup: () => { cleaned += 1; },
    });
    const reader = proxied.body!.getReader();
    const pendingRead = reader.read();
    await reader.cancel("downstream disconnected");
    await pendingRead.catch(() => undefined);

    expect(controller.signal.aborted).toBe(true);
    expect(upstreamCancelled).toBe(true);
    expect(cleaned).toBe(1);
  });

  test("cleans up after an upstream stream error", async () => {
    const controller = new AbortController();
    let cleaned = 0;
    const upstream = new Response(new ReadableStream<Uint8Array>({
      pull(streamController) {
        streamController.error(new Error("upstream stream failed"));
      },
    }));

    const proxied = manageResponseStream(upstream, {
      controller,
      cleanup: () => { cleaned += 1; },
    });

    await expect(proxied.arrayBuffer()).rejects.toThrow("upstream stream failed");
    expect(cleaned).toBe(1);
  });
});
