// End-to-end checks against a production build, using dummy names and a throwaway database.
// Failures say what went wrong but never print pairs, links or PINs.
import { execFileSync, spawn } from "node:child_process";
import { createDecipheriv, createHash, createHmac, hkdfSync, scryptSync } from "node:crypto";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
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
  const adminClean = (v) => keysAre(v, ["locked", "people", "revealOpen", "tasksDone"]) && Number.isInteger(v.tasksDone) &&
    v.people.every((p) => keysAre(p, ["id", "name", "path", "opened", "likes"]));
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
    check("no task can be picked before opening the box", (await player(token, "pickTask", { session: r.json.session, task: "q1" })).status === 403);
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
  check("address refused before the reveal", (await player(a.token, "address", { session: a.session, address: "x" })).status === 403);
  const afterOpen = await call("/api/admin");
  check("admin sees who opened and added likes", afterOpen.json.people.every((p) => p.opened && p.likes));
  check("admin response still has no pairs or likes", adminClean(afterOpen.json) && !afterOpen.text.includes("likes-"));
  check("signed-out /admin holds no names", !mentions(await pageText("/admin", false), NAMES));

  section("Santa tasks: the list");
  const quickIds = TASKS.filter((t) => t.kind === "quick").map((t) => t.id);
  const creativeIds = TASKS.filter((t) => t.kind === "creative").map((t) => t.id);
  check("7 quick and 7 creative tasks", TASKS.length === 14 && quickIds.length === 7 && creativeIds.length === 7 && new Set(TASKS.map((t) => t.id)).size === 14);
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
  const pick = async (santa, task) => {
    const res = await act(santa, "pickTask", { task });
    picks[santa.id] = task;
    return res;
  };
  const first = await pick(s0, "q3");
  check("can pick from the Quick tab", first.status === 200 && JSON.stringify(first.json.view.gift.task) === JSON.stringify({ id: "q3", locked: false, auto: false }));
  check("can pick from the Creative tab", (await pick(s1, "c5")).json.view?.gift.task.id === "c5");
  await pick(s2, "q1");
  check("a pick can be changed", (await pick(s2, "c7")).json.view?.gift.task.id === "c7");
  let every = true;
  for (const t of TASKS) every &&= (await pick(rest[0], t.id)).json.view?.gift.task.id === t.id;
  check("all 14 tasks can be picked", every);
  let refused = true;
  for (const task of ["q8", "c0", "", "Do a dance", "q1 and more", null, 1, ["q1"], { id: "q1" }, undefined])
    refused &&= (await act(s0, "pickTask", { task })).status === 400;
  check("unknown tasks and free text refused", refused && (await sentBy(s0)).id === "q3");
  check("extra text beside a task is ignored", !(await act(s0, "pickTask", { task: "q3", text: "custom-words" })).text.includes("custom-words"));
  check("picking needs the PIN session", (await player(s0.token, "pickTask", { task: "q1" })).status === 401 && (await player(s0.token, "pickTask", { task: "q1", session: s1.session })).status === 401);
  const after = await snapshot();
  check("only the Santas who picked see any change", changed(before, after).split(",").sort().join() === Object.keys(picks).sort().join());
  let quiet = true;
  for (const id of Object.keys(picks)) {
    const strip = (v) => { v.view.gift.task = 0; };
    quiet &&= without(before[id], strip) === without(after[id], strip) && JSON.parse(after[id]).view.task === null;
  }
  check("nobody can tell they were sent a task before 6 PM", quiet);
  let early = true;
  for (const [action, extra] of [["swapTask", { task: "q1" }], ["skipTask", {}], ["doneTask", { done: true }]])
    early &&= (await act(s0, action, extra)).status === 403;
  check("change, skip and done refused before 6 PM", early);
  check("admin counts nothing before 6 PM", (await call("/api/admin")).json.tasksDone === 0);

  section("Santa tasks: 6 PM");
  await setClock(PICK_UNTIL - 1000, true); // 17:59:59
  let last = true;
  for (const p of S.values()) last &&= (await taskOf(p)) === null;
  check("still hidden at 17:59:59", last);
  check("still changeable at 17:59:59", (await pick(s2, "c4")).json.view?.gift.task.id === "c4" && (await sentBy(s3)).id === null);
  await setClock(PICK_UNTIL, true); // 18:00:00
  let closed = true;
  for (const p of S.values()) closed &&= (await act(p, "pickTask", { task: "q2" })).status === 403;
  check("picks refused from 18:00:00", closed);
  let match = true, auto = true, shape = true, hint = true;
  for (const p of S.values()) {
    const person = S.get(chain[p.id]);
    const sent = await sentBy(p);
    const got = await act(person, "view");
    const mine = got.json.view.task;
    match &&= mine.id === sent.id && sent.locked === true;
    if (picks[p.id]) match &&= sent.id === picks[p.id] && sent.auto === false;
    else auto &&= sent.auto === true && quickIds.includes(sent.id);
    shape &&= keysAre(mine, ["id", "skipped", "done"]) && !mine.skipped && !mine.done && keysAre(sent, ["id", "locked", "auto"]);
    shape &&= keysAre(got.json, ["view"]) && keysAre(got.json.view, ["opened", "likes", "address", "canAddAddress", "task", "gift"]) &&
      keysAre(got.json.view.gift, ["name", "likes", "address", "task"]);
    hint &&= !mentions(got.text, others(person.name, S.get(chain[person.id]).name)) && !got.text.includes(p.id);
  }
  check("each person gets exactly what their Santa picked", match);
  check("no pick means a random Quick task", auto);
  check("responses hold only the expected keys", shape);
  check("no response names or hints at the Santa", hint);
  await setClock(PICK_UNTIL + 1000);
  const t0 = await snapshot();
  await sleep(1100);
  check("automatic picks stay the same", changed(t0, await snapshot()) === "");

  section("Santa tasks: change, skip and done");
  // One person whose Santa picked, one whose Santa did not.
  const autoSanta = [...S.values()].find((p) => !picks[p.id]);
  let isolated = true, own = true;
  for (const santa of [s0, autoSanta]) {
    const me = S.get(chain[santa.id]);
    const orig = await snapshot();
    const strip = (v) => { v.view.task = 0; };
    const step = async (action, extra, want) => {
      const res = await act(me, action, extra);
      const now = await snapshot();
      own &&= res.status === 200 && JSON.stringify(res.json.view.task) === JSON.stringify(want) && res.text === now[me.id];
      // Nobody else, the Santa and organiser included, sees even one character change.
      isolated &&= ["", me.id].includes(changed(orig, now)) && without(orig[me.id], strip) === without(now[me.id], strip);
    };
    const start = JSON.parse(orig[me.id]).view.task.id;
    for (const t of TASKS.filter((t) => t.id !== start)) await step("swapTask", { task: t.id }, { id: t.id, skipped: false, done: false });
    await step("skipTask", {}, { id: TASKS.filter((t) => t.id !== start).at(-1).id, skipped: true, done: false });
    await step("swapTask", { task: "c1" }, { id: "c1", skipped: false, done: false });
    await step("skipTask", {}, { id: "c1", skipped: true, done: false });
  }
  check("swap to any other task, skip, and come back after a skip", own);
  check("swaps and skips change nothing for the Santa, others or admin", isolated);
  check("unknown swap and free text refused", (await act(s0, "swapTask", { task: "Do a dance" })).status === 400 && (await act(s0, "swapTask", {})).status === 400);
  check("task actions need the PIN session", (await player(s0.token, "skipTask")).status === 401 && (await player(s0.token, "doneTask", { done: true, session: s1.session })).status === 401);

  const doer = a;
  await act(doer, "swapTask", { task: "c2" });
  const undone = await snapshot();
  const doneView = (await act(doer, "doneTask", { done: true })).json.view.task;
  const nowDone = await snapshot();
  check("done is saved", JSON.stringify(doneView) === JSON.stringify({ id: "c2", skipped: false, done: true }));
  check("done shows only to the person and in the total", changed(undone, nowDone).split(",").sort().join() === ["admin", doer.id].sort().join());
  const strictAdmin = JSON.parse(nowDone.admin);
  check("admin sees a total only", adminClean(strictAdmin) && strictAdmin.tasksDone === 1 && without(undone.admin, (v) => { v.tasksDone = 0; }) === without(nowDone.admin, (v) => { v.tasksDone = 0; }));
  check("done can be undone", (await act(doer, "doneTask", { done: false })).json.view.task.done === false && (await call("/api/admin")).json.tasksDone === 0);
  await act(doer, "doneTask", { done: true });
  await act(b, "doneTask", { done: true });
  await act(c, "skipTask");
  check("total counts everyone who is done", (await call("/api/admin")).json.tasksDone === 2);
  check("admin and reveal pages say nothing about skips or senders", !/skipped|"pick"|"auto"/.test((await pageText("/admin", true)) + (await pageText("/reveal", true))));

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
  const targets = [[sealed, sealedKey]];
  for (const k of roundKeys.filter((k) => /:p:[^:]+$/.test(k)))
    for (const field of ["box", "likes", "pick", "reply"]) {
      const value = await shim.run("HGET", k, field);
      if (value) targets.push([value, `${k}:${field}`]);
    }
  const sameSize = (field) => new Set(records.map((r) => r[field]).filter(Boolean).map((v) => v.length)).size === 1;
  check("stored picks and replies are all one size", sameSize("pick") && sameSize("reply"));
  check("stored picks and replies are unreadable", records.every((r) => [r.pick, r.reply].filter(Boolean).every((v) =>
    /^[A-Za-z0-9+/]+=*$/.test(v) && !/"t"|"s"/.test(Buffer.from(v, "base64").toString("latin1")))));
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
    addressOk &&= (await player(me.token, "address", { session: me.session, address: `addr-${me.name}` })).status === 403;
    await Promise.all([stage("next", { turn: t }), stage("next", { turn: t })]);
    hidden &&= (await call("/api/reveal")).json.turn === t;
    const [r] = await Promise.all([stage("reveal", { turn: t }), stage("reveal", { turn: t })]);
    orderOk &&= r.json.santa === santa.name;
    addressOk &&= (await player(me.token, "address", { session: me.session, address: `addr-${me.name}` })).status === 200;
    addressOk &&= (await player(santa.token, "view", { session: santa.session })).json.view.gift.address === `addr-${me.name}`;
    await stage("next", { turn: t });
    await stage("next", { turn: t }); // a late second click
    view = (await stage("reveal", { turn: t })).json; // an old Reveal click must not reveal the next Santa
    onStage = santa.id;
  }
  check("Santa hidden until Reveal, no skipping", hidden);
  check("reveal page HTML holds no hidden names", htmlOk);
  check("every Santa matches the chain", orderOk);
  check("addresses open only after own turn, to own Santa", addressOk);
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
  check("task is kept, for the person and their Santa", JSON.stringify(opened.json.view.task) === taskBefore && taskBefore.includes("c2") && JSON.stringify(await sentBy(S.get(santaOf[a.id]))) === santaBefore);

  section("Reshuffle and delete");
  check("reshuffle needs the typed word", (await admin("reshuffle", { confirm: "yes" })).status === 400);
  check("links survive a refused reshuffle", (await player(b.token, "view", { session: b.session })).status === 200);
  const re = await admin("reshuffle", { confirm: "RESHUFFLE" });
  re.json.people.forEach((p) => secretsSeen.add(tokenOf(p)));
  check("reshuffle locks a new draw, statuses cleared", re.json.locked && re.json.people.every((p) => !p.opened && !p.likes) && re.json.revealOpen === false);
  check("reshuffle clears the tasks", re.json.tasksDone === 0 && !/pick|reply/.test(await dump()));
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
