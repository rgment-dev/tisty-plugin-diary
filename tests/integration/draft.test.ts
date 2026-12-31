import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type { Frame } from "playwright-core";
import { refuses } from "../../sdk/simulated.mjs";
import { wordsIn } from "../../src/words/index.ts";
import { asked, eventually, month, pageOf, said, sheet, written } from "../diary.ts";

const nap = (ms: number) => new Promise((done) => setTimeout(done, ms));
const words = wordsIn("en");

/** What Tisty holds for today, and what 0.1.x left in the plugin's own store. */
function place(held?: string, old: Readonly<Record<string, unknown>> = {}) {
  const { answers, drafts } = month({});
  const has = new Map(Object.entries(old));
  const hold = (text: string, over: { draft?: string; print?: string } = {}) =>
    drafts.answers["drafts.hold"]({ to: { kind: "diary" }, text, whenClosed: "keep", ...over });
  if (held !== undefined) hold(held);
  return {
    has,
    drafts,
    hold,
    draft: () => drafts.words().join(" | ") || undefined,
    answers: {
      ...answers,
      "store.get": ({ key }: { key: string }) => ({ value: has.get(key) ?? null }),
      "store.set": ({ key, value }: { key: string; value: unknown }) => {
        has.set(key, value);
        return null;
      },
      "store.delete": ({ key }: { key: string }) => ({ deleted: has.delete(key) }),
      "store.list": () => ({ items: [...has.keys()], next: null }),
    },
  };
}

async function diary(t: TestContext, mine = place(), answers = {}) {
  const page = await sheet(t, { answers: { ...mine.answers, ...answers } });
  return { ...page, has: mine.drafts.has, draft: mine.draft };
}

const again = async ({ mine }: Awaited<ReturnType<typeof diary>>) => {
  return pageOf(await mine.open("sheet.html"));
};
const turn = (frame: Frame, to: "focus" | "blur") =>
  frame.evaluate((what) => void window.dispatchEvent(new Event(what)), to);
const shows = (page: { text: ReturnType<typeof pageOf>["text"] }, what: string) =>
  eventually(async () => (await page.text.inputValue()) === what, `it shows ${what}`);

test("what is written and not sent is there when the diary is opened again, a note as a note", async (t) => {
  const first = await diary(t);
  await first.stick.click();
  await first.text.fill("Bread");
  await eventually(() => first.draft() === "Bread", "the draft is kept");

  const next = await again(first);
  await shows(next, "Bread");
  assert.equal(await next.stick.getAttribute("aria-pressed"), "true");
  assert.equal(asked(first.mine, "docs.addEntry").length, 0);
});

test("it is kept after a pause and not at each key", async (t) => {
  const { mine, text, draft } = await diary(t);
  await text.pressSequentially("It rained all day", { delay: 20 });
  await eventually(() => draft() === "It rained all day", "the draft is kept");
  assert.equal(asked(mine, "drafts.hold").length, 1);
});

test("the last words are kept before the page answers that it may go", async (t) => {
  const mine = place();
  const first = await diary(t, mine);
  await first.text.fill("The very last words");
  await first.mine.ask(first.frame, "ping", {});
  assert.equal(mine.draft(), "The very last words");
});

test("the last words are kept as the person goes elsewhere", async (t) => {
  const { frame, text, draft } = await diary(t);
  await text.fill("The very last words");
  await turn(frame, "blur");
  await eventually(() => draft() === "The very last words", "the draft is kept");
});

test("the last words are kept though Tisty is too busy to read what was kept", async (t) => {
  const mine = place();
  let isBusy = false;
  const first = await diary(t, mine, {
    "drafts.get": (asks: Parameters<typeof mine.answers["drafts.get"]>[0]) => (isBusy ? new Promise(() => {}) : mine.answers["drafts.get"](asks)),
  });
  await first.text.fill("Rain");
  await eventually(() => first.draft() === "Rain", "the draft is kept");
  isBusy = true;
  await first.text.fill("The very last words");
  await turn(first.frame, "blur");
  await first.mine.ask(first.frame, "ping", {});
  assert.equal(mine.draft(), "The very last words");
});

