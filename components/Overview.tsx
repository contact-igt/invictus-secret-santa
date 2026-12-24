import type { PlayerView } from "@/lib/game";

type Row = { label: string; status: string; ok: boolean; target: string };

const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ block: "start" });

function Rows({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <div className="rounded-2xl bg-mist p-4">
      <h3 className="text-lg break-words text-deep">{title}</h3>
      <ul className="mt-2 divide-y divide-deep/15">
        {rows.map((r) => (
          <li key={r.label}>
            {/* A button, not a "#" link: the private link itself lives after the # in the address. */}
            <button
              type="button"
              onClick={() => goTo(r.target)}
              className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left"
            >
              <span className="min-w-0 font-bold break-words">{r.label}</span>
              <Status ok={r.ok}>{r.status}</Status>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Status({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={`shrink-0 rounded-full border-2 border-deep px-3 py-1 text-sm font-bold ${ok ? "bg-deep text-white" : "bg-white text-deep"}`}>
      {ok && "✓ "}{children}
    </span>
  );
}

export const likesStatus = (likes: string[]) => {
  const n = likes.filter((v) => v.trim()).length;
  return { ok: n > 0, status: n ? `${n} added` : "Not added" };
};

function myTasks(task: PlayerView["task"]) {
  // Before 6 PM this never says whether the Santa has picked.
  if (!task) return { ok: false, status: "Opens at 6 PM" };
  if (task.skipped) return { ok: false, status: "Skipped" };
  if (task.done) return { ok: true, status: "Done" };
  if (task.quick.state === "asked" || task.creative.state === "asked") return { ok: false, status: "New one asked for" };
  return { ok: true, status: "Added" };
}

function theirTasks(task: NonNullable<PlayerView["gift"]>["task"]) {
  if (task.asked.quick || task.asked.creative) return { ok: false, status: "New request" };
  if (!task.quick) return { ok: false, status: "Not added" };
  return { ok: true, status: task.auto ? "Added at random" : "Added" };
}

/** What is added and what is not, for the player and for the person they drew. */
export default function Overview({ view }: { view: PlayerView }) {
  const { gift } = view;
  const asked = gift?.task.asked.quick || gift?.task.asked.creative;
  return (
    <section className="card">
      {asked && gift && (
        <button type="button" onClick={() => goTo("their-tasks")} className="mb-5 w-full rounded-2xl bg-deep p-4 text-left text-white">
          <span className="block font-bold">New request</span>
          <span className="mt-1 block text-xl font-extrabold break-words">{gift.name} would like a different task</span>
          <span className="mt-1 block underline">Pick one now</span>
        </button>
      )}
      <h2 className="text-2xl">What is added</h2>
      <div className="mt-4 space-y-4">
        <Rows
          title="You"
          rows={[
            { label: "Your tasks", target: "my-tasks", ...myTasks(view.task) },
            { label: "Your likes", target: "my-likes", ...likesStatus(view.likes) },
          ]}
        />
        {gift && (
          <Rows
            title={`Your person: ${gift.name}`}
            rows={[
              { label: "Their likes", target: "their-likes", ...likesStatus(gift.likes) },
              { label: "Tasks for them", target: "their-tasks", ...theirTasks(gift.task) },
            ]}
          />
        )}
      </div>
    </section>
  );
}
