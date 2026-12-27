import type { DocCard, SheetChangedArgs, TaskCard } from "tisty-api";
import { Refused, saidOf } from "../../sdk/bridge.ts";
import { type Correcting, type Corrections, correctionsOn } from "../api/corrections.ts";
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
  let corrections: Corrections | undefined;
  let wasDark: boolean | undefined;

  const dayOf = (key: string): Day | undefined => page.month?.days.find((one) => one.key === key);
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
    const day = editing ? dayOf(editing.key) : undefined;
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
      if (!editing || editing.text !== editing.was) return draw();
      // Nothing is written over it yet, so the box follows what the day says.
      const day = dayOf(editing.key);
      if (!day || !isWhole(day)) return close();
      const was = wordsOf(day);
      if (was === editing.was) draw();
      else begin({ key: day.key, was, text: was });
    },
    tell(why) {
      page.why = why === null ? "" : (saidOf(why) ?? words().unread);
      draw();
    },
  });

  const begin = (one: Correcting) => {
    page.editing = one;
    const day = dayOf(one.key);
    page.whyNotKept = day && wordsOf(day) === one.was ? "" : words().dayChanged;
    screen.write(one.text);
    draw();
  };
  const reopen = async () => {
    if (!page.month) return;
    const one = await corrections?.left().catch(() => undefined);
    if (!one || page.editing || !page.sheet?.writable) return;
    // It was kept, and the page went before it could forget it.
    if (isSaid(dayOf(one.key), one.text)) await corrections?.drop(one.key);
    else begin(one);
  };
  const close = () => {
    const { editing } = page;
    if (!editing) return;
    page.editing = null;
    page.whyNotKept = "";
    draw();
    void corrections?.drop(editing.key).then(reopen);
  };

  const askedFor = async () => {
    const { editing, month: now } = page;
    if (!editing || !now) return;
    const day = dayOf(editing.key);
    if (!day || wordsOf(day) !== editing.was) {
      page.whyNotKept = words().dayChanged;
      return;
    }
    const next = correctionOf(day, editing.text);
    if (next.does === "refuse") return;
    if (next.does === "nothing") return close();
    const at = { id: now.id, print: now.print, entry: next.entry };
    if (next.does === "write") await corrected(at, next.text);
    else if ((await removed(at)).answer !== "done") return;
    close();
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
    corrections ??= correctionsOn(id, (why) => {
      if (why === null || !page.editing) return;
      page.whyNotKept = words().draftLost;
      draw();
    });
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
    await Promise.all([readClosed().catch(() => undefined), isNew && reopen()]);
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
      const { editing } = page;
      if (page.isBusy || (editing && editing.text !== editing.was)) return false;
      const was = wordsOf(day);
      begin({ key: day.key, was, text: was });
      return true;
    },
    typed(text) {
      if (!page.editing) return;
      page.editing = { ...page.editing, text };
      page.whyNotKept = "";
      corrections?.soon(page.editing);
      draw();
    },
    keep: () =>
      void once(askedFor, (why) => {
        page.whyNotKept = saidOf(why, words().dayReasons) ?? words().lost;
      }),
    cancel() {
      if (!page.isBusy) close();
    },
    leaveAlone() {
      const { editing } = page;
      if (editing && !page.isBusy && editing.text === editing.was) close();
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
    leave: async () => corrections?.now(),
  };
}