/** A reading of today's words that goes wrong while Tisty is out. Those of the days are answered. */
function outage(mine: ReturnType<typeof place>, answer: () => unknown) {
  let isOut = true;
  return {
    turns(out: boolean) {
      isOut = out;
    },
    reads: (asks: Parameters<typeof mine.answers["drafts.get"]>[0]) =>
      isOut && !asks.of ? (answer() as never) : mine.answers["drafts.get"](asks),
  };
}

/** How many times what is written for today was read, and not what is over the days. */
const looks = (mine: Parameters<typeof asked>[0]) =>
  asked(mine, "drafts.get").filter(({ args }) => !(args as { of?: unknown }).of).length;

test("words just typed stay in the box when the window is left and taken again at once", async (t) => {
  const mine = place();
  let isSlow = false;
  const page = await diary(t, mine, {
    "drafts.hold": async (asks: Parameters<(typeof mine.answers)["drafts.hold"]>[0]) => {
      await nap(100);
      return mine.answers["drafts.hold"](asks);
    },
    "drafts.get": async (asks: Parameters<(typeof mine.answers)["drafts.get"]>[0]) => {
      const had = mine.answers["drafts.get"](asks);
      if (isSlow) await nap(300);
      return had;
    },
  });
  await page.text.fill("Rain");
  isSlow = true;
  const reads = looks(page.mine);
  await turn(page.frame, "blur");
  await turn(page.frame, "focus");
  await eventually(() => looks(page.mine) > reads, "it is read again");
  await nap(400);
  assert.equal(await page.text.inputValue(), "Rain");
  assert.equal(mine.draft(), "Rain");
});

test("words written where the draft's reading fails are kept apart, and joined when it can be read", async (t) => {
  const mine = place("Yesterday");
  const tisty = outage(mine, refuses("failed"));
  const first = await diary(t, mine, { "drafts.get": tisty.reads });
  await first.text.fill("Rain");
  await first.mine.ask(first.frame, "ping", {});
  assert.deepEqual(mine.drafts.words(), ["Rain", "Yesterday"]);

  tisty.turns(false);
  const next = await again(first);
  await shows(next, "Yesterday\nRain");
  await eventually(() => mine.drafts.has.size === 1, "only one draft is left");
  assert.equal(mine.draft(), "Yesterday\nRain");

  await turn(first.frame, "focus");
  await shows(first, "Yesterday\nRain");
  await first.mine.ask(first.frame, "ping", {});
  assert.equal(mine.draft(), "Yesterday\nRain");
  assert.equal(mine.drafts.has.size, 1);
});

test("words written where the draft's reading fails do not come back once another page sent them", async (t) => {
  const mine = place();
  const tisty = outage(mine, refuses("failed"));
  const first = await diary(t, mine, { "drafts.get": tisty.reads });
  await first.text.fill("Rain");
  await first.mine.ask(first.frame, "ping", {});

  tisty.turns(false);
  const next = await again(first);
  await shows(next, "Rain");
  await next.send.click();
  await eventually(() => mine.drafts.has.size === 0, "nothing is left");
  tisty.turns(true);
  await first.mine.ask(first.frame, "ping", {});
  assert.equal(mine.drafts.has.size, 0);

  tisty.turns(false);
  await turn(first.frame, "focus");
  await shows(first, "");
  await first.mine.ask(first.frame, "ping", {});
  assert.equal(mine.drafts.has.size, 0);
});

test("what 0.1.x left for today is shown, and leaves the store only once Tisty holds it", async (t) => {
  const mine = place(undefined, { draft: { text: "Rain", note: false } });
  let isOut = true;
  const page = await diary(t, mine, {
    "drafts.hold": (asks: Parameters<typeof mine.answers["drafts.hold"]>[0]) =>
      isOut ? refuses("failed")() : mine.answers["drafts.hold"](asks),
  });
  await eventually(() => asked(page.mine, "drafts.hold").length > 0, "it is handed over");
  await page.mine.ask(page.frame, "ping", {});
  assert.equal(mine.has.has("draft"), true);
  assert.equal(mine.draft(), undefined);

  isOut = false;
  await turn(page.frame, "focus");
  await shows(page, "Rain");
  await eventually(() => mine.has.size === 0, "it is let go here");
  assert.equal(mine.draft(), "Rain");
});

