import { t } from "@/state/i18n";
// Proyectos recientes y proyecto abierto, guardados en localStorage.
export type Project = { name: string; path: string; openedAt: number };

const RECENT = "phobos.projects";
const CURRENT = "phobos.current";
const GRAPH = "phobos.graph.auto";

export function addRecent(list: Project[], p: Project, max = 8): Project[] {
  return [p, ...list.filter((x) => x.path !== p.path)].slice(0, max);
}

function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? "") ?? fallback; } catch { return fallback; }
}

export const loadRecent = () => read<Project[]>(RECENT, []);
export const loadCurrent = () => read<Project | null>(CURRENT, null);

export const graphAfterTurn = (path: string) => read<Record<string, boolean>>(GRAPH, {})[path] === true;
export function setGraphAfterTurn(path: string, enabled: boolean) {
  const previous = read<Record<string, boolean>>(GRAPH, {});
  localStorage.setItem(GRAPH, JSON.stringify({ ...previous, [path]: enabled }));
}

export function openProject(path: string): { current: Project; recent: Project[] } {
  const current = { name: path.split("/").filter(Boolean).pop() ?? path, path, openedAt: Date.now() };
  const recent = addRecent(loadRecent(), current);
  localStorage.setItem(RECENT, JSON.stringify(recent));
  localStorage.setItem(CURRENT, JSON.stringify(current));
  return { current, recent };
}


export function timeAgo(then: number, now = Date.now()): string {
  const m = Math.floor((now - then) / 60000);
  if (m < 1) return t("Just now");
  if (m < 60) return t("{0}m ago", m);
  const h = Math.floor(m / 60);
  if (h < 24) return t("{0}h ago", h);
  return h < 48 ? t("Yesterday") : t("{0}d ago", Math.floor(h / 24));
}

/** Ruta con ~ en lugar del home del usuario. */
export const tildePath = (path: string, user: string) => path.replace(new RegExp(`^/home/${user}(?=/|$)`), "~");

// Ruta → huella de su configuración al confiar. Si la configuración cambia, deja de valer.
const TRUSTED = "phobos.trust";
export const loadTrusted = () => read<Record<string, string>>(TRUSTED, {});
export function trustProject(path: string, fingerprint: string): Record<string, string> {
  const map = { ...loadTrusted(), [path]: fingerprint };
  localStorage.setItem(TRUSTED, JSON.stringify(map));
  return map;
}
