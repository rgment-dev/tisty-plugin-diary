import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const { permissions } = JSON.parse(
  readFileSync(new URL("../../manifest.json", import.meta.url), "utf8"),
) as { permissions: { id: string; kind?: string; event?: string; required: boolean }[] };

// One more would leave the plugin closed after an update until the person answers for it.
test("the plugin asks for nothing it did not ask for before", () => {
  const known = [
    "ui.sheets-others diary",
    "docs.private diary",
    "docs.write diary",
    "store.own",
    "ui.capture",
    "ui.open",
    "tasks.read",
    "events.hear tasks",
    "docs.locked",
  ];
  const asked = permissions.map(({ id, kind, event }) => [id, kind ?? event].filter(Boolean).join(" "));
  assert.deepEqual(asked.filter((one) => !known.includes(one)), []);
});

test("it needs only its sheet, and its days to read and write: any other can be taken away with the rest still there", () => {
  const needed = permissions.filter(({ required }) => required).map(({ id }) => id);
  assert.deepEqual(needed, ["ui.sheets-others", "docs.private", "docs.write"]);
});
