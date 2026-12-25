import type { Lane, Step } from "./lane";

/**
 * Draws a run as smoke in a wind tunnel. There is one line per independent
 * check. Each tool call is a body the lines bend around, as wide as the call
 * was long. A failed call leaves turbulence behind it. In the grading section
 * a line that passes runs clean to the end; one that fails breaks up.
 */
export interface FlowBody { x: number; rx: number; ry: number; step: Step }
export interface FlowLine { path: string; endX: number; endY: number; passed: boolean | null }
export interface Flow { bodies: FlowBody[]; lines: FlowLine[]; gradeX: number | null; endX: number }

const GRADE_WIDTH = 46;
const RADIUS: Record<Step["kind"], number> = { partner: 21, write: 21, check: 16, run: 13, read: 9, other: 11 };

export function buildFlow({ lane, count, width, height, scale, until }: {
  lane: Lane; count: number; width: number; height: number;
  /** Pixels per millisecond. */
  scale: number;
  /** Draw this far (ms) while the lane is still running. */
  until?: number;
}): Flow {
  const middle = height / 2;
  const gap = Math.min(15, (height - 26) / Math.max(1, count - 1));
  const bodies = lane.steps.map(step => {
    const rx = Math.max(5, ((step.end - step.start) * scale) / 2);
    return { x: ((step.start + step.end) / 2) * scale + 6, rx, ry: Math.min(RADIUS[step.kind], height / 2 - 14), step };
  });
  // Coding stops where grading starts, so the clock and the drawing agree.
  const codingX = lane.codingEnd !== null ? lane.codingEnd * scale + 6 : null;
  const graded = lane.grade !== null;
  const endX = Math.min(width - 8, codingX !== null ? codingX + (graded ? GRADE_WIDTH : 0) : (until ?? 0) * scale + 6);
  const gradeX = codingX !== null ? Math.min(codingX, endX - (graded ? GRADE_WIDTH : 0)) : null;

  const lines = Array.from({ length: count }, (_, index): FlowLine => {
    const offset = (index - (count - 1) / 2) * gap;
    const side = offset < 0 ? -1 : 1;
    const passed = lane.grade ? lane.grade.checks[index]?.passed ?? null : null;
    const points: string[] = [];
    let y = middle + offset;
    for (let x = 0; ; x = Math.min(endX, x + 3)) {
      let push = 0, stir = 0;
      for (const body of bodies) {
        const reach = body.rx + 9;
        const near = (x - body.x) / reach;
        if (near > -2.4 && near < 2.4) push = Math.max(push, body.ry * Math.exp(-near * near * 1.1));
        const behind = x - (body.x + body.rx);
        if (body.step.failed && behind > 0 && behind < 90) stir = Math.max(stir, 5 * Math.min(1, behind / 14) * (1 - behind / 90));
      }
      const around = side * Math.sqrt(offset * offset + push * push);
      const wobble = stir * Math.sin(x / 5.2 + index * 2.1);
      let breakup = 0;
      if (passed === false && gradeX !== null && x > gradeX) {
        const into = (x - gradeX) / GRADE_WIDTH;
        breakup = into * 7 * Math.sin(x / 2.6 + index * 1.7);
      }
      y = Math.max(4, Math.min(height - 4, middle + around + wobble + breakup));
      points.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
      if (x >= endX) break;
    }
    return { path: `M${points.join("L")}`, endX, endY: y, passed };
  });
  return { bodies, lines, gradeX, endX };
}
