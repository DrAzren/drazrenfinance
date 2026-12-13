import { NextResponse } from "next/server";
import { ApiError, route } from "@/lib/server/api";
import { currentUser } from "@/lib/server/auth";
import { appUrl } from "@/lib/server/env";
import { completeDriveAuth, ensureDriveStructure } from "@/lib/server/drive";
import { parts, todayISO } from "@/lib/finance/dates";

export const maxDuration = 120;

/** OAuth redirect target. Exchanges the code on the server and returns the user to Settings. */
export const GET = route(async (req) => {
  const base = appUrl(req);
  const user = await currentUser();
  if (!user) return NextResponse.redirect(`${base}/login`);
  const url = new URL(req.url);
  const fail = (message: string) => NextResponse.redirect(`${base}/settings?drive_error=${encodeURIComponent(message)}#drive`);

  const denied = url.searchParams.get("error");
  if (denied) return fail(denied === "access_denied" ? "Google Drive access was not granted." : `Google returned an error: ${denied}`);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return fail("Google did not return an authorisation code.");

  try {
    await completeDriveAuth(user.id, req, code, state);
  } catch (err) {
    if (!(err instanceof ApiError)) console.error("[drive-callback]", err);
    return fail(err instanceof ApiError ? err.message : "Could not complete the Google sign-in.");
  }
  // Create DR AZREN FINANCE/<year>/<months> and TAX DOCUMENTS. The connection stands even if this step fails.
  let folders = "1";
  try {
    await ensureDriveStructure(user.id, parts(todayISO()).y);
  } catch (err) {
    console.error("[drive-folders]", err);
    folders = "0";
  }
  return NextResponse.redirect(`${base}/settings?drive_connected=1&drive_folders=${folders}#drive`);
});
