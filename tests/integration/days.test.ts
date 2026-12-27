import assert from "node:assert/strict";
import { test } from "node:test";
import type { TaskCard } from "tisty-api";
import { lookIn, refuses } from "../../sdk/simulated.mjs";
import { en } from "../../src/words/en.ts";
import { asked, eventually, month, on, SHOWN, said, saidOf, sheet } from "../diary.ts";

const DAYS = {
  "2026-01-02": [said.words("Rain"), said.note("Bread"), said.signed("Done")],
  "2026-01-01": [said.words("Sun")],
};
const turned = {
  doc: SHOWN,
  title: "January",
  pageOfTitle: "Diary 2026",
  today: "2026-01-02",
  writable: true,
};
const task = (id: string, title: string, closedAt: string): TaskCard => ({
  id,
  title,
  closed: true,
  closedAt,
  day: null,
  deadline: null,
  list: null,
  owner: "person",
  partOf: null,
  priority: null,
  tags: [],
});
const argsOf = (all: readonly { readonly args: unknown }[]) => all.map(({ args }) => args);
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

test("the days of the page are drawn by Tisty, the newest on top, with today marked", async (t) => {
  const { mine, frame, days } = await sheet(t, { answers: month(DAYS).answers });
  await mine.ask(frame, "sheet.changed", turned);
  await eventually(async () => (await days.count()) === 2, "both days are shown");
  assert.deepEqual(await days.locator(".number").allTextContents(), ["2", "1"]);
  assert.equal(await days.nth(0).evaluate((one) => one.classList.contains("today")), true);
  assert.equal(await days.nth(1).locator(".words").textContent(), "Sun");
  assert.equal(await frame.locator("h1").textContent(), "Friday 2");
  assert.equal(asked(mine, "docs.draw").length, 1, "the same words are not drawn twice");
});

test("a page that says it could not be read shows why, and one that cannot be drawn is shown as written", async (t) => {
  const unread = await sheet(t, { answers: { "docs.listEntries": refuses("behind") } });
  await unread.over.waitFor();
  assert.equal(await unread.over.textContent(), saidOf("behind"));

  for (const why of ["too-big", "denied"] as const) {
    const plain = await sheet(t, {
      answers: { ...month(DAYS).answers, "docs.draw": refuses(why) },
    });
    await eventually(async () => (await plain.days.count()) === 2, "the days are shown");
    assert.equal(await plain.days.nth(1).locator(".as-written").textContent(), "Sun");
    assert.equal(await plain.over.textContent(), saidOf(why));
  }
});

test("without its permission the page says why, and today can still be written", async (t) => {
  const { mine, over, days, text } = await sheet(t, { without: ["docs.private"] });
  await over.waitFor();
  assert.equal(await over.textContent(), saidOf("denied"));
  assert.equal(asked(mine, "docs.listEntries")[0]?.refused, "denied");
  assert.equal(await days.count(), 0);
  assert.equal(await text.isEnabled(), true);
});

test("a page that changes while it is drawn is read again", async (t) => {
  const kept = month(DAYS);
  let isFirst = true;
  const { days } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.draw": (args) => {
        if (!isFirst) return kept.answers["docs.draw"](args);
        isFirst = false;
        kept.change({ "2026-01-03": [said.words("New")], ...DAYS });
        return refuses("changed")();
      },
    },
  });
  await eventually(async () => (await days.count()) === 3, "the new day is shown");
});

test("a page read and drawn in parts comes whole", async (t) => {
  const kept = month(DAYS);
  const [first, second] = kept.entries();
  assert.ok(first && second);
  const { days } = await sheet(t, {
    answers: {
      "docs.listEntries": ({ after }) =>
        after
          ? { items: [second], next: null, print: kept.print() }
          : { items: [first], next: "more", print: kept.print() },
      "docs.draw": ({ after }) => ({
        items: kept.answers["docs.draw"]({ entries: [after ? "1" : "0"] }).items,
        next: after ? null : "more",
      }),
    },
  });
  await eventually(async () => (await days.count()) === 2, "both parts are shown");
});

