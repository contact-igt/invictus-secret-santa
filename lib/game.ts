import "server-only";
import { createHmac } from "node:crypto";
import { approvalKey, cleanText, openSealed, pad, sealFor, unpad } from "./custom";
import { drawChain } from "./draw";
import { ApiError } from "./http";
import { deleteMatching, hgetall, redis, transaction } from "./redis";
import { decrypt, encrypt, hashToken, keyFrom, newId, newKey, newToken } from "./secrets";
import { PICK_UNTIL, TASKS, type Kind } from "./tasks";

export type Person = { id: string; name: string };
type Game = { round: string; people: Person[] };
/** `seen` lists people whose Santa has been revealed, so player pages never need the pairs. */
type Stage = { first: string; turn: number; shown: boolean; seen: string[] };
/** Readable only with the organiser's master key. */
type Sealed = { pairs: Record<string, string>; keys: Record<string, string>; tokens: Record<string, string> };
/** Readable only with that person's link. The keys open likes and addresses. */
type Box = { receiver: string; receiverKey: string; ownKey: string };

const STARTING_LIST = [
  "Aiswarya", "Anitha", "Anju", "Basheer", "Dharaneesh", "Iyyappan", "Kaushik",
  "Kiran", "Naveen", "Razin", "Rutuja", "Sushil", "Veeravel",
];

const K = {
  people: "iss:people",
  game: "iss:game",
  round: (r: string) => `iss:r:${r}`,
  sealed: (r: string) => `iss:r:${r}:sealed`,
  tokens: (r: string) => `iss:r:${r}:tokens`,
  person: (r: string, id: string) => `iss:r:${r}:p:${id}`,
  open: (r: string) => `iss:r:${r}:open`,
  stage: (r: string) => `iss:r:${r}:stage`,
  /** Santas' own tasks: the organiser's public key, those waiting, and the decisions. Never who wrote them. */
  approvalKey: (r: string) => `iss:r:${r}:custom-key`,
  waiting: (r: string) => `iss:r:${r}:custom`,
  decided: (r: string) => `iss:r:${r}:decided`,
};
export const pinLimitKey = (round: string, id: string) => `${K.person(round, id)}:pin`;

// ---------- people and draw ----------

export async function getGame(): Promise<Game | null> {
  const raw = await redis<string | null>("GET", K.game);
  return raw ? JSON.parse(raw) : null;
}

async function getPeople(): Promise<Person[]> {
  const raw = await redis<string | null>("GET", K.people);
  // Every id is 16 characters, so the size of an encrypted box gives nothing away.
  return raw ? JSON.parse(raw) : STARTING_LIST.map((name, i) => ({ id: `start-${String(i).padStart(10, "0")}`, name }));
}

async function editPeople(change: (list: Person[]) => Person[]) {
  if (await getGame()) throw new ApiError(409, "The draw is locked, so the list cannot change.");
  await redis("SET", K.people, JSON.stringify(change(await getPeople())));
}

function cleanName(input: unknown, others: Person[]) {
  const name = typeof input === "string" ? input.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 40) throw new ApiError(400, "Enter a name of up to 40 characters.");
  if (others.some((p) => p.name.toLowerCase() === name.toLowerCase()))
    throw new ApiError(400, `${name} is already on the list.`);
  return name;
}

export const addPerson = (name: unknown) =>
  editPeople((list) => [...list, { id: newId(), name: cleanName(name, list) }]);
export const renamePerson = (id: unknown, name: unknown) =>
  editPeople((list) => {
    const clean = cleanName(name, list.filter((p) => p.id !== id));
    return list.map((p) => (p.id === id ? { ...p, name: clean } : p));
  });
export const removePerson = (id: unknown) => editPeople((list) => list.filter((p) => p.id !== id));

export async function shuffleAndLock(master: Buffer) {
  const people = await getPeople();
  if (people.length < 3) throw new ApiError(400, "Add at least three people first.");
  const round = newId();
  const ids = people.map((p) => p.id);
  const each = (make: () => string) => Object.fromEntries(ids.map((id) => [id, make()]));
  const sealed: Sealed = { pairs: drawChain(ids), keys: each(newKey), tokens: each(newToken) };
  const writes = [sealWrite(round, sealed, master)];
  for (const id of ids) writes.push(...boxWrites(round, id, sealed));
  await transaction(writes);
  // NX: if two shuffles race, only the first one counts.
  const won = await redis("SET", K.game, JSON.stringify({ round, people }), "NX");
  if (!won) {
    await deleteMatching(`${K.round(round)}:*`);
    throw new ApiError(409, "The draw is already locked.");
  }
}

