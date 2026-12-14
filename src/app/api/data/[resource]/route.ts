import { json, readJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { createRow, listRows } from "@/lib/server/resources";

export const GET = route<{ resource: string }>(async (_req, { resource }) => {
  const user = await requireUser();
  return json(await listRows(resource, user));
});

export const POST = route<{ resource: string }>(async (req, { resource }) => {
  const user = await requireUser();
  return json(await createRow(resource, user, await readJson(req)), 201);
});
