import "server-only";
import fs from "node:fs";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "./schema";
import { dataDir } from "@/lib/server/env";

export type DB = LibSQLDatabase<typeof schema>;

type Holder = { client: Client; db: DB; ready: Promise<void> };
const g = globalThis as unknown as { __drazren_db?: Holder };

function init(): Holder {
  let url = process.env.DATABASE_URL?.trim();
  if (!url) {
    const file = path.join(dataDir(), "finance.db");
    // Create the database owner-only; SQLite gives its journal files the same permissions.
    if (!fs.existsSync(file)) fs.closeSync(fs.openSync(file, "a", 0o600));
    url = `file:${file}`;
  }
  const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN?.trim() || undefined });
  const db = drizzle(client, { schema });
  const ready = (async () => {
    if (url.startsWith("file:")) {
      await client.execute("PRAGMA journal_mode = WAL");
    }
    await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  })();
  return { client, db, ready };
}

/** Returns the database, running pending migrations on first use. */
export async function getDb(): Promise<DB> {
  if (!g.__drazren_db) g.__drazren_db = init();
  try {
    await g.__drazren_db.ready;
  } catch (err) {
    g.__drazren_db = undefined;
    throw err;
  }
  return g.__drazren_db.db;
}

export { schema };
