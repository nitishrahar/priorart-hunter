/**
 * auth.ts — shared-secret guard for mutating watch endpoints.
 *
 * `POST /api/searches/run` evaluates standing watches and can trigger outbound
 * notifications; `POST /api/notify` delivers contest alerts. Both mutate state,
 * so when `PATROLL_WATCH_SECRET` is set a matching bearer token is required.
 *
 * When the secret is unset the endpoints behave exactly as before — local
 * tooling and the Cron Trigger worker both work without configuring anything,
 * and a deployment that wants them closed off sets one env var.
 */

export interface AuthResult {
  ok: boolean;
  error: string | null;
}

export function authorizeWatch(req: Request): AuthResult {
  const expected = process.env.PATROLL_WATCH_SECRET?.trim();
  if (!expected) return { ok: true, error: null };

  const header = req.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (token && token === expected) return { ok: true, error: null };

  return {
    ok: false,
    error: "missing or invalid bearer token for PATROLL_WATCH_SECRET",
  };
}

/** 401 response body for a failed guard. */
export function unauthorized(error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status: 401,
    headers: { "content-type": "application/json" },
  });
}
