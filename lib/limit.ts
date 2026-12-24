import "server-only";
import { redis } from "./redis";

const LOCK_SECONDS = 600;

// Counts the try before it is checked, so parallel guesses cannot slip past the limit.
const SCRIPT = `
local ttl = redis.call('TTL', KEYS[2])
if ttl > 0 then return {0, ttl} end
local n = redis.call('INCR', KEYS[1])
redis.call('EXPIRE', KEYS[1], 86400)
if n >= tonumber(ARGV[1]) then
  redis.call('SET', KEYS[2], '1', 'EX', ${LOCK_SECONDS})
  redis.call('DEL', KEYS[1])
  return {1, 0}
end
return {1, tonumber(ARGV[1]) - n}`;

/** `left` is how many tries remain if this one is wrong. */
export async function takeTry(key: string, max: number) {
  const [allowed, n] = await redis<[number, number]>("EVAL", SCRIPT, 2, `${key}:tries`, `${key}:lock`, max);
  return allowed ? { allowed: true as const, left: n } : { allowed: false as const, seconds: n };
}
export const clearTries = (key: string) => redis("DEL", `${key}:tries`, `${key}:lock`);