const sealWrite = (round: string, sealed: Sealed, master: Buffer) =>
  ["SET", K.sealed(round), encrypt(JSON.stringify(sealed), master, K.sealed(round))];

async function unseal(game: Game, master: Buffer): Promise<Sealed> {
  const raw = await redis<string>("GET", K.sealed(game.round));
  return JSON.parse(decrypt(raw, master, K.sealed(game.round)));
}

function boxWrites(round: string, id: string, { pairs, keys, tokens }: Sealed): string[][] {
  const key = K.person(round, id);
  const hash = hashToken(tokens[id]);
  const box: Box = { receiver: pairs[id], receiverKey: keys[pairs[id]], ownKey: keys[id] };
  return [
    ["HSET", K.tokens(round), hash, id],
    ["HSET", key, "tokenHash", hash, "box", encrypt(JSON.stringify(box), keyFrom(tokens[id], "box"), `${key}:box`)],
  ];
}

/** Ends the current round. Every old link, PIN and session stops working at once. */
export async function cancelRound() {
  const game = await getGame();
  if (!game) return;
  await redis("DEL", K.game);
  await deleteMatching(`${K.round(game.round)}:*`);
}

export const deleteEverything = async () => {
  await redis("DEL", K.game);
  await deleteMatching("iss:*");
};

export async function resetLink(master: Buffer, id: unknown) {
  const game = await requireGame();
  const person = game.people.find((p) => p.id === id);
  if (!person) throw new ApiError(404, "That person is not in the draw.");
  const key = K.person(game.round, person.id);
  const old = await redis<string>("HGET", key, "tokenHash");
  const limit = pinLimitKey(game.round, person.id);
  const sealed = await unseal(game, master);
  sealed.tokens[person.id] = newToken();
  await transaction([
    ["HDEL", K.tokens(game.round), old],
    ["HDEL", key, "pin"],
    ["DEL", `${limit}:tries`, `${limit}:lock`],
    sealWrite(game.round, sealed, master),
    ...boxWrites(game.round, person.id, sealed),
  ]);
}

async function requireGame() {
  const game = await getGame();
  if (!game) throw new ApiError(409, "Shuffle the names first.");
  return game;
}

/** For the organiser, who also plays: status only, never who drew whom. */
export async function adminView(master: Buffer) {
  const game = await getGame();
  if (!game) return { locked: false as const, people: await getPeople() };
  const { tokens, keys } = await unseal(game, master);
  const publicKey = approvalKey(master, game.round);
  if ((await redis<string | null>("GET", K.approvalKey(game.round))) !== publicKey)
    await redis("SET", K.approvalKey(game.round), publicKey);
  let tasksDone = 0;
  const people = await Promise.all(
    game.people.map(async ({ id, name }) => {
      const key = K.person(game.round, id);
      const h = await hgetall(key);
      // Only the total leaves this function. Who is done, changed or skipped does not.
      if (Date.now() >= PICK_UNTIL && ownTask(key, h, keys[id], {}).done) tasksDone++;
      return {
        id, name,
        // Browsers never send the part after "#", so links stay out of the hosting logs.
        path: `/s#${tokens[id]}`,
        opened: Boolean(h.opened),
        likes: Boolean(h.likes),
      };
    }),
  );
  return { locked: true as const, people, tasksDone, customs: await waitingTasks(game, master), revealOpen: await isRevealOpen(game) };
}
export type AdminView = Awaited<ReturnType<typeof adminView>>;

// ---------- players ----------

export async function findPlayer(token: unknown) {
  if (typeof token !== "string" || !/^[0-9a-f]{48}$/.test(token)) return null;
  const game = await getGame();
  if (!game) return null;
  const tokenHash = hashToken(token);
  const id = await redis<string | null>("HGET", K.tokens(game.round), tokenHash);
  const person = game.people.find((p) => p.id === id);
  if (!person) return null;
  const key = K.person(game.round, person.id);
  const record = await hgetall(key);
  const box: Box = JSON.parse(decrypt(record.box, keyFrom(token, "box"), `${key}:box`));
  return { game, ...person, token, key, record, box };
}
export type Player = NonNullable<Awaited<ReturnType<typeof findPlayer>>>;

