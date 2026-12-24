import { makeModelBrief, validateAiDebrief, type AiDebrief, type ComparisonDebrief } from "./comparison-debrief";

export const DEBRIEF_MODEL = "claude-haiku-5-5";
export const DEBRIEF_MAX_OUTPUT_TOKENS = 640;
export const DEBRIEF_MAX_INPUT_CHARS = 8_000;
export function debriefProviderConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}
export async function generateAiDebrief(report: ComparisonDebrief, fetcher: typeof fetch = fetch): Promise<AiDebrief | null> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  const brief = makeModelBrief(report);
  if (brief.length > DEBRIEF_MAX_INPUT_CHARS) return null;
  // A single direct request, fixed trusted destination/model, bounded context,
  // output and timeout. A forced response schema is not an executed tool. No retry.
  const response = await fetcher("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
    signal: AbortSignal.timeout(18_000),
    body: JSON.stringify({
      model: DEBRIEF_MODEL, max_tokens: DEBRIEF_MAX_OUTPUT_TOKENS, temperature: 0,
      system: 'You are a concise analyst of one coding-agent comparison. The only evidence is the supplied deterministic facts. Return the analysis via the submit_debrief response schema, shaped {"headline":"plain language summary without numbers","observations":[{"id":"one supplied observation id","interpretation":"one short, cautious sentence explaining why the supplied fact matters"}],"nextTrialId":"one supplied next trial id","rationale":"one short reason to run this next trial"}. Select one to three distinct observations. Keep headline under 100 characters, interpretations under 160 characters each, and rationale under 220 characters. Never invent facts, event contents, numerical claims, mechanisms, or unobserved success. Avoid claiming any module produced an effect; this is observational evidence only. Do not use causal or conclusive wording such as caused, because of, proves, guaranteed, due to, or statistically significant. Use no digits, URLs or formatting in prose. Distinguish ungraded runs, observed tool activity and correctness.',
      messages: [{ role: "user", content: brief }],
      tools: [{
        name: "submit_debrief",
        description: "Return only an evidence-linked comparison summary. This is a response schema; no tool is executed.",
        input_schema: {
          type: "object", additionalProperties: false,
          properties: {
            headline: {type: "string", maxLength: 100},
            observations: {
              type: "array", minItems: 1, maxItems: 3,
              items: {type: "object", additionalProperties: false, properties: {
                id: {type: "string", enum: report.observations.map(o => o.id)},
                interpretation: {type: "string", maxLength: 160},
              }, required: ["id", "interpretation"]},
            },
            nextTrialId: {type: "string", enum: report.nextTrials.map(t => t.id)},
            rationale: {type: "string", maxLength: 220},
          },
          required: ["headline", "observations", "nextTrialId", "rationale"],
        },
      }],
      tool_choice: {type: "tool", name: "submit_debrief"},
    }),
  });
  if (!response.ok) { console.warn("Debrief provider HTTP status:", response.status); return null; }
  const result: unknown = await response.json();
  if (!result || typeof result !== "object") return null;
  const blocks = (result as { content?: Array<{ type?: string; text?: string; name?: string; input?: unknown }> }).content;
  const structured = Array.isArray(blocks) ? blocks.filter(b => b.type === "tool_use" && b.name === "submit_debrief") : [];
  if (structured.length === 1) return validateAiDebrief(structured[0].input, report);
  if (structured.length > 1) return null;
  const raw = Array.isArray(blocks) ? blocks.filter(b => b.type === "text" && typeof b.text === "string").map(b => b.text).join("") : "";
  if (!raw || raw.length > 4000) return null;
  // Some provider gateways wrap otherwise-valid JSON in a single fenced block.
  const json = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  try { return validateAiDebrief(JSON.parse(json), report); } catch { return null; }
}