test("what 0.1.x left never comes back once sent, though letting it go failed at first", async (t) => {
  const mine = place(undefined, { draft: { text: "Rain", note: false } });
  let isStuck = true;
  const first = await diary(t, mine, {
    "store.delete": (asks: { key: string }) =>
      isStuck ? refuses("failed")() : mine.answers["store.delete"](asks),
  });
  await shows(first, "Rain");
  assert.equal(mine.has.size, 1);

  isStuck = false;
  await turn(first.frame, "focus");
  await eventually(() => mine.has.size === 0, "it is let go here");
  await first.send.click();
  await eventually(() => mine.drafts.has.size === 0, "nothing is left");
  const next = await again(first);
  await first.mine.ask(next.frame, "ping", {});
  assert.equal(await next.text.inputValue(), "");
});

test("what 0.1.x left stays in the store when it may not be listed, and the draft is used as ever", async (t) => {
  const mine = place("Yesterday", { "draft-apart": { text: "Rain", note: false } });
  const { text, draft } = await diary(t, mine, { "store.list": refuses("denied") });
  await shows({ text }, "Yesterday");
  await text.fill("Yesterday and today");
  await eventually(() => draft() === "Yesterday and today", "the draft is kept");
  assert.equal(mine.has.has("draft-apart"), true);
});

test("what 0.1.x left is looked for again when it could not be listed", async (t) => {
  const mine = place("Yesterday", { "draft-apart": { text: "Rain", note: false } });
  let isOut = true;
  const page = await diary(t, mine, {
    "store.list": () => (isOut ? refuses("failed")() : mine.answers["store.list"]()),
  });
  await shows(page, "Yesterday");
  await page.mine.ask(page.frame, "ping", {});
  isOut = false;
  await turn(page.frame, "focus");
  await shows(page, "Yesterday\nRain");
  await eventually(() => mine.has.size === 0, "it is let go here");
  assert.equal(mine.draft(), "Yesterday\nRain");
});

test("what 0.1.x left that the draft already holds is not shown twice", async (t) => {
  const mine = place("Rain", { "draft-apart": { text: "Rain", note: false } });
  const { text } = await diary(t, mine);
  await eventually(() => mine.has.size === 0, "it is let go here");
  await shows({ text }, "Rain");
  assert.equal(mine.draft(), "Rain");
});

test("words typed behind a look that never answers are kept before the page goes", async (t) => {
  const mine = place();
  let isOut = false;
  const {
    frame,
    text,
    mine: tisty,
  } = await diary(t, mine, {
    "drafts.get": (asks: Parameters<typeof mine.answers["drafts.get"]>[0]) => (isOut ? new Promise(() => {}) : mine.answers["drafts.get"](asks)),
  });
  await tisty.ask(frame, "ping", {});
  isOut = true;
  await turn(frame, "focus");
  await text.fill("Rain");
  await turn(frame, "blur");
  await tisty.ask(frame, "ping", {});
  assert.equal(mine.draft(), "Rain");
});

test("with nothing left to keep, Tisty is answered without a reading", async (t) => {
  const { frame, text, draft, mine } = await diary(t);
  await text.fill("Rain");
  await eventually(() => draft() === "Rain", "the draft is kept");
  await mine.ask(frame, "ping", {});
  const read = asked(mine, "drafts.get").length;
  await mine.ask(frame, "ping", {});
  assert.equal(asked(mine, "drafts.get").length, read);
});

test("a page that cannot keep its draft still answers that it may go", async (t) => {
  const first = await diary(t, place(), { "drafts.hold": () => new Promise(() => {}) });
  await first.text.fill("Rain");
  assert.equal((await first.mine.ask(first.frame, "ping", {})).ok, true);
});

test("nothing is left once it is sent, nor once the box is emptied", async (t) => {
  const { text, send, frame, draft, has } = await diary(t);
  await text.fill("Rain");
  await eventually(() => draft() === "Rain", "the draft is kept");
  await send.click();
  await frame.locator("textarea:placeholder-shown").waitFor();
  await eventually(() => has.size === 0, "the draft is gone");

  await text.fill("Not that");
  await eventually(() => draft() === "Not that", "the draft is kept");
  await text.fill("");
  await eventually(() => has.size === 0, "the draft is gone");
});

