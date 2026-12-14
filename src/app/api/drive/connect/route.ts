import { NextResponse } from "next/server";
import { ApiError, route } from "@/lib/server/api";
import { currentUser } from "@/lib/server/auth";
import { appUrl } from "@/lib/server/env";
import { driveAuthUrl } from "@/lib/server/drive";

/** Starts Google's consent screen. Opened as a normal page navigation from Settings. */
export const GET = route(async (req) => {
  const user = await currentUser();
  if (!user) return NextResponse.redirect(`${appUrl(req)}/login`);
  try {
    return NextResponse.redirect(await driveAuthUrl(user.id, req));
  } catch (err) {
    const message = err instanceof ApiError ? err.message : "Could not start the Google sign-in.";
    return NextResponse.redirect(`${appUrl(req)}/settings?drive_error=${encodeURIComponent(message)}#drive`);
  }
});
