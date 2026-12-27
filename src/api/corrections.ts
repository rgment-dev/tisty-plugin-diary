import { call } from "../../sdk/bridge.ts";

const PAUSE_MS = 700;
// Typing with no pause is kept all the same, as Tisty keeps a document.
const MOST_MS = 2_000;
const START = "day ";

/** A box open on a day of a page. */
export interface Correcting {
  /** The page it was opened on. */
  readonly doc: string;
  /** The day, as that page names it. */
  readonly key: string;
  /** How many entries its date had: with another number, the same name may be of another entry. */
  readonly of: number;
  /** What it said when the person opened it. */
  readonly was: string;
  readonly text: string;
  /** Tells this box from any other, whatever is typed in it. */
  readonly box: symbol;
  /** Where its draft is kept, or null until something is typed. No other box writes there. */
  readonly draft: string | null;
}

/** One with a draft of its own. */
export interface Touched extends Correcting {
  readonly draft: string;
}

export interface Corrections {
  /** All that was left halfway on this page, whether its day is still there or not, and what could not be kept. */
  left(doc: string): Promise<Touched[]>;
  /** A place of its own for the draft of a box. */
  place(doc: string): string;
  /** Keeps it after a pause in the typing. */
  soon(one: Touched): void;
  /** Keeps now what was waiting for that pause, and tries again with what could not be kept. */
  now(): Promise<void>;
  /** Moves a draft found in the store to the box that shows it. */
  move(found: string, mine: Touched): Promise<void>;
  drop(draft: string): Promise<void>;
}

function asTouched(doc: string, draft: string, kept: unknown): Touched | undefined {
  const { key, of, was, text } = (kept ?? {}) as Partial<Record<string, unknown>>;
  if (typeof key !== "string" || typeof of !== "number") return undefined;
  if (typeof was !== "string" || typeof text !== "string") return undefined;
  return { box: Symbol(draft), doc, key, of, was, text, draft };
}

const keep = ({ draft, key, of, was, text }: Touched) =>
  call("store.set", { key: draft, value: { key, of, was, text } });
// What stays is offered again the next time, which loses nothing.
const forget = (draft: string) =>
  call("store.delete", { key: draft }).then(
    () => undefined,
    () => undefined,
  );

/** What is written over the days and not kept yet, on this computer alone. */
export function correctionsIn(notKept: (draft: string) => void): Corrections {
  const unkept = new Map<string, Touched>();
  let waiting: Touched | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let capped: ReturnType<typeof setTimeout> | undefined;
  let last: Promise<unknown> = Promise.resolve();
  // One at a time, or one that ends late would bring back older words. What is forgotten makes none
  // of them wait, since the page may be about to go.
  const inTurn = (one: Touched): Promise<boolean> => {
    const kept = last
      .then(() => keep(one))
      .then(
        () => {
          unkept.delete(one.draft);
          return true;
        },
        () => {
          unkept.set(one.draft, one);
          notKept(one.draft);
          return false;
        },
      );
    last = kept;
    return kept;
  };
  const still = () => {
    clearTimeout(timer);
    clearTimeout(capped);
    capped = undefined;
  };
  const letGo = (draft: string) => {
    if (waiting?.draft !== draft) return;
    still();
    waiting = undefined;
  };
  const now = async () => {
    still();
    const one = waiting;
    waiting = undefined;
    for (const other of [...unkept.values()]) if (other.draft !== one?.draft) void inTurn(other);
    await (one ? inTurn(one) : last);
  };
  return {
    async left(doc) {
      await last;
      const start = `${START}${doc} `;
      const { items } = await call("store.list", {});
      const all = [...unkept.values()].filter((one) => one.doc === doc);
      for (const draft of items.filter((one) => one.startsWith(start) && !unkept.has(one))) {
        const one = asTouched(doc, draft, (await call("store.get", { key: draft })).value);
        if (one) all.push(one);
      }
      return all;
    },
    place: (doc) => `${START}${doc} ${crypto.getRandomValues(new Uint32Array(2)).join("-")}`,
    soon(one) {
      waiting = one;
      clearTimeout(timer);
      timer = setTimeout(() => void now(), PAUSE_MS);
      capped ??= setTimeout(() => void now(), MOST_MS);
    },
    now,
    async move(found, mine) {
      letGo(found);
      unkept.delete(found);
      if (!(await inTurn(mine))) return;
      // A write that was on its way there may have failed meanwhile.
      unkept.delete(found);
      await forget(found);
    },
    drop(draft) {
      letGo(draft);
      unkept.delete(draft);
      return last.then(() => {
        unkept.delete(draft);
        return forget(draft);
      });
    },
  };
}
