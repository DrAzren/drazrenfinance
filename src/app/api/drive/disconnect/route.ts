import { json, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { disconnectDrive } from "@/lib/server/drive";
import { integrationStatus } from "@/lib/server/integrations";

/** Revokes this app's Google grant and forgets the tokens. Files already in Drive stay where they are. */
export const POST = route(async (req) => {
  const user = await requireUser();
  await disconnectDrive(user.id);
  return json(await integrationStatus(user.id, req));
});
