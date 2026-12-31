import { type Draft, isSame, joinedTo, woven } from "../core/draft.ts";
import { handWords } from "./handing.ts";
import { type Held, wordsHeld } from "./held.ts";
import { store } from "./store.ts";

const PAUSE_MS = 700;
// Typing with no pause is kept all the same, as Tisty keeps a document.
const MOST_MS = 2_000;
// Tisty takes a page that does not answer for a hung one, so leaving never waits longer.
const LEAVING_MS = 1_000;

interface Screen {
  now(): Draft;
  show(draft: Draft): void;
  isSending(): boolean;
  /** Told why the draft could not be kept, or null once it is. */
  tell(why: unknown): void;
}

export interface Drafts {
  /** Finds what another page of the diary left. */
  look(): Promise<void>;
  /** Keeps what is on the screen after a pause. */
  soon(): void;
  /** Keeps what is on the screen now, or forgets the draft when there is nothing. */
  now(): Promise<void>;
  /** The same for a page about to go, which cannot wait for good. */
  leave(): Promise<void>;
}

/** `mine` under what was written before it, unless its lines are there already. */
const under = (mine: Draft, before: Draft): Draft =>
  isSame(joinedTo(mine, before), mine) ? mine : joinedTo(before, mine);

const rest = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** What is written for today and not sent. Tisty holds it, one for the whole diary, whichever of its pages is on screen. */
export function drafts(screen: Screen): Drafts {
  /** What Tisty holds, as this page last took it. */
  let known: Held | undefined;
  let writes = 0;
  let last: Promise<void> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let capped: ReturnType<typeof setTimeout> | undefined;
  let handing: Promise<void> | undefined;

  const take = (now: Held | undefined) => {
    const mine = screen.now();
    const next = woven(known ?? null, now ?? null, mine);
    known = now;
    if (!isSame(next, mine)) screen.show(next);
  };
  const forget = async () => {
    if (!known) return;
    // Another page may have gone on with it since: only what this one took goes.
    const now = (await wordsHeld.held()).find(({ draft }) => draft === known?.draft);
    if (now && !isSame(now, known)) return screen.isSending() ? undefined : take(now);
    if (now) await wordsHeld.drop(now.draft);
    known = undefined;
  };
  const write = async () => {
    const mine = screen.now();
    try {
      if (!mine) await forget();
      else if (!known || !isSame(mine, known)) {
        const now = await wordsHeld.hold(mine, known);
        // With words of another page in it, they are shown too.
        if (isSame(now, mine)) known = now;
        // Those of another page are not on the screen, so they are not known yet.
        else if (screen.isSending()) known = { ...now, print: known?.print ?? now.print, ...mine };
        else {
          known = { ...now, ...mine };
          take(now);
        }
      }
      screen.tell(null);
    } catch (why) {
      screen.tell(mine && why);
    }
  };
  // One at a time: a reading that ended after a later writing would bring back older words.
  const inTurn = () => {
    writes += 1;
    last = last.then(write);
    return last;
  };
  const look = async (): Promise<void> => {
    // What this plugin kept by itself before Tisty held it goes to Tisty first.
    handing ??= handWords(store, wordsHeld).catch(() => {
      handing = undefined;
    });
    await handing;
    // What is on its way to Tisty may not be in what it gives yet.
    await last;
    const before = writes;
    const held = await wordsHeld.held().catch(() => null);
    if (before !== writes) return last.then(look);
    // An entry on its way stays in the box until it is known what became of it, and so does what was found.
    if (!held || screen.isSending()) return;
    const mine = held.find(({ draft }) => draft === known?.draft);
    const others = held.filter((one) => one !== mine);
    take(mine ?? others.shift());
    if (others.length === 0) return;
    const all = others.reduce<Draft>(under, screen.now());
    if (!isSame(all, screen.now())) screen.show(all);
    await inTurn();
    if (!known || !isSame(all, known)) return;
    // Another window may have typed on one since: those words are not in here.
    const now = await wordsHeld.held().catch((): readonly Held[] => []);
    const isIn = ({ draft, text }: Held) =>
      others.some((one) => one.draft === draft && one.text === text);
    for (const { draft } of now.filter(isIn)) await wordsHeld.drop(draft).catch(() => undefined);
  };
  const now = () => {
    clearTimeout(timer);
    clearTimeout(capped);
    capped = undefined;
    return inTurn();
  };
  return {
    look,
    soon() {
      clearTimeout(timer);
      timer = setTimeout(() => void now(), PAUSE_MS);
      capped ??= setTimeout(() => void now(), MOST_MS);
    },
    now,
    leave: () => Promise.race([now(), rest(LEAVING_MS)]),
  };
}
