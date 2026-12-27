import { call } from "../../sdk/bridge.ts";

const PAUSE_MS = 700;
const START = "day ";

/** A day being corrected and not kept yet. */
export interface Correcting {
  /** The day, as the page names it. */
  readonly key: string;
  /** What it said when the person opened it. */
  readonly was: string;
  readonly text: string;
}

export interface Corrections {
  /** The one the person left halfway on this page, whether its day is still there or not. */
  left(): Promise<Correcting | undefined>;
  /** Keeps it after a pause in the typing. */
  soon(one: Correcting): void;
  /** Keeps now what was waiting for that pause. */
  now(): Promise<void>;
  drop(key: string): Promise<void>;
}

const asCorrecting = (key: string, kept: unknown): Correcting | undefined => {
  const { was, text } = (kept ?? {}) as Partial<Record<string, unknown>>;
  return typeof was === "string" && typeof text === "string" ? { key, was, text } : undefined;
};

/** What is written over the days of a page and not kept yet, on this computer alone. */
export function correctionsOn(page: string, tell: (why: unknown) => void): Corrections {
  const start = `${START}${page} `;
  let waiting: Correcting | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: Promise<void> = Promise.resolve();
  // One at a time, or one that ends late would bring back older words.
  const inTurn = (work: () => Promise<unknown>) => {
    last = last.then(work).then(() => tell(null), tell);
    return last;
  };
  const now = () => {
    clearTimeout(timer);
    const one = waiting;
    waiting = undefined;
    if (!one) return last;
    const { key, was, text } = one;
    return inTurn(() => call("store.set", { key: start + key, value: { was, text } }));
  };
  return {
    async left() {
      await last;
      const { items } = await call("store.list", {});
      const key = items.find((one) => one.startsWith(start));
      if (key === undefined) return undefined;
      return asCorrecting(key.slice(start.length), (await call("store.get", { key })).value);
    },
    soon(one) {
      waiting = one;
      clearTimeout(timer);
      timer = setTimeout(() => void now(), PAUSE_MS);
    },
    now,
    drop(key) {
      if (waiting?.key === key) {
        clearTimeout(timer);
        waiting = undefined;
      }
      return inTurn(() => call("store.delete", { key: start + key }));
    },
  };
}