/** True only for the first PIN; an existing one is never replaced. */
export const storeFirstPin = async (p: Player, hash: string) =>
  (await redis<number>("HSETNX", p.key, "pin", hash)) === 1;
export const markOpened = (p: Player) => redis("HSETNX", p.key, "opened", Date.now());

export async function saveLikes(p: Player, input: unknown) {
  const likes = (Array.isArray(input) ? input : [])
    .slice(0, 3)
    .map((v) => (typeof v === "string" ? v.trim().slice(0, 120) : ""))
    .filter(Boolean);
  if (likes.length) await redis("HSET", p.key, "likes", encrypt(JSON.stringify(likes), Buffer.from(p.box.ownKey, "base64"), `${p.key}:likes`));
  else await redis("HDEL", p.key, "likes");
}

export async function saveAddress(p: Player, input: unknown) {
  if (!(await hadTurn(p.game, p.id)))
    throw new ApiError(403, "You can add an address after your turn at the reveal.");
  const text = typeof input === "string" ? input.trim().slice(0, 500) : "";
  if (text) await redis("HSET", p.key, "address", encrypt(text, Buffer.from(p.box.ownKey, "base64"), `${p.key}:address`));
  else await redis("HDEL", p.key, "address");
}

function readNotes(key: string, h: Record<string, string>, secret: string) {
  const k = Buffer.from(secret, "base64");
  return {
    likes: (h.likes ? JSON.parse(decrypt(h.likes, k, `${key}:likes`)) : []) as string[],
    address: h.address ? decrypt(h.address, k, `${key}:address`) : "",
  };
}

/** Everything one player may see. The match is left out until they open their box. */
export async function playerView(p: Player) {
  const [record, decided] = await Promise.all([hgetall(p.key), hgetall(K.decided(p.game.round))]);
  const view = {
    opened: Boolean(record.opened),
    ...readNotes(p.key, record, p.box.ownKey),
    canAddAddress: await hadTurn(p.game, p.id),
    task: Date.now() >= PICK_UNTIL ? ownTask(p.key, record, p.box.ownKey, decided) : null,
    gift: null as null | { name: string; likes: string[]; address: string; task: SentTask },
  };
  if (view.opened) {
    const receiver = p.game.people.find((x) => x.id === p.box.receiver)!;
    const key = K.person(p.game.round, receiver.id);
    const h = await hgetall(key);
    view.gift = {
      name: receiver.name,
      ...readNotes(key, h, p.box.receiverKey),
      task: sentTask(key, h, p.box.receiverKey, decided),
    };
  }
  return view;
}
export type PlayerView = Awaited<ReturnType<typeof playerView>>;

// ---------- tasks ----------

/** One Quick and one Creative task. The person does whichever they like. */
type Pair = { quick: string; creative: string };
/** Written by the Santa, one per kind. `met` counts the requests already answered, as two digits. */
type Swap = { id: string; met: string };
/**
 * A task the Santa wrote, used in place of a Quick or Creative one once the organiser approves it.
 * `next-` holds the latest one. `own-` keeps the approved one before it, so the person never loses
 * a task they already have while a newer one waits.
 */
type Own = { id: string; text: string; met: string };
type Decided = Record<string, string>;
const OWN = "own";
/** Written by the person, and never shown to the Santa. */
type Answer = { s: 0 | 1; d: 0 | 1 };

function checkTask(id: unknown, kind?: Kind) {
  const task = TASKS.find((t) => t.id === id && (!kind || t.kind === kind));
  if (!task) throw new ApiError(400, kind ? "Pick one Quick task and one Creative task." : "Pick a task from the list.");
  return task;
}

/** Random tasks fixed by the person's secret key, so nothing has to run at 6 PM. */
function autoPair(secret: string): Pair {
  const pick = (kind: Kind) => {
    const list = TASKS.filter((t) => t.kind === kind);
    const n = createHmac("sha256", Buffer.from(secret, "base64")).update(`auto-${kind}`).digest().readUIntBE(0, 6);
    return list[n % list.length].id;
  };
  return { quick: pick("quick"), creative: pick("creative") };
}

