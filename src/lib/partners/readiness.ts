import type { ModelProvider, PartnerReadiness } from "@/lib/types/harness";

function hasEnv(name: string): boolean {
  return Boolean(process.env[name]?.trim());
}

function missingVars(vars: string[]): string[] {
  return vars.filter((v) => !hasEnv(v));
}

export function getPartnerReadinessList(): PartnerReadiness[] {
  const convexConfigured = hasEnv("NEXT_PUBLIC_CONVEX_URL");
  const daytonaConfigured = hasEnv("DAYTONA_API_KEY");
  const supermemoryConfigured = hasEnv("SUPERMEMORY_API_KEY");
  const anchorConfigured = hasEnv("ANCHORBROWSER_API_KEY");
  const firecrawlConfigured = hasEnv("FIRECRAWL_API_KEY");
  const composioConfigured = hasEnv("COMPOSIO_API_KEY");
  const revylConfigured = hasEnv("REVYL_API_KEY");
  const instaboxConfigured = hasEnv("INSTABOX_API_KEY");
  const sentryConfigured = hasEnv("SENTRY_DSN") || hasEnv("NEXT_PUBLIC_SENTRY_DSN");

  return [
    {
      id: "convex",
      name: "Convex",
      role: "Realtime experiment state, versioned harnesses & live event streams",
      configured: convexConfigured,
      requiredEnvVars: ["NEXT_PUBLIC_CONVEX_URL"],
      missingEnvVars: missingVars(["NEXT_PUBLIC_CONVEX_URL"]),
      mode: convexConfigured ? "live" : "unconfigured",
      docsUrl: "https://docs.convex.dev",
    },
    {
      id: "daytona",
      name: "Daytona",
      role: "Default isolated coding sandboxes & app preview links",
      configured: daytonaConfigured,
      requiredEnvVars: ["DAYTONA_API_KEY"],
      missingEnvVars: missingVars(["DAYTONA_API_KEY"]),
      mode: daytonaConfigured ? "live" : "fallback",
      docsUrl: "https://www.daytona.io/docs",
    },
    {
      id: "mastra",
      name: "Mastra",
      role: "Experiment lifecycle orchestration outside the Pi agent loop",
      configured: true,
      requiredEnvVars: [],
      missingEnvVars: [],
      mode: "live",
      docsUrl: "https://mastra.ai/docs",
    },
    {
      id: "supermemory",
      name: "Supermemory",
      role: "Namespace-isolated persistent project memory across tasks",
      configured: supermemoryConfigured,
      requiredEnvVars: ["SUPERMEMORY_API_KEY"],
      missingEnvVars: missingVars(["SUPERMEMORY_API_KEY"]),
      mode: supermemoryConfigured ? "live" : "unconfigured",
      docsUrl: "https://supermemory.ai/docs",
    },
    {
      id: "anchorbrowser",
      name: "Anchor Browser",
      role: "Remote browser DOM, console & visual debugging tool",
      configured: anchorConfigured,
      requiredEnvVars: ["ANCHORBROWSER_API_KEY"],
      missingEnvVars: missingVars(["ANCHORBROWSER_API_KEY"]),
      mode: anchorConfigured ? "live" : "unconfigured",
      docsUrl: "https://docs.anchorbrowser.io/",
    },
    {
      id: "firecrawl",
      name: "Firecrawl",
      role: "External documentation scraping & search as clean Markdown",
      configured: firecrawlConfigured,
      requiredEnvVars: ["FIRECRAWL_API_KEY"],
      missingEnvVars: missingVars(["FIRECRAWL_API_KEY"]),
      mode: firecrawlConfigured ? "live" : "unconfigured",
      docsUrl: "https://docs.firecrawl.dev",
    },
    {
      id: "composio",
      name: "Composio",
      role: "Authorized read-only GitHub repository & issue context",
      configured: composioConfigured,
      requiredEnvVars: ["COMPOSIO_API_KEY"],
      missingEnvVars: missingVars(["COMPOSIO_API_KEY"]),
      mode: composioConfigured ? "live" : "unconfigured",
      docsUrl: "https://docs.composio.dev",
    },
    {
      id: "revyl",
      name: "Revyl",
      role: "Visual verification checks via verify.config.ts",
      configured: revylConfigured,
      requiredEnvVars: ["REVYL_API_KEY"],
      missingEnvVars: missingVars(["REVYL_API_KEY"]),
      mode: revylConfigured ? "live" : "unconfigured",
      docsUrl: "https://docs.revyl.com",
    },
    {
      id: "instabox",
      name: "Instabox",
      role: "Alternative VM sandbox backend for infrastructure comparison",
      configured: instaboxConfigured,
      requiredEnvVars: ["INSTABOX_API_KEY"],
      missingEnvVars: missingVars(["INSTABOX_API_KEY"]),
      mode: instaboxConfigured ? "live" : "unconfigured",
      docsUrl: "https://instabox.sh/docs",
    },
    {
      id: "sentry",
      name: "Sentry",
      role: "Redacted error capture & partner integration tracing",
      configured: sentryConfigured,
      requiredEnvVars: ["SENTRY_DSN"],
      missingEnvVars: sentryConfigured ? [] : ["SENTRY_DSN"],
      mode: sentryConfigured ? "live" : "unconfigured",
      docsUrl: "https://docs.sentry.io",
    },
  ];
}

export function getModelProviderReadiness(): Record<
  ModelProvider,
  { configured: boolean; envVar: string }
> {
  return {
    anthropic: {
      configured: hasEnv("ANTHROPIC_API_KEY"),
      envVar: "ANTHROPIC_API_KEY",
    },
    openai: {
      configured: hasEnv("OPENAI_API_KEY"),
      envVar: "OPENAI_API_KEY",
    },
    google: {
      configured: hasEnv("GEMINI_API_KEY") || hasEnv("GOOGLE_API_KEY"),
      envVar: "GEMINI_API_KEY",
    },
    "openai-compatible": {
      configured:
        hasEnv("OPENAI_COMPATIBLE_API_KEY") &&
        hasEnv("OPENAI_COMPATIBLE_BASE_URL"),
      envVar: "OPENAI_COMPATIBLE_API_KEY",
    },
  };
}
