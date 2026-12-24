/** The same list for everyone. Nothing here can be typed in, only chosen. */
export type Task = { id: string; kind: "quick" | "creative"; text: string };

const QUICK = [
  "Describe your job using only five emojis.",
  "Write your work week as a movie title.",
  "Thank one teammate for something specific they did this year.",
  "Share one work shortcut or tool that saves you time.",
  "Recommend one book, film, song or show in a single line.",
  "Give two options for the team to vote on, such as tea or coffee.",
  "Write a one-line New Year wish for the whole team.",
];
const CREATIVE = [
  "Write a funny ad headline for an ordinary object, such as a stapler.",
  "Write a two-line poem about Monday mornings.",
  "Draw a Christmas tree using only keyboard characters.",
  "Make a small decoration from desk items and share a photo of the decoration only.",
  "Invent a new Invictus team holiday: give it a name and one rule.",
  "Write a four-line Christmas story that includes the word “deadline”.",
  "Sketch a festive Invictus mascot on paper and share a photo of the sketch only.",
];

export const TASKS: Task[] = [
  ...QUICK.map((text, i) => ({ id: `q${i + 1}`, kind: "quick" as const, text })),
  ...CREATIVE.map((text, i) => ({ id: `c${i + 1}`, kind: "creative" as const, text })),
];
export const taskText = (id: string) => TASKS.find((t) => t.id === id)?.text ?? "";

/** Santas can pick until this moment, and tasks appear from it. */
export const PICK_UNTIL = Date.parse("2026-12-24T18:00:00+05:30");

export const COMFORT = "Share only what you are comfortable with. You can change or skip this at any time.";
export const NO_AI =
  "Please don’t use ChatGPT or any other AI for this. Use your own brain. We already hand so much to AI, so let’s keep our creativity ours.";
