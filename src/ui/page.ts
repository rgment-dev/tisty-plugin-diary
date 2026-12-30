import type { DocCard } from "tisty-api";
import { each, made, place, say } from "../../sdk/draw.ts";
import type { Day } from "../core/month.ts";
import { type Around, type DayActions, dayRow } from "./day.ts";
import { photosAhead } from "./photos.ts";

export interface Shown extends Around {
  /** Whether today may be written on. */
  readonly mayWrite: boolean;
  readonly over: string;
  readonly big: string;
  /** The days of the page, or null while they are read. */
  readonly days: readonly Day[] | null;
  /** The months of a year, when the page is one. */
  readonly months: readonly DocCard[] | null;
  readonly why: string;
}

export interface PageActions extends DayActions {
  openMonth(id: string): void;
}

const monthRow = (open: (id: string) => void) => (first: DocCard) => {
  const one = made("button", { type: "button", className: "month" });
  one.addEventListener("click", () => open(first.id));
  return (now: DocCard, opens: boolean) => {
    one.disabled = !opens;
    say(one, now.title ?? "");
    return one;
  };
};

/** The page: its title, the place to write today and the line of days under it. */
export function openPage(into: HTMLElement, writing: HTMLElement, actions: PageActions) {
  const over = made("p", { className: "over" });
  const big = made("h1");
  const head = made("header", {}, over, big);
  const trouble = made("p", { role: "alert", className: "trouble" });
  const empty = made("p", { className: "empty" });
  const line = made("main");
  const rows = each<Day, HTMLElement, [Around]>(({ key }) => key, dayRow(actions));
  const months = each<DocCard, HTMLElement, [boolean]>(({ id }) => id, monthRow(actions.openMonth));
  const bringPhotos = photosAhead(line);
  into.append(head, writing, trouble, line);

  return (now: Shown) => {
    say(over, now.over);
    over.hidden = !now.over;
    say(big, now.big);
    say(trouble, now.why);
    trouble.hidden = !now.why;
    say(empty, now.mayWrite ? now.words.empty : now.words.emptyToRead);
    const all = now.months ? months(now.months, now.opens) : now.days && rows(now.days, now);
    place(line, all?.length === 0 ? [empty] : (all ?? []));
    bringPhotos();
  };
}
