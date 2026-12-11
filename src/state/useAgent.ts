import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { startTurn as ipcStart, stopTurn } from "../ipc";
import { applyEvent, emptyChat, lastPrompt, startTurn, type AgentEvent, type ChatState } from "./chat";

type Envelope = AgentEvent & { turn_id: string };

/** Un chat por proyecto, que sobrevive a cambiar de pantalla mientras la app está abierta. */
export function useAgent() {
  const [chats, setChats] = useState<Record<string, ChatState>>({});
  const turnProject = useRef(new Map<string, string>());

  useEffect(() => {
    const off = listen<Envelope>("agent-event", ({ payload }) => {
      const path = turnProject.current.get(payload.turn_id);
      if (!path) return;
      if (payload.kind === "done") turnProject.current.delete(payload.turn_id);
      setChats((c) => ({ ...c, [path]: applyEvent(c[path] ?? emptyChat, payload) }));
    });
    return () => { off.then((f) => f()); };
  }, []);

  const send = useCallback(async (path: string, prompt: string, autoEdit: boolean, trustedFingerprint: string | undefined, sessionId?: string) => {
    const turnId = crypto.randomUUID();
    turnProject.current.set(turnId, path);
    setChats((c) => ({ ...c, [path]: startTurn(c[path] ?? emptyChat, prompt, turnId) }));
    try {
      await ipcStart({ turnId, projectPath: path, prompt, sessionId, autoEdit, trustedFingerprint });
    } catch (e) {
      turnProject.current.delete(turnId);
      setChats((c) => ({ ...c, [path]: applyEvent(c[path] ?? emptyChat, { kind: "done", ok: false, error: String(e), cost_usd: null, duration_ms: null }) }));
    }
  }, []);

  const stop = useCallback((path: string) => {
    const id = chats[path]?.turnId;
    if (id) stopTurn(id);
  }, [chats]);

  const retry = useCallback((path: string, autoEdit: boolean, trustedFingerprint: string | undefined) => {
    const c = chats[path];
    const p = c && lastPrompt(c);
    if (p) send(path, p, autoEdit, trustedFingerprint, c.sessionId);
  }, [chats, send]);

  return { chats, send, stop, retry };
}