test("a day is corrected where it stands, and its notes stay under the box", async (t) => {
  const kept = month(DAYS);
  const { mine, frame, days, box } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.updateEntry": ({ text }) => {
        kept.change({ ...DAYS, "2026-01-02": [said.words(text), said.note("Bread")] });
        return { id: SHOWN, print: kept.print() };
      },
    },
  });
  await on(frame, "Windows");
  await days.nth(0).locator("[data-kind=words]").click();
  assert.equal(await box.inputValue(), "Rain\n\nDone");
  assert.equal(await days.nth(0).locator("[data-kind=note] blockquote").isVisible(), true);
  assert.equal(await days.nth(0).locator("[data-kind=words]").isVisible(), false);
  await box.fill("Snow");
  await box.press("Control+Enter");
  await box.waitFor({ state: "detached" });
  await eventually(
    async () => (await days.nth(0).locator("[data-kind=words]").textContent()) === "Snow",
    "the new words are shown",
  );
  assert.deepEqual(argsOf(asked(mine, "docs.updateEntry")), [
    { id: SHOWN, print: "0".repeat(64), entry: "0", text: "Snow" },
  ]);
});

test("a correction Tisty refuses stays in the box and says why", async (t) => {
  for (const [why, words] of [
    ["denied", saidOf("denied")],
    [
      "unfit",
      "What you wrote leaves something open, such as a block of code, and it would take in what follows. Close it and try again",
    ],
  ] as const) {
    const { days, box, keep, why: shown } = await sheet(t, {
      answers: { ...month(DAYS).answers, "docs.updateEntry": refuses(why) },
    });
    await days.nth(1).locator(".words").click();
    await box.fill("Snow");
    await keep.click();
    await shown.waitFor();
    assert.equal(await shown.textContent(), words);
    assert.equal(await box.inputValue(), "Snow");
  }
});

test("a page that moved is asked once more, and a day that changed is not written over", async (t) => {
  const kept = month(DAYS);
  const asks: string[] = [];
  const how = {
    answers: {
      ...kept.answers,
      "docs.updateEntry": ({ print }: { readonly print: string }) => {
        asks.push(print);
        if (print !== kept.print()) return refuses("changed")();
        return { id: SHOWN, print };
      },
    },
  };
  const one = await sheet(t, how);
  await one.days.nth(1).locator(".words").click();
  await one.box.fill("Snow");
  kept.change({ "2026-01-03": [said.words("New")], ...DAYS });
  await one.keep.click();
  await one.box.waitFor({ state: "detached" });
  assert.equal(asks.length, 2);

  const other = await sheet(t, how);
  await other.days.nth(2).locator(".words").click();
  await other.box.fill("Snow");
  kept.change({ "2026-01-01": [said.words("Hail")] });
  await other.keep.click();
  await other.why.waitFor();
  assert.match((await other.why.textContent()) ?? "", /^This day changed in the meantime/);
  assert.equal(await other.box.inputValue(), "Snow");
  assert.equal(asks.length, 3);
});

test("a day left as it was closes with Escape or a press elsewhere, and one with changes does not", async (t) => {
  const { mine, frame, days, box } = await sheet(t, { answers: month(DAYS).answers });
  await days.nth(1).locator(".words").click();
  await box.press("Escape");
  await box.waitFor({ state: "detached" });

  await days.nth(1).locator(".words").click();
  await frame.locator("h1").click();
  await box.waitFor({ state: "detached" });

  await days.nth(1).locator(".words").press("Enter");
  await box.fill("Snow");
  await frame.locator("h1").click();
  await days.nth(0).locator("[data-kind=words]").click();
  assert.equal(await box.inputValue(), "Snow");
  assert.equal(asked(mine, "docs.updateEntry").length, 0);
});

test("a day being corrected is found again where it was left", async (t) => {
  const store = new Map<string, unknown>();
  const answers = { ...month(DAYS).answers, ...storeIn(store) };
  const first = await sheet(t, { answers });
  await first.days.nth(1).locator(".words").click();
  await first.box.fill("Snow");
  await first.mine.ask(first.frame, "ping", {});
  assert.equal(store.size, 1);

  const again = await sheet(t, { answers });
  await again.box.waitFor();
  assert.equal(await again.box.inputValue(), "Snow");
  await again.box.press("Escape");
  await eventually(() => store.size === 0, "nothing is left of it once it is let go");
});

