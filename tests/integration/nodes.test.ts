import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { asked, eventually, month, SHOWN, said, sheet } from "../diary.ts";

const DOT =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const DAY = { "2026-01-01": [said.words("Sun")] };

/** The words of a day that Tisty would have drawn with this HTML. */
async function drawnWith(t: TestContext, html: () => string) {
  const kept = month(DAY);
  const { mine, frame, days } = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.draw": (args) => ({
        items: kept.answers["docs.draw"](args).items.map(({ entry }) => ({
          entry,
          html: `<section data-entry="${entry}.0">${html()}</section>`,
        })),
        next: null,
      }),
    },
  });
  await eventually(async () => (await days.count()) === 1, "the day is shown");
  return { kept, mine, frame, words: days.locator(".words") };
}

const HARMFUL: readonly (readonly [what: string, html: string, left: string])[] = [
  ["a script", "a<script>parent.x = 1</script>b", "ab"],
  ["a script in a picture", "<svg><script>parent.x = 1</script><g></g></svg>", "<svg><g></g></svg>"],
  ["an iframe", 'a<iframe src="https://a.org"></iframe>b', "ab"],
  ["an object", 'a<object data="https://a.org/a.swf"></object>b', "ab"],
  ["an embed", 'a<embed src="https://a.org/a.swf">b', "ab"],
  ["a template", "a<template><script>parent.x = 1</script></template>b", "ab"],
  ["what runs on an event", '<img alt="x" src="" onerror="parent.x = 1">', '<img alt="x" src="">'],
  ["an event in capitals", '<b OnClick="parent.x = 1">b</b>', "<b>b</b>"],
  ["an event of a picture", '<svg onload="parent.x = 1"></svg>', "<svg></svg>"],
  ["a link that is code", '<a href="javascript:parent.x = 1">a</a>', "<a>a</a>"],
  ["one with blanks and capitals", '<a href=" &#1;Java&#10;Scr&#9;ipt:parent.x = 1">a</a>', "<a>a</a>"],
  ["a link of a picture", '<svg><a xlink:href="javascript:parent.x = 1"></a></svg>', "<svg><a></a></svg>"],
  [
    "a link that turns into code",
    '<svg><a><animate attributeName="href" values="#a; javascript:parent.x = 1"></animate></a></svg>',
    '<svg><a><animate attributeName="href"></animate></a></svg>',
  ],
  ["a button that is code", '<button formaction="javascript:parent.x = 1">a</button>', "<button>a</button>"],
];

test("nothing that could run reaches the page, and what is around it stays", async (t) => {
  const html = HARMFUL.map(([, one]) => `<div class="case">${one}</div>`).join("");
  const { words } = await drawnWith(t, () => html);
  const left = await words.locator(".case").evaluateAll((all) => all.map((one) => one.innerHTML));
  assert.equal(left.length, HARMFUL.length);
  for (const [nth, [what, , expected]] of HARMFUL.entries()) assert.equal(left[nth], expected, what);
});

test("what comes first in a day is shown, though it could go before the body of a page", async (t) => {
  const kept = month(DAY);
  const html = "<frameset><frame></frameset> <style>.a { color: red }</style><p>Sun</p>";
  const { days } = await sheet(t, {
    answers: { ...kept.answers, "docs.draw": () => ({ items: [{ entry: "0", html }], next: null }) },
  });
  await eventually(async () => (await days.count()) === 1, "the day is shown");
  const shown = await days.locator(".words").evaluate((one) => [...one.children].map(({ tagName }) => tagName));
  assert.deepEqual(shown, ["STYLE", "P"]);
});

