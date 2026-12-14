"use client";

import { RequestError } from "./api";

export type StreamDone = { t: "done"; [key: string]: unknown };

/**
 * Posts JSON and reads a newline-delimited JSON event stream (start / delta / done / error).
 * Resolves with the final `done` event; rejects with the server's message on `error`.
 */
export async function streamRequest(
  url: string,
  body: unknown,
  handlers: { onStart?: (event: Record<string, unknown>) => void; onDelta: (text: string) => void; signal?: AbortSignal },
): Promise<StreamDone> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      signal: handlers.signal,
    });
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    throw new RequestError("Could not reach the server. Check your connection and try again.", 0);
  }
  if (!res.ok || !res.body) {
    const payload = await res.json().catch(() => null);
    throw new RequestError(payload?.error ?? `Request failed (${res.status})`, res.status, payload?.code);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let done: StreamDone | null = null;
  const handle = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line) as { t: string; text?: string; message?: string };
    if (event.t === "delta" && event.text) handlers.onDelta(event.text);
    else if (event.t === "start") handlers.onStart?.(event as Record<string, unknown>);
    else if (event.t === "done") done = event as StreamDone;
    else if (event.t === "error") throw new RequestError(event.message ?? "The AI advisor could not answer.", 502);
  };
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      handle(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
    }
  }
  handle(buffer);
  if (!done) throw new RequestError("The answer was cut off before it finished. Please try again.", 502);
  return done;
}
