import type { Metadata } from "next";
import { App, type View } from "@/components/App";
import { EXAMPLES } from "@/lib/modules/examples";
import { TASKS, TOOLS } from "@/lib/copy";
import { loadRecordings } from "@/lib/recordings";

type Search = Promise<{ experiment?: string | string[]; evolution?: string | string[] }>;

export const revalidate = 900;

function initialView(search: Awaited<Search>): View {
  const run = search.experiment;
  if (typeof run === "string" && run) return { at: "run", id: run };
  if ("evolution" in search) return { at: "tune", id: typeof search.evolution === "string" ? search.evolution || undefined : undefined };
  return { at: "home" };
}

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const run = (await searchParams).experiment;
  const example = EXAMPLES.find(item => item.record === run);
  if (!example) return {};
  const recording = (await loadRecordings())[example.record];
  if (!recording?.a.grade || !recording.b.grade) return {};
  const title = `${TOOLS[example.module].name}: ${recording.a.grade.passed}/${recording.a.grade.total} vs ${recording.b.grade.passed}/${recording.b.grade.total} | Harness Lab`;
  const description = `One coding task, two agents. See what ${TOOLS[example.module].inline} changed in ${TASKS[example.task].name.toLowerCase()}; inspect the checks and every step.`;
  const url = `/?experiment=${encodeURIComponent(example.record)}`;
  return { title, description, openGraph: { title, description, url, images: ["/demo/gallery.png"] }, twitter: { card: "summary_large_image", title, description, images: ["/demo/gallery.png"] } };
}

export default async function HomePage({ searchParams }: { searchParams: Search }) {
  return <App initialView={initialView(await searchParams)} recordings={await loadRecordings()} />;
}
