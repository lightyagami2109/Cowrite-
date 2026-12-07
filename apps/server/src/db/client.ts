import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema.js";

/** Same Drizzle API whether we talk to Neon (postgres-js) or local PGlite. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export type DbHandle = {
  db: Db;
  kind: "postgres" | "pglite";
  close: () => Promise<void>;
};

type Options = {
  /** Postgres URL (Neon). If empty, an embedded PGlite database is used. */
  url?: string;
  /** Folder for PGlite data, or "memory://" for a throwaway DB (tests). */
  pgliteDir: string;
};

function migrationsFolder(): string {
  // Scripts run from apps/server, both in dev (tsx) and production (node dist).
  const candidates = [path.resolve(process.cwd(), "drizzle"), path.resolve(process.cwd(), "apps/server/drizzle")];
  const found = candidates.find((p) => existsSync(path.join(p, "meta/_journal.json")));
  if (!found) throw new Error(`Migrations folder not found (looked in ${candidates.join(", ")})`);
  return found;
}

/** Connects and runs any pending migrations. */
export async function createDb(opts: Options): Promise<DbHandle> {
  const folder = migrationsFolder();

  if (opts.url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    // prepare: false keeps it compatible with Neon's pooled (PgBouncer) connections.
    // max: 5 keeps memory low on the free tier.
    const client = postgres(opts.url, { max: 5, prepare: false, onnotice: () => {} });
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: folder });
    return { db: db as unknown as Db, kind: "postgres", close: () => client.end() };
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const inMemory = opts.pgliteDir.startsWith("memory://");
  if (!inMemory) mkdirSync(opts.pgliteDir, { recursive: true });
  const client = new PGlite(inMemory ? undefined : opts.pgliteDir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: folder });
  return { db: db as unknown as Db, kind: "pglite", close: () => client.close() };
}
