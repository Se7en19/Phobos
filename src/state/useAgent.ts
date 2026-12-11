import { useCallback, useEffect, useRef, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { startTurn as ipcStart, stopTurn } from "../ipc";
import { applyEvent, emptyChat, startTurn, turnInput, type AgentEvent, type ChatState, type TurnRequest } from "./chat";
import { graphAfterTurn } from "./projects";

type Envelope = AgentEvent & { turn_id: string };

/** Un chat por proyecto, que sobrevive a cambiar de pantalla mientras la app está abierta. */
export function useAgent() {
  const [chats, setChats] = useState<Record<string, ChatState>>({});
  const turns = useRef(new Map<string, { path: string; stopped: boolean }>());
  const listener = useRef<Promise<UnlistenFn> | null>(null);

  useEffect(() => {
    let active = true;
    const off = listen<Envelope>("agent-event", ({ payload }) => {
      const turn = turns.current.get(payload.turn_id);
      if (!active || !turn) return;
      if (payload.kind === "done") turns.current.delete(payload.turn_id);
      const { path } = turn;
      setChats((c) => c[path]?.turnId === payload.turn_id ? { ...c, [path]: applyEvent(c[path], payload) } : c);
    });
    listener.current = off;
    return () => { active = false; off.then((f) => f(), () => {}); };
  }, []);

  const send = useCallback(async (path: string, request: TurnRequest, autoEdit: boolean, trustedFingerprint?: string, retry = false) => {
    if ([...turns.current.values()].some((turn) => turn.path === path)) return;
    const chat = chats[path] ?? emptyChat;
    const { prompt, sessionId } = turnInput(chat, request, retry);
    const turnId = crypto.randomUUID();
    const turn = { path, stopped: false };
    turns.current.set(turnId, turn);
    setChats((c) => ({ ...c, [path]: startTurn(c[path] ?? emptyChat, request, turnId) }));
    try {
      if (!listener.current) throw new Error("Chat is still starting");
      await listener.current;
      if (turn.stopped) throw new Error("Turn stopped");
      await ipcStart({ turnId, projectPath: path, provider: request.provider, model: request.model, prompt, sessionId, autoEdit, trustedFingerprint, skill: request.skill, graphAfterTurn: graphAfterTurn(path) });
      if (turn.stopped) await stopTurn(turnId);
    } catch (e) {
      turns.current.delete(turnId);
      setChats((c) => c[path]?.turnId === turnId ? { ...c, [path]: applyEvent(c[path], { kind: "done", ok: false, error: String(e), cost_usd: null, duration_ms: null }) } : c);
    }
  }, [chats]);

  const stop = useCallback((path: string) => {
    const id = chats[path]?.turnId;
    const turn = id ? turns.current.get(id) : undefined;
    if (id && turn) {
      turn.stopped = true;
      void stopTurn(id).catch(() => {});
    }
  }, [chats]);

  const retry = useCallback((path: string, autoEdit: boolean, trustedFingerprint: string | undefined) => {
    const chat = chats[path];
    const last = chat?.messages.at(-1);
    if (last?.role === "assistant" && last.status === "error" && chat.lastTurn) {
      send(path, chat.lastTurn, autoEdit, trustedFingerprint, true);
    }
  }, [chats, send]);

  return { chats, send, stop, retry };
}
