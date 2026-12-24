"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import GiftBox from "./GiftBox";
import Hero, { Below } from "./Hero";
import Overview, { addressStatus, likesStatus, needsAnswer, ORG_ADDRESS, Status } from "./Overview";
import RevealCountdown from "./RevealCountdown";
import { MyTask, SantaTask, TaskRequest } from "./Tasks";
import { api, ApiFailure } from "@/lib/client";
import type { PlayerView } from "@/lib/game";
import type { Kind } from "@/lib/tasks";

type Props = { token: string; name: string; hasPin: boolean; children: ReactNode };

export default function PlayerClient({ token, name, hasPin, children }: Props) {
  // Kept in memory only, so every new visit asks for the PIN.
  const [session, setSession] = useState<string | null>(null);
  const [view, setView] = useState<PlayerView | null>(null);
  const [pinSet, setPinSet] = useState(hasPin);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");

  const send = useCallback(
    async (action: string, extra: object = {}) => {
      try {
        const r = await api<{ view: PlayerView }>("/api/player", { token, session, action, ...extra });
        setView(r.view);
        setError("");
      } catch (e) {
        if (e instanceof ApiFailure && e.status === 401) {
          setSession(null);
          setView(null);
        }
        throw e;
      }
    },
    [token, session],
  );

  // Pick up new likes, a task or an address while the page is open.
  useEffect(() => {
    if (!session) return;
    const refresh = () => {
      if (document.visibilityState === "visible") send("view").catch(() => {});
    };
    document.addEventListener("visibilitychange", refresh);
    const timer = setInterval(refresh, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
    };
  }, [session, send]);

  const wants = view?.gift?.task.asked;
  const asked = Boolean(wants?.quick || wants?.creative);
  const unanswered = view?.gift ? needsAnswer(view.gift.task) : false;
  // Shows in the browser tab too, for a Santa who has the page open in the background.
  useEffect(() => {
    if (!unanswered) return;
    const title = document.title;
    document.title = `(1) New request · ${title}`;
    return () => { document.title = title; };
  }, [unanswered]);

  async function openBox() {
    setOpening(true);
    try {
      await send("open");
    } catch (e) {
      setError((e as Error).message);
    }
    setOpening(false);
  }

  if (!session || !view)
    return (
      <>
        <Hero>
          <h1 className="mt-5 text-4xl">Hi {name}</h1>
          <div className="w-full max-w-60"><GiftBox open={false} /></div>
          <RevealCountdown />
          <PinForm
            key={String(pinSet)}
            token={token}
            first={!pinSet}
            notice={error}
            onDone={(r) => {
              window.scrollTo(0, 0);
              setPinSet(true);
              setSession(r.session);
              setView(r.view);
              setError("");
            }}
          />
        </Hero>
        <Below>{children}</Below>
      </>
    );

  const gift = view.gift;
  const writeOwn = (kind: Kind, text: string) => send("ownTask", { kind, text });
  return (
    <>
      <Hero>
        <h1 className="mt-5 text-3xl">{gift ? "Your box is open" : `${name}, your box is ready`}</h1>
        <div className="mt-2 w-full max-w-80">
          <GiftBox open={Boolean(gift)} busy={opening}>
            {gift && (
              <>
                <span className="font-bold text-deep">You are gifting</span>
                <strong className="mt-1 text-3xl font-extrabold leading-tight">{gift.name}</strong>
              </>
            )}
          </GiftBox>
        </div>
        <div aria-live="polite" className="mt-4 w-full">
          {gift ? (
            <p className="text-lg">Keep this name to yourself until the reveal.</p>
          ) : (
            <>
              <button className="btn w-full max-w-80 text-lg" onClick={openBox} disabled={opening}>
                {opening ? "Opening…" : "Open my box"}
              </button>
              <p className="mt-4">Taking part is optional. If you would rather not, tell the organiser before you open it.</p>
              {error && <p className="mt-3 font-bold">{error}</p>}
            </>
          )}
        </div>
        <RevealCountdown />
      </Hero>
      <Below>
        <Overview view={view} />
        <Group title="You">
          <div id="my-tasks" className="scroll-mt-4">
            {view.task ? (
              <MyTask
                task={view.task}
                ask={(kind) => send("askTask", { kind })}
                skip={() => send("skipTask")}
                done={(done) => send("doneTask", { done })}
              />
            ) : (
              <section className="card">
                <h3 className="text-2xl">Your tasks</h3>
                <p className="mt-2">The tasks from your Santa appear here at 6 PM on Thursday.</p>
              </section>
            )}
          </div>
          <LikesForm saved={view.likes} save={(likes) => send("likes", { likes })} />
        </Group>
        <Group title="Address Section">
          <AddressForm saved={view.address} save={(address) => send("address", { address })} />
        </Group>
        {gift && (
          <Group title={`Your person: ${gift.name}`}>
            <section id="their-likes" className="card scroll-mt-4">
              <CardTitle title={`What ${gift.name} likes`} {...likesStatus(gift.likes)} />
              {gift.likes.length ? (
                <ul className="mt-4 list-disc space-y-2 pl-5 marker:text-emerald">
                  {gift.likes.map((like, i) => <li key={i} className="break-words">{like}</li>)}
                </ul>
              ) : (
                <p className="mt-3">{gift.name} has not added any likes yet. They show here as soon as they do.</p>
              )}
              {gift.address && (
                <>
                  <h4 className="mt-6 text-lg font-extrabold">Delivery address</h4>
                  <p className="mt-2 whitespace-pre-wrap break-words">{gift.address}</p>
                </>
              )}
            </section>
            <div id="their-tasks" className="scroll-mt-4">
              {asked ? (
                <TaskRequest name={gift.name} sent={gift.task} replace={(task) => send("replaceTask", { task })} write={writeOwn} />
              ) : (
                <SantaTask name={gift.name} sent={gift.task} pick={(quick, creative) => send("pickTasks", { quick, creative })} write={writeOwn} />
              )}
            </div>
          </Group>
        )}
        {children}
      </Below>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 pt-6">
      <h2 className="border-b-4 border-emerald pb-2 text-3xl break-words text-deep">{title}</h2>
      {children}
    </section>
  );
}

