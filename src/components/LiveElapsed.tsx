"use client";

import { useEffect, useState } from "react";
import { elapsedForDisplay, formatElapsed, isLiveElapsed, type ElapsedSource } from "@/lib/analysis/live-elapsed";

export function LiveElapsed({ source, replay = false }: { source: ElapsedSource | null; replay?: boolean }) {
  const running = isLiveElapsed(source, replay);
  const [now, setNow] = useState(() => Date.now());
  const startedAt = source?.startedAt;
  useEffect(() => {
    if (!running) return;
    let timeout: ReturnType<typeof setTimeout>;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      // Align with elapsed-second boundaries rather than polling Convex.
      const remainder = Math.max(0, current - (startedAt ?? current)) % 1000;
      timeout = setTimeout(tick, Math.max(25, 1000 - remainder + 8));
    };
    tick();
    return () => clearTimeout(timeout);
  }, [running, startedAt]);

  return <time className="compare-clock" aria-label={running ? "Live elapsed time" : "Recorded elapsed time"} title={running ? "Wall-clock time since the lane started; final time uses recorded run metrics." : "Recorded run metric"}>{formatElapsed(elapsedForDisplay(source, now, replay), running)}</time>;
}