/** Both sides of the exchange. The person and the Santa write separate fields, so neither overwrites the other. */
function readTasks(key: string, h: Record<string, string>, secret: string, decided: Decided) {
  const read = <T>(field: string): T | null =>
    h[field] ? JSON.parse(decrypt(h[field], Buffer.from(secret, "base64"), `${key}:${field}`)) : null;
  const locked = Date.now() >= PICK_UNTIL;
  const picked = read<Pair>("pair");
  const first: { quick: string | null; creative: string | null } =
    picked ?? (locked ? autoPair(secret) : { quick: null, creative: null });
  const one = (kind: Kind) => {
    const swap = read<Swap>(`swap-${kind}`);
    const listMet = swap?.met ?? "00";
    // Anything written before the last swap from the list is out of date.
    const fresh = (own: Own | null) => (own && own.met >= listMet ? own : null);
    const next = fresh(read<Own>(`next-${kind}`));
    const status = !next ? null : decided[next.id] === "1" ? "approved" as const : decided[next.id] === "0" ? "declined" as const : "waiting" as const;
    const used = status === "approved" ? next : fresh(read<Own>(`own-${kind}`));
    return {
      id: used ? OWN : swap?.id ?? first[kind],
      text: used ? unpad(used.text) : null,
      met: used?.met ?? listMet,
      ask: read<string>(`ask-${kind}`) ?? "00",
      next, status,
    };
  };
  const quick = one("quick"), creative = one("creative");
  return {
    locked, quick, creative, picked,
    auto: locked && !picked && [quick, creative].every((t) => t.met === "00" && !t.text),
    asked: { quick: quick.ask > quick.met, creative: creative.ask > creative.met },
    answer: read<Answer>("answer"),
  };
}
const sealField = (key: string, field: string, secret: string, value: unknown) =>
  ["HSET", key, field, encrypt(JSON.stringify(value), Buffer.from(secret, "base64"), `${key}:${field}`)];
const writeField = (key: string, field: string, secret: string, value: unknown) =>
  redis(...sealField(key, field, secret, value));

/** What the Santa may see: the tasks and any request, but never a skip or a done. */
function sentTask(key: string, h: Record<string, string>, secret: string, decided: Decided) {
  const { quick, creative, locked, auto, asked } = readTasks(key, h, secret, decided);
  const own = (t: typeof quick) => (t.next ? { text: unpad(t.next.text), status: t.status! } : null);
  return {
    quick: quick.id, creative: creative.id, locked, auto, asked,
    texts: { quick: quick.text, creative: creative.text },
    own: { quick: own(quick), creative: own(creative) },
  };
}
type SentTask = ReturnType<typeof sentTask>;

/** What the person may see. One that waits or was declined never shows. */
function ownTask(key: string, h: Record<string, string>, secret: string, decided: Decided) {
  const { asked, answer, ...tasks } = readTasks(key, h, secret, decided);
  const one = (kind: Kind) => ({
    id: tasks[kind].id!,
    text: tasks[kind].text,
    state: asked[kind] ? ("asked" as const) : tasks[kind].met > "00" ? ("new" as const) : ("sent" as const),
  });
  return { quick: one("quick"), creative: one("creative"), skipped: answer?.s === 1, done: answer?.d === 1 };
}

const receiverKey = (p: Player) => K.person(p.game.round, p.box.receiver);

/** The person's tasks as their Santa's actions need them. */
async function receiverTasks(p: Player) {
  if (!p.record.opened) throw new ApiError(403, "Open your box first.");
  const key = receiverKey(p);
  const [h, decided] = await Promise.all([hgetall(key), hgetall(K.decided(p.game.round))]);
  return { key, ...readTasks(key, h, p.box.receiverKey, decided) };
}
type Now = Awaited<ReturnType<typeof receiverTasks>>;

/** Takes back one that is still waiting or was declined. */
const dropNext = (p: Player, now: Now, kind: Kind): string[][] => {
  const { next } = now[kind];
  if (!next) return [];
  return [["HDEL", now.key, `next-${kind}`], ["HDEL", K.waiting(p.game.round), next.id], ["HDEL", K.decided(p.game.round), next.id]];
};

