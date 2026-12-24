"use client";

import { useEffect, useRef, useState } from "react";
import { NoAi } from "./Info";
import type { PlayerView } from "@/lib/game";
import { COMFORT, DISCORD, findTask, SIZES, TASKS, type Kind, type Task } from "@/lib/tasks";

type Sent = NonNullable<PlayerView["gift"]>["task"];
type Mine = NonNullable<PlayerView["task"]>;

const KINDS: { kind: Kind; label: string }[] = [
  { kind: "quick", label: "Quick" },
  { kind: "creative", label: "Creative" },
];
const Comfort = () => <p className="font-bold text-deep">{COMFORT}</p>;

function Chosen({ id, note, children }: { id: string; note?: string; children?: React.ReactNode }) {
  const task = findTask(id)!;
  return (
    <div className="rounded-2xl bg-mist p-5">
      <p className="font-bold text-deep">{task.kind === "quick" ? "Quick" : "Creative"}{note && ` · ${note}`}</p>
      <p className="mt-1 text-xl font-extrabold leading-snug">{task.text}</p>
      <p className="mt-2">{SIZES[task.size]}</p>
      {children}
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
  kind: Kind; current?: string | null; hide?: string; disabled: boolean; onPick: (task: Task) => void;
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
              onClick={() => onPick(t)}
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

/** For the Santa: one Quick and one Creative task for the person they drew. */
export function SantaTask({ name, likes, sent, pick }: {
  name: string; likes: string[]; sent: Sent; pick: (quick: string, creative: string) => Promise<void>;
}) {
  const [choice, setChoice] = useState({ quick: sent.quick, creative: sent.creative });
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

  async function confirm() {
    if (quick && creative && (await run(() => pick(quick, creative)))) {
      setChanging(false);
      toTop();
    }
    dialog.current?.close();
  }

  return (
    <section ref={top} className="card scroll-mt-4">
      <h2 className="text-2xl">{picking ? `Pick two tasks for ${name}` : `The tasks for ${name}`}</h2>
      <p className="mt-2 mb-4">
        {picking
          ? "Choose one Quick and one Creative. They do whichever they like, from 6 PM on Thursday, and are not told who sent them. If you do not pick, one of each is chosen at random."
          : sent.locked
            ? sent.auto
              ? `You had not picked by 6 PM, so one of each was chosen at random. If ${name} asks for a different one, it shows here.`
              : `These are the tasks they have. If ${name} asks for a different one, it shows here.`
            : "Saved. You can change them until 6 PM on Thursday."}
      </p>
      {picking && likes.length > 0 && <p className="mb-4"><b>{name} likes:</b> {likes.join(", ")}</p>}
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
          <TaskCards
            kind={kind}
            current={choice[kind]}
            disabled={busy}
            onPick={(t) => {
              const next = { ...choice, [t.kind]: t.id };
              setChoice(next);
              // Move on to whichever one is still missing.
              if (t.kind === "quick" && !next.creative) { setKind("creative"); toTop(); }
              else if (t.kind === "creative" && !next.quick) { setKind("quick"); toTop(); }
              else submit.current?.scrollIntoView({ block: "center" });
            }}
          />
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
          {sent.quick && <Chosen id={sent.quick} />}
          {sent.creative && <Chosen id={sent.creative} />}
          {!sent.locked && (
            <button type="button" className="btn-quiet w-full text-deep" onClick={() => setChanging(true)}>Change the tasks</button>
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
          {quick && <Chosen id={quick} />}
          {creative && <Chosen id={creative} />}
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
export function TaskRequest({ name, sent, replace }: { name: string; sent: Sent; replace: (id: string) => Promise<void> }) {
  const kind: Kind = sent.asked.quick ? "quick" : "creative";
  const label = kind === "quick" ? "Quick" : "Creative";
  const [choice, setChoice] = useState<Task | null>(null);
  const { busy, error, run } = useRun();
  const dialog = useRef<HTMLDialogElement>(null);
  const top = useRef<HTMLElement>(null);

  return (
    <section ref={top} className="card scroll-mt-4 border-4 border-emerald">
      <div role="status" className="rounded-2xl bg-deep p-4 text-white">
        <p className="font-bold">New request</p>
        <h2 className="mt-1 text-2xl">{name} would like a different {label} task</h2>
        {sent.asked.quick && sent.asked.creative && <p className="mt-2">They would like a different Creative task too. That one is next.</p>}
      </div>
      <p className="mt-4 mb-4">Pick another one for them. They are not told who you are.</p>
      <Chosen id={sent[kind]!} note="The one they have now" />
      <div className="mt-4"><Comfort /></div>
      <TaskCards
        kind={kind}
        hide={sent[kind]!}
        disabled={busy}
        onPick={(t) => { setChoice(t); dialog.current?.showModal(); }}
      />
      <p role="alert" className="mt-3 font-bold empty:hidden">{error}</p>
      <dialog
        ref={dialog}
        aria-labelledby="replace-task"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl bg-white p-6 text-ink backdrop:bg-ink/70"
      >
        <h3 id="replace-task" className="text-2xl">Send this task to {name}?</h3>
        <div className="mt-4">{choice && <Chosen id={choice.id} />}</div>
        <button
          type="button"
          className="btn mt-5 w-full"
          disabled={busy}
          onClick={async () => {
            if (choice) await run(() => replace(choice.id));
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
      <h2 className="text-2xl">
        {task.skipped ? "Tasks skipped" : task.done ? "Task done. Thank you!" : "Your Santa has a task for you"}
      </h2>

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
            const { id, state } = task[kind];
            return (
              <Chosen key={kind} id={id} note={state === "new" ? "New from your Santa" : undefined}>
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
