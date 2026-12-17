import { expect, test } from "vitest";
import { agentTouched, markSaved } from "./editor";
import type { Msg } from "./chat";

test("an edit made while saving remains unsaved", () => {
  const before = { active: "notes", files: [{ path: "notes", text: "new edit", saved: "original", revision: "old" }] };
  const after = markSaved(before, "notes", "sent to disk", "new");
  expect(after.files[0]).toMatchObject({ text: "new edit", saved: "sent to disk", revision: "new" });
});

test("agentTouched lists project files the agent edited, relative to the root", () => {
  const tool = (name: string, summary: string) => ({ name, summary });
  const messages = [{ role: "assistant", provider: "claude", text: "", status: "done", tools: [tool("Edit", "/p/app/src/a.ts"), tool("Read", "/p/app/src/b.ts"), tool("Write", "/other/c.ts")] }] as Msg[];
  expect([...agentTouched(messages, "/p/app/")]).toEqual(["src/a.ts"]);
});
