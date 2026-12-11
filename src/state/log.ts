// Registro local de diagnóstico: las últimas entradas quedan en localStorage.
import { useSyncExternalStore } from "react";
import { loadPrefs } from "./prefs";

export type Level = "info" | "warn" | "error";
export type Entry = { ts: number; level: Level; text: string };
const KEY = "phobos.log";
const MAX = 300;
const listeners = new Set<() => void>();
let entries: Entry[] = read();

function read(): Entry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((e) => e && typeof e.text === "string" && ["info", "warn", "error"].includes(e.level)).slice(-MAX) : [];
  } catch { return []; }
}
function commit(next: Entry[]) {
  entries = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* sin persistencia */ }
  listeners.forEach((l) => l());
}

export const log = (level: Level, text: string) => commit([...entries, { ts: Date.now(), level, text: text.slice(0, 400) }].slice(-MAX));
/** Entradas de depuración: solo si "Verbose logging" está activo. */
export const debug = (text: string) => { if (loadPrefs().verbose) log("info", `debug: ${text}`); };
export const clearLog = () => commit([]);
export const useLog = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => entries);
