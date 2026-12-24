// The existing production host/deployment pair is public and immutable here.
// Other deployments must explicitly configure their own trusted callback origin.
const PRODUCTION_CONVEX = "https://colorful-narwhal-887.convex.cloud";
const PRODUCTION_APP = "https://harness-lab-plum.vercel.app";

export function trustedEvolutionOrigin(explicit: string | undefined, convexUrl: string | undefined): string | undefined {
  const value = explicit?.trim() || (convexUrl?.trim() === PRODUCTION_CONVEX ? PRODUCTION_APP : undefined);
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}
