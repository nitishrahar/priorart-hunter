/**
 * PATROLL watcher — a separate Cloudflare Worker on a Cron Trigger.
 *
 * One Worker = one Cron Trigger (5 per account on Free), so this lives apart
 * from the main app to keep the app's trigger budget free. It drives the two
 * standing jobs the app already exposes:
 *
 *   POST /api/searches/run   → delta-only watch evaluation (fires only on new matches)
 *   POST /api/notify         → CLOSING contest alerts, preview-only without a bot token
 *
 * Minimum Cron interval on Cloudflare is one minute, so a 15-minute schedule is
 * well inside it. Schedule changes can take up to 15 minutes to propagate, so a
 * deploy that edits crons may skip one beat.
 */

/**
 * Minimal Cloudflare Workers runtime types.
 *
 * Declared locally rather than pulling `@cloudflare/workers-types` into the
 * project-wide type space, where it would collide with the DOM and Node
 * globals the Next.js app is type-checked against.
 */
interface ScheduledController {
  readonly scheduledTime: number;
  readonly cron: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

interface ExportedHandler<Env> {
  fetch?(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response>;
  scheduled?(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): void | Promise<void>;
}

interface Env {
  /** Absolute origin of the deployed app, e.g. https://priorart-hunter.com */
  APP_ORIGIN: string;
  /** Optional shared secret; matches the app's PATROLL_WATCH_SECRET. */
  PATROLL_WATCH_SECRET?: string;
}

const TARGETS: { path: string; label: string }[] = [
  { path: "/api/searches/run", label: "watches" },
  { path: "/api/notify", label: "closing alerts" },
];

async function run(env: Env): Promise<void> {
  for (const target of TARGETS) {
    try {
      const res = await fetch(`${env.APP_ORIGIN}${target.path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(env.PATROLL_WATCH_SECRET
            ? { authorization: `Bearer ${env.PATROLL_WATCH_SECRET}` }
            : {}),
        },
        body: "{}",
      });
      // One line per target keeps the Cron Events history readable.
      console.log(`${target.label}: ${res.status}`);
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        console.error(`${target.path} -> ${res.status} ${body.slice(0, 200)}`);
      }
    } catch (err) {
      console.error(`${target.path} failed:`, err instanceof Error ? err.message : err);
    }
  }
}

export default {
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    // waitUntil lets the scheduled run finish after the handler returns and
    // keeps it inside the 15-minute wall-time cap.
    ctx.waitUntil(run(env));
  },

  async fetch(): Promise<Response> {
    return new Response("priorart-patroll-watch", { status: 200 });
  },
} satisfies ExportedHandler<Env>;
