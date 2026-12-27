import assert from "node:assert/strict";
import { test } from "node:test";
import type { TaskCard } from "tisty-api";
import { lookIn, refuses } from "../../sdk/simulated.mjs";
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
  const answers = {
    ...month(DAYS).answers,
    "store.set": ({ key, value }: { readonly key: string; readonly value: unknown }) => {
      store.set(key, value);
      return null;
    },
    "store.get": ({ key }: { readonly key: string }) => ({ value: store.get(key) ?? null }),
    "store.list": () => ({ items: [...store.keys()], next: null }),
    "store.delete": ({ key }: { readonly key: string }) => {
      return { deleted: store.delete(key) };
    },
  };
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
