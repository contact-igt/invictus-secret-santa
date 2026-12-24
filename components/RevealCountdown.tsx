"use client";

import { useEffect, useState } from "react";

export const REVEAL_AT = Date.parse("2026-12-26T10:30:00+05:30");
export const MEET_URL = "https://meet.google.com/vde-jhoh-ctu";

function formatRemaining(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
}

/** Countdown to the Google Meet reveal with a direct button to join the call. */
export default function RevealCountdown() {
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setRemaining(Math.max(0, REVEAL_AT - Date.now()));
    const init = setTimeout(update, 0);
    const timer = setInterval(update, 1000);
    return () => {
      clearTimeout(init);
      clearInterval(timer);
    };
  }, []);

  const live = remaining === 0;

  return (
    <div className="mt-3 w-full max-w-80 rounded-2xl border-2 border-white/25 bg-black/15 px-4 py-3 text-center">
      <p className="text-xs font-bold uppercase tracking-wider text-mist">
        {live ? "Reveal is live" : "Reveal countdown"}
      </p>
      <p className="mt-1 text-2xl font-extrabold tabular-nums">
        {remaining === null ? "Sat 26 Dec · 10:30 AM IST" : live ? "Join the reveal now!" : formatRemaining(remaining)}
      </p>
      <p className="mt-1 text-xs text-mist">Saturday, Dec 26 · 10:30–11:30 AM IST</p>
      <a
        href={MEET_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={`${live ? "btn" : "btn-quiet"} mt-3 w-full`}
      >
        Join Reveal Meet
      </a>
    </div>
  );
}