test("a note or an entry someone signed is taken out once Tisty asked, and nothing goes after a no", async (t) => {
  const kept = month(DAYS);
  let answer: "done" | "declined" = "declined";
  const { mine, days } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.deleteEntry": () => {
        if (answer === "done") kept.change({ ...DAYS, "2026-01-02": [said.words("Rain")] });
        return { answer, print: kept.print() };
      },
    },
  });
  const paper = days.nth(0).locator("[data-kind=note] blockquote");
  assert.equal(await paper.getAttribute("data-said"), "Jan 2 · 10:11");
  const off = paper.getByRole("button", { name: "Remove this note" });
  await off.click();
  await eventually(() => asked(mine, "docs.deleteEntry").length === 1, "Tisty is asked");
  assert.equal(await off.count(), 1);
  answer = "done";
  await days.nth(0).getByRole("button", { name: "Delete this entry" }).click();
  await eventually(async () => (await off.count()) === 0, "what went is not shown");
  assert.deepEqual(
    argsOf(asked(mine, "docs.deleteEntry")).map((one) => (one as { entry: string }).entry),
    ["0.1", "0.2"],
  );
});

test("a day that cannot be taken out says why", async (t) => {
  const { days, box, keep, why, over } = await sheet(t, {
    answers: { ...month(DAYS).answers, "docs.deleteEntry": refuses("denied") },
  });
  await days.nth(0).getByRole("button", { name: "Remove this note" }).click();
  await over.waitFor();
  assert.equal(await over.textContent(), saidOf("denied"));

  await days.nth(1).locator(".words").click();
  await box.fill("");
  await keep.click();
  await why.waitFor();
  assert.equal(await why.textContent(), saidOf("denied"));
});

test("a page nobody may write in is only read", async (t) => {
  const { mine, frame, days, box } = await sheet(t, { answers: month(DAYS).answers });
  await mine.ask(frame, "sheet.changed", { ...turned, writable: false });
  await days.nth(1).locator(".words").click();
  assert.equal(await box.count(), 0);
  assert.equal(await days.nth(0).getByRole("button").count(), 0);
});

test("the tasks done on a day fold under it, and one opens with a press", async (t) => {
  const at = new Date(2026, 0, 1, 9).toISOString();
  const { mine, days } = await sheet(t, {
    answers: {
      ...month(DAYS).answers,
      "tasks.list": ({ after }) =>
        after
          ? { items: [task("b", "Wash", at)], next: null }
          : { items: [task("a", "Cook", at)], next: "more" },
    },
  });
  const count = days.nth(1).locator("summary");
  await count.waitFor();
  assert.equal(await count.textContent(), "2 tasks closed");
  assert.equal(await days.nth(0).locator("summary").count(), 0);
  await count.click();
  await days.nth(1).getByRole("button", { name: "Wash" }).click();
  await eventually(() => asked(mine, "ui.open").length === 1, "the task is opened");
  assert.deepEqual(asked(mine, "tasks.list")[0]?.args, {
    status: "closed",
    from: "2026-01-01",
    to: "2026-01-02",
  });
  assert.deepEqual(asked(mine, "ui.open")[0]?.args, { kind: "task", id: "b" });
});

test("without the tasks, or when they cannot be read, the days are shown all the same", async (t) => {
  const without = await sheet(t, { without: ["tasks.read"], answers: month(DAYS).answers });
  await eventually(async () => (await without.days.count()) === 2, "the days are shown");
  assert.equal(asked(without.mine, "tasks.list").length, 0);

  const denied = await sheet(t, {
    answers: { ...month(DAYS).answers, "tasks.list": refuses("denied") },
  });
  await eventually(async () => (await denied.days.count()) === 2, "the days are shown");
  await eventually(() => asked(denied.mine, "tasks.list").length === 1, "the tasks are asked for");
  assert.equal(await denied.over.isHidden(), true);
});

