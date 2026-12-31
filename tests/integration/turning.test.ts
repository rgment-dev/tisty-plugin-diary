import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { lookIn, refuses } from "../../sdk/simulated.mjs";
import { en } from "../../src/words/en.ts";
import { asked, cardOf, eventually, month, SHOWN, said, sheet } from "../diary.ts";

const [NEXT, YEAR] = ["2026-02-01-sheet.md", "2026-year.md"];
const turnedTo = (doc: string, title: string, pageOfTitle: string | null = "Diary 2026") => ({
  doc,
  title,
  pageOfTitle,
  today: "2026-03-02",
  writable: true,
});
const JANUARY = turnedTo(SHOWN, "January");
const FEBRUARY = turnedTo(NEXT, "February");

/** January on the screen, with February one turn away. */
async function twoMonths(t: TestContext) {
  const first = month({ "2026-01-01": [said.words("Sun"), said.note("Bread")] }).answers;
  const other = month({ "2026-02-01": [said.words("Wind")] }).answers;
  const list = { of: other["docs.listEntries"] as () => unknown };
  const gone = Promise.withResolvers<{ answer: "done"; id: string; print: string }>();
  const opened = await sheet(t, {
    answers: {
      ...first,
      "docs.list": { items: [cardOf("one", "January", YEAR)], next: null, apart: [] },
      "docs.listEntries": ({ id }) =>
        (id === NEXT ? list.of() : first["docs.listEntries"]()) as ReturnType<
          (typeof first)["docs.listEntries"]
        >,
      "docs.deleteEntry": () => gone.promise,
      "docs.draw": (args) => (args.id === NEXT ? other : first)["docs.draw"](args),
    },
  });
  const { mine, frame, days } = opened;
  await mine.ask(frame, "sheet.changed", JANUARY);
  await days.getByText("Sun").waitFor();
  return { ...opened, list, other, gone };
}

test("a month that cannot be read shows why, and none of the days of the one before", async (t) => {
  const { mine, frame, days, box, list, other } = await twoMonths(t);
  await days.nth(0).locator("[data-kind=words]").click();
  await box.fill("Half");
  list.of = refuses("denied");
  await mine.ask(frame, "sheet.changed", FEBRUARY);
  await frame.locator("body > .trouble:not([hidden])").waitFor();
  assert.equal(await frame.locator("h1").textContent(), "February");
  assert.equal(await days.count(), 0);
  assert.equal(await box.count(), 0);

  await mine.ask(frame, "sheet.changed", JANUARY);
  await box.waitFor();
  assert.equal(await box.inputValue(), "Half");
  assert.equal(await days.count(), 1);

  list.of = other["docs.listEntries"];
  await mine.ask(frame, "sheet.changed", FEBRUARY);
  await days.getByText("Wind").waitFor();
  assert.equal(await days.count(), 1);
});

test("a note taken out as the month is left does not bring that month back", async (t) => {
  const { mine, frame, days, gone } = await twoMonths(t);
  await days.nth(0).getByRole("button", { name: en.unstick }).click();
  await eventually(() => asked(mine, "docs.deleteEntry").length === 1, "it is asked");
  await mine.ask(frame, "sheet.changed", FEBRUARY);
  await days.getByText("Wind").waitFor();
  gone.resolve({ answer: "done", id: SHOWN, print: "9" });
  await frame.waitForTimeout(200);
  assert.equal(await days.getByText("Wind").count(), 1);
  assert.equal(await days.count(), 1);
});

test("an empty month says so, though the months of its year were shown before", async (t) => {
  const { mine, frame, list } = await twoMonths(t);
  list.of = () => ({ items: [], next: null, print: "1" });
  await mine.ask(frame, "sheet.changed", turnedTo(YEAR, "Diary 2026", null));
  await eventually(() => asked(mine, "ui.open").length > 0, "the year opens its newest month");
  await mine.ask(frame, "sheet.changed", FEBRUARY);
  await frame.locator(".empty").waitFor();
  assert.equal(await frame.locator(".empty").textContent(), en.empty);
  assert.equal(await frame.locator(".month").count(), 0);
});

test("the light may go while a month is read, and that month comes all the same", async (t) => {
  const { mine, frame, days, list, other } = await twoMonths(t);
  const read = Promise.withResolvers<unknown>();
  list.of = () => read.promise;
  await mine.ask(frame, "sheet.changed", FEBRUARY);
  await mine.ask(frame, "look.changed", { ...lookIn("en"), dark: true });
  read.resolve(other["docs.listEntries"]());
  await days.getByText("Wind").waitFor();
  assert.equal(await days.count(), 1);

  const drawn = () => asked(mine, "docs.draw").filter(({ args }) => (args as { id: string }).id === SHOWN);
  const before = drawn().length;
  await mine.ask(frame, "sheet.changed", JANUARY);
  await days.getByText("Sun").waitFor();
  assert.equal(drawn().length, before + 1);
});
