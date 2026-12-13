import { z } from "zod";
import { ApiError, json, readJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { seedTaxYear } from "@/lib/server/seed";

const body = z.object({
  year: z.number().int().min(2015).max(2100),
  /** Copy my categories and limits from this year instead of the built-in defaults */
  copyFrom: z.number().int().min(2015).max(2100).optional(),
});

/** Adds an assessment year with its relief categories. */
export const POST = route(async (req) => {
  const user = await requireUser();
  const { year, copyFrom } = body.parse(await readJson(req));
  const created = await seedTaxYear(user, year, copyFrom);
  if (!created) throw new ApiError(409, `Assessment year ${year} already exists.`);
  return json({ year, created }, 201);
});