test("a link in a day opens by its number, with the pointer and with the keys, and never opens the box", async (t) => {
  const kept = month(DAYS);
  const link = '<section data-entry="1.0"><p><a data-link="7">There</a></p></section>';
  const answers = {
    ...kept.answers,
    "docs.draw": (args: { readonly entries?: readonly string[] }) => {
      const drawn = kept.answers["docs.draw"](args);
      const items = drawn.items.map((one) => (one.entry === "1" ? { ...one, html: link } : one));
      return { ...drawn, items };
    },
  };
  const { mine, frame, box } = await sheet(t, { answers });
  const there = frame.getByRole("link", { name: "There" });
  await there.click();
  await there.press("Enter");
  await eventually(() => asked(mine, "docs.openLink").length === 2, "the link is opened twice");
  assert.deepEqual(asked(mine, "docs.openLink")[0]?.args, {
    id: SHOWN,
    print: kept.print(),
    link: 7,
  });
  assert.equal(await box.count(), 0);

  const denied = await sheet(t, { answers: { ...answers, "docs.openLink": refuses("denied") } });
  await denied.frame.getByRole("link", { name: "There" }).click();
  await eventually(() => asked(denied.mine, "docs.openLink").length === 1, "it is asked for");
  assert.equal(await denied.over.isHidden(), true);
});

test("a year shows its months, the newest first, and each opens with a press", async (t) => {
  const card = (id: string, title: string, createdAt: string, pageOf: string | null = SHOWN) => ({
    id,
    title,
    createdAt,
    pageOf,
    archived: false,
    changedAt: null,
    flagged: false,
    folder: null,
    kind: "diary",
    language: null,
    locked: false,
    tags: [],
  });
  const { mine, frame } = await sheet(t, {
    answers: {
      "docs.list": ({ after }) =>
        after
          ? { items: [card("nov", "November", "2026-11-01T10:00:00Z")], next: null }
          : {
              items: [
                card("dec", "December", "2026-12-01T10:00:00Z"),
                card("old", "May", "2025-05-01T10:00:00Z", "other"),
              ],
              next: "more",
            },
    },
  });
  const months = frame.locator(".month");
  await eventually(async () => (await months.count()) === 2, "its months are shown");
  assert.deepEqual(await months.allTextContents(), ["December", "November"]);
  await months.nth(1).click();
  await eventually(() => asked(mine, "ui.open").length === 1, "the month is opened");

  const denied = await sheet(t, { answers: { "docs.list": refuses("denied") } });
  await denied.frame.locator(".empty").waitFor();
});

test("when the light goes the days are drawn again, and the words follow the language", async (t) => {
  const { mine, frame, days } = await sheet(t, { answers: month(DAYS).answers });
  await eventually(async () => (await days.count()) === 2, "the days are shown");
  const look = lookIn("es");
  await mine.ask(frame, "look.changed", look);
  await days.nth(1).locator(".words").click();
  await frame.getByRole("button", { name: "Cancelar" }).waitFor();
  assert.equal(asked(mine, "docs.draw").length, 1);
  await mine.ask(frame, "look.changed", { ...look, dark: true });
  await eventually(() => asked(mine, "docs.draw").length === 2, "they are drawn again");
});

const THREE = {
  "2026-01-03": [said.words("Fog")],
  "2026-01-02": [said.words("Rain")],
  "2026-01-01": [said.words("Sun")],
};
const TWO = { "2026-01-03": THREE["2026-01-03"], "2026-01-01": THREE["2026-01-01"] };

test("a correction whose draft cannot be kept says so in the box without another key", async (t) => {
  const { days, box, why } = await sheet(t, {
    answers: { ...month(DAYS).answers, "store.set": refuses("full") },
  });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  await why.waitFor();
  assert.equal(await why.textContent(), en.draftLost);
  assert.equal(await box.inputValue(), "Snow");
});

test("a day removed while it is corrected keeps its box in its place until it is let go", async (t) => {
  const kept = month(THREE);
  const { mine, frame, days, box, why } = await sheet(t, { answers: kept.answers });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  kept.change(TWO);
  await mine.ask(frame, "sheet.changed", turned);
  await why.waitFor();
  assert.equal(await why.textContent(), en.dayChanged);
  assert.equal(await box.inputValue(), "Snow");
  assert.deepEqual(await days.locator(".number").allTextContents(), ["3", "2", "1"]);
  assert.equal(await days.nth(1).locator(".box").count(), 1);

  await frame.getByRole("button", { name: "Cancel" }).click();
  await box.waitFor({ state: "detached" });
  await eventually(async () => (await days.count()) === 2, "the day that went is not shown");
  await days.nth(1).locator(".words").click();
  assert.equal(await box.inputValue(), "Sun");
});

