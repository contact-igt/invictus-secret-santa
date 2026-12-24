"use client";

import { useEffect, useRef, useState } from "react";
import { NoAi } from "./Info";
import type { PlayerView } from "@/lib/game";
import { COMFORT, TASKS, taskText, type Task } from "@/lib/tasks";

type Sent = NonNullable<PlayerView["gift"]>["task"];
type Mine = NonNullable<PlayerView["task"]>;

const Comfort = () => <p className="font-bold text-deep">{COMFORT}</p>;
const Chosen = ({ id }: { id: string }) => (
  <p className="rounded-2xl bg-mist p-5 text-xl font-extrabold leading-snug">{taskText(id)}</p>
);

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

const KINDS = [
  { kind: "quick", label: "Quick", note: "Under 3 minutes, text only." },
  { kind: "creative", label: "Creative", note: "Under 10 minutes, no photos of people." },
] as const;

function TaskPicker({ current, hide, disabled, onPick }: {
  current?: string | null;
  hide?: string;
  disabled: boolean;
  onPick: (task: Task) => void;
}) {
  const [kind, setKind] = useState<Task["kind"]>(TASKS.find((t) => t.id === current)?.kind ?? "quick");
  const active = KINDS.find((k) => k.kind === kind)!;
  return (
    <div>
      <div role="group" aria-label="Type of task" className="grid grid-cols-2 gap-1 rounded-full bg-mist p-1">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            aria-pressed={k.kind === kind}
            onClick={() => setKind(k.kind)}
            className={`min-h-12 rounded-full text-lg font-bold ${k.kind === kind ? "bg-deep text-white" : "text-deep"}`}
          >
            {k.label}
          </button>
        ))}
      </div>
      <p className="mt-3">{active.note}</p>
      <ul className="mt-3 space-y-3">
        {TASKS.filter((t) => t.kind === kind && t.id !== hide).map((t) => (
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
              {t.id === current && <span className="mt-1 block text-base text-mist">Your pick</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** For the Santa: choose one task for the person they drew. */
export function SantaTask({ name, sent, pick }: { name: string; sent: Sent; pick: (id: string) => Promise<void> }) {
  const [choice, setChoice] = useState<Task | null>(null);
  const [changing, setChanging] = useState(false);
  const { busy, error, run } = useRun();
  const dialog = useRef<HTMLDialogElement>(null);
  const top = useRef<HTMLElement>(null);

  useEffect(() => {
    if (choice) dialog.current?.showModal();
    else dialog.current?.close();
  }, [choice]);

  async function confirm() {
    if (choice && (await run(() => pick(choice.id)))) {
      setChanging(false);
      top.current?.scrollIntoView({ block: "start" });
    }
    setChoice(null);
  }

  const picking = !sent.locked && (!sent.id || changing);
  return (
    <section ref={top} className="card scroll-mt-4">
      <h2 className="text-2xl">{picking ? `Pick a task for ${name}` : `The task for ${name}`}</h2>
      <p className="mt-2 mb-4">
        {picking
          ? "Choose one. They see it from 6 PM on Thursday, and never who sent it. No pick by then means a random Quick task."
          : sent.locked
            ? sent.auto
              ? "You had not picked by 6 PM, so this Quick task was chosen at random."
              : "This is the task you sent. Picking closed at 6 PM."
            : "Saved. You can change it until 6 PM on Thursday. They will never see who sent it."}
      </p>
      <Comfort />
      <div className="mt-4">
        {picking ? (
          <TaskPicker current={sent.id} disabled={busy} onPick={setChoice} />
        ) : (
          <>
            {sent.id && <Chosen id={sent.id} />}
            {!sent.locked && (
              <button type="button" className="btn-quiet mt-4 w-full text-deep" onClick={() => setChanging(true)}>
                Change the task
              </button>
            )}
          </>
        )}
      </div>
      <p role="alert" className="mt-3 font-bold empty:hidden">{error}</p>

      <dialog
        ref={dialog}
        onClose={() => setChoice(null)}
        aria-labelledby="send-task"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl bg-white p-6 text-ink backdrop:bg-ink/70"
      >
        <h3 id="send-task" className="text-2xl">Send this task to {name}?</h3>
        <div className="mt-4">{choice && <Chosen id={choice.id} />}</div>
        <button type="button" className="btn mt-5 w-full" disabled={busy} onClick={confirm}>
          {busy ? "Saving…" : "Send this task"}
        </button>
        <button type="button" className="btn-quiet mt-3 w-full text-deep" disabled={busy} onClick={() => setChoice(null)}>
          Go back
        </button>
      </dialog>
    </section>
  );
}

/** For the person: their own task, which they can change, skip or finish. */
export function MyTask({ task, swap, skip, done }: {
  task: Mine;
  swap: (id: string) => Promise<void>;
  skip: () => Promise<void>;
  done: (done: boolean) => Promise<void>;
}) {
  const [choosing, setChoosing] = useState(false);
  const { busy, error, run } = useRun();
  const top = useRef<HTMLElement>(null);

  return (
    <section ref={top} className="card scroll-mt-4" aria-live="polite">
      <h2 className="text-2xl">
        {choosing ? "Choose a different task" : task.skipped ? "Task skipped" : task.done ? "Task done. Thank you!" : "Your Santa has a task for you"}
      </h2>

      {choosing ? (
        <div className="mt-4 space-y-4">
          <Comfort />
          <TaskPicker
            hide={task.skipped ? undefined : task.id}
            disabled={busy}
            onPick={async (t) => {
              if (await run(() => swap(t.id))) {
                setChoosing(false);
                top.current?.scrollIntoView({ block: "start" });
              }
            }}
          />
          <button type="button" className="btn-quiet w-full text-deep" disabled={busy} onClick={() => setChoosing(false)}>
            Go back
          </button>
        </div>
      ) : task.skipped ? (
        <div className="mt-3 space-y-4">
          <p>That is completely fine. Nobody is told, and you do not need a reason.</p>
          <button type="button" className="btn-quiet w-full text-deep" onClick={() => setChoosing(true)}>
            Choose a task after all
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <Comfort />
          <Chosen id={task.id} />
          {task.done ? (
            <button type="button" className="btn-quiet w-full text-deep" disabled={busy} onClick={() => run(() => done(false))}>
              Not done yet
            </button>
          ) : (
            <>
              <NoAi />
              <p>Post your answer in the team Google Chat by 1 PM IST on Friday 25 December, then press Done.</p>
              <button type="button" className="btn w-full text-lg" disabled={busy} onClick={() => run(() => done(true))}>
                {busy ? "Saving…" : "Done"}
              </button>
              <button type="button" className="btn-quiet w-full text-deep" disabled={busy} onClick={() => setChoosing(true)}>
                Give me a different one
              </button>
              <button type="button" className="btn-quiet w-full text-deep" disabled={busy} onClick={() => run(skip)}>
                Skip
              </button>
              <p className="text-center">Changing or skipping is private. Your Santa, the team and the organiser are not told.</p>
            </>
          )}
        </div>
      )}
      <p role="alert" className="mt-3 font-bold empty:hidden">{error}</p>
    </section>
  );
}
