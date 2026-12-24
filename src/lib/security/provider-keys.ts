/** Request-scoped credentials, deliberately separate from HarnessConfig and all database types. */
export type ProviderKeys = Partial<Record<"openai" | "google", string>>;

export function validateProviderKeys(value: unknown): ProviderKeys {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid provider API key input.");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(key => key !== "openai" && key !== "google")) throw new Error("Unsupported bring-your-own-key provider.");
  const keys: ProviderKeys = {};
  for (const provider of ["openai", "google"] as const) {
    const entry = input[provider];
    if (entry === undefined || entry === "") continue;
    // Reject control characters, spaces, and excessive input. The official
    // provider, not our guesses about key prefixes, validates authenticity.
    if (typeof entry !== "string" || !/^[A-Za-z0-9_.-]{20,512}$/.test(entry.trim())) {
      throw new Error(provider === "openai" ? "Enter a valid OpenAI API key." : "Enter a valid Gemini API key.");
    }
    keys[provider] = entry.trim();
  }
  return keys;
}

export function requestKeyForProvider(keys: ProviderKeys | undefined, provider: string): string | undefined {
  return provider === "openai" || provider === "google" ? keys?.[provider] : undefined;
}

export function redactRequestKeys(value: string, keys: ProviderKeys | undefined): string {
  let text = value;
  for (const key of [keys?.openai, keys?.google]) if (key) text = text.split(key).join("[REDACTED]");
  return text;
}