const WHOLE = [
  "<p>One<table><tbody><tr><td>1</td></tr></tbody></table>",
  '<div class="table"><table><thead><tr><th style="text-align: right">A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table></div>',
  '<ul><li class="task"><span class="check" data-done="true"></span> Bread</li></ul>',
  '<blockquote class="callout" data-callout="idea" data-hue="pink" data-side="right"><p>Note</p></blockquote>',
  '<figure class="code"><pre><code class="language-js"><span class="hljs-keyword">const</span> a = "javascript:";\n</code></pre></figure>',
  '<div class="math"><math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><msup><mi>x</mi><mn>2</mn></msup></math></div>',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><defs><path id="p" d="M0 0h9"></path></defs><use href="#p"></use></svg>',
  '<p>See <a data-link="4" data-glance="t" role="link" tabindex="0">There</a>, <b>x</b> &amp; &lt;y&gt;</p>',
  `<p><img src="${DOT}" alt="javascript: a book" loading="lazy" decoding="async" width="30" height="40"></p>`,
  '<span class="media is-audio"><span class="media-name">Bark</span><audio class="media-player" controls="" preload="none" aria-label="javascript:" src="/diary/@media/a1"></audio></span>',
  '<span class="media is-video"><video class="media-player" controls="" preload="metadata" src="/diary/@media/v1"></video></span>',
].join("");

test("what Tisty draws reaches the page as the browser would read it there", async (t) => {
  const { words } = await drawnWith(t, () => WHOLE);
  const { shown, read } = await words.locator("section").evaluate((one, html) => {
    const there = document.createElement("section");
    there.innerHTML = html;
    // The page asks for a photo before it is seen, which is not what is looked at here.
    for (const photo of one.querySelectorAll("img")) photo.loading = "lazy";
    return { shown: one.innerHTML, read: there.innerHTML };
  }, WHOLE);
  assert.equal(shown, read);
  const lives = () =>
    words.evaluate((one) => ({
      picture: one.querySelector("img")?.naturalWidth,
      drawing: one.querySelector("path") instanceof SVGPathElement,
      formula: one.querySelector("msup") instanceof MathMLElement,
      media: [...one.querySelectorAll<HTMLMediaElement>("audio, video")].map(({ currentSrc }) =>
        currentSrc.replace(/^.*(?=\/diary\/)/, ""),
      ),
    }));
  const media = ["/diary/@media/a1", "/diary/@media/v1"];
  await eventually(
    async () => isDeepStrictEqual(await lives(), { picture: 1, drawing: true, formula: true, media }),
    "the photo, the drawing, the formula, the sound and the film are there",
  );
});

/** Twenty seconds of silence, as a file of sound. */
const SILENCE = (() => {
  const [rate, head] = [8_000, 44];
  const file = Buffer.alloc(head + rate * 20, 128);
  file.write("RIFF", 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate, 28);
  file.writeUInt16LE(1, 32);
  file.writeUInt16LE(8, 34);
  file.write("data", 36);
  file.writeUInt32LE(file.length - head, 40);
  return file;
})();

test("a sound goes on while its day is drawn again, and the link beside it takes its new number", async (t) => {
  let link = 4;
  const { kept, mine, frame, words } = await drawnWith(
    t,
    () =>
      `<p><audio controls preload="none" src="/diary/@media/a1"></audio><a data-link="${link}">There</a></p>`,
  );
  await frame.page().route("**/@media/*", (route) => route.fulfill({ body: SILENCE, contentType: "audio/wav" }));
  const audio = words.locator("audio");
  await audio.evaluate((one: HTMLAudioElement) => {
    one.muted = true;
    return one.play();
  });
  link = 9;
  kept.change(DAY);
  await mine.ask(frame, "sheet.changed", {
    doc: SHOWN,
    title: "January",
    pageOfTitle: "Diary 2026",
    today: "2026-01-02",
    writable: true,
  });
  await eventually(
    async () => (await words.locator("[data-link]").getAttribute("data-link")) === "9",
    "the link has its new number",
  );
  assert.equal(asked(mine, "docs.draw").length, 2);
  const at = await audio.evaluate((one: HTMLAudioElement) => (one.paused ? -1 : one.currentTime));
  assert.ok(at >= 0, "it is still playing");
  await eventually(
    () => audio.evaluate((one: HTMLAudioElement, was) => one.currentTime > was, at),
    "it goes on from where it was",
  );
});
