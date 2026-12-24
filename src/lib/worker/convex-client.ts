import { ConvexHttpClient } from "convex/browser";
import type { FunctionReference } from "convex/server";

/**
 * The browser client must never receive this token. All privileged writes flow
 * through Next.js worker routes and Convex validates this server-only secret.
 */
export function createWorkerConvexClient(): ConvexHttpClient {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  const token = process.env.HARNESS_LAB_WORKER_TOKEN?.trim();
  if (!url) throw new Error("Convex is not configured.");
  if (!token || token.length < 32) throw new Error("Secure Convex worker access is not configured.");
  const client = new ConvexHttpClient(url);
  const mutation = client.mutation.bind(client);
  // All protected table-writing functions accept optional workerToken for a
  // backwards-compatible deployment boundary, but require its correct value.
  client.mutation = ((reference: FunctionReference<"mutation">, args: Record<string, unknown>) =>
    mutation(reference, { ...args, workerToken: token })) as typeof client.mutation;
  return client;
}

export function getWorkerToken(): string {
  const token = process.env.HARNESS_LAB_WORKER_TOKEN?.trim();
  if (!token || token.length < 32) throw new Error("Secure Convex worker access is not configured.");
  return token;
}
