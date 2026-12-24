import { afterEach, describe, expect, it, vi } from "vitest";
import { createModels, fauxProvider, fauxAssistantMessage } from "@earendil-works/pi-ai";
import type { StreamFn } from "@earendil-works/pi-agent-core";
import { createBaselineHarness, PROVIDER_MODELS } from "../src/lib/modules/registry";
import { validateLaunch, validateHarness } from "../src/lib/security/launch-validation";
import { redactRequestKeys, requestKeyForProvider, validateProviderKeys } from "../src/lib/security/provider-keys";
import { runPiAgent } from "../src/lib/agent/pi-runner";
import { LocalIsolatedSandbox } from "../src/lib/partners/local-sandbox";
import { getTaskBySlug } from "../src/lib/challenges/catalog";

const openai = "test_openai_" + "a".repeat(35);
const google = "test_google_" + "b".repeat(35);
const modelConfig = (provider: "openai" | "google") => {
  const harness = createBaselineHarness();
  return { ...harness, model: {...harness.model, provider, modelId: PROVIDER_MODELS[provider][0].id} };
};

afterEach(() => vi.unstubAllEnvs());
describe("request-scoped BYOK", () => {
  it("accepts two providers, never persists keys on harness config, rejects unexpected fields", () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "");
    vi.stubEnv("DAYTONA_API_KEY", "synthetic_test_value");
    const keys = validateProviderKeys({openai, google});
    const baseline = modelConfig("openai");
    const challenger = modelConfig("google");
    expect(() => validateHarness(baseline)).toThrow(/not configured/);
    const launch = validateLaunch({mode:"live",taskSlug:"firecrawl-buildbreak-spec",baseline,challenger,sandboxBackend:"daytona",providerKeys:keys});
    expect(launch.providerKeys).toEqual(keys);
    expect(JSON.stringify(launch.baseline)).not.toContain(openai);
    expect(JSON.stringify(launch.challenger)).not.toContain(google);
    expect(requestKeyForProvider(keys, "anthropic")).toBeUndefined();
    expect(() => validateProviderKeys({anthropic: openai})).toThrow();
    expect(() => validateProviderKeys({openai:"short"})).toThrow();
    expect(() => validateLaunch({mode:"live",taskSlug:"firecrawl-buildbreak-spec",baseline:{...baseline,systemPrompt:openai},challenger,sandboxBackend:"daytona",providerKeys:keys})).toThrow(/dedicated credential fields/);
    expect(redactRequestKeys(openai + " " + google, keys)).toBe("[REDACTED] [REDACTED]");
  });

  it("routes two parallel lane keys only through stream options and redacts model traces", async () => {
    const task = getTaskBySlug("firecrawl-buildbreak-spec")!;
    const received: Record<string,string|undefined> = {};
    const lane = async (role: "baseline" | "challenger", provider: "openai" | "google", key: string) => {
      const sandbox = await LocalIsolatedSandbox.create({experimentId:"byok-test",role,sourceWorkspaceDir:task.workspaceDir});
      const faux = fauxProvider();
      const models = createModels();
      models.setProvider(faux.provider);
      // Synthetic key included in a mocked provider response to exercise redaction.
      faux.setResponses([fauxAssistantMessage("mock provider response " + key)]);
      const events: string[] = [];
      const streamFn: StreamFn = (model, context, options) => {
        received[role] = options?.apiKey;
        expect(JSON.stringify(context)).not.toContain(key);
        return models.streamSimple(model, context, options);
      };
      try {
        const result = await runPiAgent({experimentId:"byok-test",role,harness:modelConfig(provider),providerKey:key,taskInstructions:"Synthetic task. No network.",sandbox,onEvent:(event)=>{events.push(JSON.stringify(event));},testOverride:{model:faux.getModel(),streamFn}});
        expect(result.finalResponse).toContain("[REDACTED]");
        expect(JSON.stringify(result)).not.toContain(key);
        expect(events.join("\n")).not.toContain(key);
      } finally { await sandbox.destroy(); }
    };
    await Promise.all([lane("baseline","openai",openai),lane("challenger","google",google)]);
    expect(received).toEqual({baseline:openai,challenger:google});
  });
});
