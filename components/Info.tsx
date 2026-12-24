import { NO_AI } from "@/lib/tasks";

const TIMELINE = [
  { day: "Thursday 24 December", items: [["By 5 PM", "Open your box"], ["By 6 PM", "Pick two tasks for your person"], ["From 6 PM", "See the tasks your Santa sent you"], ["By 7 PM", "Add your three likes"]] },
  { day: "Friday 25 December", items: [["By 1 PM", "Finish one task and post it on Discord"], ["By 3 PM", "Have your gift chosen"]] },
  { day: "Saturday 26 December", items: [["10:30 AM IST", "Reveal on Google Meet"]] },
];

const RULES = [
  "You buy for one person only: the name in your box.",
  "Tell nobody who you drew, and do not share your link or PIN.",
  "No swaps. If there is a genuine problem, tell the organiser before 6 PM today (Thursday).",
  "Maximum budget is ₹500. A handmade gift that costs nothing counts just as much.",
  "Make it personal: something chosen for them, something handmade, or an hour helping them learn something.",
  "No gift cards, vouchers or cash. Avoid digital gifts. If you do go digital, make it yourself.",
  "Same office: give it in person. Another city: show a photo at the reveal, then get their address and courier or order it to them.",
  "Keep it kind and office-friendly. No alcohol, and no jokes about looks, religion or personal life.",
  "Add a short note with one thing you appreciate about them.",
  "Taking part is optional. Tell the organiser before you open your box.",
  "Tasks are optional. You can ask your Santa for a different one, or skip privately.",
  "Santas send two tasks, one Quick and one Creative. Do whichever you like. One is enough.",
  "Santas can write their own Quick or Creative task. It is given only after the organiser approves it. The organiser sees only the words, not who wrote it or who it is for.",
  "In your own task, leave out names and hints about who you are, anything about home, family, looks or religion, and photos of people.",
];

export default function Info() {
  return (
    <>
      <section className="card">
        <h2 className="text-2xl">Timeline</h2>
        {TIMELINE.map(({ day, items }) => (
          <div key={day} className="mt-5">
            <h3 className="text-base text-deep">{day}</h3>
            <dl className="mt-2 divide-y divide-deep/15">
              {items.map(([time, what]) => (
                <div key={time} className="grid grid-cols-[7rem_1fr] py-2.5">
                  <dt className="font-bold">{time}</dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </section>
      <section className="card">
        <h2 className="text-2xl">Rules</h2>
        <ol className="mt-4 space-y-3.5">
          {RULES.map((rule, i) => (
            <li key={rule} className="grid grid-cols-[2rem_1fr] leading-relaxed">
              <span className="font-extrabold text-deep">{i + 1}</span>
              {rule}
            </li>
          ))}
        </ol>
        <NoAi className="mt-6" />
      </section>
    </>
  );
}

export const NoAi = ({ className = "" }: { className?: string }) => (
  <aside className={`rounded-2xl bg-deep p-4 text-white ${className}`}>
    <p className="font-extrabold">No AI, please</p>
    <p className="mt-1 leading-relaxed">{NO_AI}</p>
  </aside>
);
