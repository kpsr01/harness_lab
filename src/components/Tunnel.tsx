"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildFlow } from "@/lib/trace/flow";
import { dollars, isActive, laneEnd, seconds, type Lane } from "@/lib/trace/lane";
import { toolInline } from "@/lib/copy";

const RACE_MS = 5500;
const REVEAL_MS = 1500;
const DONE = Number.MAX_SAFE_INTEGER;
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function laneTitle(role: "a" | "b", lane: Lane | null, other: Lane | null): string {
  if (!lane) return role === "a" ? "Agent A" : "Agent B";
  const extra = lane.tools.filter(tool => !other?.tools.includes(tool));
  if (role === "a" && lane.tools.length === 0) return "Plain agent";
  if (extra.length === 0) return role === "a" ? "Agent A" : "Agent B";
  if (extra.length > 2) return `${role === "a" ? "Agent A" : "Agent B"}, ${extra.length} extra tools`;
  return `With ${extra.map(toolInline).join(" and ")}`;
}

function statusText(lane: Lane | null, at: number, graded: boolean): string {
  if (!lane) return "Waiting to start";
  if (lane.origin === null) return isActive(lane) ? "Starting its machine" : lane.error ?? "Never started";
  if (lane.codingEnd !== null && at >= lane.codingEnd) {
    if (lane.grade && !graded) return "Finished. Its code goes to the grader.";
    if (lane.grade) return lane.grade.passed === lane.grade.total ? "Passed every check" : `Failed ${lane.grade.total - lane.grade.passed} check${lane.grade.total - lane.grade.passed === 1 ? "" : "s"}`;
    return lane.status === "grading" || lane.status === "running" ? "Being graded" : lane.error ?? "No grade";
  }
  if (!isActive(lane) && at >= laneEnd(lane)) return lane.error ?? "Stopped";
  const step = lane.steps.filter(item => item.start <= at).at(-1);
  if (!step) return "Reading the job";
  return step.failed && step.end <= at ? `Failed: ${step.label}` : step.label;
}

