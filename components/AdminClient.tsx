"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { api, ApiFailure } from "@/lib/client";
import type { AdminView } from "@/lib/game";

type LockedPerson = Extract<AdminView, { locked: true }>["people"][number];
/** Runs an admin action. Resolves to true when it worked. */
type Act = (body: Record<string, unknown>, done?: string) => Promise<boolean>;

const noSubscribe = () => () => {};
const isLocalHost = () => ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

const inviteLink = (path: string) => window.location.origin + path;
const inviteMessage = (p: LockedPerson) =>
  `Hi ${p.name}! 💚 You're in the Invictus Secret Santa.

Open your box by Thursday 5 PM, pick two tasks for your person by 6 PM, and add three things you like by 7 PM:
${inviteLink(p.path)}

You'll choose a 4-digit PIN. Keep the link and PIN to yourself.
Maximum budget: ₹500. Reveal: Saturday 10:30 AM IST on Google Meet. ❄️`;

export function AdminClient({ initial }: { initial: AdminView | null }) {
  const [view, setView] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // Any newer request makes an older refresh stale, so it cannot overwrite fresh state.
  const latest = useRef(0);
  const signedIn = view !== null;

  const act = useCallback<Act>(async (body, done = "") => {
    const mine = ++latest.current;
    setBusy(true);
    setNote("");
    try {
      const next = await api<AdminView>("/api/admin", body);
      if (mine === latest.current) setView(body.action === "signOut" ? null : next);
      setNote(done);
      return true;
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 401) setView(null);
      setNote(e instanceof Error ? e.message : "Something went wrong. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    const refresh = async () => {
      if (document.hidden) return;
      const mine = ++latest.current;
      try {
        const next = await api<AdminView>("/api/admin");
        if (mine === latest.current) setView(next);
      } catch (e) {
        if (e instanceof ApiFailure && e.status === 401 && mine === latest.current) setView(null);
      }
    };
    const timer = setInterval(refresh, 20_000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [signedIn]);

  return (
    <div className="min-h-svh bg-mist text-ink">
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pt-8 pb-28">
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-deep">Invictus Secret Santa</p>
            <h1 className="text-3xl font-extrabold tracking-tight text-deep">Organiser</h1>
          </div>
          {signedIn && (
            <button className="btn-quiet shrink-0 text-deep" disabled={busy} onClick={() => act({ action: "signOut" })}>
              Sign out
            </button>
          )}
        </header>

        {!view && <SignIn act={act} busy={busy} />}
        {view && !view.locked && <PeopleEditor people={view.people} act={act} busy={busy} />}
        {view?.locked && <Locked view={view} act={act} busy={busy} say={setNote} />}
        {view && (
          <TypedConfirm
            title="Delete all data"
            detail="Wipes every name, link, PIN, like, address and pair. This cannot be undone. The list goes back to the starting names."
            word="DELETE"
            button="Delete all data"
            busy={busy}
            onConfirm={() => act({ action: "deleteAll", confirm: "DELETE" }, "All data is deleted.")}
          />
        )}
      </main>

      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-10 flex justify-center p-4">
        {note && (
          <p className="pointer-events-auto flex max-w-md items-center gap-3 rounded-xl bg-ink py-2 pr-2 pl-4 text-sm font-semibold text-white">
            <span>{note}</span>
            <button className="min-h-11 rounded-lg px-3 text-emerald" onClick={() => setNote("")}>
              Close
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

function SignIn({ act, busy }: { act: Act; busy: boolean }) {
  const [password, setPassword] = useState("");
  return (
    <form
      className="card flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        act({ action: "signIn", password });
      }}
    >
      <label htmlFor="password" className="font-bold">Organiser password</label>
      <input
        id="password" type="password" autoComplete="current-password" required className="field w-full"
        value={password} onChange={(e) => setPassword(e.target.value)}
      />
      <button className="btn" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

function PeopleEditor({ people, act, busy }: { people: { id: string; name: string }[]; act: Act; busy: boolean }) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  return (
    <>
      <section className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-bold">Who is playing ({people.length})</h2>
          <p className="text-sm">Check the names first. The list locks when you shuffle.</p>
        </div>
        <ul className="divide-y divide-deep/15">
          {people.map((p) => (
            <li key={p.id} className="py-2">
              {editing?.id === p.id ? (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await act({ action: "rename", ...editing })) setEditing(null);
                  }}
                >
                  <input
                    aria-label={`New name for ${p.name}`} autoFocus required maxLength={40}
                    className="field min-w-0 flex-1 basis-40"
                    value={editing.name} onChange={(e) => setEditing({ id: p.id, name: e.target.value })}
                  />
                  <button className="btn" disabled={busy}>Save</button>
                  <button type="button" className="btn-quiet" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <div className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 font-semibold break-words">{p.name}</span>
                  <button
                    className="min-h-11 px-2 text-sm font-semibold text-deep underline underline-offset-4"
                    aria-label={`Rename ${p.name}`} disabled={busy} onClick={() => setEditing(p)}
                  >
                    Rename
                  </button>
                  <button
                    className="min-h-11 px-2 text-sm font-semibold text-deep underline underline-offset-4"
                    aria-label={`Remove ${p.name}`} disabled={busy}
                    onClick={() => act({ action: "remove", id: p.id }, `${p.name} is off the list.`)}
                  >
                    Remove
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <form
          className="flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act({ action: "add", name })) setName("");
          }}
        >
          <label htmlFor="add-name" className="text-sm font-bold">Add a person</label>
          <div className="flex gap-2">
            <input
              id="add-name" required maxLength={40} autoComplete="off" className="field min-w-0 flex-1"
              value={name} onChange={(e) => setName(e.target.value)}
            />
            <button className="btn-quiet text-deep" disabled={busy}>Add</button>
          </div>
        </form>
      </section>
      <button
        className="btn w-full text-lg" disabled={busy || people.length < 3}
        onClick={() => act({ action: "shuffle" }, "Shuffled and locked. Send each person their link.")}
      >
        {busy ? "Working…" : "Shuffle and lock"}
      </button>
      {people.length < 3 && <p className="text-sm">Add at least three people to shuffle.</p>}
    </>
  );
}

function Locked({ view, act, busy, say }: {
  view: Extract<AdminView, { locked: true }>; act: Act; busy: boolean; say: (note: string) => void;
}) {
  const [editFirst, setEditFirst] = useState(false);
  const local = useSyncExternalStore(noSubscribe, isLocalHost, () => false);
  const total = view.people.length;
  const opened = view.people.filter((p) => p.opened).length;
  const liked = view.people.filter((p) => p.likes).length;
  return (
    <>
      {local && (
        <p className="rounded-xl border border-deep/30 p-4 text-sm font-semibold">
          This is the local copy. These links only work on this Mac, so do not send them out yet.
        </p>
      )}
      <section className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-bold">Tasks to approve ({view.customs.length})</h2>
          <p className="mt-1">
            Santas can write their own task in place of a Quick or Creative one. You see only the words, not who wrote it or who it is for. You are playing too, so one may be for you.
          </p>
        </div>
        {view.customs.length === 0 && <p className="font-semibold text-deep">Nothing is waiting.</p>}
        <ul className="flex flex-col gap-3">
          {view.customs.map((c) => (
            <li key={c.id} className="rounded-2xl bg-mist p-4">
              <p className="text-lg font-bold break-words">{c.text}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn" disabled={busy} onClick={() => act({ action: "decideTask", id: c.id, approve: true }, "Approved. Their person can see it from 6 PM on Thursday.")}>
                  Approve
                </button>
                <button className="btn-quiet bg-white text-deep" disabled={busy} onClick={() => act({ action: "decideTask", id: c.id, approve: false }, "Declined. The Santa can write another one.")}>
                  Decline
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-bold">Invite links</h2>
          <p className="mt-1 text-lg font-semibold text-deep">
            {opened} of {total} opened, {liked} of {total} added likes
          </p>
          {view.tasksDone > 0 && (
            <p className="text-lg font-semibold text-deep">
              {view.tasksDone} {view.tasksDone === 1 ? "task" : "tasks"} done
            </p>
          )}
          <p className="mt-2 text-sm">
            You are playing too, so the pairs stay hidden from you. Send each person only their own link, and reset a
            link only when that person asks you to.
          </p>
        </div>
        <ul className="divide-y divide-deep/15">
          {view.people.map((p) => <Invite key={p.id} person={p} act={act} busy={busy} say={say} />)}
        </ul>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="text-xl font-bold">Reveal stage</h2>
        <p className="text-sm">
          {view.revealOpen
            ? "The stage is open. Share that page on Google Meet."
            : "The stage is closed. Open it when everyone is on the call."}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            className={view.revealOpen ? "btn-quiet" : "btn"} disabled={busy}
            onClick={() => act({ action: "revealOpen", open: !view.revealOpen })}
          >
            {view.revealOpen ? "Close the reveal" : "Open the reveal"}
          </button>
          {view.revealOpen && <a className="btn" href="/reveal" target="_blank">Go to the stage</a>}
        </div>
      </section>

      <TypedConfirm
        title="Reshuffle everything"
        detail="Makes new pairs and new links. Every old link and PIN stops working, and everyone's likes and tasks are cleared."
        word="RESHUFFLE"
        button={editFirst ? "Cancel the draw and edit the list" : "Reshuffle everything"}
        busy={busy}
        onConfirm={() =>
          act(
            { action: "reshuffle", confirm: "RESHUFFLE", editFirst },
            editFirst ? "The draw is cancelled. Edit the list, then shuffle." : "Reshuffled. Send everyone their new link.",
          )
        }
      >
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox" className="size-5 accent-deep"
            checked={editFirst} onChange={(e) => setEditFirst(e.target.checked)}
          />
          Let me edit the list first
        </label>
      </TypedConfirm>
    </>
  );
}

function Invite({ person, act, busy, say }: {
  person: LockedPerson; act: Act; busy: boolean; say: (note: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [fallback, setFallback] = useState("");

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      setFallback("");
      say(done);
    } catch {
      setFallback(text);
      say("Copying is blocked here. Select the text and copy it.");
    }
  }

  return (
    <li className="flex flex-col gap-3 py-4">
      <div>
        <h3 className="text-lg font-bold break-words">{person.name}</h3>
        <p className="flex flex-wrap gap-x-4 text-sm">
          <Status done={person.opened} yes="Box opened" no="Box not opened" />
          <Status done={person.likes} yes="Likes added" no="No likes yet" />
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          className="btn" aria-label={`Copy message for ${person.name}`}
          onClick={() => copy(inviteMessage(person), `Message for ${person.name} copied.`)}
        >
          Copy message
        </button>
        <button
          className="btn-quiet" aria-label={`Copy link for ${person.name}`}
          onClick={() => copy(inviteLink(person.path), `Link for ${person.name} copied.`)}
        >
          Copy link
        </button>
        {!confirming && (
          <button className="btn-quiet" aria-label={`Reset link for ${person.name}`} onClick={() => setConfirming(true)}>
            Reset link
          </button>
        )}
      </div>
      {fallback && (
        <textarea
          readOnly rows={6} className="field w-full" aria-label={`Text to copy for ${person.name}`}
          value={fallback} onFocus={(e) => e.target.select()}
        />
      )}
      {confirming && (
        <div className="rounded-xl bg-mist p-4">
          <p className="text-sm font-semibold">
            Give {person.name} a new link? The old link and PIN stop working. The pairs stay the same.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="btn" disabled={busy}
              onClick={async () => {
                if (await act({ action: "resetLink", id: person.id }, `${person.name} has a new link. Send it to them.`)) {
                  setConfirming(false);
                  setFallback("");
                }
              }}
            >
              Yes, reset it
            </button>
            <button className="btn-quiet" onClick={() => setConfirming(false)}>Keep it</button>
          </div>
        </div>
      )}
    </li>
  );
}

function Status({ done, yes, no }: { done: boolean; yes: string; no: string }) {
  return (
    <span className={done ? "font-bold text-deep" : "text-ink/70"}>
      <span aria-hidden>{done ? "✓ " : "○ "}</span>
      {done ? yes : no}
    </span>
  );
}

function TypedConfirm({ title, detail, word, button, busy, onConfirm, children }: {
  title: string; detail: string; word: string; button: string; busy: boolean;
  onConfirm: () => Promise<boolean>; children?: React.ReactNode;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <details className="card" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer font-bold">{title}</summary>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (typed.trim() === word && (await onConfirm())) {
            setTyped("");
            setOpen(false);
          }
        }}
      >
        <p className="text-sm">{detail}</p>
        {children}
        <label htmlFor={id} className="text-sm font-bold">Type {word} to confirm</label>
        <input
          id={id} autoComplete="off" autoCapitalize="characters" spellCheck={false} className="field w-full"
          value={typed} onChange={(e) => setTyped(e.target.value)}
        />
        <button className="btn" disabled={busy || typed.trim() !== word}>{busy ? "Working…" : button}</button>
      </form>
    </details>
  );
}
