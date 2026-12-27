import assert from "node:assert/strict";
import { before, test } from "node:test";
import { type Outcome, pageIn, plugin, type Said, settled, World } from "../world.ts";

// By hand, for many more: SEQUENCES=100000 SEED=2 node --test tests/unit/boxes.test.ts
const SEQUENCES = Number(process.env.SEQUENCES ?? 3_000);
const SEED = Number(process.env.SEED ?? 20_261_227);
const LENGTH = 14;
const [JANUARY, FEBRUARY] = ["january.md", "february.md"];
const IN_FEBRUARY: readonly number[] = [4, 5, 6];

/** An entry as it was when its box opened. */
interface Origin extends Said {
  readonly doc: string;
  /** How many its date had. */
  readonly of: number;
}

type Step = readonly [what: string, nth: number];

const ONES =
  "type type type erase undo cancel cancelTwice away keep keep keepTwice keepLate keepTimeout keepDenied otherDoc lock same";
const SLOW = "docs.updateEntry docs.deleteEntry docs.listEntries docs.draw";
const STEPS: readonly Step[] = [
  ...[0, 1, 2].flatMap((nth): Step[] => [["open", nth], ["open", nth]]),
  ...[0, 1].flatMap((nth) => ["edit", "remove", "twin"].map((what): Step => [what, nth])),
  ...SLOW.split(" ").map((what): Step => [`hold ${what}`, 0]),
  ...`${ONES} release release release turn turn turn turn`.split(" ").map((what): Step => [what, 0]),
];
const stepsOf = (said: string): readonly Step[] =>
  said.split(" > ").map((one): Step => {
    const [, what = "", nth] = /^(.+) (\d)$/.exec(one) ?? [];
    return [what, Number(nth)];
  });
// What breaks a promise when one of the rules is missing, in as few steps as it takes.
const EACH_RULE = [
  "open 0 > remove 0 > turn 0",
  "open 0 > edit 0 > turn 0",
  "open 0 > type 0 > twin 0 > turn 0 > keep 0",
  "open 0 > type 0 > otherDoc 0 > keep 0",
  "otherDoc 0 > open 1 > type 0 > same 0 > otherDoc 0",
] as const;

let daysOn: Awaited<ReturnType<typeof plugin>>;
before(async () => {
  daysOn = await plugin();
});

