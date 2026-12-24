import { isWorkOSConfigured } from "./workos";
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
  const anchorConfigured =
    hasEnv("ANCHORBROWSER_API_KEY") || hasEnv("ANCHOR_API_KEY");
  const firecrawlConfigured = hasEnv("FIRECRAWL_API_KEY");
  const instaboxConfigured = hasEnv("INSTABOX_API_KEY");
  const workosConfigured = isWorkOSConfigured();
  const sentryConfigured = hasEnv("SENTRY_DSN") || hasEnv("NEXT_PUBLIC_SENTRY_DSN");

  return [
    {
      id: "convex",
      name: "Convex",
      evidence: { status: "observed", detail: "Dec 24: live persisted paired runs and streamed tool events verified in production." },
      role: "Realtime experiment state, versioned harnesses & live event streams",
      configured: convexConfigured,
      requiredEnvVars: ["NEXT_PUBLIC_CONVEX_URL"],
      missingEnvVars: missingVars(["NEXT_PUBLIC_CONVEX_URL"]),
      mode: convexConfigured ? "configured" : "unconfigured",
      docsUrl: "https://docs.convex.dev",
    },
    {
      id: "daytona",
      name: "Daytona",
      evidence: { status: "observed", detail: "Dec 24: production paired tasks reported isolated Daytona execution." },
      role: "Default isolated coding sandboxes & app preview links",
      configured: daytonaConfigured,
      requiredEnvVars: ["DAYTONA_API_KEY"],
      missingEnvVars: missingVars(["DAYTONA_API_KEY"]),
      mode: daytonaConfigured ? "configured" : "unconfigured",
      docsUrl: "https://www.daytona.io/docs",
    },
    {
      id: "mastra",
      name: "Mastra",
      evidence: { status: "untested", detail: "Workflow dispatch and comparison are implemented; live provider run not yet checked after the workflow change." },
      role: "Experiment lifecycle orchestration outside the Pi agent loop",
      configured: true,
      requiredEnvVars: [],
      missingEnvVars: [],
      mode: "configured",
      docsUrl: "https://mastra.ai/docs",
    },
    {
      id: "supermemory",
      name: "Supermemory",
      evidence: { status: "untested", detail: "Configured credentials are not proof of successful storage or retrieval in a race." },
      role: "Namespace-isolated persistent project memory across tasks",
      configured: supermemoryConfigured,
      requiredEnvVars: ["SUPERMEMORY_API_KEY"],
      missingEnvVars: missingVars(["SUPERMEMORY_API_KEY"]),
      mode: supermemoryConfigured ? "configured" : "unconfigured",
      docsUrl: "https://supermemory.ai/docs",
    },
    {
      id: "anchorbrowser",
      name: "Anchor Browser",
      evidence: { status: "failed", detail: "Dec 24: prior live browser attempts errored; deterministic browser inspection replacement needs live verification." },
      role: "Remote browser DOM, computed CSS & console visual debugging tool",
      configured: anchorConfigured,
      requiredEnvVars: ["ANCHORBROWSER_API_KEY"],
      missingEnvVars: anchorConfigured ? [] : ["ANCHORBROWSER_API_KEY"],
      mode: anchorConfigured ? "configured" : "unconfigured",
      docsUrl: "https://docs.anchorbrowser.io/",
    },
    {
      id: "firecrawl",
      name: "Firecrawl",
      evidence: { status: "observed", detail: "Dec 24: external spec race recorded ten successful document fetch/search calls and 6/6 challenger checks." },
      role: "Live external documentation scraping & search as clean Markdown",
      configured: firecrawlConfigured,
      requiredEnvVars: ["FIRECRAWL_API_KEY"],
      missingEnvVars: missingVars(["FIRECRAWL_API_KEY"]),
      mode: firecrawlConfigured ? "configured" : "unconfigured",
      docsUrl: "https://docs.firecrawl.dev",
    },
    {
      id: "instabox",
      name: "Instabox",
      evidence: { status: "untested", detail: "Documented machine lifecycle API implemented; no live execution yet." },
      role: "Alternative VM sandbox backend for infrastructure comparison",
      configured: instaboxConfigured,
      requiredEnvVars: ["INSTABOX_API_KEY"],
      missingEnvVars: missingVars(["INSTABOX_API_KEY"]),
      mode: instaboxConfigured ? "configured" : "unconfigured",
      docsUrl: "https://instabox.sh/docs",
    },
    {
      id: "sentry",
      name: "Sentry",
      evidence: { status: "untested", detail: "Server-side tracing and redaction implemented; needs DSN and verified delivery." },
      role: "Redacted error capture & partner integration tracing",
      configured: sentryConfigured,
      requiredEnvVars: ["SENTRY_DSN"],
      missingEnvVars: sentryConfigured ? [] : ["SENTRY_DSN"],
      mode: sentryConfigured ? "configured" : "unconfigured",
      docsUrl: "https://docs.sentry.io",
    },
    {
      id: "workos",
      name: "WorkOS AuthKit",
      role: "Hosted authentication for allowlisted experiment operators",
      evidence: { status: "untested", detail: "OAuth code flow with PKCE, state validation and operator ID allowlist; live account verification pending." },
      configured: workosConfigured,
      mode: workosConfigured ? "configured" : "unconfigured",
      docsUrl: "https://workos.com/docs/authkit",
      requiredEnvVars: ["WORKOS_CLIENT_ID", "WORKOS_API_KEY", "WORKOS_REDIRECT_URI", "WORKOS_OPERATOR_USER_IDS", "HARNESS_LAB_ACCESS_TOKEN"],
      missingEnvVars: missingVars(["WORKOS_CLIENT_ID", "WORKOS_API_KEY", "WORKOS_REDIRECT_URI", "WORKOS_OPERATOR_USER_IDS", "HARNESS_LAB_ACCESS_TOKEN"]),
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
