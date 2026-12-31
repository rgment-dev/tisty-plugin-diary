import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { refuses } from "../../sdk/simulated.mjs";
import { en } from "../../src/words/en.ts";
import { type Answers, asked, eventually, month, SHOWN, said, sheet, written } from "../diary.ts";

const DAYS = {
  "2026-01-02": [said.words("Rain")],
  "2026-01-01": [said.words("Sun")],
};
const OTHER = "2026-02-01-sheet.md";
const turned = {
  doc: SHOWN,
  title: "January",
  pageOfTitle: "Diary 2026",
  today: "2026-01-02",
  writable: true,
};
/** The entry of the second day. */
const SUNNY = "1";

/** What version 0.1.x left halfway over a day, in the store. */
const left = (name: string, key: string, was: string, text: string): [string, unknown] => [
  `day ${SHOWN} ${name}`,
  { key, of: 1, was, text },
];
const storeIn = (store: Map<string, unknown>) => ({
  "store.set": ({ key, value }: { readonly key: string; readonly value: unknown }) => {
    store.set(key, value);
    return null;
  },
  "store.get": ({ key }: { readonly key: string }) => ({ value: store.get(key) ?? null }),
  "store.list": () => ({ items: [...store.keys()], next: null }),
  "store.delete": ({ key }: { readonly key: string }) => ({ deleted: store.delete(key) }),
});
const looked = (mine: Parameters<typeof asked>[0]) =>
  asked(mine, "drafts.get").filter(({ args }) => (args as { of?: unknown }).of).length;
/** A month over which some window left words, before it said what it says now. */
function leftOver(was: string, text: string, now: string) {
  const kept = month({ ...DAYS, "2026-01-01": [said.words(was)] });
  kept.leftOver(SUNNY, text);
  kept.change({ ...DAYS, "2026-01-01": [said.words(now)] });
  return kept;
}

test("a day left halfway is found again where it was, and not once it is let go", async (t) => {
  const kept = month(DAYS);
  const { answers, drafts } = kept;
  const first = await sheet(t, { answers });
  await first.days.nth(1).locator(".words").click();
  await first.box.fill("Snow");
  await first.mine.ask(first.frame, "ping", {});
  assert.deepEqual(drafts.texts(), ["Snow"]);

  const again = await sheet(t, { answers });
  await again.box.waitFor();
  assert.equal(await again.box.inputValue(), "Snow");
  assert.equal(await again.days.nth(1).locator(".box").count(), 1);
  assert.equal(asked(again.mine, "docs.updateEntry").length, 0);
  await again.box.press("Escape");
  await eventually(() => drafts.has.size === 0, "nothing is left of it once it is let go");

  const last = await sheet(t, { answers });
  await eventually(() => looked(last.mine) > 0, "it is looked for");
  assert.equal(await last.box.count(), 0);
});

test("what is typed over a day is kept with no warning that the page goes, and without a pause", async (t) => {
  const { answers, drafts } = month(DAYS);
  const { days, box } = await sheet(t, { answers });
  await days.nth(1).locator(".words").click();
  const until = Date.now() + 2_600;
  while (Date.now() < until && drafts.has.size === 0) await box.press("a");
  assert.equal(drafts.has.size, 1);
});

test("a day that is kept lets go of its draft", async (t) => {
  const kept = month(DAYS);
  const { mine, frame, days, box, keep } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.updateEntry": ({ text }) => {
        kept.change({ ...DAYS, "2026-01-01": [said.words(text ?? "")] });
        return written(SHOWN, kept.print());
      },
    },
  });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  await mine.ask(frame, "ping", {});
  assert.equal(kept.drafts.has.size, 1);
  await keep.click();
  await box.waitFor({ state: "detached" });
  await eventually(() => kept.drafts.has.size === 0, "nothing is left of it");
});

