import type { ModelProvider, PartnerReadiness } from "@/lib/types/harness";
import { isAnchorBrowserConfigured } from "./anchorbrowser";
import { isComposioConfigured } from "./composio";
import { isDaytonaConfigured } from "./daytona";
import { isFirecrawlConfigured } from "./firecrawl";
import { isInstaboxConfigured } from "./instabox";
import { isRevylConfigured } from "./revyl";
import { isSentryConfigured } from "./sentry";
import { isSupermemoryConfigured } from "./supermemory";

function missingVars(vars: string[]): string[] {
  return vars.filter((v) => !process.env[v]?.trim());
}

export function getPartnerReadinessList(): PartnerReadiness[] {
  const convexConfigured = Boolean(process.env.NEXT_PUBLIC_CONVEX_URL?.trim());
  const daytonaConfigured = isDaytonaConfigured();
  const supermemoryConfigured = isSupermemoryConfigured();
  const anchorConfigured = isAnchorBrowserConfigured();
  const firecrawlConfigured = isFirecrawlConfigured();
  const composioConfigured = isComposioConfigured();
  const revylConfigured = isRevylConfigured();
  const instaboxConfigured = isInstaboxConfigured();
  const sentryConfigured = isSentryConfigured();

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
      configured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      envVar: "ANTHROPIC_API_KEY",
    },
    openai: {
      configured: Boolean(process.env.OPENAI_API_KEY?.trim()),
      envVar: "OPENAI_API_KEY",
    },
    google: {
      configured: Boolean(
        process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim(),
      ),
      envVar: "GEMINI_API_KEY",
    },
    "openai-compatible": {
      configured: Boolean(
        process.env.OPENAI_COMPATIBLE_API_KEY?.trim() &&
          process.env.OPENAI_COMPATIBLE_BASE_URL?.trim(),
      ),
      envVar: "OPENAI_COMPATIBLE_API_KEY",
    },
  };
}
