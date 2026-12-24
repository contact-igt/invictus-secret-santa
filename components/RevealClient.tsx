"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Confetti from "@/components/Confetti";
import GiftBox from "@/components/GiftBox";
import Snow from "@/components/Snow";
import { api, ApiFailure } from "@/lib/client";
import type { StageView } from "@/lib/game";

type Move = { action: "first" | "repick" | "reveal" | "next"; first?: string; turn?: number };

export default function RevealClient({ initial }: { initial: StageView }) {
  const [view, setView] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; signIn: boolean } | null>(null);
  const [finished, setFinished] = useState(false);

  async function send(move?: Move) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setView(await api<StageView>("/api/reveal", move));
    } catch (e) {
      setError({
        text: e instanceof ApiFailure ? e.message : "Could not reach the server. Please try again.",
        signIn: e instanceof ApiFailure && e.status === 401,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-svh flex-col overflow-hidden bg-deep text-white">
      <Snow />
      <header className="relative z-10 flex items-center justify-between gap-4 px-5 py-4 sm:px-10">
        <p className="font-bold">Invictus Secret Santa</p>
        <div className="flex items-center gap-4">
          {view.status === "stage" && (
            <p className="whitespace-nowrap text-mist">{view.turn + 1} of {view.total}</p>
          )}
          <FullscreenButton />
        </div>
      </header>

      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-5 pb-6 sm:px-10">
        {view.status === "closed" && (
          <div className="max-w-2xl text-center">
            <h1 className="text-balance text-4xl font-extrabold leading-tight sm:text-6xl">The reveal is still closed</h1>
            <p className="mt-5 text-lg text-mist">Press “Open the reveal” in admin, then come back here.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/admin" className="btn">Go to admin</Link>
              <button type="button" className="btn-quiet" disabled={busy} onClick={() => send()}>
                {busy ? "Checking…" : "Check again"}
              </button>
            </div>
          </div>
        )}

        {view.status === "pick" && (
          <div className="w-full max-w-5xl text-center">
            <h1 className="text-balance text-4xl font-extrabold leading-tight sm:text-6xl">Who goes first?</h1>
            <p className="mt-4 text-lg text-mist">After that, each Santa we find is next on stage.</p>
            <ul className="mt-8 flex flex-wrap justify-center gap-3">
              {view.people.map((p) => (
                <li key={p.id} className="max-w-full">
                  <button
                    type="button"
                    className="btn-quiet max-w-full break-words sm:text-xl"
                    disabled={busy}
                    onClick={() => send({ action: "first", first: p.id })}
                  >
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {view.status === "stage" && (finished ? (
          <div className="max-w-3xl text-center">
            <h1 className="text-balance text-4xl font-extrabold leading-tight sm:text-6xl">
              That’s every Santa found. Thank you, everyone!
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-pretty text-lg text-mist sm:text-2xl">
              Is your Santa in another city? Open your own link and add your delivery address. Only your Santa will see it.
            </p>
            <button type="button" className="btn-quiet mt-8" onClick={() => setFinished(false)}>Back to the last box</button>
          </div>
        ) : (
          <Turn key={view.turn} view={view} busy={busy} send={send} finish={() => setFinished(true)} />
        ))}

        <div aria-live="assertive" className="mt-4 text-center empty:hidden">
          {error && (
            <p className="rounded-xl bg-white px-4 py-3 font-semibold text-ink">
              {error.text}{" "}
              {error.signIn && <Link href="/admin" className="underline underline-offset-4">Sign in</Link>}
            </p>
          )}
        </div>
      </div>
      {view.status === "stage" && view.santa && !finished && <Confetti key={view.turn} />}
    </main>
  );
}

function Turn({ view, busy, send, finish }: {
  view: Extract<StageView, { status: "stage" }>;
  busy: boolean;
  send: (move: Move) => void;
  finish: () => void;
}) {
  // Guesses are spoken on the call. These markers only help everyone keep count.
  const [guesses, setGuesses] = useState([false, false]);
  const { turn, total, person, santa } = view;

  return (
    <div className="grid w-full max-w-6xl items-center gap-6 md:grid-cols-[1.15fr_1fr] md:gap-12">
      <div className="min-w-0 text-center md:text-left">
        <h1 className="text-balance break-words text-4xl font-extrabold leading-[1.1] sm:text-6xl lg:text-7xl">
          Who is {person}’s Secret Santa?
        </h1>
        <p aria-live="polite" className="mt-5 min-h-8 break-words text-xl font-semibold text-mist sm:text-2xl">
          {santa ? `It’s ${santa}!` : "Two guesses. Say them out loud."}
        </p>

        {!santa && (
          <div className="mt-6 flex justify-center gap-3 md:justify-start">
            {guesses.map((used, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={used}
                onClick={() => setGuesses((g) => g.map((v, n) => (n === i ? !v : v)))}
                className={`min-h-12 rounded-full border-2 px-5 font-bold ${used ? "border-mist bg-mist text-deep" : "border-mist text-mist"}`}
              >
                {used ? `Guess ${i + 1} used` : `Guess ${i + 1}`}
              </button>
            ))}
          </div>
        )}

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3 md:justify-start">
          {!santa && (
            <button type="button" className="btn sm:text-xl" disabled={busy} onClick={() => send({ action: "reveal", turn })}>
              {busy ? "Opening…" : "Reveal"}
            </button>
          )}
          {!santa && turn === 0 && (
            <button type="button" className="btn-quiet" disabled={busy} onClick={() => send({ action: "repick" })}>
              Change who goes first
            </button>
          )}
          {santa && turn + 1 < total && (
            <button type="button" className="btn max-w-full break-words sm:text-xl" disabled={busy} onClick={() => send({ action: "next", turn })}>
              Next: {santa}
            </button>
          )}
          {santa && turn + 1 === total && (
            <button type="button" className="btn sm:text-xl" onClick={finish}>Finish</button>
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-[min(20rem,48svh)] md:max-w-[min(30rem,64svh)]">
        <GiftBox open={Boolean(santa)} busy={busy && !santa}><strong className="text-3xl font-extrabold leading-tight text-deep md:text-5xl">{santa}</strong></GiftBox>
      </div>
    </div>
  );
}

function FullscreenButton() {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const update = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  const toggle = () => {
    const change = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen?.();
    change?.catch(() => {});
  };
  return (
    <button type="button" onClick={toggle} className="hidden min-h-11 px-2 text-sm text-mist underline underline-offset-4 md:block">
      {full ? "Exit full screen" : "Full screen"}
    </button>
  );
}
