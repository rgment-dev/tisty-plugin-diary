import assert from "node:assert/strict";
import { test } from "node:test";
import { eventually, said } from "../diary.ts";
import { diaryInTisty } from "../diary-in-tisty.ts";

const CODE = "```md\n## Day 3\n> [!IDEA] not one\n\n  two  spaces\n```";
const POEM = "<pre>\none\n\n\n  two\n\n</pre>";
const DAYS = [
  ["2026-01-06", [said.words("Rain,   ñandú y 🚀")]],
  ["2026-01-05", [said.words("One   \n\n\n\ttwo\n\n- [ ] three"), said.note("Milk")]],
  ["2026-01-04", [said.words(CODE)]],
  ["2026-01-03", [said.words("Mine"), said.signed("**2026-01-03 10:00** · Helper\nTheirs")]],
  ["2026-01-02", [said.words("Same")]],
  ["2026-01-02", [said.words("Same")]],
  ["2026-01-01", [said.words(POEM)]],
] as const;

test("the days as they are on the page", async (t) => {
  const page = await diaryInTisty(t, DAYS);
  const { text, days, box, keep, says, writes, goes, held, anotherWindow } = page;
  await days.nth(DAYS.length - 1).waitFor();

  await t.test("each day comes back to the box as it was written, and one left as it was is not written", async () => {
    const before = says();
    for (const [nth, words] of before.entries()) {
      await days.nth(nth).locator(".words, pre, p").first().click();
      await box.waitFor();
      assert.equal(await box.inputValue(), words);
      await box.press("Escape");
      await box.waitFor({ state: "detached" });
    }
    assert.deepEqual(says(), before);
    assert.equal(writes(), 0);
    assert.deepEqual(held(), []);
  });

  await t.test("closing with words not sent writes nothing on the diary, and they are there when it opens", async () => {
    const before = says();
    await text.fill("Half a\n\n  line");
    await days.nth(0).locator("p").first().click();
    await box.fill("Half a day");
    await goes();
    assert.deepEqual(held(), ["Half a\n\n  line", "Half a day"]);
    const next = await anotherWindow();
    await next.box.waitFor();
    await eventually(async () => (await next.text.inputValue()) === "Half a\n\n  line", "it is there");
    assert.equal(await next.box.inputValue(), "Half a day");
    assert.deepEqual(says(), before);
    assert.equal(writes(), 0);
    await next.frame.page().close();
    await box.press("Escape");
    await box.waitFor({ state: "detached" });
  });

  await t.test("a day that changes says what was typed to the letter, and no other day does", async () => {
    const wanted = says();
    for (const [nth, words] of says().entries()) {
      await days.nth(nth).locator(".words, pre, p").first().click();
      await box.waitFor();
      await box.press("ControlOrMeta+End");
      await box.pressSequentially("  \n\tmore!");
      await keep.click();
      await box.waitFor({ state: "detached" });
      wanted[nth] = `${words}  \n\tmore!`;
      assert.deepEqual(says(), wanted);
    }
  });
});
