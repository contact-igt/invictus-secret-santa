// `npm run local`: private Redis plus the dev server. Creates .env.local on the first run.
import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { startShim } from "./upstash-shim.mjs";

if (!existsSync(".env.local"))
  writeFileSync(".env.local", [
    "KV_REST_API_URL=http://127.0.0.1:8079",
    "KV_REST_API_TOKEN=local-only",
    "",
  ].join("\n"), { mode: 0o600 });

const shim = await startShim({ redisPort: 6391, restPort: 8079, token: "local-only", dir: ".local-redis" });
const next = spawn("npx", ["next", "dev", "-p", process.env.PORT ?? "3000"], { stdio: "inherit" });
const stop = () => { next.kill(); shim.stop(); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
next.on("exit", (code) => { shim.stop(); process.exit(code ?? 0); });
