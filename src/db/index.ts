import { getCloudflareContext } from "@opennextjs/cloudflare";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

/**
 * Resolved on first query, never at module load.
 *
 * `next build` imports every route module to read its segment config, and
 * Cloudflare does not expose secrets at build time — throwing here would fail
 * the build on any platform where DATABASE_URL is a runtime secret. Callers in
 * `store.ts` already catch a failed query and fall back to the bundled corpus,
 * so a missing database degrades the app instead of breaking the build, and
 * `/api/health` still reports the database as unreachable honestly.
 */
function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is required — set it as a runtime secret (Cloudflare) or in .env (self-hosted)",
    );
  }
  return url;
}

type PgDb = ReturnType<typeof drizzle>;

/**
 * Cloudflare Workers detection.
 *
 * Workers reports `navigator.userAgent === "Cloudflare-Workers"` and exposes
 * the Cache API; plain Node (tests and self-hosted) has neither in a form we
 * match — Node 22 reports "Node.js/22" and has no `caches` global. Two
 * independent signals keep this reliable across runtimes.
 */
function isCloudflareWorkers(): boolean {
  try {
    if (typeof navigator !== "undefined" && /cloudflare/i.test(String(navigator.userAgent))) {
      return true;
    }
    if (
      typeof globalThis !== "undefined" &&
      Object.prototype.hasOwnProperty.call(globalThis, "caches")
    ) {
      return true;
    }
  } catch {
    /* fall through to Node */
  }
  return false;
}

const REUSE_GLOBAL_POOL = !isCloudflareWorkers();

/**
 * Hyperdrive connection string, when running behind a Hyperdrive binding.
 *
 * Hyperdrive pools connections at Cloudflare's edge and caches repeated
 * queries, which is far cheaper than opening a fresh TLS handshake to Neon or
 * Supabase on every request. Returns null outside a Workers request scope —
 * the sync context call throws there, which is exactly the signal we want.
 */
function hyperdriveConnectionString(): string | null {
  try {
    const ctx = getCloudflareContext() as {
      env?: { HYPERDRIVE?: { connectionString?: string } };
    };
    return ctx?.env?.HYPERDRIVE?.connectionString ?? null;
  } catch {
    return null;
  }
}

function createDb(): PgDb {
  // Cloudflare invalidates sockets between invocations, so a pool must never be
  // shared across requests: one single-use pool per request instead.
  if (!REUSE_GLOBAL_POOL) {
    const connectionString = hyperdriveConnectionString() ?? requireDatabaseUrl();
    if (!connectionString) {
      throw new Error(
        "No database connection: set DATABASE_URL as a Worker secret, or bind Hyperdrive",
      );
    }
    return drizzle(new Pool({ connectionString, maxUses: 1 }));
  }

  const g = globalThis as typeof globalThis & { __arenaNextJsPostgresqlPool?: Pool };
  g.__arenaNextJsPostgresqlPool ??= new Pool({ connectionString: requireDatabaseUrl() });
  return drizzle(g.__arenaNextJsPostgresqlPool);
}

let nodeDb: PgDb | null = null;

function resolveDb(): PgDb {
  if (!REUSE_GLOBAL_POOL) return createDb();
  nodeDb ??= createDb();
  return nodeDb;
}

/**
 * `db` resolves lazily so the same import works in both runtimes:
 *   Node        → one pooled client per process (unchanged behaviour)
 *   Workers     → a fresh single-use client per request, which Cloudflare requires
 *
 * The Proxy preserves the `db.select()` / `db.transaction()` call shape used
 * across the store, so no call site changes.
 */
export const db = new Proxy({} as PgDb, {
  get(_target, prop) {
    const client = resolveDb();
    const value = (client as unknown as Record<PropertyKey, unknown>)[prop];
    return typeof value === "function"
      ? (value as (...args: never[]) => unknown).bind(client)
      : value;
  },
});

export const pool = new Proxy({} as Pool, {
  get(_target, prop) {
    const client = resolveDb();
    const value = (client as unknown as Record<PropertyKey, unknown>)[prop];
    return typeof value === "function"
      ? (value as (...args: never[]) => unknown).bind(client)
      : value;
  },
});
