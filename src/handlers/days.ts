import type { DocCard, SheetChangedArgs, TaskCard } from "tisty-api";
import { Refused, saidOf } from "../../sdk/bridge.ts";
import {
  type Correcting,
  correctionsIn,
  type Left,
  type Touched,
  type Unmade,
} from "../api/corrections.ts";
import { closedBetween, corrected, monthsOf, openLink, removed } from "../api/month.ts";
import { openPage } from "../api/sheet.ts";
import { following, type Month } from "../api/shown.ts";
import {
  correctionOf,
  type Day,
  type Drawing,
  isSaid,
  isWhole,
  monthIn,
  sameIn,
  withDay,
  wordsOf,
} from "../core/month.ts";
import type { Words } from "../words/index.ts";

/** What there is to show, and what the person may do with it. */
export interface Now {
  readonly sheet: SheetChangedArgs;
  /** Every day of the page, drawn or not. */
  readonly all: readonly Day[];
  /** The days to show, or null while there is none. */
  readonly days: readonly Day[] | null;
  /** The months of a year, when the page is one. */
  readonly months: readonly DocCard[] | null;
  readonly closed: ReadonlyMap<string, readonly TaskCard[]>;
  readonly drawings: ReadonlyMap<string, Drawing>;
  /** The day being corrected. */
  readonly editing: string | null;
  /** Whether that day says something else since then, and the person has to choose which one stays. */
  readonly isChanged: boolean;
  /** Whether a day is on its way to Tisty, so nothing is written over what was sent. */
  readonly isBusy: boolean;
  readonly why: string;
  readonly whyNotKept: string;
  /** The old corrections of this page that Tisty will not take. */
  readonly unmade: readonly Unmade[];
}

export interface Screen {
  words(): Words;
  draw(now: Now): void;
  /** Puts these words in the box of the day being corrected. */
  write(text: string): void;
}

export interface Days {
  /** The page on the screen, each time Tisty tells of it. */
  turn(sheet: SheetChangedArgs): void;
  /** Tisty looks another way, or speaks another language: drawn for the light it has now. */
  wear(isDark: boolean): void;
  /** Opens a day to correct it. False when another one is not kept yet. */
  edit(day: Day): boolean;
  typed(text: string): void;
  keep(): void;
  /** Puts what was typed in the place of what the day says now, which the person has in sight. */
  keepMine(): void;
  cancel(): void;
  /** The person pressed outside the day being corrected: one left as it was closes. */
  leaveAlone(): void;
  remove(key: string, nth: number): void;
  openLink(link: number, print: string): void;
  /** Something was done or changed in the tasks. */
  recount(): void;
  /** Keeps on this computer what is being corrected, before the page may go. */
  leave(): Promise<void>;
}

interface Page {
  sheet: SheetChangedArgs | undefined;
  month: Month | null;
  months: readonly DocCard[];
  closed: ReadonlyMap<string, readonly TaskCard[]>;
  editing: Correcting | null;
  /** The print of the month whose day Tisty just kept: its box stays until another is read, or the old words would be back for a moment. */
  keptOver: string | null;
  /** What was left halfway and is not in the box, each with its draft. */
  aside: readonly Touched[];
  /** Whether a day is being kept, or the person is being asked about one. */
  isBusy: boolean;
  why: string;
  whyNotKept: string;
  unmade: readonly Unmade[];
}

const TRIES = 2;

const isTouched = (one: Correcting | null): one is Touched => one !== null && one.draft !== null;

const isChanged = (why: unknown) => why instanceof Refused && why.why === "changed";

