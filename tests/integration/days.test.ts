import assert from "node:assert/strict";
import { test } from "node:test";
import type { TaskCard } from "tisty-api";
import { lookIn, refuses, tisty } from "../../sdk/simulated.mjs";
import { en } from "../../src/words/en.ts";
import { es } from "../../src/words/es.ts";
import { type Answers, asked, cardOf, eventually, month, on, pageOf, SHOWN, said, saidOf, sheet, taskOf } from "../diary.ts";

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
  assert.equal(await box.inputValue(), "Snow");
  assert.equal(asked(mine, "docs.updateEntry").length, 0);
});

test("a note or an entry someone signed is taken out once Tisty asked, and nothing goes after a no", async (t) => {
  const kept = month(DAYS);
  let answer: "done" | "declined" = "declined";
  const { mine, frame, days } = await sheet(t, {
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
  // A press while the no is on its way does nothing, and what is asked after it is answered after it.
  await mine.ask(frame, "ping", {});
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

test("without the permission to write, the days are there to read and nothing offers to write", async (t) => {
  const mine = await tisty(t, { without: ["docs.write"], answers: month(DAYS).answers });
  const { frame, days, box, send, text, over } = pageOf(await mine.open("sheet.html"));
  await days.nth(1).waitFor();
  for (const one of [send, text]) assert.equal(await one.isHidden(), true);
  await days.nth(1).locator(".words").click();
  assert.equal(await box.count(), 0);
  assert.equal(await days.nth(0).getByRole("button").count(), 0);
  // Told of another page, or that this one is open again, it is the same.
  await mine.ask(frame, "sheet.changed", { ...turned, writable: true });
  await days.nth(1).locator(".words").click();
  assert.equal(await box.count(), 0);
  assert.equal(await over.isHidden(), true);
  for (const method of ["docs.addEntry", "docs.updateEntry", "docs.deleteEntry"] as const)
    assert.deepEqual(asked(mine, method), []);
});

test("without the permission to write, an empty page does not say to write", async (t) => {
  const mine = await tisty(t, { without: ["docs.write"], answers: month({}).answers });
  const frame = await mine.open("sheet.html");
  await frame.locator(".empty").waitFor();
  assert.equal(await frame.locator(".empty").textContent(), en.emptyToRead);
});

test("without the place to keep it, a day is corrected as ever and asks the store for nothing", async (t) => {
  const { mine, frame, days, box } = await sheet(t, {
    without: ["store.own"],
    answers: month(DAYS).answers,
  });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  await frame.waitForTimeout(900);
  assert.equal(await frame.getByText(en.dayDraftLost).count(), 0);
  assert.equal(await box.inputValue(), "Snow");
  for (const method of ["store.list", "store.get", "store.set", "store.delete"] as const)
    assert.equal(asked(mine, method).length, 0, method);
});

test("the tasks done on a day fold under it, and one opens with a press", async (t) => {
  const at = new Date(2026, 0, 1, 9).toISOString();
  const { mine, days } = await sheet(t, {
    answers: {
      ...month(DAYS).answers,
      "tasks.list": ({ after }) =>
        after
          ? { items: [taskOf("b", "Wash", at)], next: null }
          : { items: [taskOf("a", "Cook", at)], next: "more" },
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

test("without ui.open, tasks and links are only read, and writing today asks to open nothing", async (t) => {
  const at = new Date(2026, 0, 1, 9).toISOString();
  const kept = month(DAYS);
  const { mine, frame, days, text, send } = await sheet(t, {
    without: ["ui.open"],
    answers: {
      ...kept.answers,
      "tasks.list": { items: [taskOf("a", "Cook", at)], next: null },
      "docs.addEntry": { id: "other", print: kept.print() },
      "docs.draw": (args) => ({
        items: kept.answers["docs.draw"](args).items.map(({ entry, html }) => ({
          entry,
          html: html.replace("Sun", `<a data-link="${entry}">Sun</a>`),
        })),
        next: null,
      }),
    },
  });
  await days.nth(1).locator("summary").click();
  await days.nth(1).getByText("Cook").waitFor();
  assert.equal(await days.nth(1).getByRole("button", { name: "Cook" }).count(), 0);
  await frame.locator("[data-link]").first().click();
  assert.equal(await frame.getByRole("link").count(), 0);
  await text.fill("It rained");
  await send.click();
  await frame.locator("textarea:placeholder-shown").waitFor();
  await frame.waitForTimeout(100);
  for (const method of ["ui.open", "docs.openLink"] as const)
    assert.equal(asked(mine, method).length, 0, method);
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

test("a day drawn the same again is left alone, and its link opens in the page as it is now", async (t) => {
  const kept = month(DAYS);
  const { mine, frame, days } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.draw": (args) => ({
        items: kept.answers["docs.draw"](args).items.map(({ entry, html }) => ({
          entry,
          html: html.replace("Sun", `<a data-link="${entry}">Sun</a>`),
        })),
        next: null,
      }),
    },
  });
  const link = frame.getByRole("link", { name: "Sun" });
  await link.evaluate((one) => one.setAttribute("data-mark", "first"));
  kept.change({ "2026-01-03": [said.words("New")], ...DAYS });
  await mine.ask(frame, "sheet.changed", turned);
  await eventually(async () => (await days.count()) === 3, "the new day is shown");
  await eventually(() => asked(mine, "docs.draw").length === 2, "the page is drawn again");
  await frame.waitForTimeout(100);
  assert.equal(await link.getAttribute("data-mark"), "first");
  await link.click();
  await eventually(() => asked(mine, "docs.openLink").length === 1, "the link is opened");
  assert.deepEqual(asked(mine, "docs.openLink")[0]?.args, {
    id: SHOWN,
    print: kept.print(),
    link: 2,
  });
});

test("a year opens its newest month, and shows them all where it may not", async (t) => {
  const answers: Answers = {
    "docs.list": ({ after }) =>
      after
        ? { items: [cardOf("dec", "Diciembre")], next: null }
        : { items: [cardOf("nov", "November"), cardOf("old", "May", "other")], next: "more" },
  };
  const { mine, frame } = await sheet(t, { answers });
  await mine.ask(frame, "sheet.changed", { ...turned, title: "Diary 2026", pageOfTitle: null });
  await eventually(() => asked(mine, "ui.open").length > 0, "the newest month is opened");
  assert.deepEqual(asked(mine, "ui.open")[0]?.args, { kind: "doc", id: "dec" });

  const kept = await sheet(t, { without: ["ui.open"], answers });
  const months = kept.frame.locator(".month");
  await eventually(async () => (await months.count()) === 2, "its months are shown");
  assert.deepEqual(await months.allTextContents(), ["Diciembre", "November"]);
  assert.equal(await kept.over.isHidden(), true);
  assert.equal(await months.first().isDisabled(), true);
  assert.equal(asked(kept.mine, "ui.open").length, 0);

  const none = await sheet(t, {
    answers: { "docs.list": { items: [cardOf("notes", "Notes")], next: null } },
  });
  await none.frame.locator(".month").waitFor();
  assert.equal(asked(none.mine, "ui.open").length, 0);
  await none.frame.locator(".month").click();
  await eventually(() => asked(none.mine, "ui.open").length === 1, "it opens with a press");

  const denied = await sheet(t, { answers: { "docs.list": refuses("denied") } });
  await denied.frame.locator(".empty").waitFor();
  assert.equal(asked(denied.mine, "ui.open").length, 0);
});

const noonOf = (day: number) => new Date(2026, 0, day, 12).toISOString();
test("a task is on the day Tisty counts it on, whatever day it was done", async (t) => {
  const { mine, days } = await sheet(t, {
    answers: {
      ...month(DAYS).answers,
      "tasks.list": () => ({
        items: [
          taskOf("a", "Water", noonOf(2), "2026-01-01"),
          taskOf("b", "Water", noonOf(2)),
          taskOf("c", "Cook", noonOf(2)),
        ],
        next: null,
      }),
    },
  });
  const said = (nth: number) => days.nth(nth).locator("summary").textContent();
  await days.nth(1).locator("summary").waitFor();
  assert.equal(await said(1), "1 task closed");
  assert.equal(await said(0), "2 tasks closed");
  assert.equal(asked(mine, "tasks.list").length, 1);
});

test("a task done while the page is open is shown at once, and nothing else asks for them again", async (t) => {
  let done = [taskOf("a", "Cook", noonOf(1))];
  const { mine, frame, days, box } = await sheet(t, {
    answers: { ...month(DAYS).answers, "tasks.list": () => ({ items: done, next: null }) },
  });
  const count = days.nth(1).locator("summary");
  await count.waitFor();
  await days.nth(1).locator(".words").click();
  await box.fill("Half");
  done = [...done, taskOf("b", "Wash", noonOf(1))];
  await mine.ask(frame, "events.changed", { kind: "docs", items: [], more: false });
  await mine.ask(frame, "events.changed", { kind: "tasks", items: [], more: true });
  await eventually(async () => (await count.textContent()) === "2 tasks closed", "it is shown");
  assert.equal(asked(mine, "tasks.list").length, 2);
  assert.equal(await box.inputValue(), "Half");

  const without = await sheet(t, { without: ["tasks.read"], answers: month(DAYS).answers });
  await without.mine.ask(without.frame, "events.changed", { kind: "tasks", items: [], more: true });
  assert.equal(asked(without.mine, "tasks.list").length, 0);
});

test("whatever is done while the tasks are read is read once after it, and a refusal keeps what is shown", async (t) => {
  const first = Promise.withResolvers<{ items: TaskCard[]; next: null }>();
  const cooked = (many: number) => ({
    items: Array.from({ length: many }, (_, nth) => taskOf(`${nth}`, "Cook", noonOf(1))),
    next: null,
  });
  let turn = 0;
  const { mine, frame, days, over } = await sheet(t, {
    answers: {
      ...month(DAYS).answers,
      "tasks.list": () => {
        turn += 1;
        if (turn === 1) return first.promise;
        return turn === 2 ? cooked(2) : refuses("failed")();
      },
    },
  });
  const change = () =>
    mine.ask(frame, "events.changed", { kind: "tasks", items: [], more: true });
  const count = days.nth(1).locator("summary");
  await eventually(() => turn === 1, "they are asked for");
  for (let left = 5; left > 0; left -= 1) await change();
  assert.equal(turn, 1);
  first.resolve(cooked(1));
  await eventually(async () => (await count.textContent()) === "2 tasks closed", "they are shown");
  assert.equal(turn, 2);

  await change();
  await eventually(() => turn === 3, "they are asked for again");
  assert.equal(await count.textContent(), "2 tasks closed");
  assert.equal(await over.isHidden(), true);
});

test("a note says its date and its button in the language Tisty speaks now", async (t) => {
  const { mine, frame, days } = await sheet(t, { answers: month(DAYS).answers });
  const paper = days.nth(0).locator("blockquote");
  const off = paper.locator(".off");
  await off.waitFor({ state: "attached" });
  const before = await paper.getAttribute("data-said");
  await mine.ask(frame, "look.changed", lookIn("es"));
  await eventually(async () => (await off.getAttribute("title")) === es.unstick, "it is in Spanish");
  assert.notEqual(await paper.getAttribute("data-said"), before);
});

test("a day with a note is emptied of all its words at once, and its note stays", async (t) => {
  const kept = month(DAYS);
  let answer: "done" | "declined" = "declined";
  const { mine, days, box, keep } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.deleteEntry": () => {
        if (answer === "done") kept.change({ ...DAYS, "2026-01-02": [said.note("Bread")] });
        return { answer, print: kept.print() };
      },
    },
  });
  await days.nth(0).locator("[data-kind=words]").click();
  await box.fill("");
  await keep.click();
  await eventually(() => asked(mine, "docs.deleteEntry").length === 1, "Tisty is asked");
  await eventually(async () => !(await keep.isDisabled()), "it can be asked for again");
  assert.equal(await box.inputValue(), "");
  answer = "done";
  await keep.click();
  await box.waitFor({ state: "detached" });
  assert.equal(await days.nth(0).locator("[data-kind=words], [data-kind=signed]").count(), 0);
  assert.equal(await days.nth(0).locator("[data-kind=note]").count(), 1);
  assert.deepEqual(asked(mine, "docs.deleteEntry")[1]?.args, {
    id: SHOWN,
    print: "0".repeat(64),
    entry: "0",
    keepNotes: true,
  });
  assert.equal(asked(mine, "docs.updateEntry").length, 0);
});

for (const [what, text] of [
  ["emptied", ""],
  ["corrected", "Snow"],
] as const)
  test(`the words of a day just ${what} are not back while the month is read again`, async (t) => {
    const kept = month(DAYS);
    const readings: PromiseWithResolvers<void>[] = [];
    let isKept = false;
    const done = () => {
      kept.change({ ...DAYS, "2026-01-02": [...(text ? [said.words(text)] : []), said.note("Bread")] });
      isKept = true;
      return kept.print();
    };
    const { mine, frame, days, box, keep } = await sheet(t, {
      answers: {
        ...kept.answers,
        "docs.listEntries": async () => {
          if (isKept) {
            const reading = Promise.withResolvers<void>();
            readings.push(reading);
            await reading.promise;
          }
          return kept.answers["docs.listEntries"]();
        },
        "docs.deleteEntry": () => ({ answer: "done" as const, print: done() }),
        "docs.updateEntry": () => ({ id: SHOWN, print: done() }),
      },
    });
    t.after(() => {
      for (const { resolve } of readings) resolve();
    });
    const old = days.nth(0).getByText("Rain");
    await old.click();
    await box.fill(text);
    await keep.click();
    await eventually(() => readings.length === 1, "it is read again");
    await mine.ask(frame, "sheet.changed", {
      doc: SHOWN,
      title: "January",
      pageOfTitle: "Diary 2026",
      today: "2026-01-02",
      writable: true,
    });
    await eventually(() => readings.length === 2, "Tisty tells of it, and it is read once more");
    // The first one is late by now: the box waits for the last.
    readings[0]?.resolve();
    await frame.waitForTimeout(200);
    assert.equal(await old.isVisible(), false);
    assert.equal(await box.inputValue(), text);
    assert.equal(await box.isEditable(), false);
    readings[1]?.resolve();
    await box.waitFor({ state: "detached" });
    assert.equal(await old.count(), 0);
    assert.equal(await days.nth(0).getByText("Snow").count(), text ? 1 : 0);
  });

test("a day just kept closes though the month cannot be read again", async (t) => {
  const kept = month(DAYS);
  let isKept = false;
  const { days, box, keep, over } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.listEntries": () =>
        isKept ? refuses("failed")() : kept.answers["docs.listEntries"](),
      "docs.updateEntry": () => {
        isKept = true;
        return { id: SHOWN, print: "1".repeat(64) };
      },
    },
  });
  await days.nth(0).getByText("Rain").click();
  await box.fill("Snow");
  await keep.click();
  await box.waitFor({ state: "detached" });
  assert.equal(await over.textContent(), saidOf("failed"));
});

