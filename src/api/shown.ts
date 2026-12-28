import { Refused } from "../../sdk/bridge.ts";
import { type Day, type Drawing, daysOf, saysOf } from "../core/month.ts";
import { drawnOf, entriesOf } from "./month.ts";

export interface Month {
  readonly id: string;
  readonly print: string;
  readonly days: readonly Day[];
  readonly drawings: ReadonlyMap<string, Drawing>;
  /** Whether what is not drawn is shown as it is written: it never will be, or it is new in a page already shown. */
  readonly showsAll: boolean;
}

export interface Following {
  /** Reads the page again, and draws what it says when that is not what is shown. False when a later one took its place. */
  look(id: string): Promise<boolean>;
  /** Draws it all once more, as when the light goes. False when a later reading took its place. */
  redraw(): Promise<boolean>;
}

interface Hears {
  show(month: Month): void;
  /** Why it could not be read or drawn, or null once it is. */
  tell(why: unknown): void;
}

const TRIES = 3;

// A note may change what its text does not say, as its colour, and a link is numbered by its place in the page.
const movesWithThePage = ({ entry }: Day, html: string) =>
  html.includes("data-link=") || entry.pieces.some(({ kind }) => kind === "note");

export function following({ show, tell }: Hears): Following {
  let now: Month | undefined;
  let wanted: string | undefined;
  let isPlain = false;
  let reading = 0;
  let drawing = 0;

  const draw = async (days: readonly Day[]) => {
    drawing += 1;
    const mine = drawing;
    if (!now) return;
    const { id, print } = now;
    const byEntry = new Map(days.map((day) => [day.entry.entry, day.key]));
    try {
      await drawnOf({ id, print }, [...byEntry.keys()], (items) => {
        if (mine !== drawing || !now) return false;
        const drawings = new Map(now.drawings);
        for (const { entry, html } of items) {
          const key = byEntry.get(entry);
          if (key !== undefined) drawings.set(key, { html, print });
        }
        now = { ...now, drawings };
        show(now);
        return true;
      });
    } catch (why) {
      if (mine !== drawing) return;
      if (why instanceof Refused && why.why === "changed") throw why;
      isPlain = true;
      now = { ...now, showsAll: true };
      show(now);
      tell(why);
    }
  };

  const read = async (id: string, isMine: () => boolean) => {
    const { print, entries } = await entriesOf(id);
    if (!isMine()) return;
    tell(null);
    if (now?.id === id && now.print === print && !isPlain) return;
    const days = daysOf(entries);
    const before = now?.id === id ? now : undefined;
    const had = new Map(before?.days.map((day) => [saysOf(day), before.drawings.get(day.key)]));
    const drawings = new Map<string, Drawing>();
    for (const day of days) {
      const same = had.get(saysOf(day));
      if (same) drawings.set(day.key, same);
    }
    isPlain = false;
    now = { id, print, days, drawings, showsAll: before !== undefined };
    show(now);
    const full = days.filter(({ entry }) => entry.pieces.length > 0);
    const old = full.filter((day) => {
      const kept = drawings.get(day.key);
      return kept !== undefined && movesWithThePage(day, kept.html);
    });
    await draw([...full.filter(({ key }) => !drawings.has(key)), ...old]);
  };

  const tried = async (id: string, work: (isMine: () => boolean) => Promise<void>) => {
    reading += 1;
    const mine = reading;
    const isMine = () => mine === reading;
    let doing = work;
    for (let left = TRIES; left > 0 && isMine(); left -= 1) {
      try {
        await doing(isMine);
        break;
      } catch (why) {
        if (!isMine()) break;
        if (left === 1 || !(why instanceof Refused) || why.why !== "changed") {
          tell(why);
          break;
        }
        doing = (still) => read(id, still);
      }
    }
    return isMine();
  };

  return {
    look(id) {
      wanted = id;
      return tried(id, (isMine) => read(id, isMine));
    },
    async redraw() {
      if (!now) return false;
      if (now.id !== wanted) {
        // The page on its way is drawn for the light there is as it comes, and this one anew if it comes back.
        now = undefined;
        drawing += 1;
        return false;
      }
      const { id, days } = now;
      return tried(id, () => draw(days.filter(({ entry }) => entry.pieces.length > 0)));
    },
  };
}
