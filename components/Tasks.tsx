"use client";

import { useEffect, useRef, useState } from "react";
import { NoAi } from "./Info";
import type { PlayerView } from "@/lib/game";
import { COMFORT, CUSTOM_MAX, CUSTOM_MIN, DISCORD, findTask, SIZES, TASKS, type Choice, type Kind } from "@/lib/tasks";

type Sent = NonNullable<PlayerView["gift"]>["task"];
type Mine = NonNullable<PlayerView["task"]>;

const KINDS: { kind: Kind; label: string }[] = [
  { kind: "quick", label: "Quick" },
  { kind: "creative", label: "Creative" },
];
const Comfort = () => <p className="font-bold text-deep">{COMFORT}</p>;

const LABEL = { quick: "Quick", creative: "Creative" };
const OWN_NOTE = { waiting: "Your own, waiting for approval", approved: "Your own, approved ✓", declined: "Your own, not approved" };

function Chosen({ kind, id, text, note, children }: {
  kind: Kind; id?: string | null; text?: string | null; note?: string; children?: React.ReactNode;
}) {
  const task = text ? null : findTask(id ?? null);
  return (
    <div className="rounded-2xl bg-mist p-5">
      <p className="font-bold text-deep">{LABEL[kind]}{note && ` · ${note}`}</p>
      <p className="mt-1 text-xl font-extrabold leading-snug break-words">{text ?? task?.text}</p>
      {task && <p className="mt-2">{SIZES[task.size]}</p>}
      {children}
    </div>
  );
}

/** What the Santa sent for one kind, with the state of their own words if they wrote any. */
function SentCard({ kind, sent, write }: { kind: Kind; sent: Sent; write?: (text: string) => Promise<void> }) {
  const own = sent.own[kind];
  if (!own || own.status === "approved")
    return <Chosen kind={kind} id={sent[kind]} text={sent.texts[kind]} note={sent.texts[kind] ? OWN_NOTE.approved : undefined} />;
  return (
    <Chosen kind={kind} text={own.text} note={OWN_NOTE[own.status]}>
      <p className="mt-3">
        <b>{own.status === "waiting" ? "Until it is approved, they have:" : "They have this one instead:"}</b>{" "}
        {sent.texts[kind] ?? findTask(sent[kind])?.text}
      </p>
      {own.status === "declined" && write && <WriteOwn kind={kind} button="Send for approval" onUse={write} />}
    </Chosen>
  );
}