test("a day with a note that cannot be emptied says why, and keeps its box", async (t) => {
  const { days, box, keep, why } = await sheet(t, {
    answers: { ...month(DAYS).answers, "docs.deleteEntry": refuses("denied") },
  });
  await days.nth(0).locator("[data-kind=words]").click();
  await box.fill("");
  await keep.click();
  await why.waitFor();
  assert.equal(await why.textContent(), saidOf("denied"));
  assert.equal(await days.nth(0).locator("[data-kind=note]").count(), 1);
});

test("a sound plays, and a card of a file opens, with no box in between", async (t) => {
  const kept = month(DAYS);
  const html = `<section data-entry="1.0"><p><span class="media is-audio"><span class="media-name">Bark</span><audio controls src="/diary/@media/a1"></audio></span></p><a class="doc-card is-file" data-link="9" role="link" tabindex="0"><span class="card-name">plan.pdf</span></a><p><img src="/diary/@media/b2" alt="Lake" loading="lazy" decoding="async" width="30" height="40"></p></section>`;
  const { mine, days, box } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.draw": (args) => ({
        items: kept.answers["docs.draw"](args).items.map((one) =>
          one.entry === "1" ? { ...one, html } : one,
        ),
        next: null,
      }),
    },
  });
  const day = days.nth(1);
  await day.locator("audio").click();
  await day.getByText("Bark").click();
  assert.equal(await box.count(), 0);
  const card = day.getByRole("link", { name: "plan.pdf" });
  await card.click();
  await eventually(() => asked(mine, "docs.openLink").length === 1, "the file is opened");
  assert.equal((asked(mine, "docs.openLink")[0]?.args as { link: number }).link, 9);
  assert.equal(await box.count(), 0);
  // As Tisty wrote them, since it brings each photo when it is near.
  const image = await day.locator("img").evaluate((one) => one.outerHTML);
  assert.ok(html.includes(image), image);
  await day.locator("img").click();
  assert.equal(await box.count(), 1);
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

