import "server-only";

type Arg = string | number;

function config() {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Redis is not configured");
  return { url: url.replace(/\/$/, ""), token };
}

async function post(path: string, body: unknown) {
  const { url, token } = config();
  const res = await fetch(url + path, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  // Redis error text can echo the command, so it is never passed along.
  if (!res.ok) throw new Error(`Redis request failed (${res.status})`);
  return res.json();
}

/** Runs one command over the Upstash REST API. */
export async function redis<T = unknown>(...cmd: Arg[]): Promise<T> {
  const data = await post("", cmd);
  if (data.error) throw new Error("Redis command failed");
  return data.result as T;
}

/** Runs several commands as one all-or-nothing transaction. */
export async function transaction(cmds: Arg[][]): Promise<unknown[]> {
  const data = await post("/multi-exec", cmds);
  if (!Array.isArray(data) || data.some((d) => d.error)) throw new Error("Redis transaction failed");
  return data.map((d) => d.result);
}

export async function hgetall(key: string): Promise<Record<string, string>> {
  const flat = await redis<string[]>("HGETALL", key);
  const out: Record<string, string> = {};
  for (let i = 0; i < flat.length; i += 2) out[flat[i]] = flat[i + 1];
  return out;
}

export async function deleteMatching(pattern: string) {
  let cursor = "0";
  do {
    const [next, keys] = await redis<[string, string[]]>("SCAN", cursor, "MATCH", pattern, "COUNT", 500);
    if (keys.length) await redis("DEL", ...keys);
    cursor = String(next);
  } while (cursor !== "0");
}
