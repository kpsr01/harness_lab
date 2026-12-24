import { makeModelBrief, validateAiDebrief, type AiDebrief, type ComparisonDebrief } from "./comparison-debrief";

export const DEBRIEF_MODEL = "claude-haiku-5-5";
export const DEBRIEF_MAX_OUTPUT_TOKENS = 420;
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
  // output, timeout and no tool calls or retry. Explicit operator opt-in only.
  const response = await fetcher("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
    signal: AbortSignal.timeout(18_000),
    body: JSON.stringify({
      model: DEBRIEF_MODEL, max_tokens: DEBRIEF_MAX_OUTPUT_TOKENS, temperature: 0,
      system: 'You are a concise analyst of one coding-agent comparison. The only evidence is the supplied deterministic facts. Return one JSON object, no markdown, shaped {"headline":"plain language summary without numbers","observations":[{"id":"one supplied observation id","interpretation":"one short, cautious sentence explaining why the supplied fact matters"}],"nextTrialId":"one supplied next trial id","rationale":"one short reason to run this next trial"}. Select one to three distinct observations. Never invent facts, event contents, numerical claims, mechanisms, or unobserved success. Avoid claiming any module produced an effect; this is observational evidence only. Do not use causal or conclusive wording such as caused, because of, proves, guaranteed, due to, or statistically significant. Use no digits, URLs or formatting in prose. Distinguish ungraded runs, observed tool activity and correctness.',
      messages: [{ role: "user", content: brief }],
    }),
  });
  if (!response.ok) return null;
  const result: unknown = await response.json();
  if (!result || typeof result !== "object") return null;
  const blocks = (result as { content?: Array<{ type?: string; text?: string }> }).content;
  const raw = Array.isArray(blocks) ? blocks.filter(b => b.type === "text" && typeof b.text === "string").map(b => b.text).join("") : "";
  if (!raw || raw.length > 4000) return null;
  try { return validateAiDebrief(JSON.parse(raw), report); } catch { return null; }
}
