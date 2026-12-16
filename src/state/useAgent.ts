import { t, translateError } from "@/state/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { startTurn as ipcStart, stopTurn, steerTurn, gitCommitPush, graphStatus, refreshGraph } from "../ipc";
import { applyEvent, emptyChat, freshSession, mapLine, loadChats, saveChats, startTurn, turnInput, nextFollowUp, canSteer, type AgentEvent, type ChatState, type TurnRequest } from "./chat";
import { graphAfterTurn } from "./projects";
import { debug, log } from "./log";
import { recordTurn } from "./usage";
import { providerNames, type AgentAccess, type ProviderId } from "../ipc";
import { toast } from "../ui/toast";
import { gitPublishRequest } from "./git";
import { loadPrefs } from "./prefs";

type Envelope = AgentEvent & { turn_id: string };

export function useAgent() {
  const [chats, setChats] = useState<Record<string, ChatState>>(loadChats);
  const [doctor, setDoctor] = useState(false);
  const [usageProvider, setUsageProvider] = useState<ProviderId>();
  const turns = useRef(new Map<string, { key: string; path: string; stopped: boolean; provider: ProviderId; model?: string; git?: boolean }>());
  const listener = useRef<Promise<UnlistenFn> | null>(null);
  const chatsRef = useRef(chats);
  const storageFailed = useRef(false);
  chatsRef.current = chats;

  const persist = useCallback((value: Record<string, ChatState>) => {
    if (saveChats(value)) storageFailed.current = false;
    else if (!storageFailed.current) { storageFailed.current = true; toast(t("Could not save chat history. Check available storage."), "error"); }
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
      const event = payload.kind === "done" && (turn.stopped || payload.error)
        ? { ...payload, ok: false, error: turn.stopped ? t("Turn stopped") : translateError(payload.error) }
        : payload;
      if (payload.kind === "done") {
        turns.current.delete(payload.turn_id);
        const done = event as Extract<AgentEvent, { kind: "done" }>;
        recordTurn({ ts: Date.now(), provider: turn.provider, model: turn.model, tokens: done.tokens, ok: done.ok, costUsd: done.cost_usd ?? undefined, durationMs: done.duration_ms ?? undefined });
        log(done.ok ? "info" : "error", `${providerNames[turn.provider]}: turn ${done.ok ? "finished" : `failed: ${done.error ?? "unknown error"}`}`);
      } else if (payload.kind === "tool") debug(`${providerNames[turn.provider]} tool ${payload.name}: ${payload.summary}`);
      setChats((c) => c[key]?.turnId === payload.turn_id ? { ...c, [key]: applyEvent(c[key], event) } : c);
    });
    listener.current = off;
    return () => { active = false; off.then((f) => f(), () => {}); };
  }, []);

  const send = useCallback(async (path: string, request: TurnRequest, access: AgentAccess, trustedFingerprint?: string, retry = false, chatKey = path, followUpId?: string) => {
    const key = chatKey;
    const chat = chatsRef.current[key] ?? emptyChat;
    const local = !retry && !followUpId && !request.shown?.files.length && !request.images?.length ? (request.shown?.text ?? request.prompt).trim() : "";
    if (local === "/doctor") { setDoctor(true); return; }
    if (local === "/usage") { setUsageProvider(request.provider); return; }
    const git = gitPublishRequest(local);
    if (git && [...turns.current.values()].some((turn) => turn.path === path)) {
      toast(t("Wait for the active project turn to finish before running Git."), "error");
      return;
    }
    const live = !retry && !followUpId && !git && canSteer(chat, request)
      ? [...turns.current].find(([, turn]) => turn.key === key && turn.provider === "claude" && !turn.stopped) : undefined;
    if (live) {
      const item = { id: crypto.randomUUID(), request, access, trustedFingerprint };
      setChats((current) => current[key] ? { ...current, [key]: { ...current[key], steers: [...(current[key].steers ?? []), item] } } : current);
      try {
        await steerTurn(live[0], item.id, request.prompt, request.images);
      } catch {
        // El turno ya estaba terminando: espera en la cola.
        setChats((current) => {
          const previous = current[key];
          if (!previous?.steers?.some((steer) => steer.id === item.id)) return current;
          return { ...current, [key]: { ...previous, steers: previous.steers.filter((steer) => steer.id !== item.id), followUps: [...(previous.followUps ?? []), item] } };
        });
      }
      return;
    }
    const running = !!chat.turnId || [...turns.current.values()].some((turn) => turn.key === key);
    if (running || (!followUpId && !retry && !git && chat.followUps?.length)) {
      if (retry || followUpId || git) return;
      const item = { id: crypto.randomUUID(), request, access, trustedFingerprint };
      setChats((current) => {
        const previous = current[key] ?? emptyChat;
        return { ...current, [key]: { ...previous, projectPath: path, followUps: [...(previous.followUps ?? []), item] } };
      });
      return;
    }
    if (git) {
      const turnId = crypto.randomUUID();
      const turn = { key, path, stopped: false, provider: request.provider, git: true };
      turns.current.set(turnId, turn);
      setChats((c) => {
        const previous = c[key] ?? emptyChat;
        return { ...c, [key]: { ...startTurn(previous, request, turnId, "git"), sessionId: previous.sessionId, lastTurn: previous.lastTurn, projectPath: path, updatedAt: Date.now() } };
      });
      try {
        const text = await gitCommitPush(path, git.message, git.push);
        setChats((c) => c[key]?.turnId === turnId ? { ...c, [key]: applyEvent(applyEvent(c[key], { kind: "text", text }), { kind: "done", ok: !turn.stopped, error: turn.stopped ? t("Turn stopped") : null, cost_usd: null, duration_ms: null }) } : c);
      } catch (e) {
        setChats((c) => c[key]?.turnId === turnId ? { ...c, [key]: applyEvent(c[key], { kind: "done", ok: false, error: turn.stopped ? t("Turn stopped") : String(e), cost_usd: null, duration_ms: null }) } : c);
      } finally { turns.current.delete(turnId); }
      return;
    }
    const { prompt, history, sessionId } = turnInput(chat, request, retry);
    const turnId = crypto.randomUUID();
    const turn = { key, path, stopped: false, provider: request.provider, model: request.model };
    log("info", `${providerNames[request.provider]}: turn started${request.model ? ` with ${request.model}` : ""}`);
    turns.current.set(turnId, turn);
    setChats((c) => ({ ...c, [key]: { ...startTurn(c[key] ?? emptyChat, request, turnId, undefined, followUpId), projectPath: path, updatedAt: Date.now() } }));
    try {
      if (!listener.current) throw new Error(t("Chat is still starting"));
      await listener.current;
      if (turn.stopped) throw new Error(t("Turn stopped"));
      const prefs = loadPrefs();
      // Una sesión nueva con resumen también recibe cómo orientarse en el código.
      const hubs = history ? await graphStatus(path).then((status) => status.snapshot?.hubs.slice(0, 5).map((hub) => hub.file) ?? [], () => []) : [];
      await ipcStart({ turnId, projectPath: path, provider: request.provider, model: request.model, effort: request.effort, prompt, history: history && `${history}\n\n${mapLine(hubs)}`, sessionId, access, trustedFingerprint, skill: request.skill, personalRules: prefs.personalRules, personalMcp: prefs.personalMcp, graphAfterTurn: graphAfterTurn(path), images: request.images });
      if (turn.stopped) await stopTurn(turnId);
    } catch (e) {
      turns.current.delete(turnId);
      const error = turn.stopped ? t("Turn stopped") : String(e);
      log(turn.stopped ? "warn" : "error", `${providerNames[request.provider]}: ${error}`);
      setChats((c) => c[key]?.turnId === turnId ? { ...c, [key]: applyEvent(c[key], { kind: "done", ok: false, error, cost_usd: null, duration_ms: null }) } : c);
    }
  }, []);

  useEffect(() => {
    for (const [key, chat] of Object.entries(chats)) {
      const message = nextFollowUp(chat);
      if (message && chat.projectPath) {
        void send(chat.projectPath, message.request, message.access, message.trustedFingerprint, false, key, message.id);
      }
    }
  }, [chats, send]);

  const removeFollowUp = useCallback((key: string, id: string) => {
    setChats((current) => {
      const chat = current[key];
      if (!chat?.followUps?.some((item) => item.id === id)) return current;
      const followUps = chat.followUps.filter((item) => item.id !== id);
      return { ...current, [key]: { ...chat, followUps, followUpsPaused: !!followUps.length && chat.followUpsPaused } };
    });
  }, []);

  const resumeFollowUps = useCallback((key: string) => {
    setChats((current) => current[key]?.followUpsPaused ? { ...current, [key]: { ...current[key], followUpsPaused: false } } : current);
  }, []);

  const fresh = useCallback((key: string) => {
    // Quien usa el grafo lo quiere al día cuando empieza la sesión nueva.
    const path = chatsRef.current[key]?.projectPath;
    if (path && graphAfterTurn(path)) void refreshGraph(path).catch(() => {});
    setChats((current) => current[key] && !current[key].turnId ? { ...current, [key]: freshSession(current[key]) } : current);
  }, []);

  const stop = useCallback((key: string) => {
    const entry = [...turns.current].find(([, turn]) => turn.key === key);
    if (entry && !entry[1].git) {
      const [id, turn] = entry;
      turn.stopped = true;
      void stopTurn(id).catch(() => {});
    }
  }, []);

  const retry = useCallback((path: string, access: AgentAccess, trustedFingerprint: string | undefined, chatKey = path) => {
    const chat = chats[chatKey];
    const last = chat?.messages.at(-1);
    if (last?.role === "assistant" && last.status === "error" && !last.local && chat.lastTurn) {
      send(path, chat.lastTurn, access, trustedFingerprint, true, chatKey);
    }
  }, [chats, send]);

  const removeChat = useCallback((key: string) => {
    if ([...turns.current.values()].some((turn) => turn.key === key)) return;
    setChats((current) => { const next = { ...current }; delete next[key]; return next; });
  }, []);

  return { doctor, closeDoctor: () => setDoctor(false), chats, send, stop, retry, fresh, removeChat, removeFollowUp, resumeFollowUps, usageProvider, closeUsage: () => setUsageProvider(undefined) };
}
