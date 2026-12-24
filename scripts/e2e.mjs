// End-to-end checks against a production build, using dummy names and a throwaway database.
// Failures say what went wrong but never print pairs, links or PINs.
import { execFileSync, spawn } from "node:child_process";
import { createDecipheriv, createHash, createHmac, hkdfSync, scryptSync } from "node:crypto";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual as same } from "node:util";
import { COMFORT, NO_AI, PICK_UNTIL, TASKS } from "../lib/tasks.ts";
import { makeLock, makePassword, masterKey } from "./make-lock.mjs";
import { startShim } from "./upstash-shim.mjs";

const PORT = 3111;
const BASE = `http://localhost:${PORT}`;
const PASSWORD = makePassword();
const LOCK = makeLock(PASSWORD);
const NAMES = ["Quartzo", "Bramblix", "Fennivar", "Ostrelle", "Pumbrick", "Zephandra", "Mirkwell", "Jundrop", "Tavistor"];

let passed = 0;
const failures = [];
const check = (what, ok) => { if (ok) passed++; else { failures.push(what); console.log(`  FAIL ${what}`); } };
const section = (t) => console.log(t);

let cookie = "";
async function call(path, body, { asOrganiser = true, method } = {}) {
  const res = await fetch(BASE + path, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", ...(asOrganiser && cookie ? { cookie } : {}) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
}
const admin = (action, extra) => call("/api/admin", { action, ...extra });
const player = (token, action, extra) => call("/api/player", { token, action, ...extra }, { asOrganiser: false });
const stage = (action, extra) => call("/api/reveal", { action, ...extra });
async function pageText(path, asOrganiser) {
  const headers = asOrganiser ? { cookie } : {};
  const html = await (await fetch(BASE + path, { headers })).text();
  const rsc = await (await fetch(BASE + path, { headers: { ...headers, RSC: "1" } })).text();
  return html + rsc;
}
const tokenOf = (p) => p.path.split("#").pop();
const mentions = (text, names) => names.some((n) => text.includes(n));
const others = (...keep) => NAMES.filter((n) => !keep.includes(n));
const keysAre = (o, keys) => Object.keys(o).sort().join() === [...keys].sort().join();

const dir = mkdtempSync(join(tmpdir(), "santa-e2e-"));
const log = [];
const secretsSeen = new Set();
let shim, server;

// The server runs on a pretend clock, so these tests give the same result on any day.
const clockFile = join(dir, "clock.json");
async function setClock(at, frozen = false) {
  writeFileSync(`${clockFile}.new`, JSON.stringify({ at, since: Date.now(), frozen }));
  renameSync(`${clockFile}.new`, clockFile);
  await sleep(60);
}
const HOUR = 3600_000;

async function main() {
  section("Building a separate copy");
  execFileSync("rsync", ["-a", "--exclude=.next", "--exclude=node_modules", "--exclude=.local-redis", "--exclude=.env*", "--exclude=handover", "./", `${dir}/`]);
  // -c makes instant copy-on-write clones on macOS.
  execFileSync("cp", [process.platform === "darwin" ? "-Rc" : "-R", "node_modules", `${dir}/node_modules`]);
  shim = await startShim({ redisPort: 6392, restPort: 8078, token: "e2e" });
  const env = {
    ...process.env, NODE_ENV: "production", ORGANISER_LOCK: LOCK,
    KV_REST_API_URL: "http://127.0.0.1:8078", KV_REST_API_TOKEN: "e2e",
  };
  const bin = join(dir, "node_modules/next/dist/bin/next");
  try { execFileSync(process.execPath, [bin, "build"], { cwd: dir, env, stdio: "pipe" }); }
  catch (e) { console.log(String(e.stdout).slice(-3000), String(e.stderr).slice(-3000)); throw new Error("Build failed"); }
  await setClock(PICK_UNTIL - 5 * HOUR); // 1 PM on 24 December
  server = spawn(process.execPath, [bin, "start", "-p", String(PORT)], {
    cwd: dir,
    env: { ...env, FAKE_CLOCK_FILE: clockFile, NODE_OPTIONS: `--import=${pathToFileURL(join(dir, "scripts/clock.mjs"))}` },
  });
  for (const s of [server.stdout, server.stderr]) s.on("data", (d) => log.push(String(d)));
  for (let i = 0; ; i++) {
    if (await fetch(BASE).then((r) => r.ok, () => false)) break;
    if (i > 60) throw new Error("The site did not start");
    await sleep(500);
  }

  section("Organiser access");
  check("admin GET needs a session", (await call("/api/admin")).status === 401);
  for (const a of ["add", "shuffle", "reshuffle", "resetLink", "revealOpen", "deleteAll"])
    check(`admin ${a} needs a session`, (await admin(a, { confirm: "DELETE", open: true })).status === 401);
  check("reveal GET needs a session", (await call("/api/reveal")).status === 401);
  check("reveal POST needs a session", (await stage("first")).status === 401);
  check("wrong admin password refused", (await admin("signIn", { password: "nope" })).status === 401);
  const signIn = await admin("signIn", { password: PASSWORD });
  check("right admin password accepted", signIn.status === 200);
  const setCookie = signIn.headers.get("set-cookie") ?? "";
  check("organiser cookie is HttpOnly", /httponly/i.test(setCookie));
  cookie = setCookie.split(";")[0];
  const good = cookie;
  cookie = `${good}x`;
  check("tampered organiser cookie refused", (await call("/api/admin")).status === 401);
  cookie = good;

  section("People and draw");
  const start = (await call("/api/admin")).json.people;
  for (const name of NAMES) await admin("add", { name });
  for (const p of start) await admin("remove", { id: p.id });
  check("duplicate name refused", (await admin("add", { name: NAMES[0].toLowerCase() })).status === 400);
  let list = (await call("/api/admin")).json.people;
  check("list holds only the dummies", list.map((p) => p.name).join() === NAMES.join());
  await admin("rename", { id: list[0].id, name: "Renamed" });
  await admin("rename", { id: list[0].id, name: NAMES[0] });
  const locked = await admin("shuffle");
  check("shuffle works", locked.status === 200 && locked.json.locked === true);
  check("second shuffle refused", (await admin("shuffle")).status === 409);
  for (const [a, x] of [["add", { name: "Late" }], ["rename", { id: list[0].id, name: "X" }], ["remove", { id: list[0].id }]])
    check(`${a} refused once locked`, (await admin(a, x)).status === 409);
  let people = locked.json.people;
  people.forEach((p) => secretsSeen.add(tokenOf(p)));
  const adminClean = (v) => keysAre(v, ["locked", "people", "revealOpen", "tasksDone", "customs"]) && Number.isInteger(v.tasksDone) &&
    v.customs.every((c) => keysAre(c, ["id", "text"])) && v.people.every((p) => keysAre(p, ["id", "name", "path", "opened", "likes"]));
  check("admin response has status only, no pairs", adminClean(locked.json));
  check("links are long and unique", new Set(people.map(tokenOf)).size === NAMES.length && people.every((p) => /^\/s#[0-9a-f]{48}$/.test(p.path)));

  section("Links and PINs");
  check("made-up link refused", (await player("a".repeat(48), "setPin", { pin: "1234" })).status === 404);
  const S = new Map(); // id -> { token, session, pin, name }
  for (const [i, p] of people.entries()) {
    const token = tokenOf(p);
    const pin = String(2000 + i * 7);
    const html = await pageText(p.path, false);
    check("invite page itself names nobody", !mentions(html, NAMES));
    const hello = await player(token, "hello");
    check("greeting names only its owner", hello.json.name === p.name && keysAre(hello.json, ["name", "hasPin"]) && !mentions(hello.text, others(p.name)));
    const r = await player(token, "setPin", { pin });
    check("first PIN accepted", r.status === 200 && Boolean(r.json.session));
    check("nothing about the match before opening", r.json.view?.gift === null && !mentions(r.text, NAMES));
    S.set(p.id, { ...p, token, pin, session: r.json.session });
    check("no task can be picked before opening the box", (await player(token, "pickTasks", { session: r.json.session, quick: "q01", creative: "c01" })).status === 403);
  }
  const [a, b, c] = people.map((p) => S.get(p.id));
  check("PIN of 3 digits refused", (await player(a.token, "unlock", { pin: "123" })).status === 400);
  check("second setPin refused", (await player(a.token, "setPin", { pin: "9999" })).status === 409);
  check("no session refused", (await player(a.token, "view")).status === 401);
  check("A's session on B's link refused", (await player(b.token, "view", { session: a.session })).status === 401);
  check("A's session cannot open B's box", (await player(b.token, "open", { session: a.session })).status === 401);
  check("A's PIN on B's link refused", (await player(b.token, "unlock", { pin: a.pin })).status === 401);
  check("right PIN unlocks", (await player(b.token, "unlock", { pin: b.pin })).status === 200);
  const codes = [];
  for (let i = 0; i < 5; i++) {
    const r = await player(a.token, "unlock", { pin: "0000" });
    codes.push(r.status);
    check("wrong PIN returns no data", !r.json.view && !r.json.session);
  }
  check("four wrong tries, then a lock", codes.join() === "401,401,401,401,429");
  check("right PIN refused while locked", (await player(a.token, "unlock", { pin: a.pin })).status === 429);
  const ttls = await Promise.all((await shim.run("KEYS", "iss:r:*:pin:lock")).map((k) => shim.run("TTL", k)));
  check("lock lasts 10 minutes", ttls.length === 1 && ttls[0] > 580 && ttls[0] <= 600);
  const burst = await Promise.all(Array.from({ length: 20 }, (_, i) => player(c.token, "unlock", { pin: String(5000 + i) })));
  check("20 guesses at once: at most 5 are checked", burst.filter((r) => r.status === 401).length <= 4 && burst.every((r) => [401, 429].includes(r.status)));
  check("burst ends in a lock", (await player(c.token, "unlock", { pin: c.pin })).status === 429);

  section("Boxes, likes and addresses");
  const idOf = (name) => people.find((p) => p.name === name)?.id;
  const chain = {};
  for (const p of S.values()) {
    const r = await player(p.token, "open", { session: p.session });
    chain[p.id] = idOf(r.json.view?.gift?.name);
    check("open box shows one match only", r.status === 200 && !mentions(r.text, others(r.json.view.gift.name)));
    const html = await pageText(p.path, false);
    check("page itself never holds the match", !mentions(html, others(p.name)));
  }
  let steps = 0;
  for (let id = a.id; steps === 0 || (id !== a.id && steps <= NAMES.length); id = chain[id]) steps++;
  check("players' own views form one full chain", steps === NAMES.length && new Set(Object.values(chain)).size === NAMES.length);
  const santaOf = Object.fromEntries(Object.entries(chain).map(([g, r]) => [r, g]));

  for (const p of S.values()) await player(p.token, "likes", { session: p.session, likes: [`likes-${p.name}-1`, "", `likes-${p.name}-3`, "fourth"] });
  for (const p of S.values()) {
    const r = await player(p.token, "view", { session: p.session });
    const mine = S.get(chain[p.id]).name;
    check("Santa sees their person's likes", r.json.view.gift.likes.join() === `likes-${mine}-1,likes-${mine}-3`);
    check("likes of nobody else are sent", !mentions(r.text, others(p.name, mine)));
  }
  const savedAddr = await player(a.token, "address", { session: a.session, address: "x" });
  const clearedAddr = await player(a.token, "address", { session: a.session, address: "" });
  check("address is optional and can be saved or cleared", savedAddr.status === 200 && savedAddr.json.view.address === "x" && clearedAddr.status === 200 && clearedAddr.json.view.address === "");
  const afterOpen = await call("/api/admin");
  check("admin sees who opened and added likes", afterOpen.json.people.every((p) => p.opened && p.likes));
  check("admin response still has no pairs or likes", adminClean(afterOpen.json) && !afterOpen.text.includes("likes-"));
  check("signed-out /admin holds no names", !mentions(await pageText("/admin", false), NAMES));

  section("Santa tasks: the list");
  const quickIds = TASKS.filter((t) => t.kind === "quick").map((t) => t.id);
  const creativeIds = TASKS.filter((t) => t.kind === "creative").map((t) => t.id);
  const count = (size) => TASKS.filter((t) => t.size === size).length;
  check("7 quick, 7 short and 7 long creative tasks", quickIds.length === 7 && creativeIds.length === 14 && count("short") === 7 && count("long") === 7 && new Set(TASKS.map((t) => t.id)).size === 21);
  const banned = /\b(selfies?|faces?|videos?|voices?|home|famil(y|ies)|relationships?|age|looks?|religions?|phones?)\b/i;
  check("no task asks for anything private", !TASKS.some((t) => banned.test(t.text)));
  check("comfort and no-AI lines are there", /comfortable/.test(COMFORT) && /skip/.test(COMFORT) && /AI/.test(NO_AI));
  check("picking closes at 6 PM IST on 24 December", new Date(PICK_UNTIL).toISOString() === "2026-12-24T12:30:00.000Z");

  // Fresh sessions, since they last two hours. PIN locks from the earlier tests are cleared first.
  const signInAll = async () => {
    for (const k of await shim.run("KEYS", "iss:r:*:pin:*")) await shim.run("DEL", k);
    for (const p of S.values()) p.session = (await player(p.token, "unlock", { pin: p.pin })).json.session;
  };
  const act = (p, action, extra) => player(p.token, action, { session: p.session, ...extra });
  const taskOf = async (p) => (await act(p, "view")).json.view?.task;
  const sentBy = async (p) => (await act(p, "view")).json.view?.gift.task;
  // Everything every player and the organiser can see, as raw text.
  const snapshot = async () => {
    const out = { admin: (await call("/api/admin")).text };
    for (const p of S.values()) out[p.id] = (await act(p, "view")).text;
    return out;
  };
  const changed = (x, y) => Object.keys(x).filter((k) => x[k] !== y[k]).join();
  const without = (text, change) => { const v = JSON.parse(text); change(v); return JSON.stringify(v); };

  section("Santa tasks: picking before 6 PM");
  await setClock(PICK_UNTIL - HOUR);
  await signInAll();
  const [s0, s1, s2, s3, ...rest] = [...S.values()];
  const before = await snapshot();
  const picks = {};
  const pick = async (santa, quick, creative) => {
    const res = await act(santa, "pickTasks", { quick, creative });
    if (res.status === 200) picks[santa.id] = `${quick} ${creative}`;
    return res;
  };
  const pairOf = (t) => `${t?.quick} ${t?.creative}`;
  const first = await pick(s0, "q03", "c05");
  check("one Quick and one Creative can be sent", first.status === 200 && same(first.json.view.gift.task, { quick: "q03", creative: "c05", locked: false, auto: false, asked: { quick: false, creative: false }, texts: { quick: null, creative: null }, own: { quick: null, creative: null } }));
  await pick(s1, "q02", "c12");
  await pick(s2, "q01", "c01");
  check("picks can be changed", pairOf((await pick(s2, "q01", "c07")).json.view?.gift.task) === "q01 c07");
  let every = true;
  for (const t of TASKS) {
    const q = t.kind === "quick" ? t.id : "q01", c = t.kind === "creative" ? t.id : "c01";
    every &&= pairOf((await pick(rest[0], q, c)).json.view?.gift.task) === `${q} ${c}`;
  }
  check("all 21 tasks can be picked", every);
  let refused = true;
  for (const [q, c] of [["q01"], [undefined, "c01"], ["q01", "q02"], ["c01", "c02"], ["c01", "q01"], ["q08", "c01"], ["q01", "c15"], ["", ""], ["Do a dance", "c01"], ["q01", "Do a dance"], [["q01"], "c01"], ["q01", { id: "c01" }], [null, null], [1, 2]])
    refused &&= (await act(s0, "pickTasks", { quick: q, creative: c })).status === 400;
  check("one missing, wrong kind, unknown or free text refused", refused && pairOf(await sentBy(s0)) === "q03 c05");
  check("extra text beside a task is ignored", !(await act(s0, "pickTasks", { quick: "q03", creative: "c05", text: "custom-words" })).text.includes("custom-words"));
  check("picking needs the PIN session", (await player(s0.token, "pickTasks", { quick: "q01", creative: "c01" })).status === 401 && (await player(s0.token, "pickTasks", { quick: "q01", creative: "c01", session: s1.session })).status === 401);
  const after = await snapshot();
  check("only the Santas who picked see any change", changed(before, after).split(",").sort().join() === Object.keys(picks).sort().join());
  let quiet = true;
  for (const id of Object.keys(picks)) {
    const strip = (v) => { v.view.gift.task = 0; };
    quiet &&= without(before[id], strip) === without(after[id], strip) && JSON.parse(after[id]).view.task === null;
  }
  check("nobody can tell they were sent a task before 6 PM", quiet);
  let early = true;
  for (const [action, extra] of [["askTask", { kind: "quick" }], ["askTask", { kind: "creative" }], ["replaceTask", { task: "q01" }], ["skipTask", {}], ["doneTask", { done: true }]])
    early &&= (await act(s0, action, extra)).status === 403;
  check("ask, replace, skip and done refused before 6 PM", early);
  check("admin counts nothing before 6 PM", (await call("/api/admin")).json.tasksDone === 0);

  section("Santa tasks: 6 PM");
  await setClock(PICK_UNTIL - 1000, true); // 17:59:59
  let last = true;
  for (const p of S.values()) last &&= (await taskOf(p)) === null;
  check("still hidden at 17:59:59", last);
  check("still changeable at 17:59:59", pairOf((await pick(s2, "q04", "c04")).json.view?.gift.task) === "q04 c04" && (await sentBy(s3)).quick === null);
  await setClock(PICK_UNTIL, true); // 18:00:00
  let closed = true;
  for (const p of S.values()) closed &&= (await act(p, "pickTasks", { quick: "q02", creative: "c02" })).status === 403;
  check("picks refused from 18:00:00", closed);
  let match = true, auto = true, shape = true, hint = true;
  for (const p of S.values()) {
    const person = S.get(chain[p.id]);
    const sent = await sentBy(p);
    const got = await act(person, "view");
    const mine = got.json.view.task;
    match &&= `${mine.quick.id} ${mine.creative.id}` === pairOf(sent) && mine.quick.state === "sent" && mine.creative.state === "sent" && sent.locked === true;
    if (picks[p.id]) match &&= pairOf(sent) === picks[p.id] && sent.auto === false;
    else auto &&= sent.auto === true && quickIds.includes(sent.quick) && creativeIds.includes(sent.creative);
    shape &&= keysAre(mine, ["quick", "creative", "skipped", "done"]) && !mine.skipped && !mine.done && keysAre(sent, ["quick", "creative", "locked", "auto", "asked", "texts", "own"]) &&
      keysAre(mine.quick, ["id", "text", "state"]) && keysAre(mine.creative, ["id", "text", "state"]) && same(sent.asked, { quick: false, creative: false });
    shape &&= keysAre(got.json, ["view"]) && keysAre(got.json.view, ["opened", "likes", "address", "canAddAddress", "task", "gift"]) &&
      keysAre(got.json.view.gift, ["name", "likes", "address", "task"]);
    hint &&= !mentions(got.text, others(person.name, S.get(chain[person.id]).name)) && !got.text.includes(p.id);
  }
  check("each person gets exactly what their Santa picked", match);
  check("no pick means a random Quick and a random Creative task", auto);
  check("responses hold only the expected keys", shape);
  check("no response names or hints at the Santa", hint);
  await setClock(PICK_UNTIL + 1000);
  const t0 = await snapshot();
  await sleep(1100);
  check("automatic picks stay the same", changed(t0, await snapshot()) === "");

  section("Santa tasks: ask, replace, skip and done");
  // One person whose Santa picked, one whose Santa did not.
  const autoSanta = [...S.values()].find((p) => !picks[p.id]);
  const seen = { ask: true, again: true, replace: true, noAsk: true, stranger: true, bad: true, both: true, race: true, skip: true, isolated: true, hint: true };
  for (const santa of [s0, autoSanta]) {
    const me = S.get(chain[santa.id]);
    const orig = await snapshot();
    const mine = JSON.parse(orig[me.id]).view.task;
    const sent = JSON.parse(orig[santa.id]).view.gift.task;
    const noTask = (v) => { v.view.task = 0; };
    const noGift = (v) => { v.view.gift.task = 0; };
    let prev = orig;
    // Runs one step, then checks both views and that nobody else sees one character change.
    const step = async (what, who, action, extra, mayChange) => {
      const res = await act(who, action, extra);
      const now = await snapshot();
      seen[what] &&= res.status === 200 && res.text === now[who.id] &&
        same(JSON.parse(now[me.id]).view.task, mine) && same(JSON.parse(now[santa.id]).view.gift.task, sent);
      seen.isolated &&= changed(prev, now).split(",").filter(Boolean).every((id) => mayChange.includes(id)) &&
        without(orig[me.id], noTask) === without(now[me.id], noTask) && without(orig[santa.id], noGift) === without(now[santa.id], noGift);
      seen.hint &&= !mentions(now[me.id], others(me.name, S.get(chain[me.id]).name)) && !now[me.id].includes(santa.id);
      prev = now;
    };
    const two = [me.id, santa.id];
    const ask = async (kind) => { mine[kind].state = "asked"; sent.asked[kind] = true; await step("ask", me, "askTask", { kind }, two); };
    const replace = async (id, what = "replace") => {
      const { kind } = TASKS.find((t) => t.id === id);
      mine[kind] = { id, text: null, state: "new" };
      Object.assign(sent, { [kind]: id, auto: false });
      sent.asked[kind] = false;
      await step(what, santa, "replaceTask", { task: id }, two);
    };
    const other = (kind) => TASKS.find((t) => t.kind === kind && t.id !== mine[kind].id).id;
    const refuse = async (what, who, task, status) => { seen[what] &&= (await act(who, "replaceTask", { task })).status === status; };

    for (const kind of ["quick", "creative"]) {
      await refuse("noAsk", santa, other(kind), 403);
      await ask(kind);
      await step("again", me, "askTask", { kind }, []);
      for (const p of S.values()) if (p !== santa) await refuse("stranger", p, other(kind), 403);
      await refuse("noAsk", santa, other(kind === "quick" ? "creative" : "quick"), 403);
      for (const task of [mine[kind].id, "q99", "Do a dance", "", undefined, null, 1, [other(kind)]]) await refuse("bad", santa, task, 400);
      seen.bad &&= changed(prev, await snapshot()) === "";
      // Round after round, through every other task of this kind.
      for (const t of TASKS.filter((t) => t.kind === kind && t.id !== mine[kind].id)) {
        if (mine[kind].state !== "asked") await ask(kind);
        await replace(t.id);
      }
      await refuse("noAsk", santa, other(kind), 403);
    }

    // Both wanted at once, with a skip and a done in between.
    await ask("quick");
    await ask("creative");
    mine.skipped = true;
    await step("skip", me, "skipTask", {}, [me.id]);
    await replace(other("creative"), "both"); // the skip stays, and Quick is still asked for
    mine.skipped = false;
    await step("skip", me, "doneTask", { done: false }, [me.id]);
    mine.done = true;
    await step("skip", me, "doneTask", { done: true }, [me.id, "admin"]);
    mine.done = false;
    await step("skip", me, "doneTask", { done: false }, [me.id, "admin"]);
    await replace(other("quick"), "both");
    mine.skipped = true;
    await step("skip", me, "skipTask", {}, [me.id]);
    mine.skipped = false;
    await step("skip", me, "doneTask", { done: false }, [me.id]);

    // Two clicks at the same moment must not lose one another.
    for (let round = 0; round < 15; round++) {
      await Promise.all(["quick", "creative"].map((kind) => act(me, "askTask", { kind })));
      seen.race &&= same((await sentBy(santa)).asked, { quick: true, creative: true });
      const [q, k] = [other("quick"), other("creative")];
      await Promise.all([q, k].map((task) => act(santa, "replaceTask", { task })));
      Object.assign(mine, { quick: { id: q, text: null, state: "new" }, creative: { id: k, text: null, state: "new" } });
      seen.race &&= same(await taskOf(me), { quick: mine.quick, creative: mine.creative, skipped: false, done: false });
    }
  }
  check("an ask shows to the person and their Santa", seen.ask);
  check("asking again while waiting changes nothing", seen.again);
  check("the Santa can replace only that task, again and again, picked or automatic", seen.replace);
  check("replacing without an ask refused", seen.noAsk);
  check("nobody but their own Santa can replace", seen.stranger);
  check("same, unknown or free text replacement refused", seen.bad);
  check("both kinds can be asked for and replaced together", seen.both);
  check("two clicks at the same moment are both kept", seen.race);
  check("skip and done change nothing for the Santa, also while a request waits", seen.skip);
  check("asks and replacements reach nobody else, admin included", seen.isolated);
  check("a replaced task never names or hints at the Santa", seen.hint);
  let kinds = true;
  for (const kind of ["both", "", "Quick", undefined, null, 1, ["quick"], "Do a dance"]) kinds &&= (await act(s0, "askTask", { kind })).status === 400;
  check("asking for any other kind refused", kinds);
  check("people cannot swap a task themselves", (await act(s0, "swapTask", { task: "q01" })).status === 400);
  let guarded = true;
  for (const [action, extra] of [["askTask", { kind: "quick" }], ["replaceTask", { task: "q01" }], ["skipTask", {}], ["doneTask", { done: true }]])
    for (const session of [undefined, s1.session]) guarded &&= (await player(s0.token, action, { ...extra, session })).status === 401;
  check("task actions need the PIN session", guarded);

  // Left for the later checks: one replaced task and one request still waiting.
  const doer = a, doerSanta = S.get(santaOf[a.id]);
  for (const task of ["c03", "c02"]) {
    await act(doer, "askTask", { kind: "creative" });
    await act(doerSanta, "replaceTask", { task });
  }
  await act(doer, "askTask", { kind: "quick" });
  const doerQuick = (await taskOf(doer)).quick;
  const undone = await snapshot();
  const doneView = (await act(doer, "doneTask", { done: true })).json.view.task;
  const nowDone = await snapshot();
  check("done is saved", doerQuick.state === "asked" && same(doneView, { quick: doerQuick, creative: { id: "c02", text: null, state: "new" }, skipped: false, done: true }));
  check("done shows only to the person and in the total", changed(undone, nowDone).split(",").sort().join() === ["admin", doer.id].sort().join());
  const strictAdmin = JSON.parse(nowDone.admin);
  check("admin sees a total only", adminClean(strictAdmin) && strictAdmin.tasksDone === 1 && without(undone.admin, (v) => { v.tasksDone = 0; }) === without(nowDone.admin, (v) => { v.tasksDone = 0; }));
  check("done can be undone", (await act(doer, "doneTask", { done: false })).json.view.task.done === false && (await call("/api/admin")).json.tasksDone === 0);
  await act(doer, "doneTask", { done: true });
  await act(b, "doneTask", { done: true });
  await act(c, "skipTask");
  check("total counts everyone who is done", (await call("/api/admin")).json.tasksDone === 2);
  check("admin and reveal pages say nothing about skips or senders", !/skipped|"pick"|"auto"|"asked"/.test((await pageText("/admin", true)) + (await pageText("/reveal", true))));

  section("Santa tasks: own words in place of Quick or Creative");
  {
    const own = (p, kind, text) => act(p, "ownTask", { kind, text });
    const choose = (p, quick, creative) => act(p, "pickTasks", { quick, creative });
    const customs = async () => (await call("/api/admin")).json.customs;
    const idOf = async (text) => (await customs()).find((c) => c.text === text)?.id;
    const decide = async (text, approve) => (await admin("decideTask", { id: await idOf(text), approve })).status;
    const ids = (x, y) => changed(x, y).split(",").filter(Boolean).sort().join();
    const both = (...list) => list.sort().join();
    // Any two whose person is not "a", because later checks rely on the tasks "a" has by now.
    const [w, w2] = [...S.values()].filter((p) => chain[p.id] !== a.id);
    const person = S.get(chain[w.id]), person2 = S.get(chain[w2.id]);
    const T1 = "Write a haiku about your keyboard \u{1F384}", T2 = "Name your chair and explain why, in one line", T3 = "Describe lunch as a film trailer", T4 = "Rename the coffee machine";
    const at6 = async () => { await setClock(PICK_UNTIL + 2000); await signInAll(); };
    const before6 = async () => { await setClock(PICK_UNTIL - HOUR); await signInAll(); };

    // Start both from a clean slate, as on the evening itself.
    const clean = async () => {
      for (const p of [person, person2]) {
        const key = (await shim.run("KEYS", `iss:r:*:p:${p.id}`))[0];
        for (const f of ["pair", "ask-quick", "ask-creative", "swap-quick", "swap-creative", "own-quick", "own-creative", "next-quick", "next-creative"]) await shim.run("HDEL", key, f);
      }
      await shim.run("DEL", approvalKey.replace("custom-key", "custom"));
    };
    const approvalKey = (await shim.run("KEYS", "iss:r:*:custom-key"))[0];
    await clean();
    await before6();

    // The draw on the live site was made before this feature, so it has no approval key yet.
    await shim.run("DEL", approvalKey);
    check("without an approval key it is refused, not half saved", (await choose(w, { own: T1 }, "c01")).status === 409 && (await sentBy(w)).quick === null);
    check("an older draw gets its key when the organiser opens the page", (await customs()).length === 0 && (await shim.run("EXISTS", approvalKey)) === 1);

    const s = await snapshot();
    const sent = await choose(w, { own: `  ${T1}\n ` }, "c03");
    const after1 = await snapshot();
    check("own words can stand in for the Quick task", sent.status === 200 && same(sent.json.view.gift.task.own, { quick: { text: T1, status: "waiting" }, creative: null }) && sent.json.view.gift.task.creative === "c03");
    check("only the Santa and the organiser see it waiting", ids(s, after1) === both("admin", w.id));
    const got = JSON.parse(after1.admin);
    check("the organiser gets the words and nothing else", adminClean(got) && same(got.customs.map((c) => c.text), [T1]) &&
      without(s.admin, (v) => { v.customs = 0; }) === without(after1.admin, (v) => { v.customs = 0; }) &&
      ![...S.values()].some((p) => JSON.stringify(got.customs).includes(p.id) || JSON.stringify(got.customs).includes(p.name)));
    const raw = JSON.stringify(await shim.run("HGETALL", approvalKey.replace("custom-key", "custom")));
    check("waiting tasks are unreadable in the database", raw.length > 100 && !raw.includes("haiku") && !raw.includes(Buffer.from("haiku").toString("base64").slice(0, 6)));

    let bad = true;
    for (const t of ["", "short", "x".repeat(161), " ".repeat(40), 5, ["Write a long poem"], { a: 1 }, null]) {
      bad &&= (await choose(w2, { own: t }, "c01")).status === 400 && (await choose(w2, "q01", { own: t })).status === 400;
    }
    check("too short, too long or not text refused", bad && (await sentBy(w2)).quick === null);
    check("both kinds are still needed", (await choose(w2, { own: T2 }, null)).status === 400 && (await choose(w2, undefined, { own: T2 })).status === 400);

    const firstId = await idOf(T1);
    await choose(w, { own: T1 }, "c04");
    check("changing the other task keeps the one waiting", (await idOf(T1)) === firstId && (await sentBy(w)).creative === "c04");
    await choose(w, { own: T2 }, "c04");
    check("new words replace the old ones", same((await customs()).map((c) => c.text), [T2]) && (await admin("decideTask", { id: firstId, approve: true })).status === 409);
    await choose(w, "q02", "c04");
    check("going back to the list takes it back", (await customs()).length === 0 && same((await sentBy(w)).own, { quick: null, creative: null }) && (await sentBy(w)).quick === "q02");

    await choose(w, { own: T1 }, { own: T2 });
    await choose(w2, "q05", { own: T3 });
    check("both can be own words, and several wait together", (await customs()).length === 3);
    const b5 = await snapshot();
    const okd = [await decide(T1, true), await decide(T2, false)];
    const b6 = await snapshot();
    check("the organiser can approve and decline", okd.join() === "200,200" && (await sentBy(w)).own.quick.status === "approved" && (await sentBy(w)).own.creative.status === "declined");
    check("nobody else sees a decision before 6 PM, the person included", ids(b5, b6) === both("admin", w.id));

    await at6();
    let mine = await taskOf(person);
    check("the person gets the approved words in place of Quick", same(mine.quick, { id: "own", text: T1, state: "sent" }));
    check("a declined one gives them the listed task, without a trace", mine.creative.id === "c04" && mine.creative.text === null && !JSON.stringify(mine).includes(T2));
    let two = await act(person2, "view");
    check("one still waiting gives a listed task, without a trace", TASKS.some((t) => t.id === two.json.view.task.creative.id) && ![T3, "waiting", "declined"].some((x) => without(two.text, (v) => { delete v.view.gift; }).includes(x)));
    const b7 = await snapshot();
    await decide(T3, true);
    check("approved after 6 PM, it reaches only that person", (await taskOf(person2)).creative.text === T3 && ids(b7, await snapshot()) === both("admin", w2.id, person2.id));
    check("own words do not name the Santa", !(await act(person2, "view")).text.includes(w2.id) && !mentions((await act(person2, "view")).text, others(person2.name, S.get(chain[person2.id]).name)));

    check("after 6 PM own words need a request", (await own(w, "quick", T4)).status === 403 && (await choose(w, { own: T4 }, "c01")).status === 403);
    check("a declined one can be tried again after 6 PM", (await own(w, "creative", T4)).status === 200 && (await decide(T4, true)) === 200 && (await taskOf(person)).creative.text === T4);
    await act(person, "askTask", { kind: "quick" });
    check("own words can be asked to change too", (await taskOf(person)).quick.state === "asked" && (await sentBy(w)).asked.quick);
    await own(w, "quick", T2);
    mine = await taskOf(person);
    check("while the new one waits they keep the one they had", mine.quick.text === T1 && mine.quick.state === "asked");
    await decide(T2, true);
    mine = await taskOf(person);
    check("own words answer a request once approved", mine.quick.text === T2 && mine.quick.state === "new" && !(await sentBy(w)).asked.quick);
    await act(person, "askTask", { kind: "quick" });
    await own(w, "quick", T3);
    const late = await idOf(T3);
    await act(w, "replaceTask", { task: "q06" });
    mine = await taskOf(person);
    check("picking from the list instead takes the waiting one back", same(mine.quick, { id: "q06", text: null, state: "new" }) && (await admin("decideTask", { id: late, approve: true })).status === 409);
    check("needs the PIN session and a real kind", (await player(w.token, "ownTask", { kind: "quick", text: T2 })).status === 401 && (await own(w, "both", T2)).status === 400);
    check("approving needs the organiser", (await call("/api/admin", { action: "decideTask", id: late, approve: true }, { asOrganiser: false })).status === 401);
    // One of each kind stays waiting for the database checks below.
    await act(person2, "askTask", { kind: "quick" });
    await own(w2, "quick", T4);
    await act(person, "askTask", { kind: "creative" });
    await own(w, "creative", T1);
  }

  section("What the database holds");
  const dump = async () => {
    let out = "";
    for (const k of await shim.run("KEYS", "*")) {
      const type = await shim.run("TYPE", k);
      const v = await (type === "hash" ? shim.run("HGETALL", k) : shim.run("GET", k));
      if (k !== "iss:game" && k !== "iss:people") out += `${k} ${JSON.stringify(v)}\n`;
    }
    return out;
  };
  const stored = await dump();
  check("no names in player records", !mentions(stored, NAMES));
  check("no plain links", ![...S.values()].some((p) => stored.includes(p.token)));
  check("no plain PINs", ![...S.values()].some((p) => stored.includes(`"${p.pin}"`)));
  // What a curious host holds: the code, every env value and the whole database.
  const roundKeys = await shim.run("KEYS", "iss:r:*");
  const records = [];
  for (const k of roundKeys.filter((k) => /:p:[^:]+$/.test(k))) {
    const flat = await shim.run("HGETALL", k);
    records.push(Object.fromEntries(flat.flatMap((v, i) => (i % 2 ? [] : [[v, flat[i + 1]]]))));
  }
  check("a record for everyone", records.length === NAMES.length && records.every((r) => r.box && r.likes && r.pin));
  const sealedKey = roundKeys.find((k) => k.endsWith(":sealed"));
  const sealed = await shim.run("GET", sealedKey);
  const known = [...new Set([LOCK, ...LOCK.split(":"), "", "e2e", ...roundKeys, ...people.map((p) => p.id),
    ...records.flatMap((r) => [r.tokenHash, r.pin, ...r.pin.split(":")])])];
  const keyFrom = (secret, purpose) => Buffer.from(hkdfSync("sha256", secret, "invictus-secret-santa", purpose, 32));
  const keys = known.flatMap((v) => [
    createHash("sha256").update(v).digest(),
    ...(/^[0-9a-f]{64}$/.test(v) ? [Buffer.from(v, "hex")] : []),
    ...["box", "pin", "session"].map((purpose) => keyFrom(v, purpose)),
  ]);
  const opens = (value, key, context) => {
    const raw = Buffer.from(value, "base64");
    try {
      const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12)).setAAD(Buffer.from(context));
      d.setAuthTag(raw.subarray(12, 28));
      d.update(raw.subarray(28));
      d.final();
      return true;
    } catch { return false; }
  };
  const TASK_FIELDS = ["pair", "ask-quick", "ask-creative", "swap-quick", "swap-creative", "answer", "own-quick", "own-creative", "next-quick", "next-creative"];
  const targets = [[sealed, sealedKey]];
  for (const k of roundKeys.filter((k) => /:p:[^:]+$/.test(k)))
    for (const field of ["box", "likes", ...TASK_FIELDS]) {
      const value = await shim.run("HGET", k, field);
      if (value) targets.push([value, `${k}:${field}`]);
    }
  const sameSize = (field) => new Set(records.map((r) => r[field]).filter(Boolean).map((v) => v.length)).size === 1;
  check("stored picks and replies are all one size", TASK_FIELDS.every(sameSize));
  check("stored picks and replies are unreadable", records.every((r) => TASK_FIELDS.map((f) => r[f]).filter(Boolean).every((v) =>
    /^[A-Za-z0-9+/]+=*$/.test(v) && !/quick|creative/.test(Buffer.from(v, "base64").toString("latin1")))));
  check("code, env values and database together open nothing", !targets.some(([v, c]) => keys.some((key) => opens(v, key, c))));
  const salt = LOCK.split(":")[0];
  check("control: the organiser password opens the draw", opens(sealed, masterKey(PASSWORD, salt), sealedKey));
  const aKey = roundKeys.find((k) => k.endsWith(`:p:${a.id}`));
  const aRecord = await shim.run("HGET", aKey, "box");
  check("control: a person's link opens their own box", opens(aRecord, keyFrom(a.token, "box"), `${aKey}:box`));
  check("another person's link does not", !opens(aRecord, keyFrom(b.token, "box"), `${aKey}:box`));
  const ownPassword = makePassword();
  check("a host's own password and lock do not open the draw", !opens(sealed, masterKey(ownPassword, makeLock(ownPassword).split(":")[0]), sealedKey));
  check("every box is the same size", new Set(records.map((r) => r.box.length)).size === 1);

  // A PIN has only 10,000 values, so its hash must be useless without the link.
  const [pinSalt, pinHash] = (await shim.run("HGET", aKey, "pin")).split(":");
  const digest = (secret) => scryptSync(createHmac("sha256", keyFrom(secret, "pin")).update(a.pin).digest(), pinSalt, 32).toString("hex");
  check("control: PIN hash matches with the link", digest(a.token) === pinHash);
  check("PIN cannot be confirmed from the database", !known.some((v) => digest(v) === pinHash));

  // The host points B's link at A's record: the box must still refuse to open.
  const tokensKey = roundKeys.find((k) => k.endsWith(":tokens"));
  const hashB = createHash("sha256").update(b.token).digest("hex");
  await shim.run("HSET", tokensKey, hashB, a.id);
  const swapped = await player(b.token, "hello");
  check("a link re-pointed in the database opens nothing", swapped.status === 500 && !mentions(swapped.text, NAMES));
  await shim.run("HSET", tokensKey, hashB, b.id);

  section("Reveal");
  check("closed until opened", (await call("/api/reveal")).json.status === "closed");
  check("cannot start while closed", (await stage("first", { first: a.id })).status === 403);
  await admin("revealOpen", { open: true });
  check("still needs the organiser once open", (await call("/api/reveal", null, { asOrganiser: false })).status === 401);
  check("players cannot control it", (await call("/api/reveal", { action: "first", first: a.id }, { asOrganiser: false })).status === 401);
  check("public /reveal holds no names", !mentions(await pageText("/reveal", false), NAMES));
  check("waits for a first person", (await call("/api/reveal")).json.status === "pick");
  await stage("first", { first: b.id });
  check("first pick can be changed", (await stage("repick")).json.status === "pick");
  let view = (await stage("first", { first: a.id })).json;
  let onStage = a.id;
  let orderOk = true, hidden = true, addressOk = true, htmlOk = true;
  for (let t = 0; t < NAMES.length; t++) {
    const me = S.get(onStage), santa = S.get(santaOf[onStage]);
    hidden &&= view.turn === t && view.person === me.name && view.santa === null && !JSON.stringify(view).includes(santa.name);
    htmlOk &&= !mentions(await pageText("/reveal", true), others(me.name));
    addressOk &&= (await player(me.token, "address", { session: me.session, address: `addr-${me.name}` })).status === 200;
    addressOk &&= (await player(santa.token, "view", { session: santa.session })).json.view.gift.address === `addr-${me.name}`;
    await Promise.all([stage("next", { turn: t }), stage("next", { turn: t })]);
    hidden &&= (await call("/api/reveal")).json.turn === t;
    const [r] = await Promise.all([stage("reveal", { turn: t }), stage("reveal", { turn: t })]);
    orderOk &&= r.json.santa === santa.name;
    await stage("next", { turn: t });
    await stage("next", { turn: t }); // a late second click
    view = (await stage("reveal", { turn: t })).json; // an old Reveal click must not reveal the next Santa
    onStage = santa.id;
  }
  check("Santa hidden until Reveal, no skipping", hidden);
  check("reveal page HTML holds no hidden names", htmlOk);
  check("every Santa matches the chain", orderOk);
  check("addresses open only to own Santa", addressOk);
  check("ends on the last turn", view.turn === NAMES.length - 1 && onStage === a.id);
  let leak = false;
  for (const p of S.values()) {
    const text = (await player(p.token, "view", { session: p.session })).text;
    leak ||= mentions(text, others(p.name, S.get(chain[p.id]).name));
  }
  check("no player can see another address", !leak && !(await call("/api/admin")).text.includes("addr-"));

  section("Reset one link");
  const taskBefore = JSON.stringify(await taskOf(a));
  const santaBefore = JSON.stringify(await sentBy(S.get(santaOf[a.id])));
  const reset = await admin("resetLink", { id: a.id });
  const fresh = tokenOf(reset.json.people.find((p) => p.id === a.id));
  secretsSeen.add(fresh);
  check("a new link is issued", fresh !== a.token);
  check("other links are unchanged", tokenOf(reset.json.people.find((p) => p.id === b.id)) === b.token);
  check("old link refused", (await player(a.token, "unlock", { pin: a.pin })).status === 404);
  check("old session refused on the new link", (await player(fresh, "view", { session: a.session })).status === 401);
  check("PIN cleared", (await player(fresh, "unlock", { pin: a.pin })).status === 409);
  const again = await player(fresh, "setPin", { pin: "8642" });
  const opened = await player(fresh, "open", { session: again.json.session });
  check("pair is kept", again.status === 200 && idOf(opened.json.view.gift.name) === chain[a.id]);
  check("task is kept, for the person and their Santa", JSON.stringify(opened.json.view.task) === taskBefore && taskBefore.includes("c02") && JSON.stringify(await sentBy(S.get(santaOf[a.id]))) === santaBefore);
  const later = TASKS.find((t) => t.kind === "quick" && t.id !== opened.json.view.task.quick.id).id;
  const answered = await act(S.get(santaOf[a.id]), "replaceTask", { task: later });
  check("a waiting request survives the reset", opened.json.view.task.quick.state === "asked" && answered.status === 200 &&
    same((await player(fresh, "view", { session: again.json.session })).json.view.task.quick, { id: later, text: null, state: "new" }));

  section("Reshuffle and delete");
  check("reshuffle needs the typed word", (await admin("reshuffle", { confirm: "yes" })).status === 400);
  check("links survive a refused reshuffle", (await player(b.token, "view", { session: b.session })).status === 200);
  const re = await admin("reshuffle", { confirm: "RESHUFFLE" });
  re.json.people.forEach((p) => secretsSeen.add(tokenOf(p)));
  check("reshuffle locks a new draw, statuses cleared", re.json.locked && re.json.people.every((p) => !p.opened && !p.likes) && re.json.revealOpen === false);
  check("reshuffle clears the tasks", re.json.tasksDone === 0 && !/"(pair|answer|(ask|swap|own|next)-(quick|creative))"|haiku/.test(await dump()) && re.json.customs.length === 0 && !(await shim.run("KEYS", "iss:r:*:custom")).length);
  let dead = true;
  for (const p of S.values()) {
    dead &&= (await player(p.token, "unlock", { pin: p.pin })).status === 404;
    dead &&= (await player(p.token, "view", { session: p.session })).status === 404;
    const now = tokenOf(re.json.people.find((x) => x.id === p.id));
    dead &&= (await player(now, "view", { session: p.session })).status === 401;
  }
  check("old links, PINs and sessions all fail", dead);
  const edit = await admin("reshuffle", { confirm: "RESHUFFLE", editFirst: true });
  check("can unlock to edit the list", edit.json.locked === false && edit.json.people.length === NAMES.length);
  check("editing works again", (await admin("remove", { id: b.id })).json.people.length === NAMES.length - 1);
  await admin("shuffle");
  check("delete needs the typed word", (await admin("deleteAll", { confirm: "delete" })).status === 400);
  await admin("deleteAll", { confirm: "DELETE" });
  check("delete leaves nothing behind", (await shim.run("KEYS", "*")).length === 0);

  section("Headers and logs");
  for (const path of ["/", "/admin", "/reveal", "/s", "/api/admin"])
    check(`${path} is noindex`, ((await call(path)).headers.get("x-robots-tag") ?? "").includes("noindex"));
  check("API responses are not cached", (await call("/api/admin")).headers.get("cache-control") === "no-store");
  const logged = log.join("");
  check("server log has no names or links", !mentions(logged, NAMES) && ![...secretsSeen].some((t) => logged.includes(t)));
}

try {
  await main();
} catch (e) {
  failures.push(`stopped early: ${e.message}`);
  console.log(e.stack);
  if (server) console.log(`Server log lines: ${log.length}`);
} finally {
  server?.kill();
  shim?.stop();
  await sleep(500);
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
