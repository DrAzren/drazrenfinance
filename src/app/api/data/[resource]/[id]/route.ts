import { json, readJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { deleteRow, updateRow } from "@/lib/server/resources";

type Params = { resource: string; id: string };

export const PATCH = route<Params>(async (req, { resource, id }) => {
  const user = await requireUser();
  return json(await updateRow(resource, user, id, await readJson(req)));
});

export const DELETE = route<Params>(async (_req, { resource, id }) => {
  const user = await requireUser();
  await deleteRow(resource, user, id);
  return json({ ok: true });
});
