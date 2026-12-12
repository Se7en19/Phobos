import { expect, test, vi } from "vitest";
import { applyEvent, chatTitle, emptyChat, expandPastedText, fullText, nextFollowUp, preservesPastedMarkers, projectChats, restoreChats, saveChats, startTurn, turnInput } from "./chat";

test("los chats antiguos y nuevos aparecen en su proyecto, sin mezclar tareas", () => {
  const old = startTurn(emptyChat, { provider: "codex", prompt: "  Chat anterior\ncon detalle  " }, "1");
  const current = { ...startTurn(emptyChat, { provider: "codex", prompt: "Chat nuevo" }, "2"), projectPath: "/p", updatedAt: 10 };
  const other = { ...current, projectPath: "/other" };
  const chats = { "/p": old, "chat:new": current, "chat:other": other, "task:1": current };
  expect(projectChats(chats, "/p").map(([key]) => key)).toEqual(["chat:new", "/p"]);
  expect(chatTitle(old)).toBe("Chat anterior con detalle");
  expect(restoreChats(chats)["chat:new"]).toMatchObject({ projectPath: "/p", updatedAt: 10 });
});

test("guardar conserva conversaciones completas y excluye tareas", () => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", { setItem: (key: string, value: string) => data.set(key, value) });
  try {
    const messages = Array.from({ length: 42 }, (_, i) => ({ role: "user" as const, text: `mensaje ${i}` }));
    expect(saveChats({ "/p": { messages }, "task:1": { messages } })).toBe(true);
    const saved = JSON.parse(data.get("phobos.chats")!);
    expect(saved["/p"].messages).toHaveLength(42);
    expect(saved["task:1"]).toBeUndefined();
  } finally { vi.unstubAllGlobals(); }
});

test("el texto pegado se restaura sin reemplazar marcadores dentro del contenido", () => {
  const first = "[Pasted text #1 +5 lines]", second = "[Pasted text #2 +6 lines]";
  expect(expandPastedText(`A ${first} B ${second}`, { [first]: `original ${second}`, [second]: "otro" })).toBe(`A original ${second} B otro`);
  expect(preservesPastedMarkers(`A ${first} B`, `A ${first.slice(1)} B`, { [first]: "original" })).toBe(false);
  expect(preservesPastedMarkers(`A ${first} B`, "A  B", { [first]: "original" })).toBe(true);
});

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

test("conserva la actividad de razonamiento en orden con las herramientas", () => {
  let s = startTurn(emptyChat, { provider: "codex", prompt: "hola" }, "t");
  s = applyEvent(s, { kind: "thought", text: "Revisar el archivo" });
  s = applyEvent(s, { kind: "tool", name: "Shell", summary: "rg foo" });
  const last = s.messages[1];
  expect(last.role === "assistant" && last.tools).toEqual([{ name: "Thought", summary: "Revisar el archivo", thought: true }, { name: "Shell", summary: "rg foo" }]);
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

test("queued follow-ups resume the same conversation in order after the active turn", () => {
  const first = { id: "1", access: "edit", request: { provider: "claude", prompt: "También agranda el botón" } } as const;
  const second = { ...first, id: "2", request: { ...first.request, prompt: "Conserva el texto" } };
  let chat = startTurn(emptyChat, { provider: "claude", prompt: "Cambia el color del botón" }, "t1");
  chat = { ...chat, followUps: [first, second] };
  chat = applyEvent(chat, { kind: "session", session_id: "existing" });
  expect(nextFollowUp(chat)).toBeUndefined();
  const completion = { kind: "done", ok: true, error: null, cost_usd: null, duration_ms: null } as const;
  chat = applyEvent(chat, completion);
  expect(nextFollowUp(chat)).toBe(first);
  expect(turnInput(chat, first.request, false)).toEqual({ prompt: first.request.prompt, sessionId: "existing" });
  chat = startTurn(chat, first.request, "t2", undefined, first.id);
  expect(chat.followUps).toEqual([second]);
  expect(nextFollowUp(applyEvent(chat, completion))).toBe(second);
  const paused = applyEvent(chat, { ...completion, ok: false, error: "Turn stopped" });
  expect(paused.followUps).toEqual([second]);
  expect(nextFollowUp(paused)).toBeUndefined();
  expect(nextFollowUp(restoreChats({ key: chat }).key)).toBeUndefined();
});

test("la cola conserva la planificación y nunca restaura acceso total", () => {
  const item = { id: "1", request: { provider: "codex", prompt: "Revisa" } };
  const followUps = [{ ...item, access: "full" }, { ...item, access: "plan" }, { ...item, access: "auto" }, { ...item, autoEdit: false }];
  expect(restoreChats({ key: { messages: [], followUps } }).key.followUps?.map((m) => m.access)).toEqual(["plan", "auto", "standard"]);
});

test("el mensaje del usuario guarda lo pegado aparte y el contexto lo expande", () => {
  const marker = "[Pasted text #1 +9 lines]";
  const s = startTurn(emptyChat, { provider: "claude", prompt: "@a.pdf\n\nmira largo", images: ["/c/p.png"],
    shown: { text: `mira ${marker}`, files: ["/p/a.pdf"], pasted: { [marker]: "largo", "[Pasted text #2 +5 lines]": "borrado" } } }, "t");
  const user = s.messages[0];
  expect(user).toEqual({ role: "user", text: `mira ${marker}`, images: ["/c/p.png"], files: ["/p/a.pdf"], pasted: { [marker]: "largo" } });
  expect(fullText(user)).toBe("mira largo");
  const old = restoreChats({ k: { messages: [{ role: "user", text: "x", images: 2 }] } });
  expect(old.k.messages[0]).toEqual({ role: "user", text: "x", images: undefined });
});