/** The line of days under the place to write, with the day being corrected in it. */
export function daysOn({ words, ...screen }: Screen, readsTasks: boolean): Days {
  const page: Page = {
    sheet: undefined,
    month: null,
    months: [],
    closed: new Map(),
    editing: null,
    keptOver: null,
    aside: [],
    isBusy: false,
    why: "",
    whyNotKept: "",
    unmade: [],
  };
  const corrections = correctionsIn(
    (draft) => {
      if (page.editing?.draft !== draft) return;
      page.whyNotKept = words().dayDraftLost;
      draw();
    },
    (one) => {
      page.unmade = [...page.unmade, one];
      draw();
    },
  );
  // What was let go, which a reading on its way may still bring: never offered again.
  const letGo = new Set<string>();
  let wasDark: boolean | undefined;
  let isCounting = false;
  let countsAgain = false;

  const isBusy = () => page.isBusy || page.keptOver !== null;
  /** The month read, while it is the one the sheet is turned to. */
  const here = () => (page.month?.id === page.sheet?.doc ? page.month : null);
  const dayOf = (key: string): Day | undefined => page.month?.days.find((one) => one.key === key);
  /** The day a box was opened on, while it says what it did then. */
  const target = (one: Correcting): Day | undefined => {
    if (page.month?.id !== one.doc) return undefined;
    const day = dayOf(one.key);
    return day && isWhole(day) && wordsOf(day) === one.was ? day : undefined;
  };
  /** The same day when it says something else by now. */
  const clash = (one: Correcting): Day | undefined => {
    if (page.month?.id !== one.doc || target(one)) return undefined;
    const day = dayOf(one.key);
    return day && isWhole(day) ? day : undefined;
  };
  /** Whether nothing goes with it: it is as it was opened, or its day says it already. */
  const isSpent = (one: Correcting): boolean =>
    one.text === one.was || (page.month?.id === one.doc && isSaid(dayOf(one.key), one.text));
  const ready = (month: Month | null): readonly Day[] | null => {
    if (!month) return null;
    if (month.showsAll) return month.days;
    // What is over a day is drawn before it, so the line grows down and never moves under who reads it.
    const first = month.days.findIndex(
      ({ key, entry }) => entry.pieces.length > 0 && !month.drawings.has(key),
    );
    if (first < 0) return month.days;
    return first === 0 ? null : month.days.slice(0, first);
  };

  const draw = () => {
    const { sheet } = page;
    if (!sheet) return;
    const month = here();
    const editing = month && page.editing;
    const day = editing ? target(editing) : undefined;
    const isChanged = editing !== null && clash(editing) !== undefined;
    const isGone = editing !== null && !day && !isChanged;
    const isYear = page.months.length > 0 && month?.days.length === 0;
    const days = ready(month);
    screen.draw({
      sheet,
      all: month?.days ?? [],
      days: days && editing ? withDay(days, editing) : days,
      months: isYear ? page.months : null,
      closed: page.closed,
      drawings: month?.drawings ?? new Map(),
      editing: editing?.key ?? null,
      isChanged,
      isBusy: isBusy(),
      why: page.why,
      unmade: page.unmade.filter(({ doc }) => doc === sheet.doc),
      whyNotKept:
        page.whyNotKept ||
        (isGone ? words().dayGone : "") ||
        (isChanged ? words().dayChanged : ""),
    });
  };

  const month = following({
    show(now) {
      page.month = now;
      const { editing } = page;
      if (page.keptOver !== null && now.print !== page.keptOver) return close(editing);
      // A box never changes inside: it stays with what was typed, or it closes.
      if (editing && !target(editing) && isSpent(editing)) return close(editing);
      draw();
    },
    tell(why) {
      page.why = why === null ? "" : (saidOf(why) ?? words().unread);
      draw();
    },
  });

  const begin = (one: Correcting) => {
    page.editing = one;
    page.whyNotKept = "";
    screen.write(one.text);
    draw();
  };
  const resume = (one: Touched) => {
    page.aside = page.aside.filter(({ draft }) => draft !== one.draft);
    begin({ ...one, box: Symbol(one.key) });
  };
  /** Takes the box off the screen, and what was typed in it waits in its draft. */
  const park = (one: Correcting) => {
    page.editing = null;
    page.keptOver = null;
    page.whyNotKept = "";
    if (!isTouched(one)) return;
    if (one.text === one.was) return void forget(one);
    page.aside = [...page.aside, one];
    void corrections.now();
  };
  /** A box over what was left of a day. What that day said then is known only while it says the same. */
  const asTouched = ({ isSame, ...one }: Left): Touched => {
    const day = isSame ? dayOf(one.key) : undefined;
    return { ...one, was: day ? wordsOf(day) : null, box: Symbol(one.draft) };
  };
  /** Offers what waits aside, with what Tisty holds as a page opens: later, it may be of a window still writing it. */
  const offer = async (isOpening: boolean) => {
    const doc = here()?.id;
    if (doc === undefined) return;
    const had = new Set(page.aside.map(({ draft }) => draft));
    const left = await corrections.left(doc, here()?.days ?? []).catch(() => null);
    if (left && here()?.id === doc) {
      const isLeft = new Set(left.map(({ draft }) => draft));
      // What another window let go is not here any more, and what was put aside while this was read is.
      const mine = page.aside.filter(
        (one) => one.doc !== doc || !had.has(one.draft) || isLeft.has(one.draft),
      );
      const isMine = new Set(mine.map(({ draft }) => draft));
      const isNew = ({ draft }: Left) =>
        !isMine.has(draft) && !letGo.has(draft) && page.editing?.draft !== draft;
      page.aside = isOpening ? [...mine, ...left.filter(isNew).map(asTouched)] : mine;
    }
    for (const one of page.aside) {
      if (page.editing || here()?.id !== doc || !page.sheet?.writable) return;
      if (one.doc !== doc) continue;
      if (!isSpent(one)) return resume(one);
      void forget(one);
    }
  };
  /** The box with these words, on the screen or aside. */
  const still = (one: Correcting | null): Correcting | null =>
    [page.editing, ...page.aside].find(
      (now) => now && now.box === one?.box && now.text === one.text,
    ) ?? null;
  const forget = ({ draft }: Touched) => {
    page.aside = page.aside.filter((one) => one.draft !== draft);
    letGo.add(draft);
    return corrections.drop(draft);
  };
  /** Closes this box and lets go of its draft, unless something else was typed in it meanwhile. */
  const close = (one: Correcting | null) => {
    const mine = still(one);
    if (!mine) return;
    if (mine === page.editing) {
      page.editing = null;
      page.keptOver = null;
      page.whyNotKept = "";
    }
    draw();
    if (isTouched(mine)) void forget(mine).then(() => offer(false));
    else void offer(false);
  };

  /** Waits for a reading. The last one closes the box of the day just kept, though it failed or found nothing new. */
  const until = async (reading: Promise<boolean>) => {
    if ((await reading) && page.keptOver !== null) close(page.editing);
  };
  const keepIt = async (one: Correcting | null) => {
    const { month: now } = page;
    if (!one || page.editing?.box !== one.box || !now) return;
    const day = target(one);
    if (!day) return isSpent(one) ? close(one) : undefined;
    const next = correctionOf(day, one.text);
    if (next.does === "nothing") return close(one);
    const at = { id: now.id, print: day.entry.print ?? now.print, entry: next.entry };
    if (next.does === "write") await corrected(at, next.text);
    else if ((await removed(at, next.keepNotes)).answer !== "done") return;
    const mine = still(one);
    if (isTouched(mine)) void forget(mine);
    if (page.sheet?.doc !== now.id) return;
    if (mine && mine === page.editing) {
      page.editing = { ...mine, draft: null };
      page.keptOver = now.print;
    }
    await until(month.look(now.id));
  };
  // What moved elsewhere in the page is no reason to say no: it is read again, and asked once more.
  const once = async (work: () => Promise<void>, refused: (why: unknown) => void) => {
    if (isBusy()) return;
    page.isBusy = true;
    page.whyNotKept = "";
    page.why = "";
    draw();
    try {
      for (let left = TRIES; left > 0; left -= 1) {
        try {
          await work();
          return;
        } catch (why) {
          if (left === 1 || !isChanged(why) || !page.sheet) return refused(why);
          await month.look(page.sheet.doc);
        }
      }
    } finally {
      page.isBusy = false;
      draw();
    }
  };

  const readClosed = async () => {
    const dates = page.month?.days.flatMap(({ entry }) => entry.day ?? []).sort() ?? [];
    const [from, to] = [dates[0], dates.at(-1)];
    if (!readsTasks || !from || !to) return;
    page.closed = await closedBetween(from, to);
    draw();
  };
  /** One reading at a time: whatever comes while it lasts is read once after it. */
  const recount = async () => {
    countsAgain = true;
    if (isCounting) return;
    isCounting = true;
    while (countsAgain) {
      countsAgain = false;
      await readClosed().catch(() => undefined);
    }
    isCounting = false;
  };
  const look = async (id: string, isOpened: boolean) => {
    const isNew = isOpened || page.month?.id !== id;
    const reading = until(month.look(id));
    if (page.sheet?.pageOfTitle === null)
      void monthsOf(id).then(
        (months) => {
          if (page.sheet?.doc !== id) return;
          page.months = months;
          draw();
          const [newest] = months;
          if (newest && monthIn(newest)) openPage(newest.id);
        },
        () => undefined,
      );
    await reading;
    await Promise.all([recount(), isNew && offer(true)]);
  };
  const keep = () => {
    const one = page.editing;
    void once(
      () => keepIt(one),
      (why) => {
        if (one && page.editing?.box === one.box)
          page.whyNotKept = saidOf(why, words().dayReasons) ?? words().lost;
      },
    );
  };

  return {
    turn(sheet) {
      const isUnlocked = page.sheet?.writable === false && sheet.writable;
      const isTurned = page.sheet?.doc !== sheet.doc;
      if (isTurned) {
        page.months = [];
        if (page.editing) park(page.editing);
      }
      page.sheet = sheet;
      draw();
      void look(sheet.doc, isTurned || isUnlocked);
    },
    wear(isDark) {
      draw();
      if (wasDark !== undefined && wasDark !== isDark) void until(month.redraw());
      wasDark = isDark;
    },
    edit(day) {
      const { editing, month: now } = page;
      if (isBusy() || !now) return false;
      if (editing) park(editing);
      const left = page.aside.find((one) => one.doc === now.id && one.key === day.key);
      if (left && !isSpent(left)) {
        resume(left);
        return true;
      }
      if (left) void forget(left);
      const was = wordsOf(day);
      begin({
        box: Symbol(day.key),
        doc: now.id,
        key: day.key,
        day: day.entry.day,
        was,
        print: day.entry.print ?? now.print,
        text: was,
        draft: null,
      });
      return true;
    },
    typed(text) {
      if (!page.editing) return;
      const draft = page.editing.draft ?? corrections.place();
      const now = { ...page.editing, text, draft };
      page.editing = now;
      page.whyNotKept = "";
      corrections.soon(now);
      draw();
    },
    keep,
    keepMine() {
      const { editing } = page;
      const day = editing && clash(editing);
      if (!editing || !day || isBusy()) return;
      page.editing = { ...editing, was: wordsOf(day), print: day.entry.print ?? editing.print };
      keep();
    },
    cancel() {
      if (!isBusy()) close(page.editing);
    },
    leaveAlone() {
      const { editing } = page;
      if (editing && !isBusy() && editing.text === editing.was) close(editing);
    },
    remove(key, nth) {
      const was = dayOf(key)?.entry.pieces[nth];
      if (!was) return;
      void once(
        async () => {
          const day = dayOf(key);
          const piece = day && sameIn(day, was, nth);
          const entry = piece?.entry;
          if (!page.month || !entry) {
            page.why = words().notDone;
            return;
          }
          const { id } = page.month;
          const print = piece?.print ?? page.month.print;
          if ((await removed({ id, print, entry })).answer !== "done") return;
          if (page.sheet?.doc === id) await month.look(id);
        },
        (why) => {
          page.why = saidOf(why) ?? words().notDone;
        },
      );
    },
    openLink: (link, print) => page.month && openLink(page.month.id, print, link),
    recount: () => void recount(),
    async leave() {
      const { editing } = page;
      await (isTouched(editing) ? corrections.again(editing) : corrections.now());
    },
  };
}
