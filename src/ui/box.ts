import { made, name, say } from "../../sdk/draw.ts";
import { isComposed, modKey } from "../../sdk/keys.ts";
import type { Words } from "../words/index.ts";

/** Where the words of a day are corrected, in the place they have in the line of days. */
export interface Box {
  readonly place: HTMLElement;
  show(text: string): void;
  focus(): void;
  draw(words: Words, now: Now): void;
}

interface Now {
  readonly isBusy: boolean;
  /** Whether the day says something else by now, and it is shown under the box. */
  readonly isChanged: boolean;
  readonly why: string;
}

interface Actions {
  typed(text: string): void;
  keep(): void;
  keepMine(): void;
  cancel(): void;
}

export function box({ typed, keep, keepMine, cancel }: Actions): Box {
  const text = made("textarea", { rows: 2 });
  const leave = made("button", { type: "button", className: "plain" });
  const save = made("button", { type: "button", className: "keep" });
  const mine = made("button", { type: "button", className: "mine" });
  const trouble = made("p", { role: "alert", className: "trouble" });
  const bar = made("div", { className: "bar" }, leave, mine, save);
  const place = made("div", { className: "box" }, text, trouble, bar);

  text.addEventListener("input", () => typed(text.value));
  leave.addEventListener("click", cancel);
  save.addEventListener("click", keep);
  mine.addEventListener("click", keepMine);
  text.addEventListener("keydown", (event) => {
    if (isComposed(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    } else if (event.key === "Enter" && modKey(event)) {
      event.preventDefault();
      if (!save.disabled) keep();
    }
  });

  return {
    place,
    show(said) {
      text.value = said;
    },
    focus() {
      text.focus();
      text.setSelectionRange(text.value.length, text.value.length);
    },
    draw(words, { isBusy, isChanged, why }) {
      text.ariaLabel = words.dayWords;
      text.readOnly = isBusy;
      say(leave, isChanged ? words.leaveDay : words.cancel);
      say(mine, words.putMine);
      mine.hidden = !isChanged;
      mine.disabled = isBusy;
      say(save, words.keep);
      name(save, words.keep);
      save.hidden = isChanged;
      save.disabled = isBusy || isChanged;
      say(trouble, why);
      trouble.hidden = !why;
    },
  };
}