test("a day removed while it is open and unchanged closes by itself", async (t) => {
  const kept = month(THREE);
  const { mine, frame, days, box } = await sheet(t, { answers: kept.answers });
  await days.nth(1).locator(".words").click();
  await box.waitFor();
  kept.change(TWO);
  await mine.ask(frame, "sheet.changed", turned);
  await box.waitFor({ state: "detached" });
  assert.equal(await days.count(), 2);
  kept.change(THREE);
  await mine.ask(frame, "sheet.changed", turned);
  await eventually(async () => (await days.count()) === 3, "the day is back");
  assert.equal(await box.count(), 0);
  kept.change(TWO);
  await mine.ask(frame, "sheet.changed", turned);
  await eventually(async () => (await days.count()) === 2, "it goes again");
  await days.nth(1).locator(".words").click();
  assert.equal(await box.inputValue(), "Sun");
});

test("a kept draft of a day no longer on the page is offered on the next opening", async (t) => {
  const kept = month(THREE);
  const answers = { ...kept.answers, ...storeIn(new Map()) };
  const first = await sheet(t, { answers });
  await first.days.nth(1).locator(".words").click();
  await first.box.fill("Snow");
  await first.mine.ask(first.frame, "ping", {});
  kept.change(TWO);

  const again = await sheet(t, { answers });
  await again.box.waitFor();
  assert.equal(await again.box.inputValue(), "Snow");
  assert.equal(await again.why.textContent(), en.dayChanged);
  assert.equal(await again.days.nth(1).locator(".box").count(), 1);
});

test("a draft that was kept as the page went is forgotten, and no box opens", async (t) => {
  for (const [key, was, text] of [
    ["2026-01-01 0", "Hail", "Sun\n"],
    ["2026-01-02 0", "Rain", ""],
  ] as const) {
    const store = new Map([left("gone", key, was, text)]);
    const { days, box } = await sheet(t, {
      answers: { ...month(TWO).answers, ...storeIn(store) },
    });
    await eventually(() => store.size === 0, "nothing is left of it");
    assert.equal(await days.count(), 2);
    assert.equal(await box.count(), 0);
  }
});

test("a day open and not touched closes when it says something else, and shows it", async (t) => {
  const kept = month(DAYS);
  const { mine, frame, days, box } = await sheet(t, { answers: kept.answers });
  await days.nth(1).locator(".words").click();
  assert.equal(await box.inputValue(), "Sun");
  kept.change({ ...DAYS, "2026-01-01": [said.words("Hail")] });
  await mine.ask(frame, "sheet.changed", turned);
  await box.waitFor({ state: "detached" });
  await eventually(
    async () => (await days.nth(1).locator(".words").textContent()) === "Hail",
    "the day shows its new words",
  );
  await days.nth(1).locator(".words").click();
  assert.equal(await box.inputValue(), "Hail");
});

test("with two entries on a day, the one open is never taken for the other", async (t) => {
  const twins = [
    ["2026-01-02", [said.words("Morning")]],
    ["2026-01-02", [said.words("Evening")]],
    ["2026-01-01", [said.words("Sun")]],
  ] as const;
  for (const typed of [null, "Morning and more"]) {
    const kept = month(twins);
    const { mine, frame, days, box, keep, why } = await sheet(t, { answers: kept.answers });
    await days.nth(0).locator(".words").click();
    if (typed) await box.fill(typed);
    kept.change(twins.slice(1));
    await mine.ask(frame, "sheet.changed", turned);
    if (typed) {
      await why.waitFor();
      assert.equal(await why.textContent(), en.dayChanged);
      assert.equal(await box.inputValue(), typed);
      await keep.click();
      await eventually(() => box.isEditable(), "what was asked is over");
      assert.equal(await box.inputValue(), typed);
    } else await box.waitFor({ state: "detached" });
    assert.equal(asked(mine, "docs.updateEntry").length, 0);
  }
});

