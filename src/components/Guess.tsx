"use client";

import { Component, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

export type Pick = "a" | "b" | "same";

/** An extra that can't load should never take the page down with it. */
export class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

function Tally({ experimentId, answer }: { experimentId: string; answer: Pick }) {
  const totals = useQuery(api.guesses.totals, { experimentId: experimentId as Id<"experiments"> });
  if (!totals) return null;
  const everyone = totals.a + totals.b + totals.same;
  if (!everyone) return null;
  if (everyone === 1) return <> You’re the first to guess on this one.</>;
  return <> {totals[answer]} of {everyone} people got it right.</>;
}

export function GuessResult({ pick, answer, experimentId }: { pick: Pick | null; answer: Pick; experimentId?: string }) {
  if (!pick) return null;
  return <p className={`guess-result ${pick === answer ? "is-right" : ""}`}><strong>{pick === answer ? "You called it." : "Not what you guessed."}</strong>{experimentId && <Quiet><Tally experimentId={experimentId} answer={answer} /></Quiet>}</p>;
}

export function GuessBar({ question = "Which agent passed more checks?", titles, onPick, onSkip }: { question?: string; titles: [string, string]; onPick: (pick: Pick) => void; onSkip?: () => void }) {
  return <div className="guess">
    <h2>{question}</h2>
    <div className="guess-options">
      <button type="button" className="button" onClick={() => onPick("a")}>{titles[0]}</button>
      <button type="button" className="button is-b" onClick={() => onPick("b")}>{titles[1]}</button>
      <button type="button" className="button" onClick={() => onPick("same")}>Same score</button>
      {onSkip && <button type="button" className="link" onClick={onSkip}>Just show me</button>}
    </div>
  </div>;
}