test("a day that changed meanwhile is shown under what was left, and the person says which one stays", async (t) => {
  for (const takes of ["mine", "theirs"] as const) {
    const kept = leftOver("Sun", "Snow", "Hail");
    const { mine, frame, days, box, keep, why } = await sheet(t, {
      answers: {
        ...kept.answers,
        "docs.updateEntry": ({ text }) => {
          kept.change({ ...DAYS, "2026-01-01": [said.words(text ?? "")] });
          return written(SHOWN, kept.print());
        },
      },
    });
    await box.waitFor();
    assert.equal(await box.inputValue(), "Snow");
    assert.equal(await why.textContent(), en.dayChanged);
    const now = days.nth(1).locator(".words");
    assert.equal(await now.getByText("Hail").isVisible(), true);
    assert.equal(await keep.isVisible(), false);
    await box.press("Control+Enter");
    assert.equal(asked(mine, "docs.updateEntry").length, 0);

    const name = takes === "mine" ? en.putMine : en.leaveDay;
    await frame.getByRole("button", { name }).click();
    await box.waitFor({ state: "detached" });
    await eventually(
      async () => (await now.textContent()) === (takes === "mine" ? "Snow" : "Hail"),
      "the day says what was chosen",
    );
    assert.equal(asked(mine, "docs.updateEntry").length, takes === "mine" ? 1 : 0);
    await eventually(() => kept.drafts.has.size === 0, "nothing is left of it");
  }
});

test("a day that changes again as the person chooses is not written over, and is shown as it is now", async (t) => {
  const kept = leftOver("Sun", "Snow", "Hail");
  const { mine, frame, days, box } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.updateEntry": ({ print }) => {
        if (print !== kept.printOf(SUNNY)) return refuses("changed")();
        return written(SHOWN, print);
      },
    },
  });
  await box.waitFor();
  kept.change({ ...DAYS, "2026-01-01": [said.words("Storm")] });
  await frame.getByRole("button", { name: en.putMine }).click();
  await days.nth(1).locator(".words").getByText("Storm").waitFor();
  assert.equal(await box.inputValue(), "Snow");
  assert.equal(await frame.getByRole("button", { name: en.putMine }).isVisible(), true);
  assert.equal(asked(mine, "docs.updateEntry").length, 1);
});

test("two days left halfway keep each its own words, and a press on a day brings back its own", async (t) => {
  const { answers, drafts } = month(DAYS);
  const { mine, frame, days, box } = await sheet(t, { answers });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  await days.nth(0).locator(".words").click();
  assert.equal(await box.inputValue(), "Rain");
  assert.equal(await days.nth(0).locator(".box").count(), 1);
  await box.fill("Fog");
  await days.nth(1).locator(".words").click();
  assert.equal(await box.inputValue(), "Snow");
  await mine.ask(frame, "ping", {});
  await eventually(() => drafts.texts().join() === "Fog,Snow", "both are kept");

  const again = await sheet(t, { answers });
  await again.box.waitFor();
  const seen = [await again.box.inputValue()];
  await again.box.press("Escape");
  await eventually(
    async () => (await again.box.count()) === 1 && (await again.box.inputValue()) !== seen[0],
    "the other is offered",
  );
  seen.push(await again.box.inputValue());
  assert.deepEqual(seen.sort(), ["Fog", "Snow"]);
  await again.box.press("Escape");
  await again.box.waitFor({ state: "detached" });
  await eventually(() => drafts.has.size === 0, "nothing is left once both were let go");
});

test("a day left halfway waits in its month while another one is on the screen", async (t) => {
  const [january, february] = [month(DAYS), month({ "2026-02-01": [said.words("Wind")] })];
  const of = (id: string) => (id === OTHER ? february : january).answers;
  const { mine, frame, days, box } = await sheet(t, {
    answers: {
      ...january.answers,
      "docs.listEntries": ({ id }) => of(id)["docs.listEntries"](),
      "docs.draw": (args) => of(args.id)["docs.draw"](args),
    },
  });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  await mine.ask(frame, "sheet.changed", { ...turned, doc: OTHER, title: "February" });
  await days.getByText("Wind").waitFor();
  assert.equal(await box.count(), 0);
  await eventually(() => january.drafts.texts().join() === "Snow", "it is kept");
  await mine.ask(frame, "sheet.changed", turned);
  await box.waitFor();
  assert.equal(await box.inputValue(), "Snow");
  assert.equal(await days.nth(1).locator(".box").count(), 1);
});

