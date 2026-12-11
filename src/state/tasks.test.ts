import { expect, it } from "vitest";
import { applyEvent, emptyChat, startTurn } from "./chat";
import { recoverTask, settleTasks, taskChatKey, type BoardTask } from "./tasks";

it("moves only settled tasks and records interrupted runs for retry", () => {
  const task = (id: string): BoardTask => ({ id, project: "/project", prompt: id, status: "running" });
  const message = (text: string) => applyEvent(startTurn(emptyChat, { provider: "codex", prompt: "Review" }, text), { kind: "text", text });
  const first = message("First result");
  const second = message("Second result");
  const waiting = [task("first"), task("second")];
  const chats = { [taskChatKey("first")]: first, [taskChatKey("second")]: second };
  expect(settleTasks(waiting, chats)).toBe(waiting);
  const success = { kind: "done", ok: true, error: null, cost_usd: null, duration_ms: null } as const;
  const reviewed = settleTasks(waiting, { ...chats, [taskChatKey("first")]: applyEvent(first, success) });
  expect(reviewed[0]).toMatchObject({ id: "first", status: "review", output: "First result" });
  expect(reviewed[1]).toBe(waiting[1]);
  const stopped = settleTasks(reviewed, {
    ...chats, [taskChatKey("second")]: applyEvent(second, { ...success, ok: false, error: "Turn stopped" }),
  });
  expect(stopped[1]).toMatchObject({ id: "second", status: "failed", output: "Second result", error: "Turn stopped" });
  expect(recoverTask(waiting[1])).toMatchObject({ status: "failed", error: expect.stringContaining("interrupted") });
  expect(recoverTask(reviewed[0])).toBe(reviewed[0]);
});
