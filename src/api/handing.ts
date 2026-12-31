import { asDraft, type Draft, isSame, joinedTo } from "../core/draft.ts";
import { type Day, isSaid, isWhole } from "../core/month.ts";
import { asKept, carries, type Kept } from "../core/kept.ts";

export type { Kept };

const WORDS = "draft";
const DAY = "day ";

/** Where this plugin kept drafts by itself. */
export interface Store {
  list(): Promise<readonly string[]>;
  get(key: string): Promise<unknown>;
  delete(key: string): Promise<unknown>;
}

/** What is written for today and not sent, as Tisty holds it. */
export interface HeldWords {
  readonly draft: string;
  readonly text: string;
  readonly note: boolean;
}

export interface Words {
  held(): Promise<readonly HeldWords[]>;
  /** Holds these words, over a draft Tisty has already or as a new one, and gives what it holds by then. */
  hold(words: NonNullable<Draft>, over: HeldWords | undefined): Promise<HeldWords>;
  drop(draft: string): Promise<unknown>;
}

const holds = (held: Draft, words: Draft) => isSame(joinedTo(held, words), held);

/** Hands Tisty the words this plugin kept by itself, and lets go of each only once Tisty said it has them. */
export async function handWords(store: Store, tisty: Words): Promise<void> {
  const keys = (await store.list()).filter((key) => key === WORDS || key.startsWith(`${WORDS}-`));
  const left: (readonly [key: string, words: NonNullable<Draft>])[] = [];
  for (const key of keys.sort()) {
    const words = asDraft(await store.get(key));
    if (words) left.push([key, words]);
  }
  if (left.length === 0) return;
  const over = (await tisty.held())[0];
  const had: Draft = over ? { text: over.text, note: over.note } : null;
  const all = left.reduce<Draft>((mine, [, words]) => joinedTo(mine, words), had);
  const now = all && !isSame(all, had) ? await tisty.hold(all, over) : had;
  for (const [key, words] of left) if (holds(now, words)) await store.delete(key);
  await alone(tisty);
}

/** Two windows that hand over at once hold the same words twice: the one that ends last leaves one. */
async function alone(tisty: Words): Promise<void> {
  const met: HeldWords[] = [];
  for (const one of (await tisty.held()).toSorted((a, b) => (a.draft < b.draft ? -1 : 1))) {
    if (met.some((other) => isSame(other, one))) await tisty.drop(one.draft);
    else met.push(one);
  }
}

/** The words over a day of a page, as Tisty holds them. */
export interface HeldDay {
  readonly entry: string;
  readonly text: string;
}

export interface Corrections {
  held(): Promise<readonly HeldDay[]>;
  hold(entry: string, was: string, text: string): Promise<HeldDay>;
  turnedDown(why: unknown, one: Kept, day: Day): Promise<void>;
}

/**
 * Hands Tisty what was left halfway over the days of a page. What was of a day that is no longer there
 * has no place in Tisty: it stays where it is, and is given back to be shown.
 */
export async function handCorrections(
  store: Store,
  tisty: Corrections,
  doc: string,
  days: readonly Day[],
): Promise<readonly Kept[]> {
  const gone: Kept[] = [];
  const named = namedBefore(days);
  const keys = (await store.list()).filter((key) => key.startsWith(`${DAY}${doc} `));
  for (const key of keys) {
    const one = asKept(key, await store.get(key));
    if (!one) continue;
    const day = named.get(one.key);
    const isSpent = one.text === one.was || isSaid(day, one.text);
    const isThere = day !== undefined && isWhole(day) && countOf(days, day) === one.of;
    if (!isSpent && !isThere) gone.push(one);
    else if (isSpent || (day && (await isHeld(tisty, day, one)))) await store.delete(key);
  }
  return gone;
}

/** The days as this plugin named them when it kept the drafts: by their date and by which of that date they were. */
function namedBefore(days: readonly Day[]): ReadonlyMap<string, Day> {
  const met = new Map<string, number>();
  return new Map(
    days.map((one) => {
      const day = one.entry.day ?? "";
      const nth = met.get(day) ?? 0;
      met.set(day, nth + 1);
      return [`${day} ${nth}`, one];
    }),
  );
}

/** What is typed over a day that is gone, as this plugin keeps it: of a date with no entry, so it is never taken for another. */
export function asAlone(
  { doc, day, text }: { readonly doc: string; readonly day: string | null; readonly text: string },
  at = `${DAY}${doc} ${crypto.getRandomValues(new Uint32Array(2)).join("-")}`,
): readonly [at: string, kept: Omit<Kept, "at">] {
  return [at, { key: `${day ?? ""} 0`, of: 0, was: "", text }];
}

const countOf = (days: readonly Day[], { entry }: Day): number =>
  days.filter((one) => one.entry.day === entry.day).length;

async function isHeld(tisty: Corrections, day: Day, one: Kept): Promise<boolean> {
  const { entry } = day.entry;
  const has = ({ entry: of, text }: HeldDay) => of === entry && carries(text, one);
  try {
    return (await tisty.held()).some(has) || has(await tisty.hold(entry, one.was, one.text));
  } catch (why) {
    await tisty.turnedDown(why, one, day);
    // It stays where it is, and one that Tisty does not take keeps none of the others from it.
    return false;
  }
}
