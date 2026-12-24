/** The same list for everyone. Nothing here can be typed in, only chosen. */
export type Kind = "quick" | "creative";
export type Task = { id: string; kind: Kind; size: "quick" | "short" | "long"; text: string };

const QUICK = [
  "Describe your job using only five emojis.",
  "Write your work week as a movie title.",
  "Thank one teammate for something specific they did this year.",
  "Share one work shortcut or tool that saves you time.",
  "Recommend one book, film, song or show in a single line.",
  "Give two options for the team to vote on, such as tea or coffee.",
  "Write a one-line New Year wish for the whole team.",
];
const SHORT = [
  "Write a funny ad headline for an ordinary object, such as a stapler.",
  "Write a two-line poem about Monday mornings.",
  "Draw a Christmas tree using only keyboard characters.",
  "Invent a new Invictus team holiday: give it a name and one rule.",
  "Give your desk chair a job title and a one-line performance review.",
  "Invent a new word for a meeting that could have been a message, and define it.",
  "Write a six-word story about a gift that arrived late.",
];
const LONG = [
  "Make a small decoration from desk items and share a photo of the decoration only.",
  "Write a four-line Christmas story that includes the word “deadline”.",
  "Sketch a festive Invictus mascot on paper and share a photo of the sketch only.",
  "Rewrite one verse of a carol so it is about our work week.",
  "Fold a star, tree or snowflake from used paper and share a photo of it only.",
  "Design a silly award for the team: draw it on paper, name it and say how to win it.",
  "Write a short weather report for the office on the last working day of the year.",
];

const make = (prefix: string, kind: Kind, size: Task["size"], texts: string[], from = 1): Task[] =>
  texts.map((text, i) => ({ id: `${prefix}${String(i + from).padStart(2, "0")}`, kind, size, text }));

export const TASKS: Task[] = [
  ...make("q", "quick", "quick", QUICK),
  ...make("c", "creative", "short", SHORT),
  ...make("c", "creative", "long", LONG, SHORT.length + 1),
];
export const SIZES = {
  quick: "Under 3 minutes, text only",
  short: "Short: about 5 minutes",
  long: "Longer: about 15 minutes",
} as const;
export const findTask = (id: string | null) => TASKS.find((t) => t.id === id);

/** Santas can pick until this moment, and tasks appear from it. */
export const PICK_UNTIL = Date.parse("2026-12-24T18:00:00+05:30");

/** Length of a task a Santa writes themselves. */
/** A task from the list, or the Santa's own words. */
export type Choice = string | { own: string };
export const CUSTOM_MIN = 10;
export const CUSTOM_MAX = 160;

/** Where everyone posts their task answers. */
export const DISCORD = "https://discord.gg/knMCC2YJ7";

export const COMFORT = "Share only what you are comfortable with. You can change or skip this at any time.";
export const NO_AI =
  "Please don’t use ChatGPT or any other AI for this. Use your own brain. We already hand so much to AI, so let’s keep our creativity ours.";
