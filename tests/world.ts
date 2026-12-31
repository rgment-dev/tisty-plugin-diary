import { AsyncLocalStorage } from "node:async_hooks";
import type { SheetChangedArgs } from "tisty-api";
import { type Day, wordsOf } from "../src/core/month.ts";
import { en } from "../src/words/en.ts";

/** An entry of the diary, which keeps its number wherever it moves to. */
export interface Said {
  readonly uid: number;
  readonly day: string;
  readonly words: string;
  readonly note?: string;
}

/** How the next correction ends: "timeout" is one that was written though its answer never came. */
export type Outcome = "ok" | "timeout" | "denied";

interface Asked {
  readonly id: string;
  readonly print: string;
  readonly entry: string;
  readonly text: string;
  readonly keepNotes?: boolean;
  readonly key: string;
  readonly value: unknown;
  readonly entries?: readonly string[];
  readonly draft?: string;
  readonly was?: string;
  readonly to: { readonly of: Place };
  readonly of: Place;
}

interface Place {
  readonly doc: string;
  readonly entry?: string;
}

/** What Tisty holds of an entry, never put together with what another page typed over it. */
interface Draft {
  readonly id: string;
  readonly doc: string;
  readonly entry: string;
  readonly text: string;
  /** What the entry said as the person began. */
  readonly base: string;
  /** The page that wrote it last. */
  readonly by: number;
}

interface Port {
  onmessage?: (event: { readonly data: string }) => void;
  postMessage(text: string): void;
}

interface Gate {
  readonly opened: Promise<void>;
  open(): void;
}

class No extends Error {}

const CODES: Readonly<Record<string, number>> = { missing: 2, changed: 3, denied: 1, timeout: 4, failed: -32603 };
const asking = new AsyncLocalStorage<{ readonly world: World; readonly page: number }>();

/** A Tisty in memory, with its documents and what the plugin keeps, that can be slow and can fail. */
export class World {
  readonly docs = new Map<string, readonly Said[]>();
  readonly store = new Map<string, unknown>();
  readonly drafts = new Map<string, Draft>();
  readonly gone = new Set<number>();
  /** The calls that fail once. */
  readonly fails = new Set<string>();
  /** What could not be kept, with the page that has it in its memory alone. */
  readonly unkept = new Map<string, number>();
  /** Told of each correction as it is written. */
  written: (page: number, id: string, entry: Said, text: string) => void = () => undefined;
  outcome: Outcome = "ok";
  readonly #prints = new Map<string, number>();
  /** What each entry said once, by its print. */
  readonly #said = new Map<string, string>();
  #made = 0;
  readonly #gates = new Map<string, Gate>();

  print(id: string): string {
    return String(this.#prints.get(id) ?? 0).padStart(64, "0");
  }

  change(id: string, next: readonly Said[]): void {
    this.docs.set(id, next);
    this.#prints.set(id, (this.#prints.get(id) ?? 0) + 1);
  }

  /** All that is typed and not sent, wherever it waits. */
  texts(): string[] {
    const kept = [...this.store.values()].flatMap((one) => (one as { text?: string }).text ?? []);
    return [...kept, ...[...this.drafts.values()].map(({ text }) => text)];
  }

  /** Makes a call wait, or its answer when it is named with "after ". */
  hold(name: string): void {
    if (this.#gates.has(name)) return;
    let open = () => {};
    const opened = new Promise<void>((done) => {
      open = done;
    });
    this.#gates.set(name, { opened, open });
  }

  release(): void {
    for (const gate of this.#gates.values()) gate.open();
    this.#gates.clear();
  }

  async answer(page: number, method: string, args: Asked): Promise<unknown> {
    if (this.gone.has(page)) throw new No("denied");
    const outcome = this.outcome;
    await this.#gates.get(method)?.opened;
    const said = this.#do(page, method, args, outcome);
    await this.#gates.get(`after ${method}`)?.opened;
    if (said instanceof No) throw said;
    return said;
  }

  #entries(id: string) {
    return (this.docs.get(id) ?? []).map(({ uid, day, words, note }) => ({
      uid,
      entry: `e-${uid}`,
      print: this.#printOf(uid, words),
      day,
      heading: day,
      level: 2,
      pieces: [
        ...(words ? [{ kind: "words", text: words }] : []),
        ...(note ? [{ kind: "note", text: note }] : []),
      ].map(({ kind, text }, at) => ({
        entry: `e-${uid}.${at}`,
        kind,
        text: { text, cut: false },
        at: null,
        via: null,
      })),
    }));
  }

  #printOf(uid: number, words: string): string {
    const print = `e-${uid} ${words}`;
    this.#said.set(print, words);
    return print;
  }

  #entry({ doc, entry }: Place): Said | undefined {
    return this.docs.get(doc)?.find(({ uid }) => `e-${uid}` === entry);
  }

