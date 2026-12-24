"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { pitch, SONGS } from "@/lib/melody";

const VOLUME = 0.05;
const SAVED = "iss-music";

/** A soft music box made in the browser, so there is no audio file to load. */
function musicBox() {
  const ctx = new AudioContext();
  const out = ctx.createGain();
  out.gain.value = 0;
  const limit = ctx.createDynamicsCompressor();
  out.connect(limit).connect(ctx.destination);

  const ring = (freq: number, at: number, length: number, level: number) => {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    gain.connect(out);
    for (const [times, share] of [[1, 1], [2, 0.25]] as const) {
      const tone = ctx.createOscillator();
      const part = ctx.createGain();
      tone.frequency.value = freq * times;
      part.gain.value = share;
      tone.connect(part).connect(gain);
      tone.start(at);
      tone.stop(at + length + 0.05);
    }
  };

  // Every note of the loop with its time, so the timer only looks a little ahead.
  const score: { at: number; freq: number; length: number; level: number }[] = [];
  let end = 0;
  for (const song of SONGS) {
    const beat = 60 / song.bpm;
    let t = end;
    for (const [note, beats] of song.notes) {
      score.push({ at: t, freq: pitch(note), length: 0.9 + beats * beat, level: 0.8 });
      t += beats * beat;
    }
    song.bass.forEach((note, i) => score.push({ at: end + i * song.bar * beat, freq: pitch(note), length: 1.8, level: 0.4 }));
    end = t + 2.5;
  }
  score.sort((a, b) => a.at - b.at);

  let start = ctx.currentTime + 0.15, next = 0;
  const timer = setInterval(() => {
    if (ctx.state !== "running") return;
    while (start + score[next].at < ctx.currentTime + 0.6) {
      const n = score[next];
      ring(n.freq, Math.max(start + n.at, ctx.currentTime), n.length, n.level);
      if (++next === score.length) { next = 0; start += end; }
    }
  }, 150);

  return {
    play() {
      void ctx.resume();
      out.gain.cancelScheduledValues(ctx.currentTime);
      out.gain.setTargetAtTime(VOLUME, ctx.currentTime, 0.7);
    },
    pause: () => void ctx.suspend(),
    close() {
      clearInterval(timer);
      void ctx.close();
    },
  };
}

const wanted = () => {
  try { return localStorage.getItem(SAVED) !== "off"; } catch { return true; }
};

export default function Music() {
  const silent = usePathname().startsWith("/admin");
  const box = useRef<ReturnType<typeof musicBox> | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [playing, setPlaying] = useState(true);

  const play = () => {
    box.current ??= musicBox();
    box.current.play();
    setPlaying(true);
  };

  // Start immediately when allowed; otherwise unlock on the first tap/keypress.
  useEffect(() => {
    if (silent) return;
    if (!wanted()) {
      queueMicrotask(() => setPlaying(false));
      return;
    }
    box.current ??= musicBox();
    box.current.play();
    const first = (e: Event) => {
      removeEventListener("pointerup", first);
      removeEventListener("keydown", first);
      if (wanted() && !button.current?.contains(e.target as Node)) play();
    };
    addEventListener("pointerup", first);
    addEventListener("keydown", first);
    return () => {
      removeEventListener("pointerup", first);
      removeEventListener("keydown", first);
      box.current?.close();
      box.current = null;
    };
  }, [silent]);

  useEffect(() => {
    if (!playing) return;
    const change = () => (document.hidden ? box.current?.pause() : box.current?.play());
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, [playing]);

  if (silent) return null;
  const toggle = () => {
    try { localStorage.setItem(SAVED, playing ? "off" : "on"); } catch {}
    if (playing) {
      box.current?.pause();
      setPlaying(false);
    } else play();
  };

  return (
    <button
      ref={button}
      type="button"
      onClick={toggle}
      className="fixed right-3 bottom-[max(.75rem,env(safe-area-inset-bottom))] z-20 inline-flex min-h-12 items-center gap-2 rounded-full border-2 border-white bg-deep px-4 font-bold text-white"
    >
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor" />
        {playing ? <path d="M16 15l5-6M16 9l5 6" /> : <path d="M15.500 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11" />}
      </svg>
      {playing ? "Mute" : "Play music"}
    </button>
  );
}