function CardTitle({ title, ok, status }: { title: string; ok: boolean; status: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="min-w-0 text-2xl break-words">{title}</h3>
      <Status ok={ok}>{status}</Status>
    </div>
  );
}

function PinForm({ token, first, notice, onDone }: {
  token: string;
  first: boolean;
  notice: string;
  onDone: (r: { session: string; view: PlayerView }) => void;
}) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(notice);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pin.length !== 4) return setError("Enter four digits.");
    setBusy(true);
    try {
      onDone(await api("/api/player", { token, action: first ? "setPin" : "unlock", pin }));
    } catch (err) {
      setError((err as Error).message);
      setPin("");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 w-full max-w-80">
      <label htmlFor="pin" className="text-lg font-bold">{first ? "Choose a 4-digit PIN" : "Enter your PIN"}</label>
      <p id="pin-help" className="mt-1">
        {first ? "You will need it each time you come back." : "Forgot it? Ask the organiser to reset your link."}
      </p>
      <input
        id="pin"
        className="field mt-4 text-center text-3xl font-extrabold tracking-[.5em]"
        style={first ? undefined : ({ WebkitTextSecurity: "disc" } as React.CSSProperties)}
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
        aria-describedby="pin-help pin-error"
      />
      <button className="btn mt-3 w-full" disabled={busy}>{busy ? "Checking…" : first ? "Save PIN" : "Continue"}</button>
      <p id="pin-error" role="alert" className="mt-3 font-bold">{error}</p>
    </form>
  );
}

/** Shared save button with its own progress and result message. */
function useSave(save: () => Promise<void>) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus("");
    try {
      await save();
      setStatus("Saved.");
    } catch (err) {
      setStatus((err as Error).message);
    }
    setBusy(false);
  }
  return { submit, busy, status, clear: () => setStatus("") };
}

const IDEAS = [
  "Coffee", "Tea", "Chocolate", "Books", "Plants", "Stationery",
  "Music", "Cricket", "Puzzles", "Board games", "Baking", "Desk toys",
];

