import type { DocCard, DocEntry, DocWritten, DrawnEntry, EntryDeleted, TaskCard } from "tisty-api";
import { call, Refused, unminded } from "../../sdk/bridge.ts";
import { newestFirst } from "../core/month.ts";

/** The most entries Tisty draws in one asking. */
const MOST_DRAWN = 200;

interface Read {
  readonly print: string;
  readonly entries: readonly DocEntry[];
}

const goesOn = (next: string | null | undefined) => (next ? { after: next } : {});

/** All the entries of a page. Refused as changed when it changes while it is read. */
export async function entriesOf(id: string): Promise<Read> {
  const first = await call("docs.listEntries", { id });
  const entries = [...first.items];
  let { next } = first;
  while (next !== null) {
    const more = await call("docs.listEntries", { id, after: next });
    if (more.print !== first.print) throw new Refused("changed");
    entries.push(...more.items);
    next = more.next;
  }
  return { print: first.print, entries };
}

/** Draws these entries, and hands over each part as it comes for as long as it is wanted. */
export async function drawnOf(
  { id, print }: { readonly id: string; readonly print: string },
  wanted: readonly string[],
  come: (items: readonly DrawnEntry[]) => boolean,
): Promise<void> {
  for (let from = 0; from < wanted.length; from += MOST_DRAWN) {
    const entries = wanted.slice(from, from + MOST_DRAWN);
    let next: string | null | undefined;
    do {
      const part = await call("docs.draw", { id, print, entries, ...goesOn(next) });
      if (!come(part.items)) return;
      next = part.next;
    } while (next !== null);
  }
}

interface Place {
  readonly id: string;
  readonly print: string;
  readonly entry: string;
}

export const corrected = (at: Place, text: string): Promise<DocWritten> =>
  call("docs.updateEntry", { ...at, text });

/** Tisty asks the person first. The notes of a whole day stay when it is told to keep them, and a piece has none. */
export const removed = (at: Place, keepNotes = false): Promise<EntryDeleted> =>
  call("docs.deleteEntry", { ...at, ...(keepNotes && { keepNotes }) });

export const openLink = (id: string, print: string, link: number): void =>
  unminded(call("docs.openLink", { id, print, link }));

export const openTask = (id: string): void => unminded(call("ui.open", { kind: "task", id }));

/** The tasks done between two days, by the day each counts on and in the order they were done. */
export async function closedBetween(from: string, to: string): Promise<Map<string, TaskCard[]>> {
  const all: TaskCard[] = [];
  let next: string | null | undefined;
  do {
    const part = await call("tasks.list", { status: "closed", from, to, ...goesOn(next) });
    all.push(...part.items);
    next = part.next;
  } while (next !== null);
  const byDay = new Map<string, TaskCard[]>();
  const at = ({ closedAt }: TaskCard) => closedAt ?? "";
  for (const task of all.sort((one, other) => at(one).localeCompare(at(other)))) {
    const day = task.closedOn ?? "";
    byDay.set(day, [...(byDay.get(day) ?? []), task]);
  }
  return byDay;
}

/** The months of a year of the diary, the newest first. */
export async function monthsOf(year: string): Promise<DocCard[]> {
  const months: DocCard[] = [];
  let next: string | null | undefined;
  do {
    const part = await call("docs.list", { ...goesOn(next) });
    months.push(...part.items.filter((one) => one.pageOf === year));
    next = part.next;
  } while (next !== null);
  return newestFirst(months);
}