test("a day removed while it is corrected keeps its box in its place until it is let go", async (t) => {
  const kept = month(THREE);
  const { mine, frame, days, box, why } = await sheet(t, { answers: kept.answers });
  await days.nth(1).locator(".words").click();
  await box.fill("Snow");
  kept.change(TWO);
  await mine.ask(frame, "sheet.changed", turned);
  await why.waitFor();
  assert.equal(await why.textContent(), en.dayGone);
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
      assert.equal(await why.textContent(), en.dayGone);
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

test("a second press on Keep or Cancel does nothing more, and what was typed is not stored any more", async (t) => {
  const kept = month(DAYS);
  const { mine, frame, days, box, keep } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.updateEntry": ({ text }) => {
        kept.change({ ...DAYS, "2026-01-01": [said.words(text)] });
        return { id: SHOWN, print: kept.print() };
      },
    },
  });
  const cancel = frame.getByRole("button", { name: "Cancel" });
  for (const button of [keep, cancel]) {
    // A press while the last one is still being kept opens nothing.
    await eventually(async () => {
      if ((await box.count()) === 1) return true;
      await days.nth(1).locator(".words").click();
      return false;
    }, "the box is open");
    await box.fill("Snow and ice");
    await mine.ask(frame, "ping", {});
    await button.dblclick();
    await box.waitFor({ state: "detached" });
  }
  assert.equal(asked(mine, "docs.updateEntry").length, 1);
  const keysOf = (method: "store.set" | "store.delete") =>
    new Set(asked(mine, method).map(({ args }) => (args as { key: string }).key));
  await eventually(
    () => [...keysOf("store.set")].every((key) => keysOf("store.delete").has(key)),
    "each draft is let go",
  );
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
