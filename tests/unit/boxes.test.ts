import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { clock, type Outcome, pageIn, plugin, type Said, settled, type Window, World } from "../world.ts";

// By hand, for many more: SEQUENCES=100000 SEED=2 node --test tests/unit/boxes.test.ts
const SEQUENCES = Number(process.env.SEQUENCES ?? 3_000);
const SEED = Number(process.env.SEED ?? 20_261_227);
const LENGTH = 14;
const [JANUARY, FEBRUARY] = ["january.md", "february.md"];
const IN_FEBRUARY: readonly number[] = [4, 5, 6];
const PAUSE_MS = 700;

/** An entry as it was when its box opened. */
interface Origin extends Said {
  readonly doc: string;
  /** How many its date had. */
  readonly of: number;
}

type Step = readonly [what: string, window: number, nth: number];

const IN_A_WINDOW =
  "type type type erase undo pause blur cancel away keep keep choose choose keepLate keepTimeout keepDenied reload reloadSlow crash otherDoc lock same";
const SLOW =
  "docs.updateEntry docs.deleteEntry docs.listEntries docs.draw store.get store.list store.delete drafts.get drafts.drop";
// Most of it in one window, or few of the steps would follow from the one before.
const STEPS: readonly Step[] = [
  ...[0, 0, 0, 1].flatMap((window) => [
    ...[0, 1, 2].map((nth): Step => ["open", window, nth]),
    ...IN_A_WINDOW.split(" ").map((what): Step => [what, window, 0]),
  ]),
  ...[0, 1].flatMap((nth) => ["edit", "remove", "twin"].map((what): Step => [what, 0, nth])),
  ...[0, 1, 2, 0, 1, 2].map((nth): Step => ["left", 0, nth]),
  ...SLOW.split(" ").map((what): Step => [`hold ${what}`, 0, 0]),
  ...["drafts.hold", "drafts.drop", "store.delete"].map((what): Step => [`fail ${what}`, 0, 0]),
  ..."release release release release turn turn turn turn turn"
    .split(" ")
    .map((what): Step => [what, 0, 0]),
];

const stepsOf = (said: string): readonly Step[] =>
  said.split(" > ").map((one): Step => {
    const [, what = "", window, nth] = /^(.+) (\d) (\d)$/.exec(one) ?? [];
    return [what, Number(window), Number(nth)];
  });
// What broke a promise once, in as few steps as it takes.
const ONCE_BROKEN = [
  [FEBRUARY, "open 0 0 > remove 0 0 > turn 0 0"],
  [FEBRUARY, "open 0 0 > edit 0 0 > turn 0 0"],
  [FEBRUARY, "open 0 0 > type 0 0 > twin 0 0 > turn 0 0 > keep 0 0"],
  [FEBRUARY, "open 0 0 > type 0 0 > otherDoc 0 0 > keep 0 0"],
  [FEBRUARY, "otherDoc 0 0 > open 0 1 > type 0 0 > same 0 0 > otherDoc 0 0"],
  [FEBRUARY, "open 0 0 > erase 0 0 > keep 0 0"],
  [JANUARY, "left 0 1 > reload 0 0 > type 0 0 > hold store.delete 0 0 > reload 1 0 > reloadSlow 0 0"],
  [JANUARY, "hold store.delete 0 0 > open 0 2 > left 0 0 > keepDenied 0 0 > type 0 0 > reloadSlow 0 0"],
  [FEBRUARY, "open 0 0 > type 0 0 > left 0 0 > keepLate 1 0 > keep 0 0 > turn 0 0"],
  [FEBRUARY, "left 0 1 > reload 0 0 > keepTimeout 0 0 > left 0 2 > keepLate 0 0 > turn 0 0"],
] as const;
// With another window on the page, a crash, or a store that fails or is slow to forget, a copy may stay.
const MAY_COPY = /^(?:otherDoc|crash|fail .+|hold (?:store\.delete|drafts\.drop))$/;