test("nothing is left of an entry on its way when the page goes before the answer", async (t) => {
  const { mine, text, send, draft, has } = await diary(t, place(), {
    "docs.addEntry": () => new Promise(() => {}),
  });
  await text.fill("Rain");
  await eventually(() => draft() === "Rain", "the draft is kept");
  await send.click();
  await eventually(() => has.size === 0, "the draft is gone");
  assert.equal(asked(mine, "docs.addEntry").length, 1);
});

test("what is typed while an entry goes is the draft, without the entry", async (t) => {
  const { promise, resolve } = Promise.withResolvers<ReturnType<typeof written>>();
  const { text, send, draft } = await diary(t, place(), { "docs.addEntry": () => promise });
  await text.fill("Rain");
  await send.click();
  await text.pressSequentially(" and sun");
  await eventually(() => draft() === "and sun", "only what was typed since is kept");
  resolve(written());
  await shows({ text }, "and sun");
  assert.equal(draft(), "and sun");
});

test("an entry that is refused is still the draft", async (t) => {
  const first = await diary(t, place(), { "docs.addEntry": refuses("failed") });
  await first.text.fill("Rain");
  await first.send.click();
  await first.trouble.filter({ hasText: words.lost }).waitFor();
  await eventually(() => first.draft() === "Rain", "the draft is kept");
  await shows(await again(first), "Rain");
});

test("a second page of the diary goes on from the draft of the first, and hears that it was sent", async (t) => {
  const first = await diary(t);
  const second = await again(first);
  await first.text.fill("Rain");
  await turn(first.frame, "blur");
  await eventually(() => first.draft() === "Rain", "the draft is kept");

  await turn(second.frame, "focus");
  await shows(second, "Rain");
  await second.text.fill("Rain and sun");
  await turn(second.frame, "blur");
  await eventually(() => first.draft() === "Rain and sun", "the draft is kept");
  await turn(first.frame, "focus");
  await shows(first, "Rain and sun");

  await second.send.click();
  await eventually(() => first.has.size === 0, "the draft is gone");
  await turn(first.frame, "focus");
  await shows(first, "");
});

const KEPT = {
  "after a pause": async () => {},
  "as the person goes elsewhere": ({ frame }) => turn(frame, "blur"),
  "as Tisty asks whether the page is there": ({ frame, mine }) => mine.ask(frame, "ping", {}),
} satisfies Record<
  string,
  (page: Pick<Awaited<ReturnType<typeof diary>>, "frame" | "mine">) => unknown
>;
for (const [how, keeps] of Object.entries(KEPT)) {
  test(`two pages written at once lose nothing, kept ${how}`, async (t) => {
    const mine = place();
    const first = await diary(t, mine);
    const second = await again(first);
    await second.text.focus();
    // It answers once it has read, when there is nothing to find yet.
    await first.mine.ask(second.frame, "ping", {});
    await first.text.fill("Rain");
    await eventually(() => first.draft() === "Rain", "the draft is kept");
    // Not with fill, which brings the focus again.
    await second.frame.page().keyboard.insertText("Sun");
    await keeps({ frame: second.frame, mine: first.mine });
    await eventually(() => mine.drafts.words().join() === "Rain,Sun", "both are kept");
    await turn(second.frame, "focus");
    await shows(second, "Rain\nSun");
    await eventually(() => first.draft() === "Rain\nSun", "they are one");
  });
}

test("a page sending its entry leaves the words another page kept", async (t) => {
  const mine = place("Rain");
  const page = await diary(t, mine);
  await shows(page, "Rain");
  const [had] = mine.drafts.answers["drafts.get"]({}).items;
  assert.ok(had);
  mine.hold("Rain\nSun", { draft: had.draft, print: had.print });
  // Without the click of a pointer, which brings the focus and has the page read first.
  await page.send.evaluate((button: HTMLButtonElement) => button.click());
  await shows(page, "Rain\nSun");
  const [sent] = asked(page.mine, "docs.addEntry");
  assert.equal((sent?.args as { text?: string } | null)?.text, "Rain");
  assert.equal(mine.draft(), "Rain\nSun");
});