/** The Santa's own words, in place of a task from the list. */
function WriteOwn({ kind, current, button, onUse }: {
  kind: Kind; current?: string; button: string; onUse: (text: string) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(current ?? "");
  const { busy, error, run } = useRun();
  const length = text.trim().length;
  if (!open)
    return (
      <button
        type="button"
        aria-pressed={current === undefined ? undefined : true}
        onClick={() => setOpen(true)}
        className={`mt-5 flex min-h-20 w-full items-center gap-4 rounded-2xl border-[3px] border-emerald p-4 text-left ${current ? "bg-deep text-white" : "bg-mist text-ink"}`}
      >
        <svg viewBox="0 0 24 24" width="32" height="32" className="shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 20l1-5L16 4l4 4L9 19zM13.500 6.500l4 4" />
        </svg>
        <span className="min-w-0">
          <span className="block text-xl font-extrabold break-words">{current ?? `Write your own ${LABEL[kind]} task`}</span>
          <span className="mt-1 block">{current ? "✓ Your own. Tap to edit" : "Not happy with the list? Use your own words instead"}</span>
        </span>
      </button>
    );
  return (
    <div className="mt-5 rounded-2xl border-[3px] border-emerald bg-white p-4">
      <label htmlFor={`own-${kind}`} className="text-xl font-extrabold">Your own {LABEL[kind]} task</label>
      <textarea
        id={`own-${kind}`} className="field mt-3 min-h-28" maxLength={CUSTOM_MAX} value={text} autoFocus
        aria-describedby={`own-${kind}-help`}
        placeholder={kind === "quick" ? "For example: Name the best snack in the office." : "For example: Write a thank-you note to your coffee mug."}
        onChange={(e) => setText(e.target.value)}
      />
      <p id={`own-${kind}-help`} className="mt-2">
        The organiser approves it first. They see only the words, not who wrote it or who it is for. Leave out names, hints about you, anything about home, family, looks or religion, and photos of people.
      </p>
      <button
        type="button" className="btn mt-4 w-full" disabled={busy || length < CUSTOM_MIN}
        onClick={async () => { if (await run(async () => onUse(text.trim()))) setOpen(false); }}
      >
        {busy ? "Sending…" : length < CUSTOM_MIN ? `Write at least ${CUSTOM_MIN} characters` : button}
      </button>
      <button type="button" className="btn-quiet mt-3 w-full text-deep" disabled={busy} onClick={() => setOpen(false)}>Go back</button>
      <p role="alert" className="mt-3 font-bold empty:hidden">{error}</p>
    </div>
  );
}

/** Runs a save with its own progress and error text. */
function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

function TaskCards({ kind, current, hide, disabled, onPick }: {
  kind: Kind; current?: string | null; hide?: string; disabled: boolean; onPick: (id: string) => void;
}) {
  const sizes = kind === "quick" ? (["quick"] as const) : (["short", "long"] as const);
  return sizes.map((size) => (
    <div key={size} className="mt-5">
      <h3 className="text-base text-deep">{SIZES[size]}</h3>
      <ul className="mt-2 space-y-3">
        {TASKS.filter((t) => t.size === size && t.id !== hide).map((t) => (
          <li key={t.id}>
            <button
              type="button"
              disabled={disabled}
              aria-pressed={current === undefined ? undefined : t.id === current}
              onClick={() => onPick(t.id)}
              className={`min-h-20 w-full rounded-2xl border-2 p-4 text-left text-lg font-bold leading-snug disabled:opacity-50 ${
                t.id === current ? "border-deep bg-deep text-white" : "border-deep/25 bg-white hover:border-deep"
              }`}
            >
              {t.text}
              {t.id === current && <span className="mt-1 block text-base text-mist">✓ Picked</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  ));
}

const ownWords = (c: Choice | null) => (c && typeof c === "object" ? c.own : undefined);
const listId = (c: Choice | null) => (typeof c === "string" ? c : null);

/** For the Santa: one Quick and one Creative task for the person they drew. */
export function SantaTask({ name, sent, pick, write }: {
  name: string; sent: Sent;
  pick: (quick: Choice, creative: Choice) => Promise<void>;
  write: (kind: Kind, text: string) => Promise<void>;
}) {
  const start = (k: Kind): Choice | null => {
    const own = sent.own[k];
    // One that was declined is not chosen again by itself.
    if (own) return own.status === "declined" ? null : { own: own.text };
    return sent.texts[k] ? { own: sent.texts[k] } : sent[k];
  };
  const [choice, setChoice] = useState({ quick: start("quick"), creative: start("creative") });
  const [kind, setKind] = useState<Kind>("quick");
  const [changing, setChanging] = useState(false);
  const { busy, error, run } = useRun();
  const dialog = useRef<HTMLDialogElement>(null);
  const top = useRef<HTMLElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const toTop = () => top.current?.scrollIntoView({ block: "start" });

  const { quick, creative } = choice;
  const picking = !sent.locked && (!sent.quick || changing);

  // Picking can close while the question is open.
  useEffect(() => {
    if (!picking) dialog.current?.close();
  }, [picking]);

  function choose(value: Choice) {
    const next = { ...choice, [kind]: value };
    setChoice(next);
    // Move on to whichever one is still missing.
    const missing = !next.quick ? "quick" : !next.creative ? "creative" : null;
    if (missing) { setKind(missing); toTop(); }
    else submit.current?.scrollIntoView({ block: "center" });
  }

  async function confirm() {
    if (quick && creative && (await run(() => pick(quick, creative)))) {
      setChanging(false);
      toTop();
    }
    dialog.current?.close();
  }

  return (
    <section ref={top} className="card scroll-mt-4">
      <h3 className="text-2xl">{picking ? `Pick two tasks for ${name}` : `The tasks for ${name}`}</h3>
      <p className="mt-2 mb-4">
        {picking
          ? "Choose one Quick and one Creative, from the list or in your own words. They do whichever they like, from 6 PM on Thursday, and are not told who sent them. If you do not pick, one of each is chosen at random."
          : sent.locked
            ? sent.auto
              ? `You had not picked by 6 PM, so one of each was chosen at random. If ${name} asks for a different one, it shows here.`
              : `These are the tasks they have. If ${name} asks for a different one, it shows here.`
            : "Saved. You can change them until 6 PM on Thursday."}
      </p>
      <Comfort />

      {picking ? (
        <>
          <div role="group" aria-label="Type of task" className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-mist p-1">
            {KINDS.map((k) => (
              <button
                key={k.kind}
                type="button"
                aria-pressed={k.kind === kind}
                onClick={() => setKind(k.kind)}
                className={`min-h-12 rounded-full text-lg font-bold ${k.kind === kind ? "bg-deep text-white" : "text-deep"}`}
              >
                {choice[k.kind] && "✓ "}{k.label}
              </button>
            ))}
          </div>
          <WriteOwn
            key={kind}
            kind={kind}
            current={ownWords(choice[kind])}
            button={`Use this as the ${LABEL[kind]} task`}
            onUse={(text) => choose({ own: text })}
          />
          <p className="mt-5 text-lg font-bold">Or pick one from the list</p>
          <TaskCards kind={kind} current={listId(choice[kind])} disabled={busy} onPick={choose} />
          <button
            ref={submit}
            type="button"
            className="btn mt-6 w-full text-lg"
            disabled={busy || !quick || !creative}
            onClick={() => dialog.current?.showModal()}
          >
            {quick && creative ? "Submit both tasks" : quick ? "Now pick a Creative task" : creative ? "Now pick a Quick task" : "Pick one of each to submit"}
          </button>
        </>
      ) : (
        <div className="mt-4 space-y-3">
          {KINDS.map((k) => <SentCard key={k.kind} kind={k.kind} sent={sent} write={sent.locked ? (text) => write(k.kind, text) : undefined} />)}
          {!sent.locked && (
            <button type="button" className="btn-quiet w-full text-deep" onClick={() => setChanging(true)}>Change them or write your own</button>
          )}
        </div>
      )}
      <p role="alert" className="mt-3 font-bold empty:hidden">{error}</p>

      <dialog
        ref={dialog}
        aria-labelledby="send-task"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl bg-white p-6 text-ink backdrop:bg-ink/70"
      >
        <h3 id="send-task" className="text-2xl">Send these tasks to {name}?</h3>
        <div className="mt-4 space-y-3">
          {KINDS.map(({ kind: k }) => {
            const own = ownWords(choice[k]);
            return <Chosen key={k} kind={k} id={listId(choice[k])} text={own} note={own && "Your own, needs approval"} />;
          })}
        </div>
        <button type="button" className="btn mt-5 w-full" disabled={busy} onClick={confirm}>
          {busy ? "Saving…" : "Send both tasks"}
        </button>
        <button type="button" className="btn-quiet mt-3 w-full text-deep" disabled={busy} onClick={() => dialog.current?.close()}>
          Go back
        </button>
      </dialog>
    </section>
  );
}

/** For the Santa: their person asked for a different task. */
export function TaskRequest({ name, sent, replace, write }: {
  name: string; sent: Sent; replace: (id: string) => Promise<void>; write: (kind: Kind, text: string) => Promise<void>;
}) {
  const open = (k: Kind) => sent.asked[k] && sent.own[k]?.status !== "waiting";
  const kind: Kind = open("quick") ? "quick" : open("creative") ? "creative" : sent.asked.quick ? "quick" : "creative";
  const own = sent.own[kind];
  const waiting = own?.status === "waiting";
  const label = LABEL[kind];
  const [choice, setChoice] = useState<string | null>(null);
  const { busy, error, run } = useRun();
  const dialog = useRef<HTMLDialogElement>(null);
  const top = useRef<HTMLElement>(null);

  return (
    <section ref={top} className="card scroll-mt-4 border-4 border-emerald">
      <div role="status" className="rounded-2xl bg-deep p-4 text-white">
        <p className="font-bold">{waiting ? "Waiting for approval" : "New request"}</p>
        <h3 className="mt-1 text-2xl">{name} would like a different {label} task</h3>
        {open("quick") && open("creative") && <p className="mt-2">They would like a different Creative task too. That one is next.</p>}
      </div>
      <p className="mt-4 mb-4">
        {waiting
          ? "The organiser has your own task. It goes to them once it is approved. You can still pick from the list instead."
          : "Write your own or pick another one from the list. They are not told who you are."}
      </p>
      <div className="space-y-3">
        <Chosen kind={kind} id={sent[kind]} text={sent.texts[kind]} note="The one they have now" />
        {own && own.status !== "approved" && <Chosen kind={kind} text={own.text} note={OWN_NOTE[own.status]} />}
      </div>
      <div className="mt-4"><Comfort /></div>
      <WriteOwn key={kind + (own?.text ?? "")} kind={kind} button="Send for approval" onUse={(text) => write(kind, text)} />
      <p className="mt-5 text-lg font-bold">Or pick one from the list</p>
      <TaskCards
        kind={kind}
        hide={sent[kind]!}
        disabled={busy}
        onPick={(id) => { setChoice(id); dialog.current?.showModal(); }}
      />
      <p role="alert" className="mt-3 font-bold empty:hidden">{error}</p>
      <dialog
        ref={dialog}
        aria-labelledby="replace-task"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl bg-white p-6 text-ink backdrop:bg-ink/70"
      >
        <h3 id="replace-task" className="text-2xl">Send this task to {name}?</h3>
        <div className="mt-4">{choice && <Chosen kind={kind} id={choice} />}</div>
        <button
          type="button"
          className="btn mt-5 w-full"
          disabled={busy}
          onClick={async () => {
            if (choice) await run(() => replace(choice));
            dialog.current?.close();
            top.current?.scrollIntoView({ block: "start" });
          }}
        >
          {busy ? "Sending…" : "Send this task"}
        </button>
        <button type="button" className="btn-quiet mt-3 w-full text-deep" disabled={busy} onClick={() => dialog.current?.close()}>
          Go back
        </button>
      </dialog>
    </section>
  );
}

/** For the person: do either task, ask for a different one, or skip. */
export function MyTask({ task, ask, skip, done }: {
  task: Mine;
  ask: (kind: Kind) => Promise<void>;
  skip: () => Promise<void>;
  done: (done: boolean) => Promise<void>;
}) {
  const { busy, error, run } = useRun();
  return (
    <section className="card" aria-live="polite">
      <h3 className="text-2xl">
        {task.skipped ? "Tasks skipped" : task.done ? "Task done. Thank you!" : "Your Santa has a task for you"}
      </h3>

      {task.skipped ? (
        <div className="mt-3 space-y-3">
          <p>That is completely fine. Nobody is told, and you do not need a reason.</p>
          <button type="button" className="btn-quiet w-full text-deep" disabled={busy} onClick={() => run(() => done(false))}>
            Show my tasks again
          </button>
        </div>
      ) : task.done ? (
        <button type="button" className="btn-quiet mt-4 w-full text-deep" disabled={busy} onClick={() => run(() => done(false))}>
          Not done yet
        </button>
      ) : (
        <div className="mt-3 space-y-4">
          <p className="text-lg">Two to choose from. Do whichever you like. One is enough.</p>
          <p className="rounded-2xl border-2 border-emerald p-4">
            <b>Not your kind of task?</b> Tap “Give me a different one”. Your Santa gets a notification on their page and picks another for you.
          </p>
          <Comfort />
          {KINDS.map(({ kind }) => {
            const { id, text, state } = task[kind];
            return (
              <Chosen key={kind} kind={kind} id={id} text={text} note={state === "new" ? "New from your Santa" : text ? "Written by your Santa" : undefined}>
                {state === "asked" ? (
                  <p className="mt-4 rounded-2xl bg-white p-4 font-bold text-deep">
                    Your Santa has been asked. The new task will appear here. You can still do this one, or the other.
                  </p>
                ) : (
                  <button type="button" className="btn-quiet mt-4 w-full bg-white text-deep" disabled={busy} onClick={() => run(() => ask(kind))}>
                    Give me a different one
                  </button>
                )}
              </Chosen>
            );
          })}
          <NoAi />
          <p>Post your answer in the Secret Santa channel on Discord by 1 PM IST on Friday 25 December, then come back and press Done.</p>
          <a href={DISCORD} target="_blank" rel="noopener noreferrer" className="btn-quiet w-full text-deep">Open Discord</a>
          <button type="button" className="btn w-full text-lg" disabled={busy} onClick={() => run(() => done(true))}>
            {busy ? "Saving…" : "Done"}
          </button>
          <button type="button" className="btn-quiet w-full text-deep" disabled={busy} onClick={() => run(skip)}>Skip</button>
          <p className="text-center">Skipping is private. Your Santa, the team and the organiser are not told.</p>
        </div>
      )}
      <p role="alert" className="mt-3 font-bold empty:hidden">{error}</p>
    </section>
  );
}
