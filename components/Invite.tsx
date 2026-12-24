"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import GiftBox from "./GiftBox";
import Hero, { Below } from "./Hero";
import PlayerClient from "./PlayerClient";
import { api, ApiFailure } from "@/lib/client";

type Person = { name: string; hasPin: boolean };

const onHash = (update: () => void) => {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
};

/** Reads the secret after "#", which browsers never send in the page request. */
export default function Invite({ children }: { children: ReactNode }) {
  const token = useSyncExternalStore(onHash, () => window.location.hash.slice(1), () => null);
  if (token === null) return <Waiting>{children}</Waiting>;
  return <Greeting key={token} token={token}>{children}</Greeting>;
}

function Waiting({ children }: { children: ReactNode }) {
  return (
    <>
      <Hero>
        <h1 className="mt-5 text-4xl">Finding your box…</h1>
        <div className="w-full max-w-60"><GiftBox open={false} /></div>
      </Hero>
      <Below>{children}</Below>
    </>
  );
}

function Greeting({ token, children }: { token: string; children: ReactNode }) {
  const [person, setPerson] = useState<Person | null>(null);
  const [problem, setProblem] = useState<{ gone: boolean; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api<Person>("/api/player", { token, action: "hello" }).then(
      (p) => live && setPerson(p),
      (e: Error) => live && setProblem({ gone: e instanceof ApiFailure && e.status === 404, text: e.message }),
    );
    return () => { live = false; };
  }, [token, attempt]);

  if (person) return <PlayerClient token={token} {...person}>{children}</PlayerClient>;
  if (!problem) return <Waiting>{children}</Waiting>;
  return (
    <>
      <Hero>
        <h1 className="mt-10 text-3xl">{problem.gone ? "This link does not work" : "Your box did not load"}</h1>
        <p className="mt-4 text-lg">
          {problem.gone
            ? "Check that you opened the whole link. The organiser may also have sent you a newer one."
            : problem.text}
        </p>
        {!problem.gone && (
          <button className="btn mt-5" onClick={() => { setProblem(null); setAttempt(attempt + 1); }}>Try again</button>
        )}
      </Hero>
      <Below>{children}</Below>
    </>
  );
}