test("a note made of the draft leaves the words another page put in it", async (t) => {
  const mine = place("Rain");
  const page = await diary(t, mine);
  await shows(page, "Rain");
  // The focus has the page read again: here before the other page writes, so the press reads nothing.
  const reads = looks(page.mine);
  await page.text.focus();
  await eventually(() => looks(page.mine) > reads, "it is read again");
  const [had] = mine.drafts.answers["drafts.get"]({}).items;
  assert.ok(had);
  mine.hold("Rain\nSun", { draft: had.draft, print: had.print });
  await page.stick.evaluate((button: HTMLElement) => button.click());
  await eventually(() => mine.drafts.words().includes("Rain"), "the note is held");
  await page.mine.ask(page.frame, "ping", {});
  assert.deepEqual(mine.drafts.words(), ["Rain", "Rain\nSun"]);
});

test("what comes back with another page's words as an entry goes is not let go with it", async (t) => {
  const mine = place("Rain");
  const held = Promise.withResolvers<void>();
  const entry = Promise.withResolvers<ReturnType<typeof written>>();
  let isAsked = false;
  const page = await diary(t, mine, {
    "docs.addEntry": () => entry.promise,
    "drafts.hold": async (asks: Parameters<(typeof mine.answers)["drafts.hold"]>[0]) => {
      isAsked = true;
      await held.promise;
      return mine.answers["drafts.hold"](asks);
    },
  });
  await shows(page, "Rain");
  await page.text.fill("Rain and");
  const [had] = mine.drafts.answers["drafts.get"]({}).items;
  assert.ok(had);
  mine.hold("Rain\nSun", { draft: had.draft, print: had.print });
  await turn(page.frame, "blur");
  await eventually(() => isAsked, "it is on its way to be held");
  await page.send.evaluate((button: HTMLButtonElement) => button.click());
  held.resolve();
  await eventually(() => asked(page.mine, "drafts.hold").length > 0, "it is held as it goes");
  entry.resolve(written());
  await eventually(async () => (await page.text.inputValue()).includes("Sun"), "it is shown");
  assert.match(mine.draft() ?? "", /Sun/);
});

test("a note turned into words and back leaves one draft, not two", async (t) => {
  const mine = place();
  const { text, stick } = await diary(t, mine);
  const held = () => [...mine.drafts.has.values()].map(({ text, to }) => [text, to.note === true]);
  const holds = (note: boolean) => () => JSON.stringify(held()) === JSON.stringify([["Bread", note]]);
  await stick.click();
  await text.fill("Bread");
  await eventually(holds(true), "the note is kept");
  await stick.click();
  await eventually(holds(false), "the words take its place");
  await stick.click();
  await eventually(holds(true), "the note takes theirs");
});

test("closing never writes on the diary what is not sent", async (t) => {
  const kept = month({ "2026-01-01": [said.words("Sun")] });
  const has = new Map<string, unknown>([["draft", { text: "Old", note: false }]]);
  const { mine, frame, text, stick, days, box } = await sheet(t, {
    answers: {
      ...kept.answers,
      "store.list": () => ({ items: [...has.keys()], next: null }),
      "store.get": ({ key }) => ({ value: has.get(key) ?? null }),
      "store.delete": ({ key }) => ({ deleted: has.delete(key) }),
    },
  });
  await shows({ text }, "Old");
  await text.fill("Rain");
  await stick.click();
  await days.nth(0).locator(".words").click();
  await box.fill("Snow");
  await mine.ask(frame, "ping", {});
  const holds = asked(mine, "drafts.hold").map(({ args }) => args as { whenClosed?: string });
  assert.ok(holds.length >= 3);
  assert.deepEqual(holds.filter(({ whenClosed }) => whenClosed !== "keep"), []);
  for (const method of ["docs.addEntry", "docs.updateEntry", "drafts.save"] as const)
    assert.equal(asked(mine, method).length, 0, method);
});

