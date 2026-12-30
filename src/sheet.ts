import type { Refusal, SheetChangedArgs } from "tisty-api";
import { hello, onAsked, Refused, saidOf } from "../sdk/bridge.ts";
import { addToToday } from "./api/diary.ts";
import { openTask } from "./api/month.ts";
import { openPage as goTo } from "./api/sheet.ts";
import { drafts } from "./api/unsaved.ts";
import type { Entry } from "./core/entry.ts";
import { titleOf } from "./core/month.ts";
import { type Days, daysOn } from "./handlers/days.ts";
import { box } from "./ui/box.ts";
import { composer } from "./ui/composer.ts";
import { openPage } from "./ui/page.ts";
import { wordsIn } from "./words/index.ts";

// Tisty takes a page that does not answer for a hung one, so leaving never waits longer.
const LEAVING_MS = 1_000;

let shown: SheetChangedArgs | undefined;
let days: Days | undefined;
let mayWrite = true;
let opens = true;

const root = document.documentElement;
const words = () => wordsIn(root.lang);
const isDark = () => root.dataset.theme === "dark";

/** Without the permission to write, the days are there to read, as in a locked month. */
const asAllowed = (sheet: SheetChangedArgs): SheetChangedArgs =>
  mayWrite ? sheet : { ...sheet, writable: false };

async function keep(entry: Entry): Promise<string | null> {
  try {
    const { id } = await addToToday(entry);
    if (id !== shown?.doc) goTo(id);
    return null;
  } catch (problem) {
    return saidOf(problem, words().reasons) ?? words().lost;
  }
}

function draftLost(problem: unknown): string {
  const reasons: Partial<Record<Refusal, string>> = words().draftReasons;
  // Never in Tisty's words, which would not say that it is to be sent.
  return (problem instanceof Refused ? reasons[problem.why] : undefined) ?? words().draftLost;
}

const writing = composer(words(), {
  keep,
  typed: () => draft.soon(),
  sent: () => void draft.now(),
});
const draft = drafts({
  now: writing.draft,
  show: writing.show,
  isSending: writing.isSending,
  tell: (why) => writing.setNotKept(why === null ? "" : draftLost(why)),
});

// Heard before waiting for anything, since Tisty tells each change once.
onAsked("sheet.changed", (sheet) => {
  shown = sheet;
  days?.turn(asAllowed(sheet));
});
onAsked("look.changed", () => {
  writing.setWords(words());
  days?.wear(isDark());
});
onAsked("events.changed", ({ kind }) => {
  if (kind === "tasks") days?.recount();
});
// Tisty asks it before it lets the page go, and waits for what the page asked by then.
onAsked("ping", async () => {
  const late = new Promise<void>((done) => setTimeout(done, LEAVING_MS));
  await Promise.all([draft.leave(), Promise.race([days?.leave(), late])]);
});
window.addEventListener("blur", () => void draft.now());
window.addEventListener("focus", () => void draft.look());

const met = await hello;
shown ??= met.sheet;
mayWrite = met.permissions.includes("docs.write");
opens = met.permissions.includes("ui.open");
writing.box.hidden = !mayWrite;
writing.setWords(words());
void draft.look();
days = lineOfDays(met.permissions.includes("tasks.read"));
days.wear(isDark());
if (shown) days.turn(asAllowed(shown));

function lineOfDays(readsTasks: boolean): Days {
  const correcting = box({
    typed: (text) => line.typed(text),
    keep: () => line.keep(),
    keepMine: () => line.keepMine(),
    cancel: () => line.cancel(),
  });
  const show = openPage(document.body, writing.box, {
    edit: (day) => line.edit(day) && correcting.focus(),
    remove: (key, nth) => line.remove(key, nth),
    openLink: (link, print) => line.openLink(link, print),
    openTask,
    openMonth: goTo,
  });
  const line = daysOn(
    {
      words,
      write: correcting.show,
      draw({ sheet, all, editing, isBusy, isChanged, whyNotKept, ...now }) {
        correcting.draw(words(), { isBusy, isChanged, why: whyNotKept });
        show({
          ...now,
          ...titleOf(sheet, all, root.lang),
          words: words(),
          language: root.lang,
          today: sheet.today,
          writable: sheet.writable,
          opens,
          mayWrite,
          editing: editing === null ? null : { key: editing, box: correcting.place, isChanged },
        });
      },
    },
    readsTasks,
  );
  const isOutside = ({ target }: Event) => !(target as Element).closest(".editing");
  let beganOutside = false;
  document.addEventListener("pointerdown", (event) => {
    beganOutside = isOutside(event);
  });
  // Once the press ends: closed as it begins, what is under it would move and the press would land elsewhere.
  document.addEventListener(
    "click",
    (event) => {
      if (beganOutside && isOutside(event)) line.leaveAlone();
    },
    { capture: true },
  );
  window.addEventListener("blur", () => void line.leave());
  return line;
}