let daysOn: Awaited<ReturnType<typeof plugin>>;
let time: ReturnType<typeof clock>;
before(async () => {
  daysOn = await plugin();
  time = clock();
});
after(() => time.stop());

/** Runs these steps, and says which promise to whoever writes was broken. */
async function brokenBy(steps: readonly Step[], other: string): Promise<string | undefined> {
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
  const windows = [pageIn(world, daysOn, JANUARY), pageIn(world, daysOn, other)];
  const countOf = (doc: string, day: string) =>
    (world.docs.get(doc) ?? []).filter((one) => one.day === day).length;
  const opened: (Origin | undefined)[] = [];
  // Every text is typed once, so it tells which entry it was typed for.
  const typedFor = new Map<string, Origin>();
  const live = new Set<string>();
  // What was kept once, and so has to outlive a window that goes with no warning.
  const safe = new Set<string>();
  // What was let go, or offered already as all is opened again.
  const over = new Set<string>();
  const pressed = new Map<number, { readonly of: Origin | undefined; readonly text: string }>();
  let broken: string | undefined;
  let made = 10;
  const next = () => {
    made += 1;
    return made;
  };
  // Whoever writes only ever corrects words here: a note goes with its entry when it goes elsewhere.
  const notesIn = () =>
    [...world.docs.values()].flat().flatMap(({ uid, note }) => (note ? [`${uid} ${note}`] : []));
  let notes = notesIn();
  const isWritten = (text: string) =>
    (world.docs.get(typedFor.get(text)?.doc ?? "") ?? []).some(({ words }) => words === text.trim());
  world.written = (page, doc, hit, text) => {
    const press = pressed.get(page);
    pressed.delete(page);
    const of = press?.of;
    // Two of one date that say the same cannot be told apart once there are as many as there were.
    const isTwin =
      doc === of?.doc &&
      hit.day === of.day &&
      countOf(doc, of.day) === of.of;
    const isSeen = hit.words === of?.words;
    if (press && isSeen && (hit.uid === of?.uid || isTwin) && text === press.text.trim()) return;
    broken ??= `"${text}" was written over "${hit.words}", and what was asked is ${JSON.stringify(press)}`;
  };

  const type = (window: Window, on: number, text: string) => {
    const before = window.box();
    if (before === null || window.isBusy()) return;
    const of = typedFor.get(before) ?? opened[on];
    live.delete(before);
    if (of && text !== of.words) typedFor.set(text, of);
    if (of && text.trim() && text !== of.words) live.add(text);
    window.type(text);
  };
  const keep = async (window: Window, on: number, outcome: Outcome) => {
    const text = window.box();
    if (text === null || window.isBusy()) return;
    pressed.set(window.id, { of: typedFor.get(text) ?? opened[on], text });
    world.outcome = outcome;
    window.keep();
    await settled();
    world.outcome = "ok";
  };
  const choose = async (window: Window) => {
    const text = window.box() ?? "";
    const over = window.choose();
    if (!over) return;
    const of = { ...over, doc: window.doc() };
    typedFor.set(text, of);
    pressed.set(window.id, { of, text });
    await settled();
  };
  /** What only this window has goes with it when nobody warns it. */
  const lostWith = (window: Window) => {
    const kept = world.texts();
    for (const [text, page] of world.unkept)
      if (page === window.id && !kept.includes(text) && !windows.some((one) => one !== window && one.box() === text))
        live.delete(text);
  };
  const reload = async (window: Window, on: number, isSlow: boolean) => {
    // Lost as the page goes, it has nobody left to keep it.
    world.fails.delete("drafts.hold");
    void window.leave();
    await settled();
    world.gone.add(window.id);
    if (isSlow) world.hold("drafts.get");
    windows[on] = pageIn(world, daysOn, window.doc());
    windows[on].turn();
  };
  const crash = (window: Window, on: number) => {
    const text = window.box() ?? "";
    if (!safe.has(text) && !windows.some((one) => one !== window && one.box() === text))
      live.delete(text);
    lostWith(window);
    world.gone.add(window.id);
    windows[on] = pageIn(world, daysOn, window.doc());
    windows[on].turn();
  };
  const leftBehind = (nth: number) => {
    const all = world.docs.get(JANUARY) ?? [];
    const hit = all[nth];
    if (!hit) return;
    const text = `${hit.words} ${next()}`;
    const before = all.slice(0, nth).filter(({ day }) => day === hit.day).length;
    const of: Origin = { ...hit, doc: JANUARY, of: countOf(JANUARY, hit.day) };
    const value = { key: `${hit.day} ${before}`, of: of.of, was: hit.words, text };
    world.store.set(`day ${JANUARY} left-${next()}`, value);
    typedFor.set(text, of);
    live.add(text);
    safe.add(text);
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

  const take = async ([what, on, nth]: Step) => {
    const window = windows[on];
    if (!window) return;
    const text = window.box();
    const [verb = "", name = ""] = what.split(" ");
    if (verb === "hold") world.hold(name);
    else if (verb === "fail") world.fails.add(name);
    else if (what === "left") leftBehind(nth);
    else if (what === "crash") crash(window, on);
    else if (what === "open") {
      const said = window.open(nth);
      if (!said) return;
      const left = typedFor.get(window.box() ?? "");
      if (window.box() !== said.words && left) {
        opened[on] = left;
        return;
      }
      // What was typed once may be what the entry says by now.
      typedFor.delete(said.words);
      opened[on] = { ...said, doc: IN_FEBRUARY.includes(said.uid) ? FEBRUARY : JANUARY };
    }
    else if (what === "type") type(window, on, `${text} ${next()}`);
    else if (what === "erase") type(window, on, " ".repeat(next()));
    else if (what === "undo") type(window, on, (typedFor.get(text ?? "") ?? opened[on])?.words ?? "");
    else if (what === "pause") time.move(PAUSE_MS);
    else if (what === "blur") void window.leave();
    else if (what === "cancel") {
      window.cancel();
      const isElsewhere = windows.some((one) => one.box() === text);
      if (text === null || window.box() === text) return;
      safe.delete(text);
      if (isElsewhere) return;
      live.delete(text);
      over.add(text);
    } else if (what === "away") window.away();
    else if (what === "keep") await keep(window, on, "ok");
    else if (what === "choose") await choose(window);
    else if (what === "keepTimeout") await keep(window, on, "timeout");
    else if (what === "keepDenied") await keep(window, on, "denied");
    else if (what === "keepLate") {
      world.hold("after docs.updateEntry");
      await keep(window, on, "ok");
    } else if (what === "reload" || what === "reloadSlow")
      await reload(window, on, what === "reloadSlow");
    else if (what === "otherDoc")
      window.turn({ doc: window.doc() === JANUARY ? FEBRUARY : JANUARY });
    else if (what === "lock") window.turn({ writable: !window.isWritable() });
    else if (what === "release") world.release();
    else if (what === "turn") for (const one of windows) one.turn();
    else if (what === "same") elsewhere("edit", nth, text?.trim() || `Other ${next()}`);
    else elsewhere(what, nth, `Other ${next()}`);
  };

  const check = () => {
    for (const [on, one] of windows.entries()) opened[on] = typedFor.get(one.box() ?? "") ?? opened[on];
    for (const text of live) if (isWritten(text)) live.delete(text);
    if (windows.some((one) => one.rewritten() > 0)) broken ??= "an open box changed inside";
    if (notesIn().join() !== notes.join()) broken ??= "a note went with the words of its day";
    const kept = world.texts();
    const isHeld = (text: string) => windows.some(({ id }) => world.unkept.get(text) === id);
    for (const text of live)
      if (!windows.some((one) => one.box() === text) && !kept.includes(text) && !isHeld(text))
        broken ??= `"${text}" is in no box and is not kept`;
      else if (kept.includes(text)) safe.add(text);
  };

  try {
    for (const one of windows) one.turn();
    await settled();
    for (const step of steps) {
      await take(step);
      await settled();
      check();
      if (broken) return broken;
    }
    world.fails.clear();
    world.release();
    await settled();
    for (const one of windows) void one.leave();
    await settled();
    for (const one of windows) world.gone.add(one.id);
    const isOnce = other === FEBRUARY && !steps.some(([what]) => MAY_COPY.test(what));
    for (const doc of [JANUARY, FEBRUARY]) {
      const again = pageIn(world, daysOn, doc);
      again.turn();
      await settled();
      for (let left = 2 * LENGTH; left > 0 && again.box() !== null; left -= 1) {
        const text = again.box() ?? "";
        live.delete(text);
        if (isOnce && over.has(text)) broken ??= `"${text}" was offered twice, or once it was let go`;
        over.add(text);
        again.cancel();
        await settled();
      }
      world.gone.add(again.id);
    }
    for (const text of live) if (!isWritten(text)) broken ??= `"${text}" was never offered again`;
    if (world.texts().length > 0) broken ??= `a draft stays: ${JSON.stringify(world.texts())}`;
    return broken;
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
async function fewest(steps: readonly Step[], other: string): Promise<readonly Step[]> {
  let least = steps;
  for (let at = steps.length - 1; at >= 0; at -= 1) {
    const less = least.filter((_, nth) => nth !== at);
    if (await brokenBy(less, other)) least = less;
  }
  return least;
}

test("what broke a promise once does not again", async () => {
  for (const [other, said] of ONCE_BROKEN) assert.equal(await brokenBy(stepsOf(said), other), undefined, said);
});

test("two windows that went on from one draft let go each of its own, wherever Tisty lists them", async () => {
  const world = new World();
  world.change(JANUARY, [{ uid: 1, day: "2026-01-02", words: "Rain" }]);
  world.change(FEBRUARY, [{ uid: 4, day: "2026-02-02", words: "Hail" }]);
  world.drafts.set("d-0", { id: "d-0", doc: JANUARY, entry: "e-1", text: "Snow", base: "Rain", by: 0 });
  const [one, other] = [pageIn(world, daysOn, JANUARY), pageIn(world, daysOn, JANUARY)];
  for (const page of [one, other]) page.turn();
  await settled();
  for (const [page, text] of [[one, "Snow and wind"], [other, "Snow and fog"]] as const) {
    assert.equal(page.box(), "Snow");
    page.type(text);
    time.move(PAUSE_MS);
    await settled();
  }
  const first = world.drafts.get("d-0");
  assert.ok(first);
  world.drafts.delete("d-0");
  world.drafts.set("d-0", first);
  for (const doc of [FEBRUARY, JANUARY]) {
    other.turn({ doc });
    await settled();
  }
  assert.deepEqual(world.texts().sort(), ["Snow and fog", "Snow and wind"]);
  const box = other.box();
  other.cancel();
  await settled();
  assert.deepEqual(world.texts(), [box === "Snow and fog" ? "Snow and wind" : "Snow and fog"]);
});

test("whatever happens in two windows, nothing typed over a day is lost nor written elsewhere", async () => {
  const random = seeded(SEED);
  const pick = () => STEPS[random(STEPS.length)] as Step;
  for (let left = SEQUENCES; left > 0; left -= 1) {
    const steps = Array.from({ length: LENGTH }, pick);
    const other = left % 2 ? JANUARY : FEBRUARY;
    if (!(await brokenBy(steps, other))) continue;
    const least = await fewest(steps, other);
    assert.fail(`${await brokenBy(least, other)}, with ${other} in the other, after ${least.map((one) => one.join(" ")).join(" > ")}`);
  }
});
