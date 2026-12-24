"use client";

import { useEffect, useRef } from "react";

type Flake = { x: number; y: number; vx: number; vy: number; r: number; fall: number; phase: number; alpha: number };
const REACH = 130;

/** Falling snow with drift and drag. A tap or a moving finger pushes nearby flakes away. */
export default function Snow() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let w = 0, h = 0, frame = 0, last = 0, onScreen = true;
    let flakes: Flake[] = [];
    const make = (y: number): Flake => {
      const r = 1.2 + Math.random() * 2.6;
      return {
        x: Math.random() * w, y, r, vx: 0, vy: 0,
        fall: 16 + r * 14, phase: Math.random() * 7, alpha: 0.35 + Math.random() * 0.55,
      };
    };

    const resize = () => {
      const box = canvas.getBoundingClientRect();
      const ratio = Math.min(devicePixelRatio || 1, 2);
      // Spread existing flakes over the new size, for example when a phone is turned.
      for (const f of flakes) {
        f.x *= box.width / (w || 1);
        f.y *= box.height / (h || 1);
      }
      w = box.width;
      h = box.height;
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = "#ffffff";
      const count = Math.min(130, Math.round((w * h) / 5500));
      flakes = Array.from({ length: count }, (_, i) => flakes[i] ?? make(Math.random() * h));
    };

    const push = (e: PointerEvent, power: number) => {
      const box = canvas.getBoundingClientRect();
      const px = e.clientX - box.left, py = e.clientY - box.top;
      for (const f of flakes) {
        const dx = f.x - px, dy = f.y - py;
        const d = Math.hypot(dx, dy) || 1;
        if (d > REACH) continue;
        // Closer and lighter flakes are thrown further.
        const kick = (power * (1 - d / REACH)) / f.r;
        f.vx += (dx / d) * kick;
        f.vy += (dy / d) * kick;
      }
    };
    const tap = (e: PointerEvent) => push(e, 900);
    const move = (e: PointerEvent) => push(e, 60);

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const wind = Math.sin(now / 4200) * 14;
      const drag = Math.exp(-1.7 * dt);
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        const sway = wind + Math.sin(now / 1100 + f.phase) * 9;
        // Speed eases back to the natural drift and fall, as air drag would do.
        f.vx = sway + (f.vx - sway) * drag;
        f.vy = f.fall + (f.vy - f.fall) * drag;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        if (f.y > h + 5) Object.assign(f, make(-5));
        if (f.x < -5) f.x = w + 5;
        else if (f.x > w + 5) f.x = -5;
        ctx.globalAlpha = f.alpha;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, 6.3);
        ctx.fill();
      }
    };
    const play = () => {
      cancelAnimationFrame(frame);
      if (!onScreen || document.hidden) return;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    };

    resize();
    const sizes = new ResizeObserver(resize);
    sizes.observe(canvas);
    const seen = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; play(); });
    seen.observe(canvas);
    addEventListener("pointerdown", tap);
    addEventListener("pointermove", move);
    document.addEventListener("visibilitychange", play);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      seen.disconnect();
      removeEventListener("pointerdown", tap);
      removeEventListener("pointermove", move);
      document.removeEventListener("visibilitychange", play);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}