test("a page that read once still keeps its words when it can read no more", async (t) => {
  const mine = place();
  let refusing = false;
  const { frame, text, trouble, draft } = await diary(t, mine, {
    "drafts.get": (asks: Parameters<typeof mine.answers["drafts.get"]>[0]) =>
      refusing ? refuses("failed")() : mine.answers["drafts.get"](asks),
  });
  await text.fill("Rain");
  await eventually(() => draft() === "Rain", "the draft is kept");
  refusing = true;
  await text.fill("Rain and sun");
  await turn(frame, "blur");
  await eventually(() => draft() === "Rain and sun", "it is kept");
  await trouble.waitFor({ state: "hidden" });
});

for (const [why, told] of [
  ["too-big", words.draftReasons["too-big"]],
  ["full", words.draftReasons.full],
  ["busy", words.draftLost],
  ["failed", words.draftLost],
] as const) {
  test(`a draft refused as ${why} is said, and its words stay on the screen`, async (t) => {
    const mine = place();
    let refusing = true;
    const { text, trouble } = await diary(t, mine, {
      "drafts.hold": (asks: Parameters<typeof mine.answers["drafts.hold"]>[0]) =>
        refusing ? refuses(why)() : mine.answers["drafts.hold"](asks),
    });
    await text.fill("Rain");
    await trouble.filter({ hasText: told }).waitFor();
    assert.equal(await text.inputValue(), "Rain");

    refusing = false;
    await text.fill("Sun");
    await trouble.waitFor({ state: "hidden" });
  });
}

test("without the place of its own, what is written is held all the same, and the store is asked for nothing", async (t) => {
  const mine = place();
  const how = { without: ["store.own"], answers: mine.answers };
  const first = await sheet(t, how);
  await first.text.fill("Rain");
  await first.mine.ask(first.frame, "ping", {});
  assert.equal(mine.draft(), "Rain");
  assert.equal(await first.trouble.isHidden(), true);

  const next = await sheet(t, how);
  await shows(next, "Rain");
  await next.send.click();
  await eventually(() => mine.drafts.has.size === 0, "the draft is gone");
  assert.equal(asked(next.mine, "docs.addEntry").length, 1);
  for (const { mine: tisty } of [first, next])
    for (const method of ["store.list", "store.get", "store.set", "store.delete"] as const)
      assert.equal(asked(tisty, method).length, 0, method);
});

test("when drafts are denied, whoever writes is told to send it before leaving", async (t) => {
  const no = refuses("denied");
  const { mine, frame, text, send, trouble } = await sheet(t, {
    answers: { "drafts.hold": no, "drafts.get": no, "drafts.drop": no },
  });
  await text.fill("Rain");
  await trouble.waitFor();
  assert.equal(await trouble.textContent(), words.draftLost);
  await send.click();
  await frame.locator("textarea:placeholder-shown").waitFor();
  assert.equal(asked(mine, "docs.addEntry").length, 1);
});

test("what was kept and is no draft leaves the box empty", async (t) => {
  const { mine, text } = await diary(t, place(undefined, { draft: ["what is this"] }));
  await eventually(() => asked(mine, "drafts.get").length > 0, "it is read");
  assert.equal(await text.inputValue(), "");
  assert.equal(asked(mine, "drafts.hold").length, 0);
});

test("a draft that could not be forgotten is not said to be lost, since the box is empty", async (t) => {
  const { mine, frame, text, trouble } = await diary(t, place("Rain"), {
    "drafts.drop": refuses("denied"),
  });
  await shows({ text }, "Rain");
  await text.fill("");
  await eventually(() => asked(mine, "drafts.drop").length > 0, "it is tried");
  await frame.waitForTimeout(100);
  assert.equal(await trouble.isHidden(), true);
});

test("a draft that may not be kept is said to be lost until it is sent", async (t) => {
  const { text, trouble } = await diary(t, place(), { "drafts.hold": refuses("denied") });
  await text.fill("Rain");
  await trouble.filter({ hasText: words.draftLost }).waitFor();
  await text.fill("");
  await trouble.waitFor({ state: "hidden" });
});