test("a draft of a day that says it already is forgotten, and no box opens", async (t) => {
  const corrected = leftOver("Hail", "Sun\n", "Sun");
  const emptied = month({ "2026-01-03": [said.words("Rain")], ...DAYS });
  emptied.leftOver("0", "");
  emptied.change(DAYS);
  for (const kept of [corrected, emptied]) {
    const { days, box } = await sheet(t, { answers: kept.answers });
    await eventually(() => kept.drafts.has.size === 0, "nothing is left of it");
    assert.equal(await days.count(), 2);
    assert.equal(await box.count(), 0);
  }
});

test("a draft of a day that is no longer there is offered in its place, and says so", async (t) => {
  const kept = month({ "2026-01-03": [said.words("Fog")], ...DAYS });
  kept.leftOver("0", "Snow");
  kept.change(DAYS);
  const { frame, days, box, why } = await sheet(t, { answers: kept.answers });
  await box.waitFor();
  assert.equal(await box.inputValue(), "Snow");
  assert.equal(await why.textContent(), en.dayGone);
  assert.equal(await days.nth(0).locator(".box").count(), 1);
  assert.equal(await frame.getByRole("button", { name: en.putMine }).isVisible(), false);
});

test("a draft waits while nobody may write in the page, and is offered once they may", async (t) => {
  const kept = month(DAYS);
  const { mine, frame, box } = await sheet(t, { answers: kept.answers });
  await mine.ask(frame, "sheet.changed", { ...turned, writable: false });
  kept.leftOver(SUNNY, "Snow");
  await frame.waitForTimeout(100);
  assert.equal(await box.count(), 0);
  await mine.ask(frame, "sheet.changed", turned);
  await box.waitFor();
  assert.equal(await box.inputValue(), "Snow");
});

test("a correction that cannot be kept as a draft says so in the box without another key", async (t) => {
  const { days, box, why } = await sheet(t, {
    answers: { ...month(DAYS).answers, "drafts.hold": refuses("full") },
  });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  await why.waitFor();
  assert.equal(await why.textContent(), en.dayDraftLost);
  assert.equal(await box.inputValue(), "Snow");
});

test("without its store, or with something else in it, a day is corrected all the same", async (t) => {
  const garbled = new Map<string, unknown>([
    [`day ${SHOWN} a`, "words"],
    [`day ${SHOWN} b`, { key: "2026-01-01 0", of: 1, was: "Sun" }],
  ]);
  for (const answers of [
    { "store.list": refuses("denied"), "store.delete": refuses("denied") },
    storeIn(garbled),
  ]) {
    const { days, box } = await sheet(t, { answers: { ...month(DAYS).answers, ...answers } });
    await days.nth(1).locator(".words").click();
    assert.equal(await box.inputValue(), "Sun");
    await box.fill("Snow");
    await box.press("Escape");
    await box.waitFor({ state: "detached" });
  }
});

/** Two windows on the same month, both past looking for what was left there. */
async function twoWindows(t: TestContext, answers: Answers) {
  const [one, other] = [await sheet(t, { answers }), await sheet(t, { answers })];
  for (const { mine } of [one, other])
    await eventually(() => looked(mine) > 0, "it looks for what was left");
  return [one, other] as const;
}

test("what two windows write over a day is kept apart", async (t) => {
  const { answers, drafts } = month(DAYS);
  const [one, other] = await twoWindows(t, answers);
  for (const [{ days, box, mine, frame }, text] of [
    [one, "Snow"],
    [other, "Hail"],
  ] as const) {
    await days.nth(1).locator(".words").click();
    await box.fill(text);
    await mine.ask(frame, "ping", {});
  }
  assert.deepEqual(drafts.texts(), ["Hail", "Snow"]);
  await other.box.press("Escape");
  await eventually(() => drafts.texts().join() === "Snow", "only what it wrote is let go");
});

