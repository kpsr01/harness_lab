import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "anchorbrowser",
    "playwright",
    "playwright-core",
    "@daytonaio/sdk",
    "@mastra/core",
    "@sentry/nextjs",
    "esbuild",
    // Provider/package runtime imports use dynamic Node specifiers; keep them
    // outside Turbopack rather than generating a broken dynamic import stub.
    "@anthropic-ai/sdk",
    "@earendil-works/pi-ai",
    "@earendil-works/pi-agent-core",
    "@earendil-works/pi-schema",
  ],
  outputFileTracingIncludes: {
    "/api/**": ["./challenges/**/*", "./graders/**/*"],
    "/api/export": ["./src/lib/**/*", "./tsconfig.json"],
  },
};

export default nextConfig;
