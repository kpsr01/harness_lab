"use client";

import { useState } from "react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import { hasCompleteGrade } from "@/lib/grader/validity";
import { MODULE_LIST } from "@/lib/modules/registry";
import { dollars, seconds } from "@/lib/trace/lane";
import { taskName, toolName } from "@/lib/copy";

type Row = FunctionReturnType<typeof api.experiments.listRecentExperiments>[number];
const SHORT = 6;

function difference(row: Row): string {
  const changes = row.changedVariables;
  if (changes.length === 0) return "Nothing, a control run";
  if (changes.length > 1) return `${changes.length} changes`;
  const id = MODULE_LIST.find(module => changes[0].field.startsWith(module.shortLabel))?.id;
  if (!id) return changes[0].field;
  return changes[0].field.endsWith("Options") ? `${toolName(id)}, set up differently` : toolName(id);
}

/** Every published pair, including the ones where the extra tool didn't help. */
export function Results({ rows, own, onOpen }: { rows: Row[] | undefined; own: Array<{ id: string; label: string }>; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const live = rows?.filter(row => row.runMode === "live" && row.status !== "running" && row.status !== "queued") ?? [];
  const shown = all ? live : live.slice(0, SHORT);
  const value = (row: Row, role: "baselineRun" | "challengerRun") => {
    const run = row[role];
    if (!run || run.status !== "completed" || !hasCompleteGrade(run.evaluation)) return { score: "No grade", passed: -1, rest: run?.status === "completed" ? "" : "Stopped early" };
    return { score: `${run.evaluation.passedChecks} of ${run.evaluation.totalChecks}`, passed: run.evaluation.passedChecks, rest: `${seconds(run.metrics.elapsedMs)}, ${dollars(run.metrics.estimatedCostUsd)}` };
  };
  return <section className="results" id="results" aria-labelledby="results-title">
    <h2 id="results-title">Published tests</h2>
    <p>Including the ones where the extra tool didn’t help.</p>
    {own.length > 0 && <p className="own">From this browser: {own.slice(0, 5).map((item, index) => <span key={item.id}>{index > 0 && ", "}<button type="button" className="link" onClick={() => onOpen(item.id)}>{item.label}</button></span>)}</p>}
    <table>
      <thead><tr><th scope="col">Job</th><th scope="col">What agent B got</th><th scope="col">Agent A</th><th scope="col">Agent B</th></tr></thead>
      <tbody>{shown.map(row => {
        const a = value(row, "baselineRun"), b = value(row, "challengerRun");
        return <tr key={row._id}>
          <th scope="row"><button type="button" onClick={() => onOpen(row._id)}>{taskName(row.taskSlug, row.title)}</button></th>
          <td>{difference(row)}</td>
          {[a, b].map((item, index) => <td key={index} className={`score ${item.passed > (index ? a : b).passed ? "is-better" : ""}`}><strong>{item.score}</strong><small>{item.rest}</small></td>)}
        </tr>;
      })}</tbody>
    </table>
    {rows === undefined && <p className="empty">Loading results…</p>}
    {live.length > SHORT && <button type="button" className="link" onClick={() => setAll(value => !value)}>{all ? "Show fewer" : `Show all ${live.length}`}</button>}
  </section>;
}
