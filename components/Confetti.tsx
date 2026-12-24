import type { CSSProperties } from "react";
import "./confetti.css";

const COLOURS = ["bg-emerald", "bg-mist", "bg-white", "bg-emerald"];

// Positions come from the index, so the server and browser always agree.
const PIECES = Array.from({ length: 60 }, (_, i) => {
  const a = (i * 37) % 60;
  const b = (i * 23) % 60;
  return {
    colour: COLOURS[i % COLOURS.length],
    style: {
      left: `${(a / 60) * 100}%`,
      width: 6 + (b % 6),
      height: i % 3 ? 14 : 8,
      borderRadius: i % 5 ? 2 : 999,
      animationDuration: `${2.6 + (b / 60) * 2}s`,
      animationDelay: `${0.5 + (((i * 11) % 60) / 60) * 1.4}s`,
      "--drift": `${b * 3 - 90}px`,
      "--spin": `${360 + a * 12}deg`,
    } as CSSProperties,
  };
});

export default function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {PIECES.map((p, i) => <i key={i} className={p.colour} style={p.style} />)}
    </div>
  );
}
