import { Refused } from "../../sdk/bridge.ts";
import type { Day } from "../core/month.ts";
import { asAlone, type Kept, handCorrections } from "./handing.ts";
import { overDays } from "./held.ts";
import { store } from "./store.ts";

const PAUSE_MS = 700;
// Typing with no pause is kept all the same, as Tisty keeps a document.
const MOST_MS = 2_000;

/** A box open on a day of a page. */
export interface Correcting {
  /** The page it was opened on. */
  readonly doc: string;
  /** The entry of the day, and its date. */
  readonly key: string;
  readonly day: string | null;
  /** What it said when the person opened it, or null when it said something else than it does now. */
  readonly was: string | null;
  /** Names what the words are typed over: the day as it was, or what was held of it. */
  readonly print: string | null;
  readonly text: string;
  /** Tells this box from any other, whatever is typed in it. */
  readonly box: symbol;
  /** Names its draft here, or null until something is typed. */
  readonly draft: string | null;
}

/** One with a draft of its own. */
export interface Touched extends Correcting {
  readonly draft: string;
}

/** What was left halfway: whether its day still says what it did is told apart, as the page may not have it. */
export interface Left extends Omit<Touched, "was" | "box"> {
  readonly isSame: boolean;
}

export interface Corrections {
  /** All that was left halfway on this page, whether its day is still there or not, and what could not be kept. */
  left(doc: string, days: readonly Day[]): Promise<readonly Left[]>;
  /** A name for the draft of a box. */
  place(): string;
  /** Keeps it after a pause in the typing. */
  soon(one: Touched): void;
  /** Keeps now what was waiting for that pause, and tries again with what could not be kept. */
  now(): Promise<void>;
  /** Keeps it now though nothing was typed since: another window may have let go of it. */
  again(one: Touched): Promise<void>;
  drop(draft: string): Promise<void>;
}

/** What is written over the days and not kept yet, held by Tisty on this computer alone. */
export function correctionsIn(notKept: (draft: string) => void): Corrections {
  const unkept = new Map<string, Touched>();
  /** What Tisty calls each draft, and what this page last knew it to say. */
  const names = new Map<string, { readonly name: string; readonly doc: string; readonly text: string }>();
  /** Where this plugin keeps by itself those whose day is gone: Tisty holds nothing over what is not there. */
  const alone = new Map<string, string>();
  /** The places of those that this page wrote, and no other window writes in. */
  const own = new Set<string>();
  let waiting: Touched | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let capped: ReturnType<typeof setTimeout> | undefined;
  let last: Promise<unknown> = Promise.resolve();
  let placed = 0;

  const keep = async (one: Touched) => {
    const { doc, key: entry, print, text, draft } = one;
    const name = names.get(draft)?.name;
    if (!alone.has(draft)) {
      try {
        const held = await overDays(doc).hold({
          entry,
          text,
          ...(name !== undefined && { draft: name }),
          ...(print !== null && { print }),
        });
        names.set(draft, { name: held.draft, doc, text: held.text });
        return;
      } catch (why) {
        if (!(why instanceof Refused) || why.why !== "missing") throw why;
      }
    }
    const found = alone.get(draft);
    const [at, kept] = asAlone(one, found !== undefined && own.has(found) ? found : undefined);
    await store.set(at, kept);
    own.add(at);
    alone.set(draft, at);
    // What stays is offered again the next time, which loses nothing.
    if (found !== undefined && found !== at) await store.delete(found).catch(() => undefined);
  };
  /** Lets go of it, unless another window that shows it too typed on it since: those words are not this page's to drop. */
  const dropSeen = async ({ name, doc, text }: { name: string; doc: string; text: string }) => {
    const { held, drop } = overDays(doc);
    const now = (await held()).find(({ draft }) => draft === name);
    if (now?.text === text) await drop(name);
  };
  // One at a time, or one that ends late would bring back older words.
  const inTurn = (one: Touched): Promise<void> => {
    last = last
      .then(() => keep(one))
      .then(
        () => void unkept.delete(one.draft),
        () => {
          unkept.set(one.draft, one);
          notKept(one.draft);
        },
      );
    return last as Promise<void>;
  };
  const still = () => {
    clearTimeout(timer);
    clearTimeout(capped);
    capped = undefined;
  };
  const now = async () => {
    still();
    const one = waiting;
    waiting = undefined;
    for (const other of [...unkept.values()]) if (other.draft !== one?.draft) void inTurn(other);
    await (one ? inTurn(one) : last);
  };
  /** What this plugin kept by itself before Tisty held it. What of it has no day stays there, and is shown from there. */
  const handed = async (doc: string, days: readonly Day[]): Promise<readonly Left[]> => {
    const { held, hold } = overDays(doc);
    const tisty = {
      held,
      hold: (entry: string, was: string, text: string) => hold({ entry, was, text }),
    };
    const gone = await handCorrections(store, tisty, doc, days).catch((): readonly Kept[] => []);
    const called = new Map([...alone].map(([draft, at]) => [at, draft]));
    return gone.map(({ at, key, text }) => {
      const draft = called.get(at) ?? at;
      alone.set(draft, at);
      const [day = ""] = key.split(" ");
      return { doc, key: at, day: day || null, print: null, text, draft, isSame: false };
    });
  };
  return {
    async left(doc, days) {
      await last;
      const gone = await handed(doc, days);
      const items = await overDays(doc).held();
      const mine = [...unkept.values()].filter((one) => one.doc === doc);
      const called = new Map([...names].map(([draft, { name }]) => [name, draft]));
      const held = items.map(({ draft: name, entry, print, text, isSame }): Left => {
        const draft = called.get(name) ?? name;
        // What another window typed since is not what a box of this one shows.
        if (names.get(draft)?.name !== name) names.set(draft, { name, doc, text });
        const day = days.find(({ key }) => key === entry)?.entry.day ?? null;
        return { doc, key: entry, day, print, text, draft, isSame };
      });
      const isUnkept = new Set(mine.map(({ draft }) => draft));
      return [
        ...mine.map((one) => ({ ...one, isSame: false })),
        ...held.filter(({ draft }) => !isUnkept.has(draft)),
        ...gone,
      ];
    },
    place() {
      placed += 1;
      return `mine-${placed}`;
    },
    soon(one) {
      waiting = one;
      clearTimeout(timer);
      timer = setTimeout(() => void now(), PAUSE_MS);
      capped ??= setTimeout(() => void now(), MOST_MS);
    },
    now,
    async again(one) {
      if (waiting?.draft === one.draft) waiting = undefined;
      const all = now();
      await inTurn(one);
      await all;
    },
    drop(draft) {
      if (waiting?.draft === draft) {
        still();
        waiting = undefined;
      }
      unkept.delete(draft);
      return last.then(async () => {
        unkept.delete(draft);
        const mine = names.get(draft);
        // What stays is offered again the next time, which loses nothing.
        const at = alone.get(draft);
        if (at !== undefined) await store.delete(at).catch(() => undefined);
        else if (mine) await dropSeen(mine).catch(() => undefined);
      });
    },
  };
}