/** Runs these steps, and says which promise to whoever writes was broken. */
async function brokenBy(steps: readonly Step[]): Promise<string | undefined> {
  const world = new World();
  world.change(JANUARY, [
    { uid: 1, day: "2026-01-02", words: "Rain", note: "Bread" },
    { uid: 2, day: "2026-01-02", words: "Wind" },
    { uid: 3, day: "2026-01-01", words: "Sun" },
  ]);
  world.change(FEBRUARY, [
    { uid: 4, day: "2026-02-03", words: "Fog", note: "Milk" },
    { uid: 5, day: "2026-01-02", words: "Rain" },
    { uid: 6, day: "2026-01-02", words: "Wind" },
  ]);
  const page = pageIn(world, daysOn, JANUARY);
  const countOf = (doc: string, day: string) =>
    (world.docs.get(doc) ?? []).filter((one) => one.day === day).length;
  let opened: Origin | undefined;
  /** What is typed in the box and neither kept nor let go. */
  let typed: string | undefined;
  let pressed: { readonly of: Origin | undefined; readonly text: string } | undefined;
  let broken: string | undefined;
  let made = 10;
  const next = () => {
    made += 1;
    return made;
  };
  world.written = (doc, hit, text) => {
    const press = pressed;
    pressed = undefined;
    // Kept, whatever becomes of it later from elsewhere.
    if (typed?.trim() === text) typed = undefined;
    const of = press?.of;
    // Two of one date that say the same cannot be told apart once there are as many as there were.
    const isTwin = doc === of?.doc && hit.day === of.day && countOf(doc, of.day) === of.of;
    const isSeen = hit.words === of?.words;
    if (press && isSeen && (hit.uid === of?.uid || isTwin) && text === press.text.trim()) return;
    broken ??= `"${text}" was written over "${hit.words}", and what was asked is ${JSON.stringify(press)}`;
  };
  const isWritten = (text: string) =>
    (world.docs.get(opened?.doc ?? "") ?? []).some(({ words }) => words === text.trim());

  // Whoever writes only ever corrects words here: a note goes with its entry when it goes elsewhere.
  const notesIn = () =>
    [...world.docs.values()].flat().flatMap(({ uid, note }) => (note ? [`${uid} ${note}`] : []));
  let notes = notesIn();

  const type = (text: string) => {
    if (page.box() === null || page.isBusy()) return;
    typed = text.trim() && text !== opened?.words ? text : undefined;
    page.type(text);
  };
  const keep = async (outcome: Outcome) => {
    const text = page.box();
    if (text === null || page.isBusy()) return;
    pressed = { of: opened, text };
    world.outcome = outcome;
    page.keep();
    await settled();
    world.outcome = "ok";
  };
  const cancel = () => {
    page.cancel();
    if (page.box() === null) typed = undefined;
  };
  const elsewhere = (what: string, nth: number, words: string) => {
    const all = world.docs.get(JANUARY) ?? [];
    const hit = all[nth];
    if (!hit) return;
    const becomes = (one: Said): readonly Said[] => {
      if (one !== hit) return [one];
      if (what === "remove") return [];
      return what === "twin" ? [{ ...one, uid: next() }, one] : [{ ...one, words }];
    };
    world.change(JANUARY, all.flatMap(becomes));
    notes = notesIn();
  };

  const take = async ([what, nth]: Step) => {
    const text = page.box();
    const [verb, name = ""] = what.split(" ");
    if (verb === "hold") world.hold(name);
    else if (what === "open") {
      const said = page.open(nth);
      if (said) opened = { ...said, doc: IN_FEBRUARY.includes(said.uid) ? FEBRUARY : JANUARY };
    } else if (what === "type") type(`${text} ${next()}`);
    else if (what === "erase") type(" ".repeat(next()));
    else if (what === "undo") type(opened?.words ?? "");
    else if (what === "cancel") cancel();
    else if (what === "cancelTwice") {
      cancel();
      await settled();
      cancel();
    } else if (what === "away") page.away();
    else if (what === "keep") await keep("ok");
    else if (what === "keepTwice") {
      await keep("ok");
      page.keep();
    } else if (what === "keepTimeout") await keep("timeout");
    else if (what === "keepDenied") await keep("denied");
    else if (what === "keepLate") {
      world.hold("after docs.updateEntry");
      await keep("ok");
    } else if (what === "otherDoc") page.turn({ doc: page.doc() === JANUARY ? FEBRUARY : JANUARY });
    else if (what === "lock") page.turn({ writable: !page.isWritable() });
    else if (what === "release") world.release();
    else if (what === "turn") page.turn();
    else if (what === "same") elsewhere("edit", nth, text?.trim() || `Other ${next()}`);
    else elsewhere(what, nth, `Other ${next()}`);
  };

  const check = () => {
    if (page.rewritten() > 0) broken ??= "an open box changed inside";
    if (notesIn().join() !== notes.join()) broken ??= "a note went with the words of its day";
    if (typed === undefined || page.box() === typed) return;
    if (!isWritten(typed)) broken ??= `"${typed}" is in no box and nobody let it go`;
    typed = undefined;
  };

  try {
    page.turn();
    await settled();
    for (const step of steps) {
      await take(step);
      await settled();
      check();
      if (broken) return broken;
    }
    return undefined;
  } finally {
    world.release();
    await settled();
  }
}

// Mulberry32: the same steps for the same seed, on every computer.
function seeded(seed: number) {
  let state = seed >>> 0;
  return (below: number) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

/** The fewest of these steps that still break a promise. */
async function fewest(steps: readonly Step[]): Promise<readonly Step[]> {
  let least = steps;
  for (let at = steps.length - 1; at >= 0; at -= 1) {
    const less = least.filter((_, nth) => nth !== at);
    if (await brokenBy(less)) least = less;
  }
  return least;
}

test("no rule of the box is missing", async () => {
  for (const said of EACH_RULE) assert.equal(await brokenBy(stepsOf(said)), undefined, said);
});

test("whatever happens, what is typed over a day stays in its box or goes to its own entry", async () => {
  const random = seeded(SEED);
  const pick = () => STEPS[random(STEPS.length)] as Step;
  for (let left = SEQUENCES; left > 0; left -= 1) {
    const steps = Array.from({ length: LENGTH }, pick);
    if (!(await brokenBy(steps))) continue;
    const least = await fewest(steps);
    assert.fail(`${await brokenBy(least)}, after ${least.map((one) => one.join(" ")).join(" > ")}`);
  }
});
