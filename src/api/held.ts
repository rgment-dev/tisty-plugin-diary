import type { DraftCard, DraftFor } from "tisty-api";
import { call, Refused } from "../../sdk/bridge.ts";
import type { Entry } from "../core/entry.ts";
import type { HeldDay, HeldWords } from "./handing.ts";

// What is not sent stays unsent: the person sends it, and Tisty never does on its own.
const whenClosed = "keep";

const asWords = ({ draft, text, print, to }: DraftCard): HeldWords & { readonly print: string } => ({
  draft,
  text,
  print,
  note: to.note === true,
});

export type Held = ReturnType<typeof asWords>;

/** What is written for today and not sent, on any page of the diary: the newest first. */
export const wordsHeld = {
  held: async (): Promise<readonly Held[]> =>
    (await call("drafts.get", {})).items
      .filter(({ to }) => to.kind === "diary")
      .toSorted((one, other) => other.at.localeCompare(one.at))
      .map(asWords),
  /** Goes on with what Tisty had, unless it was for the other place: a note is one, and the words of the day another. */
  async hold({ text, note }: Entry, over: HeldWords & { readonly print?: string } | undefined): Promise<Held> {
    const to: DraftFor = { kind: "diary", ...(note && { note }) };
    const goesOn = over?.note === note && {
      draft: over.draft,
      ...(over.print !== undefined && { print: over.print }),
    };
    const card = asWords(await call("drafts.hold", { to, text, whenClosed, ...goesOn }));
    // What stays is found again with these words in it, which loses nothing.
    if (over && !goesOn) await wordsHeld.dropSeen(over).catch(() => undefined);
    return card;
  },
  /** Lets go of it while it says that: what another page typed on it since is not this one's to drop. */
  async dropSeen({ draft, text }: HeldWords): Promise<void> {
    const now = (await wordsHeld.held()).find((one) => one.draft === draft);
    if (now?.text === text) await dropped(draft);
  },
  drop: (draft: string): Promise<unknown> => dropped(draft),
};

/** Lets go of it. One that is gone already is as good as let go. */
async function dropped(draft: string): Promise<void> {
  try {
    await call("drafts.drop", { draft });
  } catch (why) {
    if (!(why instanceof Refused) || why.why !== "missing") throw why;
  }
}

/** What was typed over a day and not sent. */
export interface HeldOver extends HeldDay {
  readonly draft: string;
  readonly print: string;
  /** Whether the day still says what it did when the person began. */
  readonly isSame: boolean;
}

const asOver = ({ draft, text, print, state, to: { of } }: DraftCard): HeldOver => ({
  draft,
  text,
  print,
  isSame: state === "same",
  entry: of && "entry" in of ? (of.entry ?? "") : "",
});

interface Over {
  readonly entry: string;
  readonly text: string;
  readonly draft?: string;
  /** Names what the day said, or what was held, when the person began to type. */
  readonly print?: string;
  /** What the day said then, for words kept with no print. */
  readonly was?: string;
}

export const overDays = (doc: string) => ({
  held: async (): Promise<readonly HeldOver[]> =>
    (await call("drafts.get", { of: { doc } })).items.map(asOver).filter(({ entry }) => entry),
  /** Whole, so that what two windows type over one day stays apart. */
  hold: async ({ entry, ...said }: Over): Promise<HeldOver> =>
    asOver(
      await call("drafts.hold", { to: { of: { doc, entry } }, whole: true, whenClosed, ...said }),
    ),
  drop: dropped,
});
