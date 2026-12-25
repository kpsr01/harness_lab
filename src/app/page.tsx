import { App } from "@/components/App";
import { loadRecordings } from "@/lib/recordings";

export const revalidate = 900;

export default async function HomePage() {
  return <App recordings={await loadRecordings()} />;
}
