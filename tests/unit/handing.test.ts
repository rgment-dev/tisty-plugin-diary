import assert from "node:assert/strict";
import { test } from "node:test";
import { type HeldWords, handCorrections, handWords } from "../../src/api/handing.ts";
import type { Entry } from "../../src/core/entry.ts";
import { daysOf } from "../../src/core/month.ts";
import { entriesOf, said } from "../diary.ts";

const DOC = "january.md";
const RAIN: Entry = { text: "Rain", note: false };
const DAYS = daysOf(
  entriesOf({ "2026-01-02": [said.words("Fog")], "2026-01-01": [said.words("Sun\n\nWind")] }),
);

type Step = "list" | "get" | "delete" | "held" | "hold" | "drop";
type Turn = (step: Step) => Promise<void>;
const now: Turn = async () => {};

/** What the plugin kept and what Tisty holds, on one computer. */
function computer(kept: Readonly<Record<string, unknown>>) {
  const store = new Map(Object.entries(kept));
  const words = new Map<string, HeldWords>();
  const days: { entry: string; text: string }[] = [];
  let made = 100;
  const window = (turn: Turn) => {
    const at = async <T>(step: Step, work: () => T): Promise<T> => {
      await turn(step);
      const done = work();
      // The answer may be lost once it is done.
      await turn(step);
      return done;
    };
    return {
      store: {
        list: () => at("list", () => [...store.keys()]),
        get: (key: string) => at("get", () => store.get(key) ?? null),
        delete: (key: string) => at("delete", () => store.delete(key)),
      },
      words: {
        held: () => at("held", () => [...words.values()]),
        hold: ({ text, note }: Entry, over: HeldWords | undefined) =>
          at("hold", () => {
            const there = over && words.get(over.draft);
            // As Tisty does: words over others that are not there any more never take their place.
            const isSame = there?.text === over?.text && there !== undefined;
            made += 1;
            const one = { draft: isSame ? there.draft : `d-${made}`, text, note };
            words.set(one.draft, one);
            return one;
          }),
        drop: (draft: string) => at("drop", () => words.delete(draft)),
      },
      days: {
        turnedDown: async () => {},
        held: () => at("held", () => [...days]),
        hold: (entry: string, _was: string, text: string) =>
          at("hold", () => {
            const one = { entry, text };
            days.push(one);
            return one;
          }),
      },
    };
  };
  return { store, words, days, window };
}

const textsIn = (words: ReadonlyMap<string, HeldWords>) => [...words.values()].map(({ text }) => text);

/** Fails the first time at this step, before it is done or once it is. */
function failing(at: Step, when: "before" | "after"): Turn {
  let left = when === "before" ? 1 : 2;
  return async (step) => {
    if (step !== at || left === 0) return;
    left -= 1;
    if (left === 0) throw new Error("failed");
  };
}

test("the words left go to Tisty as they were, and are let go here", async () => {
  const all: Entry[] = [
    RAIN,
    { text: "Bread", note: true },
    { text: "  a\n\n\tb  \n", note: false },
    { text: "<pre>\na\n\n\nb\n</pre>", note: false },
  ];
  for (const words of all) {
    const mine = computer({ draft: words, other: 1 });
    const { store, words: tisty } = mine.window(now);
    await handWords(store, tisty);
    assert.deepEqual([...mine.words.values()].map(({ text, note }) => ({ text, note })), [words]);
    assert.deepEqual([...mine.store.keys()], ["other"]);
    await handWords(store, tisty);
    assert.equal(mine.words.size, 1);
  }
});

test("words kept apart go with the draft, each once", async () => {
  const mine = computer({
    "draft-2": { text: "Sun", note: false },
    draft: RAIN,
    "draft-1": RAIN,
  });
  const { store, words } = mine.window(now);
  await handWords(store, words);
  assert.deepEqual(textsIn(mine.words), ["Rain\nSun"]);
  assert.equal(mine.store.size, 0);
});

test("words Tisty holds already stay over the ones left here", async () => {
  const mine = computer({ draft: RAIN });
  mine.words.set("d-1", { draft: "d-1", text: "Hail", note: false });
  const { store, words } = mine.window(now);
  await handWords(store, words);
  assert.deepEqual(textsIn(mine.words), ["Hail\nRain"]);
});

test("what is no draft is left alone, and Tisty is not asked", async () => {
  const mine = computer({ draft: "words", "draft-1": { text: " " } });
  let isAsked = false;
  const { store, words } = mine.window(async (step) => {
    isAsked ||= step === "hold" || step === "delete";
  });
  await handWords(store, words);
  assert.equal(isAsked, false);
  assert.equal(mine.store.size, 2);
});

for (const step of ["list", "get", "held", "hold", "delete"] as const)
  for (const when of ["before", "after"] as const)
    test(`words are neither lost nor doubled when ${step} fails ${when} it is done`, async () => {
      const mine = computer({ draft: RAIN, "draft-1": { text: "Sun", note: false } });
      const first = mine.window(failing(step, when));
      await assert.rejects(handWords(first.store, first.words));
      if (step !== "delete") assert.equal(mine.store.size, 2);
      const again = mine.window(now);
      await handWords(again.store, again.words);
      assert.deepEqual(textsIn(mine.words), ["Rain\nSun"]);
      assert.equal(mine.store.size, 0);
    });

test("words Tisty did not say it has stay here", async () => {
  const mine = computer({ draft: RAIN });
  const { store, words } = mine.window(now);
  await handWords(store, { ...words, hold: async () => ({ draft: "d-1", text: "", note: false }) });
  assert.deepEqual([...mine.store.keys()], ["draft"]);
});

