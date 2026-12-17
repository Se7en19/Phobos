import { t } from "@/state/i18n";
// Estado de un chat y reducer de los eventos que emite el núcleo Rust (agent.rs).
import { providerNames, type AgentAccess, type ProviderId } from "../ipc";

export type TurnUsage = { tokens?: number; context?: { model?: string; input: number; cache: number; output: number; limit: number | null } };

export type AgentEvent =
  | { kind: "session"; session_id: string }
  | { kind: "text"; text: string }
  | { kind: "thought"; text: string }
  | { kind: "tool"; name: string; summary: string; id?: string; command?: string; search?: Search }
  | { kind: "tool_result"; id: string; output: string; failed: boolean }
  | { kind: "steered"; id: string }
  | TurnUsage & { kind: "done"; ok: boolean; error: string | null; cost_usd: number | null; duration_ms: number | null };

/** at: cuánto texto había cuando se llamó, para pintarla en su sitio. output vacío = sin salida. */
/** Una búsqueda que Rust reconoció: en el grafo (graphify) o de texto (grep, rg, find…). */
export type Search = { kind: "graph" | "text"; query: string };
export type Tool = { name: string; summary: string; thought?: boolean; id?: string; command?: string; output?: string; failed?: boolean; at?: number; search?: Search };
export type Msg =
  /** text guarda los marcadores [ #n +k]; pasted, su contenido. files e images son rutas. */
  | { role: "user"; text: string; images?: string[]; files?: string[]; pasted?: Record<string, string> }
  | { role: "assistant"; provider: ProviderId; /** El modelo que respondió: el que informa el CLI al terminar y, si no lo informa, el pedido. */ model?: string; text: string; tools: Tool[]; status: "streaming" | "done" | "error"; local?: "git"; error?: string; costUsd?: number; durationMs?: number; ts?: number; /** Cortada porque el agente leyó otro mensaje: el turno sigue debajo. */ split?: boolean };

/** shown: lo que el chat muestra del turno (texto con marcadores y archivos), no lo que recibe el CLI. */
export type Shown = { text: string; files: string[]; pasted: Record<string, string> };
export type TurnRequest = { provider: ProviderId; prompt: string; shown?: Shown; model?: string; modelBeforeAuto?: string; effort?: string; images?: string[]; planPath?: string; skill?: string };
export type FollowUp = { id: string; request: TurnRequest; access: AgentAccess; trustedFingerprint?: string };
export type ChatState = { usage?: TurnUsage; messages: Msg[]; sessionId?: string; turnId?: string; lastTurn?: TurnRequest; projectPath?: string; updatedAt?: number; followUps?: FollowUp[]; followUpsPaused?: boolean;
  /** Enviados al turno en curso y aún sin leer por el agente. */
  steers?: FollowUp[] };
export const emptyChat: ChatState = { messages: [] };

export function publishingGit(chat: ChatState) {
  const message = chat.messages.at(-1);
  return !!chat.turnId && message?.role === "assistant" && message.local === "git";
}

/** Los chats antiguos usan la ruta del proyecto como clave. */
export function projectChats(chats: Record<string, ChatState>, project: string) {
  return Object.entries(chats).filter(([key, chat]) => !key.startsWith("task:") && (chat.projectPath === project || (!chat.projectPath && key === project)) && chat.messages.length > 0)
    .sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0));
}

export function chatTitle(chat: ChatState) {
  const first = chat.messages.find((message) => message.role === "user");
  return first?.text.replace(/\s+/g, " ").trim().slice(0, 70) || t("New chat");
}

