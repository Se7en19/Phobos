// Preferencias de apariencia, guardadas en localStorage.
export type ThemePref = "system" | "light" | "dark";
export type Prefs = { theme: ThemePref; accent: string | null; reduceMotion: boolean };

const KEY = "phobos.prefs";
const DEFAULTS: Prefs = { theme: "system", accent: null, reduceMotion: false };
const systemDark = () => matchMedia("(prefers-color-scheme: dark)");

export function resolveTheme(pref: ThemePref, isSystemDark: boolean): "light" | "dark" {
  return pref === "system" ? (isSystemDark ? "dark" : "light") : pref;
}

export function loadPrefs(): Prefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

export function savePrefs(p: Prefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* sin persistencia, se aplica igual */ }
  applyPrefs(p);
}

export function applyPrefs(p: Prefs) {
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
}

// Con "System", seguir los cambios del sistema en caliente.
export function watchSystemTheme() {
  systemDark().addEventListener("change", () => applyPrefs(loadPrefs()));
}
