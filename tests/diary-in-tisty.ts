import type { TestContext } from "node:test";
import { refuses } from "../sdk/simulated.mjs";
import { asked, month, pageOf, type Said, SHOWN, said, sheet, written } from "./diary.ts";

type Days = readonly (readonly [day: string, pieces: readonly Said[]])[];

/**
 * A page of the diary over a month Tisty keeps. This is the only file that knows with which calls a day is
 * written and what is not sent is held: whoever tests what a person sees or loses asks here.
 */
export async function diaryInTisty(t: TestContext, first: Days) {
  let days = [...first];
  const kept = month(days);
  const store = new Map<string, unknown>();
  let added = 0;
  const page = await sheet(t, {
    answers: {
      ...kept.answers,
      "docs.addEntry": () => {
        added += 1;
        return written(SHOWN);
      },
      "docs.updateEntry": ({ entry, print, text }) => {
        const at = kept.entries().findIndex((one) => one.entry === entry);
        if (at < 0) return refuses("missing")();
        if (print !== kept.printOf(entry)) return refuses("changed")();
        days = days.map(([day, pieces], nth) => {
          if (nth !== at) return [day, pieces] as const;
          return [day, [said.words(text ?? ""), ...pieces.filter(({ kind }) => kind === "note")]] as const;
        });
        kept.change(days);
        return written(SHOWN, kept.print());
      },
      "store.set": ({ key, value }) => {
        store.set(key, value);
        return null;
      },
      "store.get": ({ key }) => ({ value: store.get(key) ?? null }),
      "store.list": () => ({ items: [...store.keys()], next: null }),
      "store.delete": ({ key }) => ({ deleted: store.delete(key) }),
    },
  });
  const { mine } = page;
  return {
    ...page,
    /** What each day says by now, without its notes. */
    says: () =>
      days.map(([, pieces]) =>
        pieces
          .filter(({ kind }) => kind !== "note")
          .map(({ text }) => text.text)
          .join("\n\n"),
      ),
    /** How many times something was written on the diary. */
    writes: () => added + asked(mine, "docs.updateEntry").length + asked(mine, "docs.deleteEntry").length,
    /** All that is typed and not sent, as Tisty has it if this page goes. */
    held: () =>
      [...kept.drafts.texts(), ...[...store.values()].flatMap((one) => (one as { text?: string }).text ?? [])].sort(),
    /** Tisty lets the page go once it answers. */
    goes: () => mine.ask(page.frame, "ping", {}),
    anotherWindow: async () => pageOf(await mine.open("sheet.html")),
  };
}