export function expandPastedText(text: string, pasted: Record<string, string>) {
  return text.replace(/\[(?:Pasted text #|#)\d+ \+\d+(?: lines)?\]/g, (marker) => pasted[marker] ?? marker);
}

export function preservesPastedMarkers(before: string, after: string, pasted: Record<string, string>) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = before.length, newEnd = after.length;
  while (end > start && newEnd > start && before[end - 1] === after[newEnd - 1]) { end--; newEnd--; }
  return Object.keys(pasted).every((marker) => {
    const at = before.indexOf(marker);
    if (at < 0) return true;
    const until = at + marker.length;
    if (start === end) return start <= at || start >= until;
    return end <= at || start >= until || (start <= at && end >= until);
  });
}

export const userMsg = ({ prompt, shown, images }: TurnRequest): Msg => {
  const pasted = shown && Object.fromEntries(Object.entries(shown.pasted).filter(([marker]) => shown.text.includes(marker)));
  return {
    role: "user", text: shown?.text ?? prompt,
    images: images?.length ? images : undefined,
    files: shown?.files.length ? shown.files : undefined,
    pasted: pasted && Object.keys(pasted).length ? pasted : undefined,
  };
};

/** Texto completo del mensaje, con lo pegado en su sitio (para el contexto de otro proveedor). */
export const fullText = (m: Msg) => (m.role === "user" && m.pasted ? expandPastedText(m.text, m.pasted) : m.text);

export function nextFollowUp(chat: ChatState) {
  return chat.turnId || chat.followUpsPaused ? undefined : chat.followUps?.[0];
}

export function startTurn(s: ChatState, request: TurnRequest, turnId: string, local?: "git", followUpId?: string): ChatState {
  return {
    ...s,
    turnId,
    lastTurn: request,
    usage: local || s.lastTurn?.provider === request.provider ? s.usage : undefined,
    followUps: followUpId ? s.followUps?.filter((item) => item.id !== followUpId) : s.followUps,
    sessionId: s.lastTurn?.provider === request.provider ? s.sessionId : undefined,
    messages: [...s.messages, userMsg(request), { role: "assistant", provider: request.provider, model: request.model, text: "", tools: [], status: "streaming", local }],
  };
}

/** Nombre con el que una skill se llama desde el prompt: `/nombre`. */
export const skillLabel = (skill: string) => skill.replace(/^personal:/, "");

/** La primera skill nombrada como `/nombre` en el texto, al inicio o entre palabras. */
export function mentionedSkill(text: string, skills: string[]) {
  for (const [, name] of text.matchAll(/(?<=^|\s)\/([^\s/]+)(?=\s|$)/g)) {
    const skill = skills.find((item) => skillLabel(item) === name);
    if (skill) return skill;
  }
}

/** El turno en curso puede leer este mensaje: Claude Code, y nada que el núcleo tenga que preparar aparte. */
export function canSteer(chat: ChatState, request: TurnRequest) {
  return !!chat.turnId && request.provider === "claude" && chat.lastTurn?.provider === "claude"
    && !request.skill && !request.planPath && !request.prompt.startsWith("/") && !chat.followUps?.length;
}

/** Texto y herramientas en el orden en que ocurrieron. Sin `at` (chats antiguos), las herramientas van primero. */
export function timeline(message: Extract<Msg, { role: "assistant" }>) {
  const parts: ({ text: string } | { tool: Tool })[] = [];
  let from = 0;
  for (const tool of message.tools) {
    const at = tool.at ?? 0;
    if (at > from) { parts.push({ text: message.text.slice(from, at) }); from = at; }
    parts.push({ tool });
  }
  if (message.text.length > from) parts.push({ text: message.text.slice(from) });
  return parts;
}

// El agente leyó un mensaje enviado a medio turno: lo anterior queda cerrado y la respuesta sigue debajo.
function steered(s: ChatState, id: string): ChatState {
  const item = s.steers?.find((steer) => steer.id === id);
  const last = s.messages.at(-1);
  if (!item || last?.role !== "assistant") return s;
  const before: Msg[] = last.text || last.tools.length ? [{ ...last, status: "done", split: true }] : [];
  return {
    ...s, steers: s.steers!.filter((steer) => steer !== item),
    messages: [...s.messages.slice(0, -1), ...before, userMsg(item.request), { role: "assistant", provider: last.provider, text: "", tools: [], status: "streaming" }],
  };
}

export function applyEvent(s: ChatState, ev: AgentEvent): ChatState {
  const last = s.messages[s.messages.length - 1];
  if (!last || last.role !== "assistant" || last.status !== "streaming") return s;
  if (ev.kind === "session") return { ...s, sessionId: ev.session_id };
  if (ev.kind === "steered") return steered(s, ev.id);
  if (ev.kind === "tool_result") {
    // Desde el final: los ids de Codex se repiten entre turnos.
    const at = s.messages.map((m) => m.role === "assistant" && m.tools.some((tool) => tool.id === ev.id)).lastIndexOf(true);
    const found = s.messages[at];
    if (found?.role !== "assistant") return s;
    const tools = found.tools.map((tool) => (tool.id === ev.id ? { ...tool, output: ev.output, failed: ev.failed || undefined } : tool));
    return { ...s, messages: s.messages.map((m, i) => (i === at ? { ...found, tools } : m)) };
  }
  let next: Msg;
  if (ev.kind === "text") next = { ...last, text: last.text + ev.text };
  else if (ev.kind === "thought") next = { ...last, tools: [...last.tools, { name: "Thought", summary: ev.text, thought: true, at: last.text.length }] };
  else if (ev.kind === "tool") next = { ...last, tools: [...last.tools, { name: ev.name, summary: ev.summary, id: ev.id, command: ev.command, search: ev.search, at: last.text.length }] };
  else
    next = {
      ...last,
      // El modelo que informa el CLI manda sobre el que se pidió: el modo automático no pide ninguno.
      model: ev.context?.model || last.model,
      status: ev.ok ? "done" : "error",
      error: ev.error ?? undefined,
      costUsd: ev.cost_usd ?? undefined,
      durationMs: ev.duration_ms ?? undefined,
      ts: Date.now(),
    };
  const done = ev.kind === "done";
  // Lo que el agente no llegó a leer pasa a la cola, para que no se pierda.
  const unread = done ? s.steers ?? [] : [];
  const followUps = unread.length ? [...unread, ...(s.followUps ?? [])] : s.followUps;
  return {
    ...s, turnId: done ? undefined : s.turnId,
    usage: done && !last.local ? { tokens: ev.tokens, context: ev.context } : s.usage,
    steers: done ? undefined : s.steers,
    followUps,
    followUpsPaused: s.followUpsPaused || (done && !ev.ok && !!followUps?.length),
    messages: [...s.messages.slice(0, -1), next],
  };
}

export const EDITS = /^(Edit|Write|MultiEdit|NotebookEdit)$/;

function excerpt(text: string, limit: number) {
  if (text.length <= limit) return text;
  const half = Math.floor((limit - 3) / 2);
  const head = text.slice(0, half).replace(/[\uD800-\uDBFF]$/, "");
  const tail = text.slice(-half).replace(/^[\uDC00-\uDFFF]/, "");
  return head + " … " + tail;
}

// Preserve the opening request, the files touched and newest messages without expanding old paste markers.
function handoff(messages: Msg[]) {
  const first = messages.find((m) => m.role === "user" && m.text);
  const opening = first ? "User: " + excerpt(messages.length > 12 ? first.text : fullText(first), 4000) : "";
  const edited = [...new Set(messages.flatMap((m) => m.role === "assistant" ? m.tools.filter((tool) => EDITS.test(tool.name)).map((tool) => tool.summary) : []))].slice(-15);
  const files = edited.length ? "Files changed so far: " + edited.join(", ") : "";
  const recent: string[] = [];
  let remaining = 16000 - opening.length - files.length - 8;
  let omitted = messages.length > 12;
  for (const m of messages.slice(first ? -11 : -12).reverse()) {
    if (m === first || !m.text) continue;
    const label = m.role === "user" ? "User" : m.local === "git" ? "Phobos Git" : providerNames[m.provider];
    const room = remaining - label.length - 4;
    if (room < 80) { omitted = true; break; }
    const line = label + ": " + excerpt(fullText(m), Math.min(room, 4000));
    remaining -= line.length + 2;
    recent.unshift(line);
  }
  return [opening, files, omitted ? "…" : "", ...recent].filter(Boolean).join("\n\n");
}

// Claude Code guarda el prompt en caché una hora (medido en sesiones reales, también las de Phobos): con
// pausas de 6 a 15 min el turno sigue leyendo caché, y pasada la hora vuelve a escribir toda la conversación.
export const CACHE_TTL_MS = 60 * 60_000;
const COLD_MIN_TOKENS = 20_000;

/** Cuánto le queda a la caché de la sesión de Claude; negativo si ya expiró. null si no importa (corta, otro agente, sin sesión). */
export function cacheLeft(chat: ChatState, now: number) {
  const last = chat.messages.at(-1);
  const context = chat.usage?.context;
  const tokens = context ? context.input + context.cache + context.output : 0;
  if (chat.lastTurn?.provider !== "claude" || !chat.sessionId || chat.turnId || last?.role !== "assistant" || last.local || last.ts === undefined || tokens < COLD_MIN_TOKENS) return null;
  return { left: last.ts + CACHE_TTL_MS - now, tokens };
}

/** Suelta la sesión: el siguiente mensaje manda un resumen breve (handoff) en vez de releer toda la conversación. */
export const freshSession = (chat: ChatState): ChatState => ({ ...chat, sessionId: undefined, usage: undefined });

/** Una línea para el chat nuevo: cómo orientarse en el código sin releerlo. Los módulos centrales salen del grafo de Phobos. */
// Los nombres de archivo vienen del repositorio: solo rutas simples de una línea, para que un nombre no cuele instrucciones.
const SAFE_PATH = /^[\w@.\/-]{1,200}$/;
export function mapLine(hubs: string[]) {
  const safe = hubs.filter((file) => SAFE_PATH.test(file));
  return `Code map: if graphify-out/ exists, run \`graphify query "<question>"\` before grepping or reading whole files.${safe.length ? ` Main modules: ${safe.join(", ")}.` : ""}`;
}

export function turnInput(chat: ChatState, request: TurnRequest, retry: boolean) {
  const { provider, prompt, planPath } = request;
  const sessionId = chat.lastTurn?.provider === provider ? chat.sessionId : undefined;
  const messages = retry ? chat.messages.slice(0, -2) : chat.messages;
  if (sessionId || messages.length === 0) return { prompt, sessionId };

  const transcript = handoff(messages);
  const history = [transcript && `Recent conversation for context:\n${transcript}`, planPath && `Project plan: ${planPath}`]
    .filter(Boolean).join("\n\n");
  return { prompt, sessionId, history };
}

const HISTORY = "phobos.chats";

/** Chats guardados: un turno que quedó a medias vuelve como error, sin turnId vivo. */
export function restoreChats(raw: unknown): Record<string, ChatState> {
  const out: Record<string, ChatState> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, c] of Object.entries(raw as Record<string, ChatState>)) {
    if (!Array.isArray(c?.messages)) continue;
    const messages = c.messages.map((m): Msg => m.role === "assistant" && m.status === "streaming" ? { ...m, status: "error", error: t("Interrupted when Phobos closed") }
      // Chats de antes guardaban solo cuántas imágenes había, no sus rutas.
      : m.role === "user" && m.images !== undefined && !Array.isArray(m.images) ? { ...m, images: undefined } : m);
    // Los mensajes que iban a un turno interrumpido vuelven a la cola.
    const queued = [...(Array.isArray(c.steers) ? c.steers : []), ...(Array.isArray(c.followUps) ? c.followUps : [])];
    const followUps = queued.length || Array.isArray(c.followUps) ? queued.flatMap((item) => {
      if (!item || typeof item.id !== "string" || typeof item.request?.prompt !== "string" || !Object.hasOwn(providerNames, item.request.provider)) return [];
      const legacy = item as FollowUp & { autoEdit?: boolean };
      const access = item.access ?? (typeof legacy.autoEdit === "boolean" ? legacy.autoEdit ? "edit" : "standard" : undefined);
      return access === "standard" || access === "edit" || access === "plan" || access === "auto" ? [{ ...item, access }] : [];
    }) : undefined;
    out[key] = { messages, usage: c.usage, sessionId: c.sessionId, lastTurn: c.lastTurn, projectPath: c.projectPath, updatedAt: c.updatedAt, followUps, followUpsPaused: !!followUps?.length };
  }
  return out;
}

export const loadChats = () => {
  try { return restoreChats(JSON.parse(localStorage.getItem(HISTORY) ?? "{}")); } catch { return {}; }
};

export function saveChats(chats: Record<string, ChatState>) {
  const keep = Object.entries(chats).filter(([key, c]) => !key.startsWith("task:") && c.messages.length)
    // La salida de las herramientas puede ser grande o llevar secretos: no se guarda.
    .map(([key, c]) => [key, { ...c, turnId: undefined, messages: c.messages.map((m) => m.role === "assistant" ? { ...m, tools: m.tools.map(({ output: _, ...tool }) => tool) } : m) }]);
  try { localStorage.setItem(HISTORY, JSON.stringify(Object.fromEntries(keep))); return true; } catch { return false; }
}
