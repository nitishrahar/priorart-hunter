import { defineCloudflareConfig } from "@opennextjs/cloudflare";

/**
 * OpenNext → Cloudflare Workers adapter config.
 *
 * Build and deploy with the opennextjs-cloudflare CLI:
 *
 *   npx opennextjs-cloudflare build
 *   npx opennextjs-cloudflare deploy
 *
 * `outputFileTracingIncludes` in next.config.ts carries the workerd-conditioned
 * `pg-cloudflare` builds that Next's tracer cannot follow — without it this
 * build fails to resolve `pg/lib/stream.js`.
 */
export default defineCloudflareConfig({});
