import { createHash } from "node:crypto";
import type { DraftCard, DraftFor, DraftsGetArgs, DraftsHoldArgs } from "tisty-api";
import { refuses } from "../sdk/simulated.mjs";

/** The entries the drafts are written over, as they are by now. */
export interface Under {
  entry(entry: string): { readonly words: string; readonly print: string } | undefined;
  /** What an entry said when it had this print. */
  said(print: string): string | undefined;
}

export const printOf = (said: string): string => createHash("sha256").update(said).digest("hex");

interface Held extends Omit<DraftCard, "print" | "state"> {
  /** What its entry said as the person began. */
  readonly base: string | undefined;
}

const entryOf = (to: DraftFor): string | undefined =>
  to.of && "entry" in to.of ? to.of.entry : undefined;

/** What Tisty holds of what is typed and not sent, on one computer. */
export function keeper(under: Under) {
  const has = new Map<string, Held>();
  let made = 0;

  const cardOf = ({ base, ...held }: Held): DraftCard => {
    const entry = entryOf(held.to);
    const now = entry === undefined ? undefined : under.entry(entry);
    const state = entry === undefined || now?.words === base ? "same" : now ? "changed" : "lost";
    return { ...held, print: printOf(held.text), state };
  };
  const hold = ({ to, text, draft, print, was, whenClosed = "save", whole = false }: DraftsHoldArgs) => {
    const entry = entryOf(to);
    let there = draft === undefined ? undefined : has.get(draft);
    let holds = text;
    if (entry !== undefined) {
      if (!there && !under.entry(entry)) return refuses("missing")();
      there ??=
        draft === undefined
          ? [...has.values()].find((one) => entryOf(one.to) === entry && one.text === text)
          : undefined;
    } else if (there && print !== undefined && print !== printOf(there.text) && there.text !== text) {
      // Another page added to it since this one took it.
      holds = `${there.text}\n${text}`;
    }
    made += 1;
    const next: Held = {
      draft: there?.draft ?? `d-${made}`,
      to,
      text: holds,
      at: new Date().toISOString(),
      whenClosed,
      whole,
      base: there ? there.base : (was ?? under.said(print ?? "")),
    };
    has.set(next.draft, next);
    return cardOf(next);
  };
  const texts = (of: (held: Held) => boolean) =>
    [...has.values()].filter(of).map(({ text }) => text).sort();

  return {
    has,
    /** All that is held, over days and for today. */
    texts: () => texts(() => true),
    /** What is held for today. */
    words: () => texts(({ to }) => to.kind === "diary"),
    answers: {
      "drafts.hold": hold,
      "drafts.get": ({ of }: DraftsGetArgs) => ({
        items: [...has.values()]
          .filter(({ to }) => !of || (to.of && "doc" in to.of && to.of.doc === of.doc))
          .map(cardOf),
        next: null,
      }),
      "drafts.drop": ({ draft }: { readonly draft: string }) =>
        has.delete(draft)
          ? { answer: "done" as const, print: null, review: null, things: [] }
          : refuses("missing")(),
    },
  };
}
