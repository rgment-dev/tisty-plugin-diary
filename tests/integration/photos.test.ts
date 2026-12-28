import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type { Route } from "playwright-core";
import { eventually, month, said, sheet } from "../diary.ts";

const MANY = 16;
const AT_ONCE = 4;
const DOT = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const [ALBUM, OTHER] = ["2025-12-01-sheet.md", "2025-11-01-sheet.md"];
const turned = (doc: string) => ({
  doc,
  title: "December",
  pageOfTitle: "Diary 2025",
  today: "2026-01-02",
  writable: true,
});
const photo = (nth: number) =>
  `<p><img src="/diary/@media/${nth}" alt="" loading="lazy" width="600" height="400"></p>`;
const photosFrom = (first: number) =>
  Array.from({ length: MANY }, (_, nth) => photo(first + nth)).join("");
// Those of the second day, over a line of words.
const SECOND = 100;

/** A month with many photos, each on its way until it is let in or fails. */
async function album(t: TestContext, before = "") {
  const [full, plain] = [
    month({ "2025-12-02": [said.words("Trip")], "2025-12-01": [said.words("Sun")] }).answers,
    month({ "2025-11-01": [said.words("Wind")] }).answers,
  ];
  const { mine, frame, days, box } = await sheet(t, {
    answers: {
      "docs.listEntries": ({ id }) => (id === ALBUM ? full : plain)["docs.listEntries"](),
      "docs.draw": (args) =>
        args.id !== ALBUM
          ? plain["docs.draw"](args)
          : {
              items: full["docs.draw"](args).items.map((one) => ({
                ...one,
                html: `<section data-entry="${one.entry}.0"><p>Trip</p>${one.entry === "0" ? before : ""}${photosFrom(one.entry === "0" ? 0 : SECOND)}</section>`,
              })),
              next: null,
            },
    },
  });
  const wanted: number[] = [];
  const waiting = new Map<number, Route>();
  await frame.page().route("**/@media/*", (route) => {
    const nth = Number(route.request().url().split("/").at(-1));
    wanted.push(nth);
    waiting.set(nth, route);
  });
  t.after(() => Promise.all([...waiting.values()].map((one) => one.abort().catch(() => undefined))));
  const answer = async (nth: number, isBroken = false) => {
    const route = waiting.get(nth);
    assert.ok(route, `${nth} was not asked for`);
    waiting.delete(nth);
    await (isBroken ? route.abort() : route.fulfill({ contentType: "image/png", body: DOT }));
  };
  await mine.ask(frame, "sheet.changed", turned(ALBUM));
  const inSight = () =>
    frame.evaluate(() =>
      [...document.querySelectorAll<HTMLImageElement>(".words img")]
        .filter((one) => {
          const { top, right, bottom, left } = one.getBoundingClientRect();
          return top < innerHeight && bottom > 0 && left < innerWidth && right > 0;
        })
        .map((one) => Number(one.src.split("/").at(-1))),
    );
  const askedInSight = () =>
    eventually(async () => {
      const seen = await inSight();
      return seen.length > 0 && seen.every((nth) => wanted.includes(nth));
    }, "the photos on the screen are asked for");
  await askedInSight();
  return { mine, frame, days, box, wanted, waiting, answer, askedInSight, first: [...wanted] };
}

test("the photos out of sight come once those on the screen are in, the nearest first and a few at a time", async (t) => {
  const { frame, wanted, waiting, answer, first } = await album(t);
  assert.ok(first.length < MANY / 2, `${first.length} were asked for at once`);
  for (const nth of first) await answer(nth);
  await eventually(() => waiting.size === AT_ONCE, "a few more come");
  await frame.waitForTimeout(150);
  const from = first.length;
  assert.deepEqual([...waiting.keys()].sort((a, b) => a - b), [from, from + 1, from + 2, from + 3]);
  // One that fails gives its place to the next as well.
  await answer(from, true);
  await eventually(() => wanted.length === from + AT_ONCE + 1, "the next comes");
  while (wanted.length < 2 * MANY || waiting.size > 0) {
    await eventually(() => waiting.size > 0, "more come");
    assert.ok(waiting.size <= AT_ONCE);
    for (const nth of [...waiting.keys()]) await answer(nth);
  }
  assert.equal(new Set(wanted).size, 2 * MANY);
  assert.equal(wanted.length, 2 * MANY);
});

test("whoever goes to the end finds its photos before the ones left behind", async (t) => {
  const { frame, wanted, waiting, answer, first } = await album(t);
  for (const nth of first) await answer(nth);
  await eventually(() => waiting.size === AT_ONCE, "a few more come");
  await frame.evaluate(() => document.scrollingElement?.scrollTo(0, 1e9));
  await eventually(() => wanted.includes(SECOND + MANY - 1), "the last one is asked for at once");
  for (const nth of [...waiting.keys()]) await answer(nth);
  await eventually(() => waiting.size > 0, "more come");
  await frame.waitForTimeout(100);
  assert.ok(Math.min(...waiting.keys()) >= SECOND, `${[...waiting.keys()]} are not the nearest`);
});

test("the photos of a day being corrected hold back none of the others", async (t) => {
  const { days, box, waiting, answer, askedInSight } = await album(t);
  await days.nth(0).getByText("Trip").click();
  await box.waitFor();
  await askedInSight();
  const seen = [...waiting.keys()].filter((nth) => nth >= SECOND);
  for (const nth of seen) await answer(nth);
  await eventually(
    () => [...waiting.keys()].filter((nth) => nth >= SECOND).length === AT_ONCE,
    "a few more of it come",
  );
});

test("no more photos are asked for once the month is left", async (t) => {
  const { mine, frame, days, wanted, waiting, answer, first } = await album(t);
  for (const nth of first) await answer(nth);
  await eventually(() => waiting.size === AT_ONCE, "a few more come");
  await mine.ask(frame, "sheet.changed", turned(OTHER));
  await days.getByText("Wind").waitFor();
  const asked = wanted.length;
  for (const nth of [...waiting.keys()]) await answer(nth);
  await frame.waitForTimeout(200);
  assert.equal(wanted.length, asked);
});

test("a photo out of sight to the side of a table holds back none of the others", async (t) => {
  const aside = 200;
  const table = `<div class="table"><table><tr><td><div style="width: 3000px">Wide</div></td><td>${photo(aside)}</td></tr></table></div>`;
  const { waiting, answer, first } = await album(t, table);
  assert.ok(!first.includes(aside));
  for (const nth of first) await answer(nth);
  await eventually(() => waiting.size === AT_ONCE, "a few more come");
});
