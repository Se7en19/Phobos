// Historial de turnos terminados, para la gráfica de uso. Solo se guardan 30 días.
import { useSyncExternalStore } from "react";
import type { ProviderId } from "../ipc";

export type Turn = { ts: number; provider: ProviderId; ok: boolean; costUsd?: number; durationMs?: number };
const KEY = "phobos.usage";
const DAY = 86_400_000;
const listeners = new Set<() => void>();
let turns: Turn[] = read();

function read(): Turn[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((t) => t && typeof t.ts === "number" && typeof t.provider === "string") : [];
  } catch { return []; }
}
function commit(next: Turn[]) {
  turns = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* sin persistencia */ }
  listeners.forEach((l) => l());
}

export const recordTurn = (turn: Turn) => commit([...turns, turn].filter((t) => t.ts > Date.now() - 30 * DAY));
export const clearUsage = () => commit([]);
export const useUsage = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => turns);

/** Turnos por día de los últimos 7 días (el último elemento es hoy), por proveedor. */
export function lastWeek(all: Turn[], now = Date.now()) {
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => start.getTime() - (6 - i) * DAY);
  return days.map((day) => {
    const counts: Partial<Record<ProviderId, number>> = {};
    for (const t of all) if (t.ts >= day && t.ts < day + DAY) counts[t.provider] = (counts[t.provider] ?? 0) + 1;
    return { day, counts };
  });
}