/** Puts the Santa's own words in line for approval. */
async function ownWrites(p: Player, now: Now, kind: Kind, text: string, met: string): Promise<string[][]> {
  const { round } = p.game;
  const { next, status } = now[kind];
  if (next && status === "waiting" && next.met === met && unpad(next.text) === text) return [];
  const publicKey = await redis<string | null>("GET", K.approvalKey(round));
  if (!publicKey) throw new ApiError(409, "The organiser has not opened approvals yet. Please try again a little later, or pick from the list.");
  const id = newId();
  const own: Own = { id, text: pad(text), met };
  return [
    ...(next && status === "approved" ? [sealField(now.key, `own-${kind}`, p.box.receiverKey, next)] : dropNext(p, now, kind)),
    ["HSET", K.waiting(round), id, sealFor(publicKey, text, id)],
    sealField(now.key, `next-${kind}`, p.box.receiverKey, own),
  ];
}

const isOwn = (v: unknown): v is { own: unknown } => typeof v === "object" && v !== null && "own" in v;

/** The Santa's choice before 6 PM. Each is a task from the list, or `{ own: "their words" }`. */
export async function pickTasks(p: Player, quick: unknown, creative: unknown) {
  const input = { quick, creative };
  const clean = (kind: Kind) => {
    const v = input[kind];
    return isOwn(v) ? { own: cleanText(v.own) } : { id: checkTask(v, kind).id };
  };
  const chosen = { quick: clean("quick"), creative: clean("creative") };
  if (!p.record.opened) throw new ApiError(403, "Open your box first.");
  if (Date.now() >= PICK_UNTIL) throw new ApiError(403, "Picking closed at 6 PM, so these tasks cannot change now.");
  const now = await receiverTasks(p);
  // What the person has if the Santa's own one is not approved.
  const spare = now.picked ?? autoPair(p.box.receiverKey);
  const pair: Pair = { quick: chosen.quick.id ?? spare.quick, creative: chosen.creative.id ?? spare.creative };
  const writes = [sealField(now.key, "pair", p.box.receiverKey, pair)];
  for (const kind of ["quick", "creative"] as const) {
    const { own } = chosen[kind];
    if (own === undefined) writes.push(...dropNext(p, now, kind), ["HDEL", now.key, `own-${kind}`]);
    else if (now[kind].status !== "approved" || now[kind].text !== own) writes.push(...(await ownWrites(p, now, kind, own, "00")));
  }
  await transaction(writes);
}

/** The Santa's own words after 6 PM: to answer a request, or to try again after one was declined. */
export async function writeOwnTask(p: Player, kind: unknown, input: unknown) {
  if (kind !== "quick" && kind !== "creative") throw new ApiError(400, "Bad request.");
  const text = cleanText(input);
  const now = await receiverTasks(p);
  const { status, met, ask, next } = now[kind];
  if (!now.locked || !(now.asked[kind] || status === "waiting" || status === "declined"))
    throw new ApiError(403, "They have not asked for a different one.");
  await transaction(await ownWrites(p, now, kind, text, now.asked[kind] ? ask : next?.met ?? met));
}

/** The person asks their Santa for a different task. */
export async function askTask(p: Player, input: unknown) {
  if (input !== "quick" && input !== "creative") throw new ApiError(400, "Bad request.");
  if (Date.now() < PICK_UNTIL) throw new ApiError(403, "Tasks open at 6 PM.");
  const now = readTasks(p.key, p.record, p.box.ownKey, await hgetall(K.decided(p.game.round)));
  if (now.asked[input]) return;
  const { met } = now[input];
  if (met === "99") throw new ApiError(400, "You have asked too many times.");
  await writeField(p.key, `ask-${input}`, p.box.ownKey, String(Number(met) + 1).padStart(2, "0"));
}

/** The Santa answers a request. Works only while there is one. */
export async function replaceTask(p: Player, input: unknown) {
  const task = checkTask(input);
  const now = await receiverTasks(p);
  if (!now.locked || !now.asked[task.kind])
    throw new ApiError(403, "They have not asked for a different one.");
  const { id, ask } = now[task.kind];
  if (id === task.id) throw new ApiError(400, "They already have that one. Pick another.");
  const swap: Swap = { id: task.id, met: ask };
  await transaction([
    sealField(now.key, `swap-${task.kind}`, p.box.receiverKey, swap),
    ...(now[task.kind].status === "approved" ? [] : dropNext(p, now, task.kind)),
  ]);
}

