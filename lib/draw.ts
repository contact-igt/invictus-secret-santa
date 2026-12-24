import { randomInt } from "node:crypto";

/**
 * Shuffles everyone into one closed chain: each person gives to the next, and
 * the last gives to the first. Returns giver -> receiver.
 */
export function drawChain(ids: string[]): Record<string, string> {
  if (ids.length < 3) throw new Error("At least three people are needed");
  if (new Set(ids).size !== ids.length) throw new Error("Duplicate id");
  const order = [...ids];
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return Object.fromEntries(order.map((id, i) => [id, order[(i + 1) % order.length]]));
}
