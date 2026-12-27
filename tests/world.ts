import type { SheetChangedArgs } from "tisty-api";
import type { Day } from "../src/core/month.ts";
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
  readonly entries?: readonly string[];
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

const CODES: Readonly<Record<string, number>> = { changed: 3, denied: 1, timeout: 4 };

/** A Tisty in memory, with its documents, that can be slow and can say no. */
export class World {
  readonly docs = new Map<string, readonly Said[]>();
  /** Told of each correction as it is written. */
  written: (id: string, entry: Said, text: string) => void = () => undefined;
  outcome: Outcome = "ok";
  readonly #prints = new Map<string, number>();
  readonly #gates = new Map<string, Gate>();

  print(id: string): string {
    return String(this.#prints.get(id) ?? 0).padStart(64, "0");
  }

  change(id: string, next: readonly Said[]): void {
    this.docs.set(id, next);
    this.#prints.set(id, (this.#prints.get(id) ?? 0) + 1);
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

  async answer(method: string, args: Asked): Promise<unknown> {
    const outcome = this.outcome;
    await this.#gates.get(method)?.opened;
    const said = this.#do(method, args, outcome);
    await this.#gates.get(`after ${method}`)?.opened;
    if (said instanceof No) throw said;
    return said;
  }

  #entries(id: string) {
    return (this.docs.get(id) ?? []).map(({ uid, day, words, note }, nth) => ({
      uid,
      entry: String(nth),
      day,
      heading: day,
      level: 2,
      pieces: [
        ...(words ? [{ kind: "words", text: words }] : []),
        ...(note ? [{ kind: "note", text: note }] : []),
      ].map(({ kind, text }, at) => ({
        entry: `${nth}.${at}`,
        kind,
        text: { text, cut: false },
        at: null,
        via: null,
      })),
    }));
  }

  #write({ id, print, entry, text, keepNotes }: Asked, outcome: Outcome): unknown {
    if (print !== this.print(id)) return new No("changed");
    if (outcome === "denied") return new No("denied");
    const now = this.docs.get(id) ?? [];
    const hit = now[Number(entry)];
    if (!hit) return new No("changed");
    this.written(id, hit, text ?? "");
    // As Tisty: to keep the notes there must be some, and words to take out.
    if (keepNotes && !(hit.note && hit.words)) return new No("denied");
    const isLeft = Boolean(text) || keepNotes;
    const others = (one: Said) =>
      one === hit ? (isLeft ? [{ ...one, words: text ?? "" }] : []) : [one];
    this.change(id, now.flatMap(others));
    if (outcome === "timeout") return new No("timeout");
    return { answer: "done", id, print: this.print(id) };
  }

  #do(method: string, args: Asked, outcome: Outcome): unknown {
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
        return this.#write(args, outcome);
      default:
        return new No("denied");
    }
  }
}

// The bridge is one for the whole process, and so is what answers it.
let answering = new World();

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
      const reply = (said: object) => port.onmessage?.({ data: JSON.stringify({ id, ...said }) });
      answering.answer(method, params).then(
        (result) => reply({ result }),
        ({ message }: Error) => reply({ error: { code: CODES[message], message } }),
      );
    },
  };
  const data = { kind: "hello", page: "sheet", look: LOOK };
  for (const hear of heard) hear({ source: TOP, data, ports: [port] });
  return daysOn;
}

type DaysOn = Awaited<ReturnType<typeof plugin>>;
type Now = Parameters<Parameters<DaysOn>[0]["draw"]>[0];

/** A page of the diary over this Tisty, as whoever is in front of it sees it. */
export function pageIn(world: World, daysOn: DaysOn, first: string) {
  answering = world;
  let doc = first;
  let isWritable = true;
  let text = "";
  let now: Now | undefined;
  let isFresh = true;
  let rewritten = 0;
  const line = daysOn(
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
  );
  const sheet = (): SheetChangedArgs => ({
    doc,
    title: "January",
    pageOfTitle: "Diary 2026",
    today: "2026-01-02",
    writable: isWritable,
  });
  return {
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
      line.turn(sheet());
    },
    isWritable: () => isWritable,
    /** Opens a day, and gives the entry it is of and how many its date has, as the page read them. */
    open(nth: number): (Said & { readonly of: number }) | undefined {
      const day = now?.all[nth] as (Day & { readonly entry: { readonly uid: number } }) | undefined;
      if (!day) return undefined;
      const was = isFresh;
      isFresh = true;
      if (!line.edit(day)) {
        isFresh = was;
        return undefined;
      }
      const of = now?.all.filter(({ entry }) => entry.day === day.entry.day).length ?? 0;
      return { uid: day.entry.uid, day: day.entry.day ?? "", words: text, of };
    },
    type(said: string) {
      text = said;
      line.typed(said);
    },
    keep: () => line.keep(),
    cancel: () => line.cancel(),
    away: () => line.leaveAlone(),
  };
}

export type Window = ReturnType<typeof pageIn>;

/** Lets all that is under way end, but for what is held. */
export async function settled(): Promise<void> {
  for (let left = 3; left > 0; left -= 1) await new Promise((done) => setImmediate(done));
}
