import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "anchorbrowser",
    "@daytonaio/sdk",
    "@mastra/core",
    "@sentry/nextjs",
  ],
  outputFileTracingIncludes: {
    "/api/**": ["./challenges/**/*", "./graders/**/*"],
  },
};

export default nextConfig;