test("the place where the person writes stays when another day changes", async (t) => {
  const kept = month(DAYS);
  const { mine, frame, days, box } = await sheet(t, { answers: kept.answers });
  await days.nth(1).locator(".words").click();
  await box.fill("Sun and wind");
  await box.evaluate((one) => (one as HTMLTextAreaElement).setSelectionRange(3, 7));
  kept.change({ ...DAYS, "2026-01-02": [said.words("Rain"), said.signed("Done and dusted")] });
  await mine.ask(frame, "sheet.changed", turned);
  await eventually(
    async () => (await days.nth(0).textContent())?.includes("dusted") === true,
    "the other day shows its new words",
  );
  await box.page().keyboard.type("X");
  assert.equal(await box.inputValue(), "SunX wind");
});

test("all that was left halfway is offered, one after another", async (t) => {
  const store = new Map([
    left("a", "2026-01-01 0", "Hail", "Sun"),
    left("b", "2026-01-02 0", "Rain", "Rain and more"),
    left("c", "2026-01-01 0", "Sun", "Sun and more"),
  ]);
  const { box } = await sheet(t, { answers: { ...month(TWO).answers, ...storeIn(store) } });
  await box.waitFor();
  assert.equal(await box.inputValue(), "Rain and more");
  await box.press("Escape");
  await eventually(async () => (await box.inputValue()) === "Sun and more", "the next is offered");
  await box.press("Escape");
  await box.waitFor({ state: "detached" });
  await eventually(() => store.size === 0, "nothing is left once all were let go");
});

test("a day opened before its draft was read lets go of nothing, and is offered it once it closes", async (t) => {
  let answer = () => {};
  const read = new Promise<void>((done) => {
    answer = done;
  });
  t.after(() => answer());
  const store = new Map([left("a", "2026-01-01 0", "Sun", "Sun and more")]);
  const kept = storeIn(store);
  const { days, box } = await sheet(t, {
    answers: {
      ...month(DAYS).answers,
      ...kept,
      "store.list": async () => {
        await read;
        return kept["store.list"]();
      },
    },
  });
  await days.nth(1).locator(".words").click();
  assert.equal(await box.inputValue(), "Sun");
  await box.press("Escape");
  answer();
  await eventually(async () => (await box.count()) === 1, "the draft is offered");
  assert.equal(await box.inputValue(), "Sun and more");
  assert.equal(store.size, 1);
});

test("what two windows write over a day is kept apart", async (t) => {
  const store = new Map<string, unknown>();
  const answers = { ...month(DAYS).answers, ...storeIn(store) };
  const [one, other] = [await sheet(t, { answers }), await sheet(t, { answers })];
  for (const [{ days, box, mine, frame }, text] of [
    [one, "Snow"],
    [other, "Hail"],
  ] as const) {
    await days.nth(1).locator(".words").click();
    await box.fill(text);
    await mine.ask(frame, "ping", {});
  }
  assert.equal(store.size, 2);
  await other.box.press("Escape");
  await eventually(() => store.size === 1, "only what it wrote is let go");
  assert.deepEqual(
    [...store.values()].map((kept) => (kept as { text: string }).text),
    ["Snow"],
  );
});

test("what is typed over a day with no pause is kept all the same", async (t) => {
  const store = new Map<string, unknown>();
  const { days, box } = await sheet(t, {
    answers: { ...month(DAYS).answers, ...storeIn(store) },
  });
  await days.nth(1).locator(".words").click();
  const until = Date.now() + 2_600;
  while (Date.now() < until && store.size === 0) await box.press("a");
  assert.equal(store.size, 1);
});

test("a day that was written as its page changed closes its own box, and no other", async (t) => {
  const kept = month(TWO);
  const store = new Map<string, unknown>();
  let answer = () => {};
  const answered = new Promise<void>((done) => {
    answer = done;
  });
  t.after(() => answer());
  const { mine, frame, days, box, keep } = await sheet(t, {
    answers: {
      ...kept.answers,
      ...storeIn(store),
      "docs.updateEntry": async ({ text }) => {
        kept.change({ ...TWO, "2026-01-01": [said.words(text)] });
        await answered;
        return { id: SHOWN, print: kept.print() };
      },
    },
  });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  store.set(...left("other", "2026-01-02 0", "Rain", "Rain and more"));
  await keep.click();
  await eventually(() => asked(mine, "docs.updateEntry").length === 1, "Tisty is asked");
  await mine.ask(frame, "sheet.changed", turned);
  await eventually(async () => (await box.inputValue()) === "Rain and more", "the other is offered");
  answer();
  await eventually(() => box.isEditable(), "the day was kept");
  assert.equal(await box.inputValue(), "Rain and more");
  await eventually(() => store.size === 1, "only its draft is left");
});

