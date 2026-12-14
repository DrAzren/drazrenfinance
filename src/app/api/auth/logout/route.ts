import { json, route } from "@/lib/server/api";
import { destroySession } from "@/lib/server/auth";

export const POST = route(async () => {
  await destroySession();
  return json({ ok: true });
});
