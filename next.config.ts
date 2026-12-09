import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pg@8.20 + Hyperdrive on Cloudflare Workers: pg's stream module gates a
  // require("pg-cloudflare") behind a runtime check that Next's file tracer
  // cannot follow, so only the package.json is copied and the OpenNext esbuild
  // pass fails to resolve the workerd-conditioned build. Trace both builds
  // explicitly. Harmless on Node — the files are just included in the bundle.
  outputFileTracingIncludes: {
    "**/*": [
      "./node_modules/pg-cloudflare/dist/**",
      "./node_modules/pg-cloudflare/esm/**",
    ],
  },
};

export default nextConfig;
