// Next.js server lifecycle hook. Credentials stay server-only.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { initServerSentry } = await import("@/lib/partners/sentry");
    initServerSentry();
  }
}
