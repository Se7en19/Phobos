import { expect, test } from "vitest";
import { markSaved } from "./editor";

test("an edit made while saving remains unsaved", () => {
  const before = { active: "notes", files: [{ path: "notes", text: "new edit", saved: "original", revision: "old" }] };
  const after = markSaved(before, "notes", "sent to disk", "new");
  expect(after.files[0]).toMatchObject({ text: "new edit", saved: "sent to disk", revision: "new" });
});
