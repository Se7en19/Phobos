import { expect, test } from "vitest";
import { applyEvent, emptyChat, restoreChats, startTurn, turnInput } from "./chat";

test("un turno: texto en trozos, herramienta y cierre", () => {
  let s = startTurn(emptyChat, { provider: "claude", prompt: "hola" }, "t1");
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
  let s = startTurn(emptyChat, { provider: "claude", prompt: "x" }, "t1");
  s = applyEvent(s, { kind: "done", ok: false, error: "boom", cost_usd: null, duration_ms: null });
  expect(s.messages[1]).toMatchObject({ status: "error", error: "boom" });
  const after = applyEvent(s, { kind: "text", text: "tarde" });
  expect(after).toBe(s);
  expect(s.lastTurn?.prompt).toBe("x");
});

test("un cambio de proveedor pasa el contexto y el plan sin reutilizar la sesión", () => {
  let chat = startTurn(emptyChat, { provider: "claude", prompt: "Prepara un plan" }, "t1");
  chat = applyEvent(chat, { kind: "session", session_id: "claude-session" });
  chat = applyEvent(chat, { kind: "text", text: "Primero revisa el esquema." });
  chat = applyEvent(chat, { kind: "done", ok: true, error: null, cost_usd: null, duration_ms: null });
  expect(turnInput(chat, { provider: "claude", prompt: "Continúa" }, false)).toEqual({ prompt: "Continúa", sessionId: "claude-session" });

  const request = { provider: "codex", prompt: "Revisa el plan", model: "gpt-5", planPath: "docs/plans/schema.md" } as const;
  const input = turnInput(chat, request, false);
  expect(input.sessionId).toBeUndefined();
  expect(input.prompt).toContain("Claude Code: Primero revisa el esquema.");
  expect(input.prompt).toContain("Project plan: docs/plans/schema.md");
  expect(input.prompt).toMatch(/Current request:\nRevisa el plan$/);

  chat = startTurn(chat, request, "t2");
  expect(chat.sessionId).toBeUndefined();
  expect(chat.messages[3]).toMatchObject({ provider: "codex" });
  expect(turnInput(chat, request, true)).toEqual(input);

  chat = applyEvent(chat, { kind: "session", session_id: "codex-session" });
  expect(turnInput(chat, { provider: "claude", prompt: "Continúa" }, false).sessionId).toBeUndefined();
});

test("restaurar: un turno a medias vuelve como error y no se guardan las tareas", () => {
  const streaming = startTurn(emptyChat, { provider: "claude", prompt: "x" }, "t1");
  const restored = restoreChats({ "/p": streaming });
  expect(restored["/p"].turnId).toBeUndefined();
  expect(restored["/p"].messages[1]).toMatchObject({ status: "error" });
  expect(restoreChats("basura")).toEqual({});
});