test("one press on another day closes the one left as it was and opens that one", async (t) => {
  const { days, box } = await sheet(t, { answers: month(THREE).answers });
  await days.nth(0).locator(".words").click();
  await box.waitFor();
  await days.nth(1).locator(".words").click();
  await eventually(
    async () => (await days.nth(1).locator(".box").count()) === 1,
    "the pressed day is open",
  );
  assert.equal(await box.inputValue(), "Rain");
});

test("a press that begins in the box and ends outside does not close it", async (t) => {
  const { frame, days, box } = await sheet(t, { answers: month(DAYS).answers });
  await days.nth(1).locator(".words").click();
  const from = await box.boundingBox();
  const to = await frame.locator("h1").boundingBox();
  assert.ok(from && to);
  const { mouse } = frame.page();
  await mouse.move(from.x + 10, from.y + 10);
  await mouse.down();
  await mouse.move(to.x + 5, to.y + 5);
  await mouse.up();
  assert.equal(await box.count(), 1);
});

test("the box is only read while its day is on its way to Tisty", async (t) => {
  let answer = () => {};
  const answered = new Promise<void>((done) => {
    answer = done;
  });
  t.after(() => answer());
  const { mine, days, box, keep, why } = await sheet(t, {
    answers: {
      ...month(DAYS).answers,
      "docs.updateEntry": async () => {
        await answered;
        return refuses("denied")();
      },
    },
  });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  assert.equal(await box.isEditable(), true);
  await keep.click();
  await eventually(() => asked(mine, "docs.updateEntry").length === 1, "Tisty is asked");
  await eventually(async () => !(await box.isEditable()), "the box is only read");
  answer();
  await why.waitFor();
  assert.equal(await box.isEditable(), true);
  assert.equal(await box.inputValue(), "Snow");
});

test("a day kept in a page that cannot be drawn shows its new words", async (t) => {
  const kept = month(DAYS);
  const { days, box, keep } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.draw": refuses("too-big"),
      "docs.updateEntry": ({ text }) => {
        kept.change({ ...DAYS, "2026-01-01": [said.words(text)] });
        return { id: SHOWN, print: kept.print() };
      },
    },
  });
  const shown = days.nth(1).locator(".as-written");
  await shown.click();
  await box.fill("Snow");
  await keep.click();
  await box.waitFor({ state: "detached" });
  await eventually(async () => (await shown.textContent()) === "Snow", "the new words are shown");
});

test("a note that moved before it could be taken out is asked for again where it is now", async (t) => {
  const kept = month(DAYS);
  const moved = [said.words("Rain"), said.note("Milk"), said.note("Bread"), said.signed("Done")];
  let isFirst = true;
  const { mine, days } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.deleteEntry": () => {
        if (!isFirst) return { answer: "done" as const, print: kept.print() };
        isFirst = false;
        kept.change({ ...DAYS, "2026-01-02": moved });
        return refuses("changed")();
      },
    },
  });
  await days.nth(0).getByRole("button", { name: "Remove this note" }).click();
  await eventually(() => asked(mine, "docs.deleteEntry").length === 2, "Tisty is asked again");
  assert.deepEqual(
    argsOf(asked(mine, "docs.deleteEntry")).map((one) => (one as { entry: string }).entry),
    ["0.1", "0.2"],
  );
});

test("a note that went before it could be taken out is not asked for again", async (t) => {
  const kept = month(DAYS);
  const { mine, days, over } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.deleteEntry": () => {
        kept.change({
          ...DAYS,
          "2026-01-02": [said.words("Rain"), said.note("Milk"), said.signed("Done")],
        });
        return refuses("changed")();
      },
    },
  });
  await days.nth(0).getByRole("button", { name: "Remove this note" }).click();
  await over.waitFor();
  assert.equal(await over.textContent(), en.notDone);
  assert.equal(asked(mine, "docs.deleteEntry").length, 1);
});
