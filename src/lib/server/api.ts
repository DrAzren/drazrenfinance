import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export function json<T>(data: T, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

/** Rejects cross-site state-changing requests (defence in depth on top of SameSite cookies). */
function assertSameOrigin(req: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients / same-origin navigations
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError(403, "Invalid request origin");
  }
  if (!host || originHost !== host) throw new ApiError(403, "Cross-origin request blocked");
}

type Ctx<P> = { params: Promise<P> };

/** Wraps a route handler with origin checks and uniform error responses. */
export function route<P = Record<string, string>>(fn: (req: Request, params: P) => Promise<Response>) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      assertSameOrigin(req);
      const params = ctx?.params ? await ctx.params : ({} as P);
      return await fn(req, params);
    } catch (err) {
      if (err instanceof ApiError) {
        return json({ error: err.message, code: err.code }, err.status);
      }
      if (err instanceof ZodError) {
        const first = err.issues[0];
        const field = first?.path?.join(".");
        return json(
          { error: field ? `${field}: ${first.message}` : (first?.message ?? "Invalid input"), issues: err.issues },
          400,
        );
      }
      console.error("[api]", req.method, new URL(req.url).pathname, err);
      return json({ error: "Something went wrong on the server. Please try again." }, 500);
    }
  };
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON");
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}