test("a draft that could not be read is never written over, and comes back once it can", async (t) => {
  const mine = place("Yesterday");
  let refusing = true;
  const { frame, text, trouble } = await diary(t, mine, {
    "drafts.get": (asks: Parameters<typeof mine.answers["drafts.get"]>[0]) => (refusing ? refuses("failed")() : mine.answers["drafts.get"](asks)),
  });
  await text.fill("Rain");
  await turn(frame, "blur");
  await eventually(() => mine.drafts.words().join() === "Rain,Yesterday", "both are held");

  refusing = false;
  await turn(frame, "focus");
  await shows({ text }, "Yesterday\nRain");
  await eventually(() => mine.draft() === "Yesterday\nRain", "they are one");
  await trouble.waitFor({ state: "hidden" });
});

test("a draft found while an entry goes never takes the place of the entry", async (t) => {
  const mine = place();
  const read = Promise.withResolvers<void>();
  const entry = Promise.withResolvers<void>();
  let late = false;
  const page = await diary(t, mine, {
    "drafts.get": async (asks: Parameters<typeof mine.answers["drafts.get"]>[0]) => {
      if (late) await read.promise;
      return mine.answers["drafts.get"](asks);
    },
    "docs.addEntry": () => entry.promise.then(refuses("failed")),
  });
  await eventually(() => asked(page.mine, "drafts.get").length > 0, "it is read");
  late = true;
  mine.hold("Old");
  await turn(page.frame, "focus");
  await page.text.fill("Rain");
  await page.send.click();
  read.resolve();
  await page.frame.waitForTimeout(200);
  assert.equal(await page.text.inputValue(), "Rain");

  entry.resolve();
  await page.trouble.filter({ hasText: words.lost }).waitFor();
  await eventually(() => mine.drafts.words().join() === "Old,Rain", "both are held");
  await turn(page.frame, "focus");
  await shows(page, "Old\nRain");
  await eventually(() => page.draft() === "Old\nRain", "they are one");
});

async function stopped(frame: Frame) {
  const { clock } = frame.page();
  await clock.install();
  await clock.pauseAt(Date.now() + 1_000);
  return clock;
}

test("typing with no pause is kept within two seconds, and the cursor stays where it was", async (t) => {
  const { mine, frame, text, draft } = await diary(t);
  await text.fill("Rain all day");
  await text.press("Home");
  for (let one = 0; one < 4; one += 1) await text.press("ArrowRight");
  await eventually(() => draft() === "Rain all day", "the first words are kept");
  const clock = await stopped(frame);
  const before = asked(mine, "drafts.hold").length;

  for (const letter of "ycol") {
    await text.press(letter);
    await clock.runFor(500);
  }
  await eventually(() => draft() === "Rainycol all day", "it is kept without a pause");
  assert.equal(asked(mine, "drafts.hold").length, before + 1);
  assert.equal(await text.inputValue(), "Rainycol all day");
  assert.equal(await text.evaluate((box: HTMLTextAreaElement) => box.selectionStart), 8);
});

test("a letter still being composed is not cut by the keeping", async (t) => {
  const { frame, text, draft } = await diary(t);
  await text.focus();
  const clock = await stopped(frame);
  const page = frame.page();
  const input = await page.context().newCDPSession(page);

  await text.press("a");
  await input.send("Input.imeSetComposition", { text: "´", selectionStart: 1, selectionEnd: 1 });
  await clock.runFor(2_000);
  await eventually(() => draft() === "a´", "it is kept while composing");
  await input.send("Input.insertText", { text: "é" });
  assert.equal(await text.inputValue(), "aé");
});

test("what is typed while a draft is on its way waits its turn", async (t) => {
  const mine = place();
  const waiting: (() => void)[] = [];
  const first = await diary(t, mine, {
    "drafts.hold": (asks: Parameters<typeof mine.answers["drafts.hold"]>[0]) =>
      new Promise((done) => waiting.push(() => done(mine.answers["drafts.hold"](asks)))),
  });
  await first.text.focus();
  const clock = await stopped(first.frame);

  await first.text.press("a");
  await clock.runFor(2_000);
  await eventually(() => waiting.length === 1, "the first is on its way");
  await first.text.press("b");
  await clock.runFor(2_000);
  await nap(200);
  assert.equal(waiting.length, 1);
  waiting.shift()?.();
  await eventually(() => waiting.length === 1, "the second goes after it");
  waiting.shift()?.();
  await eventually(() => mine.draft() === "ab", "both are kept");
});
