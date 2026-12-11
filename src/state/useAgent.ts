import { useCallback, useEffect, useRef, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { startTurn as ipcStart, stopTurn } from "../ipc";
import { applyEvent, emptyChat, loadChats, saveChats, startTurn, turnInput, type AgentEvent, type ChatState, type TurnRequest } from "./chat";
import { graphAfterTurn } from "./projects";
import { taskChatKey } from "./tasks";
import { debug, log } from "./log";
import { recordTurn } from "./usage";
import { providerNames, type ProviderId } from "../ipc";

type Envelope = AgentEvent & { turn_id: string };

export function useAgent() {
  const [chats, setChats] = useState<Record<string, ChatState>>(loadChats);
  const turns = useRef(new Map<string, { key: string; stopped: boolean; provider: ProviderId }>());
  const listener = useRef<Promise<UnlistenFn> | null>(null);

  useEffect(() => { if (!Object.values(chats).some((c) => c.turnId)) saveChats(chats); }, [chats]);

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

  const send = useCallback(async (path: string, request: TurnRequest, autoEdit: boolean, trustedFingerprint?: string, retry = false, taskId?: string) => {
    const key = taskId ? taskChatKey(taskId) : path;
    if ([...turns.current.values()].some((turn) => turn.key === key)) return;
    const chat = taskId ? emptyChat : chats[key] ?? emptyChat;
    const { prompt, sessionId } = turnInput(chat, request, retry);
    const turnId = crypto.randomUUID();
    const turn = { key, stopped: false, provider: request.provider };
    log("info", `${providerNames[request.provider]}: turn started${taskId ? " (board task)" : ""}${request.model ? ` with ${request.model}` : ""}`);
    turns.current.set(turnId, turn);
    setChats((c) => ({ ...c, [key]: startTurn(taskId ? emptyChat : c[key] ?? emptyChat, request, turnId) }));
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
    if (entry) {
      const [id, turn] = entry;
      turn.stopped = true;
      void stopTurn(id).catch(() => {});
    }
  }, []);

  const retry = useCallback((path: string, autoEdit: boolean, trustedFingerprint: string | undefined) => {
    const chat = chats[path];
    const last = chat?.messages.at(-1);
    if (last?.role === "assistant" && last.status === "error" && chat.lastTurn) {
      send(path, chat.lastTurn, autoEdit, trustedFingerprint, true);
    }
  }, [chats, send]);

  return { chats, send, stop, retry };
}
