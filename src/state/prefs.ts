import { resolveLocale, setLanguage } from "./i18n";
import { useSyncExternalStore } from "react";
// Preferencias de apariencia, guardadas en localStorage.
export type ThemePref = "system" | "light" | "dark";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max" | "ultra" | "persistent";
export type ModelPref = { model: string; effort?: Effort };
export const EFFORTS: Record<"claude" | "codex" | "opencode" | "command", Effort[]> = {
  claude: ["low", "medium", "high", "xhigh", "max"], codex: ["low", "medium", "high", "xhigh"], opencode: [], command: [],
};
export type Prefs = {
  theme: ThemePref; accent: string | null; reduceMotion: boolean;
  density: "comfortable" | "compact"; sidebar: "left" | "right";
  launchAnimation: boolean; openLast: boolean; startMode: "chat" | "editor";
  locale: string; timeFormat: "system" | "12h" | "24h";
  profileName: string;
  personalRules?: string;
  personalMcp?: string;
  /** "provider" ids; el modelo y el esfuerzo salen de `models`. */
  defaultChat: string;
  models: Record<string, ModelPref>;
  /** Lo último que se dejó en el compositor: agente, modo automático y modelo de cada agente. Vale para todos los chats. */
  composer?: { provider?: string; auto?: boolean; models?: Record<string, string> };
  favoriteModels?: string[];
  modelEfforts?: Record<string, Effort>;
  editorFont: string; fontSize: number; shell: string; scrollback: number;
  keys: Record<string, string>;
  verbose: boolean; projectsFolder: string;
};

export const COMMANDS = {
  mode: { label: "Switch Chat / Editor mode", keys: "Mod+Shift+M" },
  terminal: { label: "Toggle integrated terminal", keys: "Ctrl+`" },
} as const;

const KEY = "phobos.prefs";
const DEFAULTS: Prefs = {
  theme: "system", accent: null, reduceMotion: false, density: "comfortable", sidebar: "left",
  launchAnimation: true, openLast: true, startMode: "chat", locale: "es-MX", timeFormat: "system",
  profileName: "", defaultChat: "claude", models: {},
  editorFont: "JetBrains Mono", fontSize: 13, shell: "", scrollback: 10000, keys: {}, verbose: false, projectsFolder: "",
};
const systemDark = () => matchMedia("(prefers-color-scheme: dark)");

export function resolveTheme(pref: ThemePref, isSystemDark: boolean): "light" | "dark" {
  return pref === "system" ? (isSystemDark ? "dark" : "light") : pref;
}

// Only migrate an unchanged copy. An empty preference is an explicit opt-out.
export function importedPreference(current: string | undefined, next: string, previous: string | null | undefined, firstImport: boolean) {
  if (current === undefined && firstImport) return next;
  return current && current === previous ? next : current;
}

export function loadPrefs(): Prefs {
  try {
    const prefs: Prefs = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    if (prefs.locale !== "system") prefs.locale = resolveLocale(prefs.locale);
    return prefs;
  } catch {
    return DEFAULTS;
  }
}

const listeners = new Set<() => void>();
export function savePrefs(p: Prefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* sin persistencia, se aplica igual */ }
  applyPrefs(p);
  listeners.forEach((l) => l());
}
export const updatePrefs = (patch: Partial<Prefs>) => savePrefs({ ...loadPrefs(), ...patch });
export const resetPrefs = () => { localStorage.removeItem(KEY); applyPrefs(DEFAULTS); listeners.forEach((l) => l()); };

/** Preferencias vivas: cualquier pantalla que guarde cambios refresca a las demás. */
export function usePrefs(): Prefs {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, snapshot);
}
let cached = { raw: "", value: DEFAULTS };
function snapshot(): Prefs {
  const raw = localStorage.getItem(KEY) ?? "";
  if (raw !== cached.raw) cached = { raw, value: loadPrefs() };
  return cached.value;
}

export function applyPrefs(p: Prefs) {
  setLanguage(p.locale);
  const root = document.documentElement;
  const theme = resolveTheme(p.theme, systemDark().matches);
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  // ponytail: el acento elegido se usa igual en ambos temas; ajustar contraste por tema si se nota
  if (p.accent) {
    root.style.setProperty("--accent", p.accent);
    root.style.setProperty("--accent-hover", p.accent);
  } else {
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-hover");
  }
  root.toggleAttribute("data-reduce-motion", p.reduceMotion);
  root.dataset.density = p.density;
  root.dataset.sidebar = p.sidebar;
}

// Con "System", seguir los cambios del sistema en caliente.
export function watchSystemTheme() {
  systemDark().addEventListener("change", () => applyPrefs(loadPrefs()));
}
