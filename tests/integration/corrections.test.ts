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
const SUNNY = "2026-01-01 0";

/** A draft some window left in what the plugin keeps. */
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
const textsIn = (store: Map<string, unknown>) =>
  [...store.values()].map((kept) => (kept as { text: string }).text).sort();

test("a day left halfway is found again where it was, and not once it is let go", async (t) => {
  const store = new Map<string, unknown>();
  const answers = { ...month(DAYS).answers, ...storeIn(store) };
  const first = await sheet(t, { answers });
  await first.days.nth(1).locator(".words").click();
  await first.box.fill("Snow");
  await first.mine.ask(first.frame, "ping", {});
  assert.deepEqual(textsIn(store), ["Snow"]);

  const again = await sheet(t, { answers });
  await again.box.waitFor();
  assert.equal(await again.box.inputValue(), "Snow");
  assert.equal(await again.days.nth(1).locator(".box").count(), 1);
  assert.equal(asked(again.mine, "docs.updateEntry").length, 0);
  await again.box.press("Escape");
  await eventually(() => store.size === 0, "nothing is left of it once it is let go");

  const last = await sheet(t, { answers });
  await eventually(() => asked(last.mine, "store.list").length > 1, "it is looked for");
  assert.equal(await last.box.count(), 0);
});

test("what is typed over a day is kept with no warning that the page goes, and without a pause", async (t) => {
  const store = new Map<string, unknown>();
  const { days, box } = await sheet(t, { answers: { ...month(DAYS).answers, ...storeIn(store) } });
  await days.nth(1).locator(".words").click();
  const until = Date.now() + 2_600;
  while (Date.now() < until && store.size === 0) await box.press("a");
  assert.equal(store.size, 1);
});

test("a day that is kept lets go of its draft", async (t) => {
  const store = new Map<string, unknown>();
  const kept = month(DAYS);
  const { mine, frame, days, box, keep } = await sheet(t, {
    answers: {
      ...kept.answers,
      ...storeIn(store),
      "docs.updateEntry": ({ text }) => {
        kept.change({ ...DAYS, "2026-01-01": [said.words(text ?? "")] });
        return written(SHOWN, kept.print());
      },
    },
  });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  await mine.ask(frame, "ping", {});
  assert.equal(store.size, 1);
  await keep.click();
  await box.waitFor({ state: "detached" });
  await eventually(() => store.size === 0, "nothing is left of it");
});

