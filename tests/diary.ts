import type { TestContext } from "node:test";
import type { Frame } from "playwright-core";
import type { DocEntry, DocListed, DocPiece, TaskCard } from "tisty-api";
import { tisty } from "../sdk/simulated.mjs";
import { wordsOf } from "../src/core/month.ts";
import { keeper, printOf } from "./drafts.ts";

// Longer than the one of the sdk, since a machine that runs other things takes its time.
const EVENTUALLY_MS = 30_000;

export async function eventually(isSo: () => boolean | Promise<boolean>, what: string) {
  const until = Date.now() + EVENTUALLY_MS;
  while (!(await isSo())) {
    if (Date.now() > until) throw new Error(`it never came to be that ${what}`);
    await new Promise((done) => setTimeout(done, 20));
  }
}

export const SHOWN = "2026-01-01-sheet.md";
export const written = (id = SHOWN, print = "0".repeat(64)) => ({ id, print, entry: null });

export const PRINT = "0".repeat(64);

export type Said = Omit<DocPiece, "entry">;

const piece = (kind: DocPiece["kind"], text: string, more: Partial<Said> = {}): Said => ({
  kind,
  text: { text, cut: false },
  title: null,
  at: null,
  via: null,
  hue: null,
  mark: null,
  print: null,
  ...more,
});

type ByDate = Readonly<Record<string, readonly Said[]>>;
type InAList = readonly (readonly [string, readonly Said[]])[];
/** By their date, or in a list when a date has more than one. */
type Days = ByDate | InAList;

const isList = (days: Days): days is InAList => Array.isArray(days);

/** The entries of a page, named as Tisty names them. */
export const entriesOf = (days: Days): DocEntry[] =>
  (isList(days) ? days : Object.entries(days)).map(([day, pieces], nth) => ({
    entry: String(nth),
    day,
    heading: day,
    level: 2,
    pieces: pieces.map((one, at) => ({ ...one, entry: `${nth}.${at}` })),
    print: null,
  }));

export const said = {
  words: (text: string) => piece("words", text),
  note: (text: string) => piece("note", text, { at: "2026-01-02 10:11" }),
  signed: (text: string) => piece("signed", text, { via: "Helper", at: "2026-01-01 10:00" }),
};

export const cardOf = (id: string, title: string, pageOf: string | null = SHOWN): DocListed => ({
  above: null,
  fields: null,
  wordsFields: null,
  id,
  title,
  createdAt: null,
  pageOf,
  position: 0,
  archived: false,
  changedAt: null,
  flagged: false,
  folder: null,
  kind: "diary",
  language: null,
  locked: false,
  tags: [],
});

export const taskOf = (
  id: string,
  title: string,
  closedAt: string | null,
  closedOn: string | null = closedAt?.slice(0, 10) ?? null,
): TaskCard => ({
  id,
  title,
  closed: closedAt !== null,
  closedAt,
  closedOn,
  day: null,
  deadline: null,
  list: null,
  owner: "person",
  partOf: null,
  priority: null,
  tags: [],
});

const saidBy = ({ day, pieces }: DocEntry) =>
  JSON.stringify([day, pieces.map(({ kind, at, text }) => [kind, at, text.text])]);

