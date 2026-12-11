// Fechas y horas según las preferencias de idioma y formato.
import { loadPrefs } from "./prefs";

// La interfaz está en inglés: sin elección, las fechas también (no mezclar con el idioma del sistema).
export const localeTag = () => { const l = loadPrefs().locale; return l === "system" ? undefined : l || "en-US"; };
const locale = localeTag;
const hour12 = () => { const f = loadPrefs().timeFormat; return f === "system" ? undefined : f === "12h"; };

export const clock = (ms: number, withMs = false) =>
  new Date(ms).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: hour12(), ...(withMs ? { fractionalSecondDigits: 3 } : {}) });

export const weekday = (ms: number) => new Date(ms).toLocaleDateString(locale(), { weekday: "short" });
