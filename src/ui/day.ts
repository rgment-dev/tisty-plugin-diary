import type { TaskCard } from "tisty-api";
import { made, name, place, say } from "../../sdk/draw.ts";
import { type Day, type Drawing, isWhole, saysOf, stuckAt, weekdayOf } from "../core/month.ts";
import type { Words } from "../words/index.ts";

export interface DayActions {
  edit(day: Day): void;
  /** Asks to take out one piece of the day: a note, or an entry someone signed. */
  remove(key: string, nth: number): void;
  openLink(link: number, print: string): void;
  openTask(id: string): void;
}

export interface Around {
  readonly words: Words;
  readonly language: string;
  readonly today: string;
  readonly writable: boolean;
  /** Whether a press may take the person to a task, a page or a link. */
  readonly opens: boolean;
  readonly closed: ReadonlyMap<string, readonly TaskCard[]>;
  readonly drawings: ReadonlyMap<string, Drawing>;
  /** The day being corrected, with the box to do it in. */
  readonly editing: {
    readonly key: string;
    readonly box: HTMLElement;
    readonly isChanged: boolean;
  } | null;
}

// Where the day and its links are in the page, which moves when another day comes over it.
const PLACES = / data-(?:entry|link)="[^"]*"/g;
const looksAlike = (was: Drawing | undefined, now: Drawing | undefined): boolean =>
  was === now || was?.html.replace(PLACES, "") === now?.html.replace(PLACES, "");

/** Gives the links on the screen the numbers they have now, and leaves all else as it is. */
function renumber(shown: HTMLElement, html: string) {
  const now = made("template");
  now.innerHTML = html;
  const next = now.content.querySelectorAll<HTMLElement>("[data-link]");
  for (const [nth, link] of shown.querySelectorAll<HTMLElement>("[data-link]").entries())
    link.dataset.link = next[nth]?.dataset.link;
}

const KEEPS_ITS_PRESS = "[data-link], .media, summary, button, input, [data-kind='note']";

function closedList(openTask: (id: string) => void) {
  const count = made("summary");
  const list = made("ul");
  const all = made("details", { className: "closed" }, count, list);
  let shown = "";
  return (tasks: readonly TaskCard[], words: Words, opens: boolean) => {
    if (tasks.length === 0) return null;
    say(count, words.closed(tasks.length));
    const now = JSON.stringify(tasks.map(({ id, title }) => [id, title]));
    if (now !== shown) {
      shown = now;
      list.replaceChildren(
        ...tasks.map(({ id, title }) =>
          made(
            "li",
            {},
            opens
              ? made("button", { type: "button", onclick: () => openTask(id) }, title)
              : made("span", {}, title ?? ""),
          ),
        ),
      );
    }
    return all;
  };
}

/** A day in the line of days. */
export const dayRow =
  ({ edit, remove, openLink, openTask }: DayActions) =>
  (first: Day) => {
    const number = made("span", { className: "number" });
    const weekday = made("span", { className: "weekday" });
    const said = made("div", { className: "words tisty-words" });
    const right = made("div", { className: "right" });
    const row = made(
      "section",
      { className: "day" },
      made("div", { className: "date" }, number, weekday),
      right,
    );
    const closed = closedList(openTask);
    let day = first;
    let drawing: Drawing | undefined;
    let written: string | undefined;
    let spoken = "";
    let mayEdit = false;

    let opens = false;

    const dress = (words: Words, language: string) => {
      for (const [nth, part] of [...said.children].entries()) {
        const piece = day.entry.pieces[nth];
        if (!piece || !(part instanceof HTMLElement)) continue;
        part.dataset.kind = piece.kind;
        if (piece.kind === "words") continue;
        const off = made("button", { type: "button", className: "off" }, "×");
        name(off, piece.kind === "note" ? words.unstick : words.strike);
        off.addEventListener("click", () => remove(day.key, nth));
        if (piece.kind === "signed") {
          // Beside the signature, since a note may float over the end of the line.
          const signature = part.querySelector("p") ?? part;
          signature.insertBefore(off, signature.querySelector(":scope > br"));
          continue;
        }
        const paper = part.querySelector<HTMLElement>("blockquote");
        if (paper && piece.at) paper.dataset.said = stuckAt(piece.at, language);
        (paper ?? part).append(off);
      }
      if (!opens) return;
      for (const link of said.querySelectorAll<HTMLElement>("[data-link]")) {
        link.tabIndex = 0;
        link.role = "link";
      }
    };
    const follow = (target: Element): boolean => {
      const link = target.closest<HTMLElement>("[data-link]");
      if (!link || !drawing || !opens) return false;
      openLink(Number(link.dataset.link), drawing.print);
      return true;
    };

    said.addEventListener("click", (event) => {
      const target = event.target as Element;
      if (follow(target) || !mayEdit || target.closest(KEEPS_ITS_PRESS)) return;
      if (getSelection()?.isCollapsed === false) return;
      edit(day);
    });
    said.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const target = event.target as Element;
      if (follow(target)) event.preventDefault();
      else if (target === said && mayEdit) {
        event.preventDefault();
        edit(day);
      }
    });

    return (now: Day, around: Around) => {
      const { words, language, today, writable, drawings, editing } = around;
      opens = around.opens;
      day = now;
      const date = day.entry.day;
      say(number, date ? String(Number(date.slice(8))) : "");
      say(weekday, date ? weekdayOf(date, language) : "");
      row.classList.toggle("today", date === today);
      const isEditing = editing?.key === day.key;
      row.classList.toggle("editing", isEditing);
      row.classList.toggle("changed", isEditing && editing.isChanged);
      row.classList.toggle("still", !writable);
      mayEdit = writable && !isEditing && isWhole(day);
      said.classList.toggle("may-edit", mayEdit);
      said.classList.toggle("opens", opens);
      said.tabIndex = mayEdit ? 0 : -1;
      const next = drawings.get(day.key);
      const says = saysOf(day);
      // Put in again, the same HTML would stop what is playing and load its photos once more.
      const isSame = says === written && language === spoken && looksAlike(drawing, next);
      if (isSame && next && next !== drawing) renumber(said, next.html);
      drawing = next;
      if (!isSame) {
        written = says;
        spoken = language;
        if (next) said.innerHTML = next.html;
        else
          said.replaceChildren(
            ...day.entry.pieces.map(({ text }) =>
              made("section", { className: "as-written" }, text.text),
            ),
          );
        dress(words, language);
      }
      place(right, [
        isEditing && editing ? editing.box : null,
        said,
        closed((date && around.closed.get(date)) || [], words, opens),
      ]);
      return row;
    };
  };
