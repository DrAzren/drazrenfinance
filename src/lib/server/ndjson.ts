import "server-only";

export type StreamEvent =
  | { t: "start"; conversationId?: string }
  | { t: "delta"; text: string }
  | { t: "done"; [key: string]: unknown }
  | { t: "error"; message: string };

/**
 * Streams newline-delimited JSON events to the browser while `run` executes.
 * `run` reports progress through `send`; anything it throws becomes an `error` event via `onError`.
 */
export function ndjsonStream(
  req: Request,
  run: (send: (event: StreamEvent) => void, signal: AbortSignal) => Promise<void>,
  onError: (err: unknown) => string | Promise<string>,
): Response {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (event: StreamEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          open = false;
        }
      };
      try {
        await run(send, abort.signal);
      } catch (err) {
        if (!abort.signal.aborted) console.error("[ai-stream]", err);
        send({ t: "error", message: await onError(err) });
      } finally {
        open = false;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
  });
}
