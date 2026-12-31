import type { DocCard, DocEntry, DocPiece } from "tisty-api";

export interface Day {
  /** Names the day from one reading to the next, which the name Tisty gives its entry does not. */
  readonly key: string;
  readonly entry: DocEntry;
}

/** A day as Tisty draws it. */
export interface Drawing {
  readonly html: string;
  /** The print its links are numbered for. */
  readonly print: string;
}

/** The entries of a month, each named by its day and by which of that day it is. */
export function daysOf(entries: readonly DocEntry[]): Day[] {
  const met = new Map<string, number>();
  return entries.map((entry) => {
    const day = entry.day ?? "";
    const nth = met.get(day) ?? 0;
    met.set(day, nth + 1);
    return { key: `${day} ${nth}`, entry };
  });
}

/** These days with the one of that name in its place, holding nothing, when it is no longer there. */
export function withDay(days: readonly Day[], key: string): readonly Day[] {
  if (days.some((one) => one.key === key)) return days;
  const [day = ""] = key.split(" ");
  const gone: Day = {
    key,
    entry: { entry: "", day: day || null, heading: null, level: null, pieces: [], print: null },
  };
  // The newest is on top, and what has no day goes over them all.
  const under = days.findIndex(({ entry }) => !day || (entry.day !== null && entry.day < day));
  const at = under < 0 ? days.length : under;
  return [...days.slice(0, at), gone, ...days.slice(at)];
}

/** What is corrected of a day: all its words but its notes. */
export const wordsOf = ({ entry }: Day): string =>
  entry.pieces
    .filter(({ kind }) => kind !== "note")
    .map(({ text }) => text.text)
    .join("\n\n");

/** Whether a day says these words already, as one that is gone says none. */
export const isSaid = (day: Day | undefined, text: string): boolean =>
  (day ? wordsOf(day).trim() : "") === text.trim();

export const isWhole = ({ entry }: Day): boolean => entry.pieces.every(({ text }) => !text.cut);

const saidIn = ({ kind, at, text }: DocPiece) => [kind, at, text.text];

/** Tells whether two readings of a day hold the same. */
export const saysOf = ({ entry }: Day): string => JSON.stringify(entry.pieces.map(saidIn));

/** The piece of a day that says the same as this one did, looked for first where it was. */
export function sameIn(day: Day, was: DocPiece, nth: number): DocPiece | undefined {
  const { pieces } = day.entry;
  const said = JSON.stringify(saidIn(was));
  return [pieces[nth], ...pieces].find((one) => one && JSON.stringify(saidIn(one)) === said);
}

export type Correction =
  | { readonly does: "nothing" }
  | { readonly does: "write"; readonly entry: string; readonly text: string }
  | { readonly does: "remove"; readonly entry: string; readonly keepNotes: boolean };

/** What to ask of Tisty so that a day says this. With no words left, the day goes, or only they do when it has notes. */
export function correctionOf(day: Day, said: string): Correction {
  const text = said.trim();
  if (text === wordsOf(day).trim()) return { does: "nothing" };
  if (text) return { does: "write", entry: day.entry.entry, text };
  const keepNotes = day.entry.pieces.some(({ kind }) => kind === "note");
  return { does: "remove", entry: day.entry.entry, keepNotes };
}

const two = (one: number) => String(one).padStart(2, "0");

const noon = (day: string) => new Date(`${day}T12:00`);

export const weekdayOf = (day: string, language: string): string =>
  noon(day).toLocaleDateString(language, { weekday: "long" }).slice(0, 3).toLowerCase();

const monthOf = (day: string, language: string): string =>
  noon(day).toLocaleDateString(language, { month: "long" });

const LANGUAGES = ["en", "es", "fr"];
const NAMED = new Map(
  Array.from({ length: 12 }, (_, nth) => nth + 1).flatMap((month) =>
    LANGUAGES.map((language) => [monthOf(`2026-${two(month)}-01`, language).toLowerCase(), month]),
  ),
);

/** Which month a page is, or 0 for one that is none. It keeps the name of the language it was begun in, and what the person added. */
export function monthIn({ title }: DocCard): number {
  const said = (title ?? "").toLowerCase().split(/[^\p{L}]+/u);
  return NAMED.get(said.find((word) => NAMED.has(word)) ?? "") ?? 0;
}

/** The pages of a year, its newest month first. */
export const newestFirst = (pages: readonly DocCard[]): DocCard[] =>
  pages.toSorted((one, other) => monthIn(other) - monthIn(one));

/** When a note was stuck, as its paper says it. Its moment is on the clock of whoever wrote it, so it is not turned to this one. */
export function stuckAt(moment: string, language: string): string {
  const [day = "", time = ""] = moment.split(" ");
  const said = noon(day).toLocaleDateString(language, { day: "numeric", month: "short" });
  return time ? `${said} · ${time}` : said;
}

interface Title {
  readonly over: string;
  readonly big: string;
}

interface Named {
  readonly title: string | null;
  readonly pageOfTitle: string | null;
  readonly today: string;
}

/** The title over the days: today's in the month under way, and otherwise the one of the page. */
export function titleOf(
  { title, pageOfTitle, today }: Named,
  days: readonly Day[],
  language: string,
): Title {
  const big = title ?? "";
  if (pageOfTitle === null) return { over: "", big };
  const year = /\d{4}/.exec(pageOfTitle)?.[0] ?? "";
  const over = `${big} ${year}`.trim();
  const month = today.slice(0, 7);
  const isNamed =
    year === today.slice(0, 4) && big.toLowerCase() === monthOf(today, language).toLowerCase();
  if (!isNamed && !days.some(({ entry }) => entry.day?.startsWith(month))) return { over, big };
  const weekday = noon(today).toLocaleDateString(language, { weekday: "long" });
  const first = weekday.charAt(0).toLocaleUpperCase(language);
  return { over, big: `${first}${weekday.slice(1)} ${Number(today.slice(8))}` };
}
