import { afterEach, describe, expect, it } from "vitest";

import { authorizeWatch } from "@/lib/auth";

const ORIGINAL = process.env.PATROLL_WATCH_SECRET;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.PATROLL_WATCH_SECRET;
  else process.env.PATROLL_WATCH_SECRET = ORIGINAL;
});

const req = (authorization?: string): Request =>
  new Request("http://localhost/api/searches/run", {
    method: "POST",
    ...(authorization ? { headers: { authorization } } : {}),
  });

describe("watch endpoint guard", () => {
  it("allows every request when no secret is configured", () => {
    delete process.env.PATROLL_WATCH_SECRET;
    expect(authorizeWatch(req())).toEqual({ ok: true, error: null });
    expect(authorizeWatch(req("Bearer anything"))).toEqual({ ok: true, error: null });
  });

  it("requires a matching bearer token once a secret is set", () => {
    process.env.PATROLL_WATCH_SECRET = "s3cr3t";

    expect(authorizeWatch(req("Bearer s3cr3t"))).toEqual({ ok: true, error: null });
    expect(authorizeWatch(req("Bearer wrong"))).toEqual({
      ok: false,
      error: "missing or invalid bearer token for PATROLL_WATCH_SECRET",
    });
    expect(authorizeWatch(req("s3cr3t"))).toEqual({
      ok: false,
      error: "missing or invalid bearer token for PATROLL_WATCH_SECRET",
    });
    expect(authorizeWatch(req()).ok).toBe(false);
  });

  it("is case-insensitive on the scheme but exact on the token", () => {
    process.env.PATROLL_WATCH_SECRET = "s3cr3t";
    expect(authorizeWatch(req("bearer s3cr3t")).ok).toBe(true);
    expect(authorizeWatch(req("BEARER s3cr3t")).ok).toBe(true);
    expect(authorizeWatch(req("Bearer s3cr3t ")).ok).toBe(true);
    expect(authorizeWatch(req("Bearer s3cr3t2")).ok).toBe(false);
  });

  it("ignores an empty secret", () => {
    process.env.PATROLL_WATCH_SECRET = "   ";
    expect(authorizeWatch(req()).ok).toBe(true);
  });
});