function LikesForm({ saved, save }: { saved: string[]; save: (likes: string[]) => Promise<void> }) {
  const [likes, setLikes] = useState([0, 1, 2].map((i) => saved[i] ?? ""));
  const { submit, busy, status, clear } = useSave(() => save(likes));
  const hints = ["Filter coffee", "Mystery novels", "Desk plants"];
  const free = likes.findIndex((v) => !v.trim());
  return (
    <form id="my-likes" className="card scroll-mt-4" onSubmit={submit}>
      <CardTitle title="Your likes" {...likesStatus(saved)} />
      <p className="mt-2">Three things you like. Only your own Santa sees them. Add them by 7 PM on Thursday.</p>
      <div className="mt-4 rounded-2xl border-[3px] border-emerald bg-mist p-4">
        <p className="text-lg font-extrabold">Two ways to add</p>
        <p className="mt-1"><b>Type your own</b> in the boxes, or <b>tap an idea</b> below them. You can mix both. Then press Save.</p>
      </div>
      <p className="mt-5 text-lg font-bold">Type your own</p>
      <div className="mt-2 space-y-3">
        {likes.map((like, i) => (
          <input
            key={i}
            className="field"
            aria-label={`Like ${i + 1}`}
            placeholder={`Type here, like: ${hints[i]}`}
            maxLength={120}
            value={like}
            onChange={(e) => {
              setLikes(likes.map((v, j) => (j === i ? e.target.value : v)));
              clear();
            }}
          />
        ))}
      </div>
      <p className="mt-5 text-lg font-bold">Or tap an idea to add it</p>
      {free < 0 && <p className="mt-1">All three boxes are full. Clear a box to add something else.</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {IDEAS.map((idea) => {
          const used = likes.includes(idea);
          return (
            <button
              key={idea}
              type="button"
              aria-pressed={used}
              disabled={!used && free < 0}
              onClick={() => {
                setLikes(likes.map((v, j) => (used ? (v === idea ? "" : v) : j === free ? idea : v)));
                clear();
              }}
              className={`min-h-11 rounded-full border-2 px-4 font-bold disabled:opacity-40 ${used ? "border-deep bg-deep text-white" : "border-deep/25 text-deep"}`}
            >
              {idea}
            </button>
          );
        })}
      </div>
      <button className="btn mt-5 w-full" disabled={busy}>{busy ? "Saving…" : "Save my likes"}</button>
      <p role="status" className="mt-3 text-center font-bold text-deep empty:hidden">{status}</p>
    </form>
  );
}

function AddressForm({ saved, save }: { saved: string; save: (address: string) => Promise<void> }) {
  const [optIn, setOptIn] = useState(saved !== ORG_ADDRESS);
  const [address, setAddress] = useState(saved === ORG_ADDRESS ? "" : saved);
  const { submit, busy, status, clear } = useSave(() => save(optIn ? address : ORG_ADDRESS));
  return (
    <form id="my-address" className="card scroll-mt-4" onSubmit={submit}>
      <CardTitle title="Your delivery address" {...addressStatus(saved)} />
      <p className="mt-2">
        Choose whether to share your personal delivery address or use the organisation address.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2" role="group" aria-label="Address preference">
        <button
          type="button"
          aria-pressed={optIn}
          onClick={() => {
            setOptIn(true);
            clear();
          }}
          className={`min-h-11 rounded-full border-2 px-4 font-bold ${optIn ? "border-deep bg-deep text-white" : "border-deep/25 text-deep"}`}
        >
          Opt in
        </button>
        <button
          type="button"
          aria-pressed={!optIn}
          onClick={() => {
            setOptIn(false);
            clear();
          }}
          className={`min-h-11 rounded-full border-2 px-4 font-bold ${!optIn ? "border-deep bg-deep text-white" : "border-deep/25 text-deep"}`}
        >
          Opt out
        </button>
      </div>
      {optIn ? (
        <textarea
          className="field mt-4 min-h-32"
          aria-label="Delivery address and phone number"
          placeholder="Full address, postcode and phone number"
          maxLength={500}
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            clear();
          }}
        />
      ) : (
        <div className="mt-4 rounded-2xl border-[3px] border-emerald bg-mist p-4">
          <p className="font-bold text-deep">Organisation address selected</p>
          <p className="mt-1">
            We will keep the organisation&apos;s address as your delivery address. Once your gift is received, the
            organisation will arrange delivery to your address.
          </p>
        </div>
      )}
      <button className="btn mt-4 w-full" disabled={busy}>
        {busy ? "Saving…" : optIn ? "Save my address" : "Save preference"}
      </button>
      <p role="status" className="mt-3 text-center font-bold text-deep empty:hidden">{status}</p>
    </form>
  );
}