test("a day that closes does not bring here what another window is writing", async (t) => {
  const { answers, drafts } = month(DAYS);
  const [one, other] = await twoWindows(t, answers);
  await one.days.nth(1).locator(".words").click();
  await one.box.fill("Snow");
  await eventually(() => drafts.texts().join() === "Snow", "it is kept");
  await other.days.nth(0).locator(".words").click();
  await other.box.press("Escape");
  await other.frame.waitForTimeout(150);
  assert.equal(await other.box.count(), 0);
  assert.deepEqual(drafts.texts(), ["Snow"]);
});

/** What 0.1.x left over three days: one as it was, one that says something else by now and one that is gone. */
const leftByThen = () =>
  new Map([
    left("a", "2026-01-02 0", "Rain", "Fog"),
    left("b", "2026-01-01 0", "Hail", "Snow"),
    left("c", "2025-12-31 0", "Ice", "Wind"),
  ]);

test("what was left over the days in the store is offered, and leaves it only once Tisty holds it", async (t) => {
  const kept = month(DAYS);
  const store = leftByThen();
  let isOut = true;
  const { mine, frame, box, why } = await sheet(t, {
    answers: {
      ...kept.answers,
      ...storeIn(store),
      "drafts.hold": (args) => (isOut ? refuses("failed")() : kept.answers["drafts.hold"](args)),
    },
  });
  await eventually(() => asked(mine, "drafts.hold").length > 0, "it is handed over");
  await mine.ask(frame, "ping", {});
  assert.equal(store.size, 3);
  assert.equal(kept.drafts.has.size, 0);

  isOut = false;
  await mine.ask(frame, "sheet.changed", { ...turned, writable: false });
  await mine.ask(frame, "sheet.changed", turned);
  await box.waitFor();
  await eventually(() => kept.drafts.texts().join() === "Fog,Snow", "Tisty holds those with a day");
  const leftThere = () => [...store.keys()].filter((key) => key.startsWith("day "));
  await eventually(() => leftThere().length === 1, "only the one with no day stays");
  const offered: (readonly [text: string, why: string | null])[] = [];
  for (let left = 3; left > 0; left -= 1) {
    await box.waitFor();
    const now = await box.inputValue();
    offered.push([now, (await why.isVisible()) ? await why.textContent() : null]);
    await box.press("Escape");
    await eventually(
      async () => (await box.count()) === 0 || (await box.inputValue()) !== now,
      "it is let go",
    );
  }
  assert.deepEqual(offered.sort(), [
    ["Fog", null],
    ["Snow", en.dayChanged],
    ["Wind", en.dayGone],
  ]);
  await eventually(() => store.size === 0 && kept.drafts.has.size === 0, "nothing is left");
});

test("words typed over a day removed before they were held are kept in the store, and offered again", async (t) => {
  const kept = month(DAYS);
  const store = new Map<string, unknown>();
  const answers = { ...kept.answers, ...storeIn(store) };
  const { mine, frame, days, box } = await sheet(t, { answers });
  await days.nth(1).locator(".words").click();
  kept.change({ "2026-01-02": DAYS["2026-01-02"] });
  await box.fill("Snow");
  await mine.ask(frame, "ping", {});
  assert.equal(kept.drafts.has.size, 0);
  assert.deepEqual(
    [...store.values()].map((one) => (one as { text: string; of: number })),
    [{ key: "2026-01-01 0", of: 0, was: "", text: "Snow" }],
  );

  const again = await sheet(t, { answers });
  await again.box.waitFor();
  assert.equal(await again.box.inputValue(), "Snow");
  assert.equal(await again.why.textContent(), en.dayGone);
  await again.box.press("Escape");
  await eventually(() => store.size === 0, "nothing is left of it");
});