test("a day that changed meanwhile is shown under what was left, and the person says which one stays", async (t) => {
  for (const takes of ["mine", "theirs"] as const) {
    const kept = month({ ...DAYS, "2026-01-01": [said.words("Hail")] });
    const store = new Map([left("a", SUNNY, "Sun", "Snow")]);
    const { mine, frame, days, box, keep, why } = await sheet(t, {
      answers: {
        ...kept.answers,
        ...storeIn(store),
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
    await eventually(() => store.size === 0, "nothing is left of it");
  }
});

test("a day that changes again as the person chooses is not written over, and is shown as it is now", async (t) => {
  const kept = month({ ...DAYS, "2026-01-01": [said.words("Hail")] });
  const { mine, frame, days, box } = await sheet(t, {
    answers: {
      ...kept.answers,
      ...storeIn(new Map([left("a", SUNNY, "Sun", "Snow")])),
      "docs.updateEntry": ({ print }) => {
        if (print !== kept.print()) return refuses("changed")();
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
  const store = new Map<string, unknown>();
  const answers = { ...month(DAYS).answers, ...storeIn(store) };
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
  await eventually(() => textsIn(store).join() === "Fog,Snow", "both are kept");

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
  await eventually(() => store.size === 0, "nothing is left once both were let go");
});

test("a day left halfway waits in its month while another one is on the screen", async (t) => {
  const store = new Map<string, unknown>();
  const [january, february] = [month(DAYS), month({ "2026-02-01": [said.words("Wind")] })];
  const of = (id: string) => (id === OTHER ? february : january).answers;
  const { mine, frame, days, box } = await sheet(t, {
    answers: {
      ...storeIn(store),
      "docs.listEntries": ({ id }) => of(id)["docs.listEntries"](),
      "docs.draw": (args) => of(args.id)["docs.draw"](args),
    },
  });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  await mine.ask(frame, "sheet.changed", { ...turned, doc: OTHER, title: "February" });
  await days.getByText("Wind").waitFor();
  assert.equal(await box.count(), 0);
  await eventually(() => textsIn(store).join() === "Snow", "it is kept");
  await mine.ask(frame, "sheet.changed", turned);
  await box.waitFor();
  assert.equal(await box.inputValue(), "Snow");
  assert.equal(await days.nth(1).locator(".box").count(), 1);
});

test("a draft of a day that says it already is forgotten, and no box opens", async (t) => {
  for (const [key, was, text] of [
    [SUNNY, "Hail", "Sun\n"],
    ["2026-01-03 0", "Rain", ""],
  ] as const) {
    const store = new Map([left("gone", key, was, text)]);
    const { days, box } = await sheet(t, { answers: { ...month(DAYS).answers, ...storeIn(store) } });
    await eventually(() => store.size === 0, "nothing is left of it");
    assert.equal(await days.count(), 2);
    assert.equal(await box.count(), 0);
  }
});

test("a draft of a day that is no longer there is offered in its place, and says so", async (t) => {
  const store = new Map([left("a", "2026-01-03 0", "Fog", "Snow")]);
  const { frame, days, box, why } = await sheet(t, {
    answers: { ...month(DAYS).answers, ...storeIn(store) },
  });
  await box.waitFor();
  assert.equal(await box.inputValue(), "Snow");
  assert.equal(await why.textContent(), en.dayGone);
  assert.equal(await days.nth(0).locator(".box").count(), 1);
  assert.equal(await frame.getByRole("button", { name: en.putMine }).isVisible(), false);
});

test("a draft waits while nobody may write in the page, and is offered once they may", async (t) => {
  const store = new Map<string, unknown>();
  const { mine, frame, box } = await sheet(t, {
    answers: { ...month(DAYS).answers, ...storeIn(store) },
  });
  await mine.ask(frame, "sheet.changed", { ...turned, writable: false });
  store.set(...left("a", SUNNY, "Sun", "Snow"));
  await frame.waitForTimeout(100);
  assert.equal(await box.count(), 0);
  await mine.ask(frame, "sheet.changed", turned);
  await box.waitFor();
  assert.equal(await box.inputValue(), "Snow");
});

test("a correction that cannot be kept as a draft says so in the box without another key", async (t) => {
  const { days, box, why } = await sheet(t, {
    answers: { ...month(DAYS).answers, "store.set": refuses("full") },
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
    [`day ${SHOWN} b`, { key: SUNNY, of: 1, was: "Sun" }],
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
    await eventually(() => asked(mine, "store.list").length >= 2, "it looks for what was left");
  return [one, other] as const;
}

test("what two windows write over a day is kept apart", async (t) => {
  const store = new Map<string, unknown>();
  const answers = { ...month(DAYS).answers, ...storeIn(store) };
  const [one, other] = await twoWindows(t, answers);
  for (const [{ days, box, mine, frame }, text] of [
    [one, "Snow"],
    [other, "Hail"],
  ] as const) {
    await days.nth(1).locator(".words").click();
    await box.fill(text);
    await mine.ask(frame, "ping", {});
  }
  assert.deepEqual(textsIn(store), ["Hail", "Snow"]);
  await other.box.press("Escape");
  await eventually(() => textsIn(store).join() === "Snow", "only what it wrote is let go");
});

test("a day that closes does not bring here what another window is writing", async (t) => {
  const store = new Map<string, unknown>();
  const answers = { ...month(DAYS).answers, ...storeIn(store) };
  const [one, other] = await twoWindows(t, answers);
  await one.days.nth(1).locator(".words").click();
  await one.box.fill("Snow");
  await eventually(() => textsIn(store).join() === "Snow", "it is kept");
  await other.days.nth(0).locator(".words").click();
  await other.box.press("Escape");
  await other.frame.waitForTimeout(150);
  assert.equal(await other.box.count(), 0);
  assert.deepEqual(textsIn(store), ["Snow"]);
});
