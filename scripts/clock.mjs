// Test only. Loaded with NODE_OPTIONS=--import so a server process believes it is another time.
// The file named in FAKE_CLOCK_FILE holds { at, since, frozen }: "at" is the pretend time, set at real time "since".
import { readFileSync } from "node:fs";

const file = process.env.FAKE_CLOCK_FILE;
if (file) {
  const RealDate = Date;
  const realNow = Date.now.bind(Date);
  let clock = null;
  let readAt = -Infinity;
  const now = () => {
    const real = realNow();
    if (performance.now() - readAt > 20) {
      try { clock = JSON.parse(readFileSync(file, "utf8")); } catch {} // caught mid-write: keep the last value
      readAt = performance.now();
    }
    if (!clock) return real;
    return clock.frozen ? clock.at : clock.at + (real - clock.since);
  };
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, self) => Reflect.construct(target, args.length ? args : [now()], self),
    apply: () => new RealDate(now()).toString(),
    get: (target, key) => (key === "now" ? now : Reflect.get(target, key)),
  });
}
