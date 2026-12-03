"use client";
import { useEffect, useState } from "react";

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * 1.5.0: time left to an absent player before a robot takes his seat. The
 * server sends the time left with each snapshot; it counts down locally
 * (no dependency on the phone's clock being right). A fresher value restarts it.
 */
export default function AbsentCountdown({ leftMs }: { leftMs: number }) {
  return <Countdown key={leftMs} leftMs={leftMs} />;
}

function Countdown({ leftMs }: { leftMs: number }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const at = Date.now();
    const timer = window.setInterval(() => setElapsed(Date.now() - at), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span data-absent-countdown className="font-bold text-amber-300 tabular-nums">
      ⏳ {formatCountdown(leftMs - elapsed)}
    </span>
  );
}