test("what a store that is denied halfway cannot give or keep is told, and nothing else stops", async (t) => {
  const kept = month(DAYS);
  const denied = refuses("denied");
  const { mine, frame, days, box, why } = await sheet(t, {
    answers: {
      ...kept.answers,
      "store.list": { items: [`day ${SHOWN} a`, `date ${SHOWN} d-9`], next: null },
      "store.get": denied,
      "store.set": denied,
      "store.delete": denied,
    },
  });
  await days.nth(1).locator(".words").click();
  kept.change({ "2026-01-02": DAYS["2026-01-02"] });
  await box.fill("Snow");
  await mine.ask(frame, "ping", {});
  await why.waitFor();
  assert.equal(await box.inputValue(), "Snow");
  for (const method of ["store.get", "store.set", "store.delete"] as const)
    assert.equal(asked(mine, method)[0]?.refused, "denied", method);
});

test("what was typed over a day says which day it was, though the day is gone when it is offered", async (t) => {
  const kept = month(DAYS);
  const store = new Map<string, unknown>();
  const answers = { ...kept.answers, ...storeIn(store) };
  const first = await sheet(t, { answers });
  await first.days.nth(1).locator(".words").click();
  await first.box.fill("Snow");
  await first.mine.ask(first.frame, "ping", {});
  assert.deepEqual([...store.values()], [{ day: "2026-01-01" }]);

  kept.change({ "2026-01-02": DAYS["2026-01-02"] });
  const again = await sheet(t, { answers });
  await again.box.waitFor();
  assert.equal(await again.why.textContent(), en.dayGone);
  const at = again.days.filter({ has: again.frame.locator(".box") });
  assert.equal(await at.locator(".number").textContent(), "1");
  await again.box.press("Escape");
  await eventually(() => store.size === 0 && kept.drafts.has.size === 0, "nothing is left of it");
});

test("a window that typed nothing on a draft does not let go of what another one added", async (t) => {
  const kept = month(DAYS);
  kept.leftOver(SUNNY, "Snow");
  const { answers, drafts } = kept;
  const [draft] = drafts.has.keys();
  assert.ok(draft);
  const page = await sheet(t, {
    answers: {
      ...answers,
      // As Tisty: who typed nothing over what it took is given what is held by now.
      "drafts.hold": () => answers["drafts.get"]({}).items[0],
    },
  });
  await page.box.waitFor();
  const held = drafts.has.get(draft);
  assert.ok(held);
  drafts.has.set(draft, { ...held, text: "Snow and wind" });
  await page.mine.ask(page.frame, "ping", {});
  await page.box.press("Escape");
  await page.frame.waitForTimeout(150);
  assert.deepEqual(drafts.texts(), ["Snow and wind"]);
});

/** A window over an old correction that Tisty refuses, and what it says over the whole page. */
async function refused(t: TestContext, store: Map<string, unknown>, why: "too-big" | "behind") {
  const answers = { ...month(DAYS).answers, ...storeIn(store), "drafts.hold": refuses(why) };
  const { mine, frame } = await sheet(t, { answers });
  // Once before it is handed, once after, and once for what is shown.
  await eventually(() => looked(mine) >= 2, "what was left is looked for");
  return frame.locator("body > .trouble");
}

test("an old correction that Tisty turns down is said with its words, once, and stays kept", async (t) => {
  const store = new Map([left("a", "2026-01-01 0", "Sun", "Snow")]);
  const first = await refused(t, store, "too-big");
  await first.waitFor();
  assert.equal(await first.textContent(), en.notMade("Jan 1", "Snow"));

  const again = await refused(t, store, "too-big");
  assert.equal(await again.isVisible(), false);
  assert.ok(store.has(`day ${SHOWN} a`));
});

test("an old correction refused for what passes by itself is not said", async (t) => {
  const store = new Map([left("a", "2026-01-01 0", "Sun", "Snow")]);
  const said = await refused(t, store, "behind");
  assert.equal(await said.isVisible(), false);
  assert.equal(store.size, 1);
});

test("two old corrections turned down over one day are both said", async (t) => {
  const store = new Map([
    left("a", "2026-01-01 0", "Sun", "Snow"),
    left("b", "2026-01-01 0", "Sun", "Hail"),
  ]);
  const said = await refused(t, store, "too-big");
  const both = `${en.notMade("Jan 1", "Snow")}\n\n${en.notMade("Jan 1", "Hail")}`;
  await eventually(async () => (await said.textContent()) === both, "each one is said");
});
