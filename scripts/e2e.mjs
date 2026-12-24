// End-to-end checks against a production build, using dummy names and a throwaway database.
// Failures say what went wrong but never print pairs, links or PINs.
import { execFileSync, spawn } from "node:child_process";
import { createDecipheriv, createHash, createHmac, hkdfSync, scryptSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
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
  server = spawn(process.execPath, [bin, "start", "-p", String(PORT)], { cwd: dir, env });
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
  const adminClean = (v) => keysAre(v, ["locked", "people", "revealOpen"]) &&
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
    for (const field of ["box", "likes"]) targets.push([await shim.run("HGET", k, field), `${k}:${field}`]);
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

  section("Reshuffle and delete");
  check("reshuffle needs the typed word", (await admin("reshuffle", { confirm: "yes" })).status === 400);
  check("links survive a refused reshuffle", (await player(b.token, "view", { session: b.session })).status === 200);
  const re = await admin("reshuffle", { confirm: "RESHUFFLE" });
  re.json.people.forEach((p) => secretsSeen.add(tokenOf(p)));
  check("reshuffle locks a new draw, statuses cleared", re.json.locked && re.json.people.every((p) => !p.opened && !p.likes) && re.json.revealOpen === false);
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
