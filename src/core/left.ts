/** What was typed over a day and never sent, as this plugin kept it. */
export interface Left {
  /** Where it was kept. */
  readonly at: string;
  /** The day, by its date and by which of that date it was. */
  readonly key: string;
  /** How many entries its date had. */
  readonly of: number;
  /** What the day said. */
  readonly was: string;
  readonly text: string;
}

export function asLeft(at: string, kept: unknown): Left | undefined {
  const { key, of, was, text } = (kept ?? {}) as Partial<Record<string, unknown>>;
  if (typeof key !== "string" || typeof of !== "number") return undefined;
  if (typeof was !== "string" || typeof text !== "string") return undefined;
  return { at, key, of, was, text };
}

/** Whether a text has every line the person put in, though someone else's are there too. */
export function carries(held: string, { was, text }: Pick<Left, "was" | "text">): boolean {
  if (held === text) return true;
  const [before, there] = [was.split("\n"), held.split("\n")];
  const added = text.split("\n").filter((line) => !before.includes(line));
  return added.length > 0 && added.every((line) => there.includes(line));
}