export async function answerTask(p: Player, change: { skip: true } | { done: boolean }) {
  if (Date.now() < PICK_UNTIL) throw new ApiError(403, "Tasks open at 6 PM.");
  const answer: Answer = "skip" in change ? { s: 1, d: 0 } : { s: 0, d: change.done ? 1 : 0 };
  await writeField(p.key, "answer", p.box.ownKey, answer);
}

// ---------- approving ----------

/** For the organiser: the words only. Sorted by a random id, so the order says nothing either. */
async function waitingTasks(game: Game, master: Buffer) {
  const all = await hgetall(K.waiting(game.round));
  return Object.keys(all).sort().map((id) => ({ id, text: openSealed(master, game.round, all[id], id) }));
}

export async function decideOwnTask(id: unknown, approve: boolean) {
  const { round } = await requireGame();
  if (typeof id !== "string" || !(await redis<string | null>("HGET", K.waiting(round), id)))
    throw new ApiError(409, "That task was changed or taken back.");
  await transaction([["HSET", K.decided(round), id, approve ? "1" : "0"], ["HDEL", K.waiting(round), id]]);
}

// ---------- reveal ----------

const isRevealOpen = async (game: Game) => (await redis("GET", K.open(game.round))) === "1";
export const setRevealOpen = async (open: boolean) =>
  redis("SET", K.open((await requireGame()).round), open ? "1" : "0");

async function getStage(game: Game): Promise<Stage | null> {
  const raw = await redis<string | null>("GET", K.stage(game.round));
  return raw ? JSON.parse(raw) : null;
}

/** Who is on stage at each turn: the first person, then their Santa, then theirs, and so on. */
function runningOrder(pairs: Record<string, string>, first: string) {
  const santaOf = Object.fromEntries(Object.entries(pairs).map(([giver, receiver]) => [receiver, giver]));
  const order = [first];
  for (let id = santaOf[first]; id !== first; id = santaOf[id]) order.push(id);
  return order;
}

async function hadTurn(game: Game, id: string) {
  return (await getStage(game))?.seen.includes(id) ?? false;
}

export async function isRevealOpenNow() {
  const game = await getGame();
  return game ? isRevealOpen(game) : false;
}

/** The stage as the organiser's screen may show it. The Santa's name appears only once revealed. */
export async function stageView(master: Buffer) {
  const game = await getGame();
  if (!game || !(await isRevealOpen(game))) return { status: "closed" as const };
  const total = game.people.length;
  const stage = await getStage(game);
  if (!stage) return { status: "pick" as const, people: game.people };
  const order = runningOrder((await unseal(game, master)).pairs, stage.first);
  const name = (i: number) => game.people.find((p) => p.id === order[i % total])!.name;
  return {
    status: "stage" as const,
    turn: stage.turn,
    total,
    person: name(stage.turn),
    santa: stage.shown ? name(stage.turn + 1) : null,
  };
}
export type StageView = Awaited<ReturnType<typeof stageView>>;

/** `turn` is the turn the organiser was looking at, so a double click cannot skip ahead. */
export async function moveStage(master: Buffer, action: unknown, first: unknown, turn: unknown) {
  const game = await requireGame();
  if (!(await isRevealOpen(game))) throw new ApiError(403, "Open the reveal in admin first.");
  const stage = await getStage(game);
  const save = (s: Stage) => redis("SET", K.stage(game.round), JSON.stringify(s));

  if (action === "first") {
    if (stage) return;
    const person = game.people.find((p) => p.id === first);
    if (!person) throw new ApiError(400, "Pick someone from the list.");
    await save({ first: person.id, turn: 0, shown: false, seen: [] });
  } else if (action === "repick") {
    if (stage?.turn === 0 && !stage.shown) await redis("DEL", K.stage(game.round));
  } else if (action === "reveal") {
    if (stage && stage.turn === turn && !stage.shown) {
      const order = runningOrder((await unseal(game, master)).pairs, stage.first);
      await save({ ...stage, shown: true, seen: order.slice(0, stage.turn + 1) });
    }
  } else if (action === "next") {
    if (stage?.shown && stage.turn === turn && stage.turn + 1 < game.people.length)
      await save({ ...stage, turn: stage.turn + 1, shown: false });
  } else throw new ApiError(400, "Bad request.");
}