function Smoke({ lane, role, count, scale, width, height, at, reveal, live }: {
  lane: Lane | null; role: "a" | "b"; count: number; scale: number; width: number; height: number; at: number; reveal: number; live: boolean;
}) {
  const until = live ? at : undefined;
  const flow = useMemo(() => lane && width > 0 && scale > 0
    ? buildFlow({ lane, count, width, height, scale, until: isActive(lane) ? until : laneEnd(lane) })
    : null, [lane, count, width, height, scale, until]);
  if (!flow) return <svg className="smoke" width={width || "100%"} height={height} aria-hidden="true" />;
  // Coding is drawn to scale. Grading is a fixed-width gate that opens on reveal.
  const gate = flow.gradeX ?? flow.endX;
  const head = live ? flow.endX : at >= (lane!.codingEnd ?? DONE) ? gate + (flow.endX - gate) * reveal : Math.min(gate, at * scale + 6);
  const done = !isActive(lane) && (live || reveal >= 1);
  const clip = `clip-${role}-${width}`;
  return <svg className={`smoke smoke-${role} ${done ? "is-done" : ""}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
    <defs><clipPath id={clip}><rect x="0" y="0" width={Math.max(0, head)} height={height} /></clipPath></defs>
    <g clipPath={`url(#${clip})`}>
      {flow.lines.map((line, index) => <path key={index} className="smoke-haze" d={line.path} />)}
      {flow.lines.map((line, index) => <path key={index} className={`smoke-line ${line.passed === false && done ? "is-failed" : ""}`} d={line.path} />)}
      {!done && flow.lines.map((line, index) => <path key={index} className="smoke-glint" style={{ animationDelay: `${index * -0.37}s` }} d={line.path} />)}
      {flow.bodies.map((body, index) => <ellipse key={index} className={`body body-${body.step.kind} ${body.step.failed ? "is-failed" : ""}`}
        cx={body.x} cy={height / 2} rx={body.rx} ry={Math.max(3, body.ry - 5)}><title>{`${seconds(body.step.start)}  ${body.step.label}`}</title></ellipse>)}
    </g>
    {done && lane!.grade && flow.lines.map((line, index) => line.passed
      ? <circle key={index} className="end-pass" cx={line.endX + 3} cy={line.endY} r="3.4" />
      : <path key={index} className="end-fail" d={`M${line.endX} ${line.endY - 3}l6 6m0 -6l-6 6`} />)}
  </svg>;
}

/** Two agents on one clock. Replays a recorded pair, or follows a live one.
 * While `sealed`, the race plays but the grades stay hidden. */
export function Tunnel({ a, b, checks, autoPlay = false, sealed = false, job, recordedAt, big = false }: {
  a: Lane | null; b: Lane | null; checks: number; autoPlay?: boolean; sealed?: boolean; job: string; recordedAt?: number; big?: boolean;
}) {
  const live = isActive(a) || isActive(b);
  const raceEnd = (lane: Lane | null) => lane ? lane.codingEnd ?? laneEnd(lane) : 0;
  const longest = Math.max(raceEnd(a), raceEnd(b));
  const speed = Math.max(1, Math.round(longest / RACE_MS));
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(118);
  const [at, setAt] = useState(autoPlay ? 0 : DONE);
  const [reveal, setReveal] = useState(autoPlay || sealed ? 0 : 1);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  const pair = `${a?.origin}:${b?.origin}`;

  useIsoLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      setWidth(element.clientWidth);
      setHeight(window.innerWidth < 720 ? 84 : window.innerHeight < 800 ? 104 : big || window.innerHeight > 880 ? 136 : 122);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [big]);

  useEffect(() => {
    if (!autoPlay || live) return;
    if (reducedMotion()) { setAt(DONE); return; }
    setAt(0);
    setPlaying(true);
  }, [autoPlay, live, pair]);

  useEffect(() => {
    if (!playing) return;
    // The first frame sets the clock. Its time can be earlier than performance.now().
    let frame = 0, last = 0;
    const tick = (time: number) => {
      const passed = last ? Math.min(80, time - last) : 0;
      last = time;
      setAt(previous => Math.min(longest, previous + passed * speed));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, longest, speed]);
  const raced = longest > 0 && at >= longest;
  useEffect(() => { if (raced) setPlaying(false); }, [raced]);

  // Unsealing jumps to the end of the race, then opens the grading gate.
  useEffect(() => {
    if (live) { setReveal(1); return; }
    if (sealed) { setReveal(0); return; }
    if (!raced) return;
    if (reducedMotion()) { setReveal(1); return; }
    let frame = 0;
    let began = 0;
    const open = (time: number) => {
      began ||= time;
      setReveal(previous => Math.max(previous, Math.min(1, (time - began) / REVEAL_MS)));
      if (time - began < REVEAL_MS) frame = requestAnimationFrame(open);
    };
    frame = requestAnimationFrame(open);
    return () => cancelAnimationFrame(frame);
  }, [sealed, raced, live]);
  const wasSealed = useRef(sealed);
  useEffect(() => {
    if (wasSealed.current && !sealed) { setPlaying(false); setAt(DONE); }
    wasSealed.current = sealed;
  }, [sealed]);

  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [live]);

  const clockOf = (lane: Lane | null) => !lane ? 0
    // An agent's clock stops when it hands in its code, not when the grader is done.
    : live ? isActive(lane) ? Math.min(lane.codingEnd ?? DONE, Math.max(0, now - (lane.origin ?? now))) : laneEnd(lane)
    : Math.min(at, raceEnd(lane));
  // A live tunnel grows in steps so the picture doesn't slide on every tick.
  const span = live ? Math.max(30_000, Math.ceil((Math.max(clockOf(a), clockOf(b)) * 1.12) / 15_000) * 15_000) : longest;
  const gradeRoom = 62;
  const scale = width > 0 && span > 0 ? (width - 14 - (live ? 0 : gradeRoom - 10)) / Math.max(1, span) : 0;
  const every = [5_000, 10_000, 20_000, 30_000, 60_000].find(step => step * scale > 74) ?? 60_000;
  const ticks = scale > 0 ? Array.from({ length: Math.floor((width - 40) / (every * scale)) + 1 }, (_, i) => i * every) : [];

  return <section className={`tunnel ${big ? "tunnel-big" : ""}`} aria-label={`Both agents on the same job: ${job}`}>
    <header className="tunnel-head">
      <p><span>The job</span> {job}</p>
      {live ? <p className="tunnel-live"><i />Live</p>
        : <div className="tunnel-play">
          <span>{recordedAt ? `Recorded ${new Date(recordedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}` : "Recorded"}{playing ? `, playing at ${speed}×` : ""}</span>
          <button type="button" onClick={() => { if (playing) { setAt(DONE); setPlaying(false); } else { setReveal(0); setAt(0); setPlaying(true); } }}>{playing ? "Skip" : "Play again"}</button>
        </div>}
    </header>
    {(["a", "b"] as const).map(role => {
      const lane = role === "a" ? a : b, other = role === "a" ? b : a;
      const clock = clockOf(lane);
      const finished = !!lane && !isActive(lane) && (live || (raced && reveal >= 1));
      const coding = !lane ? 0 : !isActive(lane) && clock >= raceEnd(lane) ? lane.elapsedMs : clock;
      return <div className={`lane lane-${role}`} key={role}>
        <div className="lane-name"><h3>{laneTitle(role, lane, other)}</h3><time>{live && !finished ? `${Math.floor(coding / 1000)}s` : seconds(coding)}</time></div>
        <div className="lane-air" ref={role === "a" ? box : undefined} style={{ height }}>
          <Smoke lane={lane} role={role} count={lane?.grade?.total ?? checks} scale={scale} width={width} height={height} at={clock} reveal={reveal} live={live} />
        </div>
        <div className={`lane-result ${finished ? "is-in" : ""}`}>{finished ? <>
          {lane?.grade ? <><strong>{lane.grade.passed}<small> of {lane.grade.total}</small></strong><span>checks passed</span></> : <strong className="no-grade">{finished ? "No grade" : ""}</strong>}
          <span className="lane-cost">{dollars(lane!.costUsd)}</span></> : <strong className="sealed" aria-label="Grade not shown yet">?</strong>}
        </div>
        <p className="lane-now">{statusText(lane, clock, finished)}</p>
      </div>;
    })}
    <div className="tunnel-axis" aria-hidden="true"><div>{ticks.map(tick => <span key={tick} style={{ left: tick * scale + 6 }}>{tick / 1000}s</span>)}</div></div>
    <p className="tunnel-key">Each line is a check the code has to pass. Each bump is a step the agent took.</p>
  </section>;
}
