import Firecrawl from "@mendable/firecrawl-js";

export interface DocsFetchResult {
  url: string;
  title?: string;
  markdown: string;
}

export function isFirecrawlConfigured(): boolean {
  return Boolean(process.env.FIRECRAWL_API_KEY?.trim());
}

/**
 * Firecrawl adapter for fetching clean Markdown from external documentation URLs.
 */
export async function fetchDocsWithFirecrawl(
  url: string,
  maxChars = 8000,
): Promise<DocsFetchResult> {
  const apiKey = process.env.FIRECRAWL_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "FIRECRAWL_API_KEY is not configured. Set FIRECRAWL_API_KEY to enable Firecrawl documentation retrieval.",
    );
  }

  const firecrawl = new Firecrawl({ apiKey });
  const doc = await firecrawl.scrape(url, {
    formats: ["markdown"],
    onlyMainContent: true,
  });

  const markdown = (doc.markdown ?? "").slice(0, maxChars);
  return {
    url,
    title: doc.metadata?.title,
    markdown,
  };
}

export async function searchDocsWithFirecrawl(
  query: string,
  limit = 3,
): Promise<Array<{ url: string; title: string; snippet: string }>> {
  const apiKey = process.env.FIRECRAWL_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "FIRECRAWL_API_KEY is not configured. Set FIRECRAWL_API_KEY to search documentation.",
    );
  }

  const firecrawl = new Firecrawl({ apiKey });
  const res = await firecrawl.search(query, { limit });
  const webResults = Array.isArray(res.web) ? res.web : [];
  return webResults.slice(0, limit).map((item) => {
    const record = item as { url?: string; title?: string; description?: string };
    return {
      url: record.url ?? "",
      title: record.title ?? "Untitled",
      snippet: (record.description ?? "").slice(0, 500),
    };
  });
}