  #card({ id, doc, entry, text, base }: Draft) {
    const now = this.#entry({ doc, entry });
    const state = now ? (now.words === base ? "same" : "changed") : "lost";
    return { draft: id, text, print: text, state, to: { of: { doc, entry } } };
  }

  #hold(page: number, { to: { of }, text, draft, print, was }: Asked): unknown {
    const had = draft === undefined ? undefined : this.drafts.get(draft);
    const place = { doc: of.doc, entry: of.entry ?? "" };
    if (!had && !this.#entry(place)) return new No("missing");
    const twin = [...this.drafts.values()].find(
      (one) => one.doc === place.doc && one.entry === place.entry && one.text === text,
    );
    const there = had ?? (draft === undefined ? twin : undefined);
    const isTaken = there && there.by !== page && there.text !== print;
    // A page that typed nothing over what it took changes nothing, and one that did keeps its own apart.
    if (there && isTaken && text === (this.#said.get(print) ?? print)) return this.#card(there);
    const over = isTaken && there.text !== text ? undefined : there;
    this.#made += 1;
    const base = there?.base ?? was ?? this.#said.get(print) ?? print;
    const next = { id: over?.id ?? `d-${this.#made}`, ...place, text, base, by: page };
    this.drafts.set(next.id, next);
    return this.#card(next);
  }

  #write(page: number, { id, print, entry, text, keepNotes }: Asked, outcome: Outcome): unknown {
    const now = this.docs.get(id) ?? [];
    const hit = this.#entry({ doc: id, entry });
    if (!hit) return new No("missing");
    if (print !== this.#printOf(hit.uid, hit.words)) return new No("changed");
    if (outcome === "denied") return new No("denied");
    // As Tisty: to keep the notes there must be some, and words to take out.
    if (keepNotes && !(hit.note && hit.words)) return new No("denied");
    this.written(page, id, hit, text ?? "");
    const isLeft = Boolean(text) || keepNotes;
    const others = (one: Said) =>
      one === hit ? (isLeft ? [{ ...one, words: text ?? "" }] : []) : [one];
    this.change(id, now.flatMap(others));
    if (outcome === "timeout") return new No("timeout");
    return { answer: "done", id, print: this.print(id) };
  }

  #do(page: number, method: string, args: Asked, outcome: Outcome): unknown {
    if (this.fails.delete(method)) {
      if (method === "drafts.hold") this.unkept.set(args.text, page);
      return new No("failed");
    }
    switch (method) {
      case "docs.listEntries":
        return { items: this.#entries(args.id), next: null, print: this.print(args.id) };
      case "docs.draw": {
        if (args.print !== this.print(args.id)) return new No("changed");
        const wanted = this.#entries(args.id).filter(({ entry }) => args.entries?.includes(entry));
        const items = wanted.map(({ entry }) => ({ entry, html: "<p></p>" }));
        return { items, next: null };
      }
      case "docs.updateEntry":
      case "docs.deleteEntry":
        return this.#write(page, args, outcome);
      case "drafts.hold":
        return this.#hold(page, args);
      case "drafts.get": {
        const items = [...this.drafts.values()].filter(({ doc }) => doc === args.of.doc);
        return { items: items.map((one) => this.#card(one)), next: null };
      }
      case "drafts.drop":
        return this.drafts.delete(args.draft ?? "") ? { answer: "done" } : new No("missing");
      case "store.set":
        this.store.set(args.key, args.value);
        return null;
      case "store.get":
        return { value: this.store.get(args.key) ?? null };
      case "store.list":
        return { items: [...this.store.keys()], next: null };
      case "store.delete":
        return { deleted: this.store.delete(args.key) };
      default:
        return new No("denied");
    }
  }
}

/** A clock that only moves when it is told, for what waits for a pause. */
export function clock() {
  const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const waiting = new Map<number, { readonly at: number; run(): void }>();
  let now = 0;
  let made = 0;
  const start = (run: () => void, ms = 0) => {
    made += 1;
    const inside = AsyncLocalStorage.snapshot();
    waiting.set(made, { at: now + ms, run: () => inside(run) });
    return made;
  };
  Object.assign(globalThis, { setTimeout: start, clearTimeout: (id: number) => waiting.delete(id) });
  return {
    move(ms: number) {
      now += ms;
      for (const [id, { at, run }] of [...waiting]) if (at <= now && waiting.delete(id)) run();
    },
    stop: () => Object.assign(globalThis, real),
  };
}

const TOP = {};
const LOOK = { theme: {}, hues: {}, dark: false, language: "en" };

/** Opens the plugin's own bridge with no browser, and gives its handler of the days. */
export async function plugin() {
  const heard: ((event: unknown) => void)[] = [];
  const root = { style: { setProperty() {} }, dataset: {}, lang: "" };
  Object.assign(globalThis, {
    window: {
      top: TOP,
      addEventListener(kind: string, hear: (event: unknown) => void) {
        if (kind === "message") heard.push(hear);
      },
    },
    document: { documentElement: root },
  });
  const { daysOn } = await import("../src/handlers/days.ts");
  const port: Port = {
    postMessage(text) {
      const { id, method, params } = JSON.parse(text);
      const from = asking.getStore();
      if (!from) throw new Error(`nobody asked for ${method}`);
      const reply = (said: object) => port.onmessage?.({ data: JSON.stringify({ id, ...said }) });
      from.world.answer(from.page, method, params).then(
        (result) => reply({ result }),
        ({ message }: Error) => reply({ error: { code: CODES[message], message } }),
      );
    },
  };
  const data = { kind: "hello", page: "sheet", look: LOOK, permissions: ["store.own"] };
  for (const hear of heard) hear({ source: TOP, data, ports: [port] });
  return daysOn;
}

type DaysOn = Awaited<ReturnType<typeof plugin>>;
type Now = Parameters<Parameters<DaysOn>[0]["draw"]>[0];

/** An entry as a page shows it. */
export interface Shown extends Said {
  /** How many its date has. */
  readonly of: number;
}

let pages = 0;

/** A page of the diary in one window, as whoever is in front of it sees it. */
export function pageIn(world: World, daysOn: DaysOn, first: string) {
  pages += 1;
  const id = pages;
  const inside = <T>(work: () => T): T => asking.run({ world, page: id }, work);
  let doc = first;
  let isWritable = true;
  let text = "";
  let now: Now | undefined;
  let isFresh = true;
  let rewritten = 0;
  const line = inside(() =>
    daysOn(
      {
        words: () => en,
        write(said) {
          if (!isFresh) rewritten += 1;
          isFresh = false;
          text = said;
        },
        draw(next) {
          now = next;
          if (next.editing === null) isFresh = true;
        },
      },
      false,
    ),
  );
  const sheet = (): SheetChangedArgs => ({
    doc,
    title: "January",
    pageOfTitle: "Diary 2026",
    today: "2026-01-02",
    writable: isWritable,
  });
  const shownIn = (day: Day): Shown => ({
    uid: (day as Day & { readonly entry: { readonly uid: number } }).entry.uid,
    day: day.entry.day ?? "",
    words: wordsOf(day),
    of: now?.all.filter(({ entry }) => entry.day === day.entry.day).length ?? 0,
  });
  return {
    id,
    doc: () => doc,
    /** What its open box says, or null while none is. */
    box: () => (now && now.editing !== null ? text : null),
    isBusy: () => now?.isBusy === true,
    why: () => now?.whyNotKept ?? "",
    /** How many times an open box was written over from inside. */
    rewritten: () => rewritten,
    turn(next: { readonly doc?: string; readonly writable?: boolean } = {}) {
      doc = next.doc ?? doc;
      isWritable = next.writable ?? isWritable;
      inside(() => line.turn(sheet()));
    },
    isWritable: () => isWritable,
    /** Opens a day, and gives the entry it is of and how many its date has, as the page read them. */
    open(nth: number): Shown | undefined {
      const day = now?.all[nth];
      if (!day) return undefined;
      const was = isFresh;
      isFresh = true;
      if (inside(() => line.edit(day))) return shownIn(day);
      isFresh = was;
      return undefined;
    },
    /** Puts what is typed over what the day says now, and gives the entry the page shows there. */
    choose(): Shown | undefined {
      const day = now?.isChanged && !now.isBusy && now.all.find(({ key }) => key === now?.editing);
      if (!day) return undefined;
      const shown = shownIn(day);
      inside(() => line.keepMine());
      return shown;
    },
    type(said: string) {
      text = said;
      inside(() => line.typed(said));
    },
    keep: () => inside(() => line.keep()),
    cancel: () => inside(() => line.cancel()),
    away: () => inside(() => line.leaveAlone()),
    leave: () => inside(() => line.leave()),
  };
}

export type Window = ReturnType<typeof pageIn>;

/** Lets all that is under way end, but for what is held. */
export async function settled(): Promise<void> {
  for (let left = 3; left > 0; left -= 1) await new Promise((done) => setImmediate(done));
}