const left = (key: string, was: string, text: string, of = 1) => ({ key, of, was, text });
const at = (name: string) => `day ${DOC} ${name}`;

test("what was left over a day goes to that day, and is let go here", async () => {
  const mine = computer({
    [at("a")]: left("2026-01-01 0", "Sun\n\nWind", "Snow  \n\nWind"),
    "day february.md a": left("2026-02-01 0", "Sun", "Ice"),
    [at("b")]: "words",
  });
  const { store, days } = mine.window(now);
  assert.deepEqual(await handCorrections(store, days, DOC, DAYS), []);
  assert.deepEqual(mine.days, [{ entry: "1", text: "Snow  \n\nWind" }]);
  assert.deepEqual([...mine.store.keys()], ["day february.md a", at("b")]);
});

test("what was left over a day that is gone, or that is not surely the same, stays and is shown", async () => {
  const mine = computer({
    [at("a")]: left("2026-01-03 0", "Hail", "Snow"),
    [at("b")]: left("2026-01-02 0", "Fog", "Ice", 2),
  });
  const { store, days } = mine.window(now);
  const gone = await handCorrections(store, days, DOC, DAYS);
  assert.deepEqual(gone.map(({ text }) => text), ["Snow", "Ice"]);
  assert.equal(mine.store.size, 2);
  assert.deepEqual(mine.days, []);
});

test("one correction that Tisty does not take keeps none of the others from it", async () => {
  const mine = computer({
    [at("a")]: left("2026-01-02 0", "Fog", "Snow"),
    [at("b")]: left("2026-01-01 0", "Sun\n\nWind", "Hail"),
    [at("c")]: left("2026-01-03 0", "Ice", "Mist"),
  });
  const { store, days } = mine.window(now);
  const hold: typeof days.hold = async (entry, was, text) => {
    if (text === "Snow") throw new Error("too-big");
    return days.hold(entry, was, text);
  };
  const gone = await handCorrections(store, { ...days, hold }, DOC, DAYS);
  assert.deepEqual(gone.map(({ text }) => text), ["Mist"]);
  assert.deepEqual(mine.days, [{ entry: "1", text: "Hail" }]);
  assert.deepEqual([...mine.store.keys()], [at("a"), at("c")]);
});

test("what the day says already is let go, though the day is gone", async () => {
  const mine = computer({
    [at("a")]: left("2026-01-02 0", "Rain", "Fog\n"),
    [at("b")]: left("2026-01-02 0", "Fog", "Fog"),
    [at("c")]: left("2026-01-03 0", "Hail", " "),
  });
  const { store, days } = mine.window(now);
  assert.deepEqual(await handCorrections(store, days, DOC, DAYS), []);
  assert.equal(mine.store.size, 0);
  assert.deepEqual(mine.days, []);
});

test("what Tisty put together with someone else's words is let go only if every line is there", async () => {
  for (const [held, isKept] of [
    ["Hail\nSnow\n\nWind", false],
    ["Hail\n\nWind", true],
  ] as const) {
    const mine = computer({ [at("a")]: left("2026-01-01 0", "Sun\n\nWind", "Snow\n\nWind") });
    const { store, days } = mine.window(now);
    const joins = { ...days, hold: async (entry: string) => ({ entry, text: held }) };
    await handCorrections(store, joins, DOC, DAYS);
    assert.equal(mine.store.size, isKept ? 1 : 0);
  }
});

for (const step of ["list", "get", "held", "hold", "delete"] as const)
  for (const when of ["before", "after"] as const)
    test(`a correction is neither lost nor doubled when ${step} fails ${when} it is done`, async () => {
      const mine = computer({ [at("a")]: left("2026-01-02 0", "Fog", "Snow") });
      const first = mine.window(failing(step, when));
      const handed = handCorrections(first.store, first.days, DOC, DAYS);
      if (step === "held" || step === "hold") assert.deepEqual(await handed, []);
      else await assert.rejects(handed);
      const again = mine.window(now);
      await handCorrections(again.store, again.days, DOC, DAYS);
      assert.deepEqual(mine.days, [{ entry: "0", text: "Snow" }]);
      assert.equal(mine.store.size, 0);
    });

// The same numbers for the same seed, on every computer.
function seeded(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return (state >>> 8) % below;
  };
}

test("two windows that hand over at once, or are cut halfway, leave the words once", async () => {
  const random = seeded(20_261_229);
  for (let run = 0; run < 4_000; run += 1) {
    const mine = computer({ draft: RAIN, "draft-1": { text: "Sun", note: false } });
    const waiting: (() => void)[] = [];
    const cutAt = [random(40), random(40)];
    const all = cutAt.map((left, on) => {
      const isCut = run % 2 === 0;
      let steps = 0;
      const { store, words } = mine.window(() => {
        steps += 1;
        if (isCut && steps > left) return new Promise(() => {});
        return new Promise<void>((done) => waiting.push(done));
      });
      return { on, done: handWords(store, words) };
    });
    for (const { done } of all) done.catch(() => {});
    for (;;) {
      await new Promise((done) => setImmediate(done));
      if (waiting.length === 0) break;
      waiting.splice(random(waiting.length), 1)[0]?.();
      const safe = [...textsIn(mine.words), ...[...mine.store.values()].map((one) => (one as Entry).text)];
      for (const text of ["Rain", "Sun"])
        assert.ok(safe.some((one) => one.split("\n").includes(text)), `${text} is lost in run ${run}`);
    }
    const last = mine.window(now);
    await handWords(last.store, last.words);
    assert.deepEqual([...new Set(textsIn(mine.words))], ["Rain\nSun"], `run ${run}`);
    if (run % 2) assert.equal(mine.words.size, 1, `run ${run}`);
    assert.equal(mine.store.size, 0);
  }
});
