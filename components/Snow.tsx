// Fixed positions, so the server and browser draw the same flakes.
const FLAKES = Array.from({ length: 26 }, (_, i) => ({
  left: `${(i * 37 + 5) % 100}%`,
  size: 3 + ((i * 5) % 5),
  opacity: 0.25 + ((i * 3) % 5) / 10,
  duration: 11 + ((i * 7) % 11),
  drift: `${((i * 13) % 60) - 30}px`,
}));

export default function Snow() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className="flake"
          style={{
            left: f.left, width: f.size, height: f.size, opacity: f.opacity,
            animationDuration: `${f.duration}s`, animationDelay: `-${(i * 5) % 22}s`,
            ["--drift" as string]: f.drift,
          }}
        />
      ))}
    </div>
  );
}