/** A month as Tisty would keep it, which reads, draws, corrects, takes out and holds what is not sent. */
export function month(first: Days) {
  let entries: DocEntry[] = [];
  let turn = 0;
  let made = 0;
  const said = new Map<string, string>();
  const print = () => String(turn).padStart(64, "0");
  /** An entry keeps its name while it says the same or is of the same date, wherever it moves to. */
  const named = (next: Days): DocEntry[] => {
    const fresh = entriesOf(next);
    const free = new Set(entries);
    const take = (one: DocEntry | undefined) => (one && free.delete(one) ? one : undefined);
    const kept = fresh.map((one, nth) => {
      const there = entries[nth];
      return there && saidBy(there) === saidBy(one) ? take(there) : undefined;
    });
    fresh.forEach((one, nth) => {
      kept[nth] ??= take([...free].find((was) => saidBy(was) === saidBy(one)));
    });
    return fresh.map((one, nth) => {
      const entry = (kept[nth] ?? take([...free].find((was) => was.day === one.day)))?.entry ?? String(made++);
      const now = {
        ...one,
        entry,
        print: printOf(`${entry} ${saidBy(one)}`),
        pieces: one.pieces.map((piece, at) => ({ ...piece, entry: `${entry}.${at}` })),
      };
      said.set(now.print, wordsOf({ key: entry, entry: now }));
      return now;
    });
  };
  const change = (next: Days) => {
    entries = named(next);
    turn += 1;
  };
  entries = named(first);
  const drafts = keeper({
    entry(entry) {
      const now = entries.find((one) => one.entry === entry);
      return now && { words: wordsOf({ key: entry, entry: now }), print: now.print ?? "" };
    },
    said: (of) => said.get(of),
  });
  /** Leaves a draft over an entry, as a window that is gone would. */
  const leftOver = (entry: string, text: string) => {
    const now = entries.find((one) => one.entry === entry);
    drafts.answers["drafts.hold"]({
      to: { of: { doc: SHOWN, entry } },
      text,
      whole: true,
      whenClosed: "keep",
      print: now?.print ?? "",
    });
  };
  // Tisty draws a note of a day on its own paper.
  const inside = ({ kind, text }: DocPiece) =>
    kind === "note"
      ? `<blockquote class="callout" data-callout="idea" data-hue="pink" data-side="right"><p>${text.text}</p></blockquote>`
      : `<p>${text.text}</p>`;
  const drawn = ({ entry, pieces }: DocEntry) => ({
    entry,
    html: pieces.map((one) => `<section data-entry="${one.entry}">${inside(one)}</section>`).join(""),
  });
  return {
    change,
    print,
    drafts,
    leftOver,
    printOf: (entry: string) => entries.find((one) => one.entry === entry)?.print ?? "",
    entries: () => entries,
    answers: {
      ...drafts.answers,
      "docs.listEntries": () => ({ items: entries, next: null, print: print() }),
      "docs.draw": ({ entries: wanted }: { readonly entries?: readonly string[] }) => ({
        items: entries.filter(({ entry }) => !wanted || wanted.includes(entry)).map(drawn),
        next: null,
        print: print(),
      }),
    } satisfies Answers,
  };
}

export type Answers = NonNullable<NonNullable<Parameters<typeof tisty>[1]>["answers"]>;
type Mine = Awaited<ReturnType<typeof tisty>>;

export const asked = (mine: Mine, method: Parameters<Mine["asked"]>[0]) => mine.asked(method);

/** What the simulated Tisty says of a refusal, as the real one does in the language of the person. */
export const saidOf = (why: string) => `What Tisty says of ${why}, in the language of the person.`;

export const reasonOf = (said: { readonly refused: { readonly data: unknown } | null }) =>
  (said.refused?.data as { readonly reason?: string } | undefined)?.reason;

export function pageOf(frame: Frame) {
  return {
    frame,
    text: frame.locator(".composer textarea"),
    send: frame.locator(".send"),
    stick: frame.locator(".stick"),
    trouble: frame.locator(".composer .trouble"),
    days: frame.locator(".day"),
    box: frame.locator(".box textarea"),
    keep: frame.locator(".box .keep"),
    why: frame.locator(".box .trouble"),
    over: frame.locator("body > .trouble"),
  };
}

export async function sheet(t: TestContext, how: Parameters<typeof tisty>[1] = {}) {
  const mine = await tisty(t, {
    ...how,
    answers: { ...month({}).answers, "docs.addEntry": written(), ...how.answers },
  });
  const page = pageOf(await mine.open("sheet.html"));
  await page.send.waitFor();
  return { mine, ...page };
}

export const on = (frame: Frame, system: "Windows" | "Macintosh") =>
  frame.evaluate((said) => {
    Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => said });
  }, system);
