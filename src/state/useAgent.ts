import { useCallback, useEffect, useRef, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { startTurn as ipcStart, stopTurn, providerUsage, gitCommitPush } from "../ipc";
import { applyEvent, emptyChat, loadChats, saveChats, startTurn, turnInput, type AgentEvent, type ChatState, type TurnRequest } from "./chat";
import { graphAfterTurn } from "./projects";
import { taskChatKey } from "./tasks";
import { debug, log } from "./log";
import { formatQuota, recordTurn } from "./usage";
import { providerNames, type ProviderId } from "../ipc";
import { toast } from "../ui/toast";
import { gitPublishRequest } from "./git";

type Envelope = AgentEvent & { turn_id: string };

export function useAgent() {
  const [chats, setChats] = useState<Record<string, ChatState>>(loadChats);
  const turns = useRef(new Map<string, { key: string; path: string; stopped: boolean; provider: ProviderId; git?: boolean }>());
  const listener = useRef<Promise<UnlistenFn> | null>(null);
  const chatsRef = useRef(chats);
  const storageFailed = useRef(false);
  chatsRef.current = chats;

  const persist = useCallback((value: Record<string, ChatState>) => {
    if (saveChats(value)) storageFailed.current = false;
    else if (!storageFailed.current) { storageFailed.current = true; toast("Could not save chat history. Check available storage.", "error"); }
  }, []);
  useEffect(() => { if (!Object.values(chats).some((c) => c.turnId)) persist(chats); }, [chats, persist]);
  useEffect(() => {
    const timer = setInterval(() => { if (Object.values(chatsRef.current).some((c) => c.turnId)) persist(chatsRef.current); }, 1500);
    return () => { clearInterval(timer); persist(chatsRef.current); };
  }, [persist]);

  useEffect(() => {
    let active = true;
    const off = listen<Envelope>("agent-event", ({ payload }) => {
      const turn = turns.current.get(payload.turn_id);
      if (!active || !turn) return;
      const { key } = turn;
      const event = payload.kind === "done" && turn.stopped ? { ...payload, ok: false, error: "Turn stopped" } : payload;
      if (payload.kind === "done") {
        turns.current.delete(payload.turn_id);
        const done = event as Extract<AgentEvent, { kind: "done" }>;
        recordTurn({ ts: Date.now(), provider: turn.provider, ok: done.ok, costUsd: done.cost_usd ?? undefined, durationMs: done.duration_ms ?? undefined });
        log(done.ok ? "info" : "error", `${providerNames[turn.provider]}: turn ${done.ok ? "finished" : `failed: ${done.error ?? "unknown error"}`}`);
      } else if (payload.kind === "tool") debug(`${providerNames[turn.provider]} tool ${payload.name}: ${payload.summary}`);
      setChats((c) => c[key]?.turnId === payload.turn_id ? { ...c, [key]: applyEvent(c[key], event) } : c);
    });
    listener.current = off;
    return () => { active = false; off.then((f) => f(), () => {}); };
  }, []);

  const send = useCallback(async (path: string, request: TurnRequest, autoEdit: boolean, trustedFingerprint?: string, retry = false, taskId?: string, chatKey = path) => {
    const key = taskId ? taskChatKey(taskId) : chatKey;
    if ([...turns.current.values()].some((turn) => turn.key === key)) return;
    const chat = taskId ? emptyChat : chats[key] ?? emptyChat;
    const local = !taskId && !retry && !request.shown?.files.length && !request.images?.length ? (request.shown?.text ?? request.prompt).trim() : "";
    const git = gitPublishRequest(local);
    if (git && [...turns.current.values()].some((turn) => turn.path === path)) {
      toast("Wait for the active project turn to finish before publishing.", "error");
      return;
    }
    if (git || local === "/usage") {
      const turnId = crypto.randomUUID();
      const turn = { key, path, stopped: false, provider: request.provider, git: !!git };
      turns.current.set(turnId, turn);
      setChats((c) => {
        const previous = c[key] ?? emptyChat;
        return { ...c, [key]: { ...startTurn(previous, request, turnId, git ? "git" : undefined), sessionId: previous.sessionId, lastTurn: previous.lastTurn, projectPath: path, updatedAt: Date.now() } };
      });
      try {
        const text = git ? await gitCommitPush(path, git.message) : formatQuota(await providerUsage(request.provider));
        setChats((c) => c[key]?.turnId === turnId ? { ...c, [key]: applyEvent(applyEvent(c[key], { kind: "text", text }), { kind: "done", ok: !turn.stopped, error: turn.stopped ? "Turn stopped" : null, cost_usd: null, duration_ms: null }) } : c);
      } catch (e) {
        setChats((c) => c[key]?.turnId === turnId ? { ...c, [key]: applyEvent(c[key], { kind: "done", ok: false, error: turn.stopped ? "Turn stopped" : String(e), cost_usd: null, duration_ms: null }) } : c);
      } finally { turns.current.delete(turnId); }
      return;
    }
    const { prompt, sessionId } = turnInput(chat, request, retry);
    const turnId = crypto.randomUUID();
    const turn = { key, path, stopped: false, provider: request.provider };
    log("info", `${providerNames[request.provider]}: turn started${taskId ? " (board task)" : ""}${request.model ? ` with ${request.model}` : ""}`);
    turns.current.set(turnId, turn);
    setChats((c) => ({ ...c, [key]: { ...startTurn(taskId ? emptyChat : c[key] ?? emptyChat, request, turnId), projectPath: path, updatedAt: Date.now() } }));
    try {
      if (!listener.current) throw new Error("Chat is still starting");
      await listener.current;
      if (turn.stopped) throw new Error("Turn stopped");
      await ipcStart({ turnId, projectPath: path, provider: request.provider, model: request.model, effort: request.effort, prompt, sessionId, autoEdit, trustedFingerprint, skill: request.skill, graphAfterTurn: !taskId && graphAfterTurn(path), boardTask: !!taskId, images: request.images });
      if (turn.stopped) await stopTurn(turnId);
    } catch (e) {
      turns.current.delete(turnId);
      const error = turn.stopped ? "Turn stopped" : String(e);
      log(turn.stopped ? "warn" : "error", `${providerNames[request.provider]}: ${error}`);
      setChats((c) => c[key]?.turnId === turnId ? { ...c, [key]: applyEvent(c[key], { kind: "done", ok: false, error, cost_usd: null, duration_ms: null }) } : c);
    }
  }, [chats]);

  const stop = useCallback((key: string) => {
    const entry = [...turns.current].find(([, turn]) => turn.key === key);
    if (entry && !entry[1].git) {
      const [id, turn] = entry;
      turn.stopped = true;
      void stopTurn(id).catch(() => {});
    }
  }, []);

  const retry = useCallback((path: string, autoEdit: boolean, trustedFingerprint: string | undefined, chatKey = path) => {
    const chat = chats[chatKey];
    const last = chat?.messages.at(-1);
    if (last?.role === "assistant" && last.status === "error" && !last.local && chat.lastTurn) {
      send(path, chat.lastTurn, autoEdit, trustedFingerprint, true, undefined, chatKey);
    }
  }, [chats, send]);

  const removeChat = useCallback((key: string) => {
    if ([...turns.current.values()].some((turn) => turn.key === key)) return;
    setChats((current) => { const next = { ...current }; delete next[key]; return next; });
  }, []);

  return { chats, send, stop, retry, removeChat };
}
