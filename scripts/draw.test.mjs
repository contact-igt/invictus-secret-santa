import assert from "node:assert/strict";
import { test } from "node:test";
import { drawChain } from "../lib/draw.ts";

const ids = (n) => Array.from({ length: n }, (_, i) => `dummy-${i + 1}`);

function assertOneChain(pairs, people) {
  assert.deepEqual(Object.keys(pairs).sort(), [...people].sort(), "everyone gives once");
  assert.deepEqual(Object.values(pairs).sort(), [...people].sort(), "everyone receives once");
  for (const [giver, receiver] of Object.entries(pairs)) assert.notEqual(giver, receiver, "no self-match");
  const seen = new Set();
  for (let id = people[0]; !seen.has(id); id = pairs[id]) seen.add(id);
  assert.equal(seen.size, people.length, "one full chain");
}

test("1,000 draws of 13 people are always one full chain", () => {
  const people = ids(13);
  const distinct = new Set();
  for (let i = 0; i < 1000; i++) {
    const pairs = drawChain(people);
    assertOneChain(pairs, people);
    distinct.add(JSON.stringify(people.map((p) => pairs[p])));
  }
  assert.ok(distinct.size > 990, "draws vary");
});

test("small groups work too", () => {
  for (let n = 3; n <= 6; n++) for (let i = 0; i < 200; i++) assertOneChain(drawChain(ids(n)), ids(n));
});

test("every possible match turns up about equally often", () => {
  const people = ids(5);
  const counts = {};
  for (let i = 0; i < 8000; i++) {
    const to = drawChain(people)[people[0]];
    counts[to] = (counts[to] ?? 0) + 1;
  }
  for (const p of people.slice(1)) assert.ok(counts[p] > 1700 && counts[p] < 2300, "fair spread");
});

test("too few people or duplicates are refused", () => {
  assert.throws(() => drawChain(ids(2)));
  assert.throws(() => drawChain(["a", "b", "a"]));
});
