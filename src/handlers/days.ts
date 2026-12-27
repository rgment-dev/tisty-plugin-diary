import type { DocCard, SheetChangedArgs, TaskCard } from "tisty-api";
import { Refused, saidOf } from "../../sdk/bridge.ts";
import { type Correcting, correctionsIn, type Touched } from "../api/corrections.ts";
import { closedBetween, corrected, monthsOf, openLink, removed } from "../api/month.ts";
import { following, type Month } from "../api/shown.ts";
import {
  correctionOf,
  type Day,
  type Drawing,
  isSaid,
  isWhole,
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
  readonly mayKeep: boolean;
  /** Whether a day is on its way to Tisty, so nothing is written over what was sent. */
  readonly isBusy: boolean;
  readonly why: string;
  readonly whyNotKept: string;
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
  cancel(): void;
  /** The person pressed outside the day being corrected: one left as it was closes. */
  leaveAlone(): void;
  remove(key: string, nth: number): void;
  openLink(link: number, print: string): void;
  /** Keeps on this computer what is being corrected, before the page may go. */
  leave(): Promise<void>;
}

interface Page {
  sheet: SheetChangedArgs | undefined;
  month: Month | null;
  months: readonly DocCard[];
  closed: ReadonlyMap<string, readonly TaskCard[]>;
  editing: Correcting | null;
  /** Whether a day is being kept, or the person is being asked about one. */
  isBusy: boolean;
  why: string;
  whyNotKept: string;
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
    isBusy: false,
    why: "",
    whyNotKept: "",
  };
  const corrections = correctionsIn(() => {
    if (!page.editing) return;
    page.whyNotKept = words().draftLost;
    draw();
  });
  // Never offered here twice, though it could not be forgotten.
  const offered = new Set<string>();
  let wasDark: boolean | undefined;

  const dayOf = (key: string): Day | undefined => page.month?.days.find((one) => one.key === key);
  const countOf = ({ entry }: Day): number =>
    page.month?.days.filter((one) => one.entry.day === entry.day).length ?? 0;
  /** The day a box was opened on, for as long as it can be told that it is the same one. */
  const target = (one: Correcting): Day | undefined => {
    if (page.month?.id !== one.doc) return undefined;
    const day = dayOf(one.key);
    const isIt = day && isWhole(day) && wordsOf(day) === one.was && countOf(day) === one.of;
    return isIt ? day : undefined;
  };
  /** Whether nothing goes with it: it is as it was opened, or its day says it already. */
  const isSpent = (one: Correcting): boolean =>
    one.text === one.was || (page.month?.id === one.doc && isSaid(dayOf(one.key), one.text));
  const ready = (): readonly Day[] | null => {
    const { month } = page;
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
    const { sheet, month, editing } = page;
    if (!sheet) return;
    const day = editing ? target(editing) : undefined;
    const isRefused = editing && day && correctionOf(day, editing.text).does === "refuse";
    const isGone = editing !== null && month !== null && !day;
    const isYear = page.months.length > 0 && month?.days.length === 0;
    const days = ready();
    screen.draw({
      sheet,
      all: month?.days ?? [],
      days: days && editing ? withDay(days, editing.key) : days,
      months: isYear ? page.months : null,
      closed: page.closed,
      drawings: month?.drawings ?? new Map(),
      editing: editing?.key ?? null,
      mayKeep: !page.isBusy && !isRefused,
      isBusy: page.isBusy,
      why: page.why,
      whyNotKept: page.whyNotKept || (isGone ? words().dayChanged : ""),
    });
  };

  const month = following({
    show(now) {
      page.month = now;
      const { editing } = page;
      // A box never changes inside: it stays with what was typed, or it closes.
      if (editing && !target(editing) && isSpent(editing)) close(editing);
      else draw();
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
  const offer = async () => {
    const doc = page.month?.id;
    if (doc === undefined) return;
    for (const one of await corrections.left(doc).catch(() => [])) {
      if (page.editing || page.month?.id !== doc || !page.sheet?.writable) return;
      if (offered.has(one.draft)) continue;
      if (isSpent(one)) {
        await corrections.drop(one.draft);
        continue;
      }
      offered.add(one.draft);
      const mine = { ...one, draft: corrections.place(doc) };
      begin(mine);
      void corrections.move(one.draft, mine);
      return;
    }
  };
  /** The box on the screen, only if it is this one and says the same. */
  const still = (one: Correcting | null): Correcting | null => {
    const { editing } = page;
    return editing && editing.box === one?.box && editing.text === one.text ? editing : null;
  };
  /** Closes this box, unless another one took its place meanwhile. */
  const close = (one: Correcting | null) => {
    const mine = still(one);
    if (!mine) return;
    page.editing = null;
    page.whyNotKept = "";
    draw();
    if (!isTouched(mine)) return void offer();
    offered.add(mine.draft);
    void corrections.drop(mine.draft).then(offer);
  };

  const keepIt = async (one: Correcting | null) => {
    const { month: now } = page;
    if (!one || !still(one) || !now) return;
    const day = target(one);
    if (!day) return isSpent(one) ? close(one) : undefined;
    const next = correctionOf(day, one.text);
    if (next.does === "refuse") return;
    if (next.does === "nothing") return close(one);
    const at = { id: now.id, print: now.print, entry: next.entry };
    if (next.does === "write") await corrected(at, next.text);
    else if ((await removed(at)).answer !== "done") return;
    close(one);
    await month.look(now.id);
  };
  // What moved elsewhere in the page is no reason to say no: it is read again, and asked once more.
  const once = async (work: () => Promise<void>, refused: (why: unknown) => void) => {
    if (page.isBusy) return;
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
          if (left === 1 || !isChanged(why) || !page.month) return refused(why);
          await month.look(page.month.id);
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
  const look = async (id: string) => {
    const isNew = page.month?.id !== id;
    const reading = month.look(id);
    if (page.sheet?.pageOfTitle === null)
      void monthsOf(id).then(
        (months) => {
          page.months = months;
          draw();
        },
        () => undefined,
      );
    await reading;
    await Promise.all([readClosed().catch(() => undefined), isNew && offer()]);
  };

  return {
    turn(sheet) {
      page.sheet = sheet;
      draw();
      void look(sheet.doc);
    },
    wear(isDark) {
      draw();
      if (wasDark !== undefined && wasDark !== isDark) void month.redraw();
      wasDark = isDark;
    },
    edit(day) {
      const { editing, month: now } = page;
      if (page.isBusy || !now || (editing && editing.text !== editing.was)) return false;
      close(editing);
      const was = wordsOf(day);
      begin({ box: Symbol(day.key), doc: now.id, key: day.key, of: countOf(day), was, text: was, draft: null });
      return true;
    },
    typed(text) {
      if (!page.editing) return;
      const draft = page.editing.draft ?? corrections.place(page.editing.doc);
      const now = { ...page.editing, text, draft };
      page.editing = now;
      page.whyNotKept = "";
      corrections.soon(now);
      draw();
    },
    keep() {
      const one = page.editing;
      void once(
        () => keepIt(one),
        (why) => {
          if (still(one)) page.whyNotKept = saidOf(why, words().dayReasons) ?? words().lost;
        },
      );
    },
    cancel() {
      if (!page.isBusy) close(page.editing);
    },
    leaveAlone() {
      const { editing } = page;
      if (editing && !page.isBusy && editing.text === editing.was) close(editing);
    },
    remove(key, nth) {
      const was = dayOf(key)?.entry.pieces[nth];
      if (!was) return;
      void once(
        async () => {
          const day = dayOf(key);
          const entry = day && sameIn(day, was, nth)?.entry;
          if (!page.month || !entry) {
            page.why = words().notDone;
            return;
          }
          const { id, print } = page.month;
          if ((await removed({ id, print, entry })).answer === "done") await month.look(id);
        },
        (why) => {
          page.why = saidOf(why) ?? words().notDone;
        },
      );
    },
    openLink: (link, print) => page.month && openLink(page.month.id, print, link),
    leave() {
      const { editing } = page;
      if (!isTouched(editing)) return corrections.now();
      // In a new place: another window may have found it where it was, and be letting it go there.
      const mine = { ...editing, draft: corrections.place(editing.doc) };
      offered.add(editing.draft);
      page.editing = mine;
      return corrections.move(editing.draft, mine);
    },
  };
}
