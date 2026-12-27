import assert from "node:assert/strict";
import { test } from "node:test";
import {
  correctionOf,
  dayAt,
  daysOf,
  isWhole,
  lateFor,
  monthIn,
  newestFirst,
  sameIn,
  saysOf,
  titleOf,
  weekdayOf,
  withDay,
  wordsOf,
} from "../../src/core/month.ts";
import { cardOf, entriesOf, type Said, said, taskOf } from "../diary.ts";

const only = (...pieces: readonly Said[]) => {
  const [day] = daysOf(entriesOf({ "2026-01-01": pieces }));
  assert.ok(day);
  return day;
};

test("a day keeps its name when another comes over it, and two of one date have two", () => {
  const names = (...days: string[]) =>
    daysOf(days.map((day, nth) => ({ entry: `${nth}`, day, heading: "", level: 2, pieces: [] }))).map(
      ({ key }) => key,
    );
  assert.deepEqual(names("2026-01-01"), ["2026-01-01 0"]);
  assert.deepEqual(names("2026-01-02", "2026-01-01", "2026-01-01"), [
    "2026-01-02 0",
    "2026-01-01 0",
    "2026-01-01 1",
  ]);
});

test("what is corrected of a day is all it says but its notes", () => {
  const day = only(said.words("Rain"), said.note("Bread"), said.signed("**…** · Helper\n\nDone"));
  assert.equal(wordsOf(day), "Rain\n\n**…** · Helper\n\nDone");
  assert.equal(isWhole(day), true);
  const cut = { ...said.words("Rain"), text: { text: "Rain", cut: true } };
  assert.equal(isWhole(only(cut)), false);
});

test("a correction writes the words, and with none left takes out the day or its words alone", () => {
  const plain = only(said.words("Rain"));
  assert.deepEqual(correctionOf(plain, " Rain\n"), { does: "nothing" });
  assert.deepEqual(correctionOf(plain, "Sun\n"), { does: "write", entry: "0", text: "Sun" });
  assert.deepEqual(correctionOf(plain, " \n"), { does: "remove", entry: "0" });

  const noted = only(said.note("Bread"), said.words("Rain"));
  assert.deepEqual(correctionOf(noted, ""), { does: "remove", entry: "0.1" });
  const signed = only(said.words("Rain"), said.note("Bread"), said.signed("Done"));
  assert.deepEqual(correctionOf(signed, ""), { does: "refuse" });
});

test("two readings of a day say the same whatever Tisty names its pieces", () => {
  const day = only(said.words("Rain"));
  const moved = daysOf(entriesOf({ "2026-01-02": [], "2026-01-01": [said.words("Rain")] }))[1];
  assert.ok(moved);
  assert.equal(saysOf(day), saysOf(moved));
  assert.notEqual(saysOf(day), saysOf(only(said.words("Sun"))));
});

test("the title is today in the month under way, and the one of the page in any other", () => {
  const today = "2026-12-26";
  const page = (title: string | null, pageOfTitle: string | null) => ({ title, pageOfTitle, today });
  assert.deepEqual(titleOf(page("December", "Diary 2026"), [], "en"), {
    over: "December 2026",
    big: "Saturday 26",
  });
  assert.deepEqual(titleOf(page("Diciembre", "Diario 2026"), [], "es"), {
    over: "Diciembre 2026",
    big: "sábado 26",
  });
  assert.equal(titleOf(page("November", "Diary 2026"), [], "en").big, "November");
  assert.equal(titleOf(page("December", "Diary 2025"), [], "en").big, "December");
  // Its title is in another language than the one Tisty speaks now.
  const days = daysOf(entriesOf({ "2026-12-01": [] }));
  assert.equal(titleOf(page("Diciembre", "Diario 2026"), days, "en").big, "Saturday 26");
  assert.deepEqual(titleOf(page("Diary 2026", null), [], "en"), { over: "", big: "Diary 2026" });
});

test("a moment falls on the day of this computer, and its weekday is said short", () => {
  assert.equal(dayAt(new Date(2026, 0, 5, 23, 59).toISOString()), "2026-01-05");
  assert.equal(dayAt(new Date(2026, 0, 5, 0, 1).toISOString()), "2026-01-05");
  assert.equal(weekdayOf("2026-12-26", "es"), "sáb");
  assert.equal(weekdayOf("2026-12-26", "en"), "sat");
});

test("a day that went holds its place by date and name, with nothing in it", () => {
  const days = daysOf(entriesOf({ "2026-01-03": [], "2026-01-01": [] }));
  const names = (key: string) => withDay(days, key).map((one) => one.key);
  assert.equal(withDay(days, "2026-01-01 0"), days);
  assert.deepEqual(names("2026-01-04 0"), ["2026-01-04 0", "2026-01-03 0", "2026-01-01 0"]);
  assert.deepEqual(names("2026-01-02 0"), ["2026-01-03 0", "2026-01-02 0", "2026-01-01 0"]);
  assert.deepEqual(names("2025-12-31 0"), ["2026-01-03 0", "2026-01-01 0", "2025-12-31 0"]);
  assert.deepEqual(names(" 0"), [" 0", "2026-01-03 0", "2026-01-01 0"]);

  const gone = withDay(days, "2026-01-02 0")[1];
  assert.equal(gone?.entry.day, "2026-01-02");
  assert.deepEqual(gone?.entry.pieces, []);
  assert.equal(withDay(days, " 0")[0]?.entry.day, null);
});

test("a piece is found by what it says, first where it was", () => {
  const day = only(said.words("Rain"), said.note("Bread"), said.note("Milk"), said.note("Bread"));
  const [words, first, , second] = day.entry.pieces;
  assert.ok(words && first && second);
  assert.equal(sameIn(day, first, 1)?.entry, "0.1");
  assert.equal(sameIn(day, first, 3)?.entry, "0.3");
  assert.equal(sameIn(day, second, 2)?.entry, "0.1");
  assert.equal(sameIn(day, words, 9)?.entry, "0.0");
  assert.equal(sameIn(day, { ...first, text: { text: "Eggs", cut: false } }, 1), undefined);
  assert.equal(sameIn(day, { ...first, kind: "signed" }, 1), undefined);
  assert.equal(sameIn(day, { ...first, at: "2026-01-03 09:00" }, 1), undefined);
});

test("the months of a year go by their name, in any language and with what was added to it", () => {
  const months = ["Mars", "Diciembre", "2", "January", "Août 2026", "Mi abril: Lisboa"];
  const named = months.map((title) => cardOf(title, title));
  assert.deepEqual(
    newestFirst(named).map(({ title }) => title),
    ["Diciembre", "Août 2026", "Mi abril: Lisboa", "Mars", "January", "2"],
  );
  assert.deepEqual(newestFirst([]), []);
  assert.deepEqual(named.map(monthIn), [3, 12, 0, 1, 8, 4]);
});

test("a task is late for its day only when it was done on another one", () => {
  const at = (day: number) => new Date(2026, 0, day, 12).toISOString();
  assert.equal(lateFor(taskOf("a", "Water", at(3), "2026-01-01")), "2026-01-01");
  assert.equal(lateFor(taskOf("a", "Water", at(3), "2026-01-01T09:00")), "2026-01-01");
  assert.equal(lateFor(taskOf("a", "Water", at(3), "2026-01-03")), null);
  assert.equal(lateFor(taskOf("a", "Water", at(3))), null);
  assert.equal(lateFor(taskOf("a", "Water", null, "2026-01-01")), null);
});
