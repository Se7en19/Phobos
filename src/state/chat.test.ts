import { expect, test } from "vitest";
import { applyEvent, emptyChat, lastPrompt, startTurn } from "./chat";

test("un turno: texto en trozos, herramienta y cierre", () => {
  let s = startTurn(emptyChat, "hola", "t1");
  s = applyEvent(s, { kind: "session", session_id: "abc" });
  s = applyEvent(s, { kind: "text", text: "Ho" });
  s = applyEvent(s, { kind: "tool", name: "Bash", summary: "ls" });
  s = applyEvent(s, { kind: "text", text: "la" });
  s = applyEvent(s, { kind: "done", ok: true, error: null, cost_usd: 0.01, duration_ms: 900 });
  const a = s.messages[1];
  expect(s.sessionId).toBe("abc");
  expect(s.turnId).toBeUndefined();
  expect(a).toMatchObject({ role: "assistant", text: "Hola", status: "done", costUsd: 0.01, durationMs: 900 });
  expect(a.role === "assistant" && a.tools).toEqual([{ name: "Bash", summary: "ls" }]);
});

test("error: marca el mensaje, y eventos tardíos no lo tocan", () => {
  let s = startTurn(emptyChat, "x", "t1");
  s = applyEvent(s, { kind: "done", ok: false, error: "boom", cost_usd: null, duration_ms: null });
  expect(s.messages[1]).toMatchObject({ status: "error", error: "boom" });
  const after = applyEvent(s, { kind: "text", text: "tarde" });
  expect(after).toBe(s);
  expect(lastPrompt(s)).toBe("x");
});
