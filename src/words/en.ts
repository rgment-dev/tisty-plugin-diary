import type { Refusal } from "tisty-api";

type Reasons = Readonly<Partial<Record<Refusal, string>>>;

const lost = "It could not be kept. What you wrote is still here";
const draftTooLong = "This is too long to stay as a draft. Send it before you leave";

export const en = {
  writing: "What happened today?",
  note: (most: number) => `A short note, ${most} characters at most`,
  stick: "Stick a note",
  keep: "Keep",
  cancel: "Cancel",
  dayWords: "This day's words",
  empty: "What you write today shows up here",
  unstick: "Remove this note",
  strike: "Delete this entry",
  closed: (many: number) => (many === 1 ? "1 task closed" : `${many} tasks closed`),
  dayChanged:
    "This day changed in the meantime, here or on another computer. It is under what you wrote, as it is now: choose which one stays",
  leaveDay: "Leave the day as it is",
  putMine: "Put mine in its place",
  dayGone:
    "This day changed in the meantime, here or on another computer. Copy what you wrote, then cancel and open it again to see it as it is now.",
  notMade: (day: string | null, text: string) =>
    `Your correction${day ? ` of ${day}` : ""} wasn't made. Your words are still here:\n${text}`,
  onToday: "It is on today's page",
  unread: "This page could not be read",
  notDone: "It could not be done",
  lost,
  draftLost: "The draft could not be kept. Send it before you leave",
  dayDraftLost: "What you are correcting could not be kept as a draft. Keep the day before you leave",
  // Where the words of Tisty would mislead here, or say nothing of what was written.
  reasons: {
    "too-big": "That is too long to keep. Take something out",
    busy: "Something else is writing this document. Try again in a moment",
    failed: lost,
    invalid: lost,
  } satisfies Reasons,
  draftReasons: {
    "too-big": draftTooLong,
    full: draftTooLong,
  } satisfies Reasons,
  // Where the words of Tisty would not say what to do with a day being corrected.
  dayReasons: {
    unfit:
      "What you wrote leaves something open, such as a block of code, and it would take in what follows. Close it and try again",
    invalid: lost,
    failed: lost,
  } satisfies Reasons,
};
