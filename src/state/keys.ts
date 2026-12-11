// Atajos de teclado: "Mod" es Ctrl (en Mac, Cmd). Los cambios del usuario se guardan en prefs.keys.
import { COMMANDS, type Prefs } from "./prefs";

export type CommandId = keyof typeof COMMANDS;
const isMac = () => /Mac/.test(navigator.platform);

export const comboOf = (prefs: Pick<Prefs, "keys">, id: CommandId) => prefs.keys[id] ?? COMMANDS[id].keys;

export function matches(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">, combo: string) {
  const parts = combo.replace("Mod", isMac() ? "Meta" : "Ctrl").split("+");
  const mods = new Set(parts.slice(0, -1));
  return e.key.toLowerCase() === parts[parts.length - 1].toLowerCase()
    && mods.has("Ctrl") === e.ctrlKey && mods.has("Meta") === e.metaKey && mods.has("Shift") === e.shiftKey && mods.has("Alt") === e.altKey;
}

/** Combinación a partir de una pulsación; null si es solo un modificador o no lleva Ctrl/Cmd/Alt. */
export function comboFrom(e: KeyboardEvent): string | null {
  if (["Control", "Meta", "Shift", "Alt"].includes(e.key)) return null;
  const mod = isMac() ? e.metaKey : e.ctrlKey;
  if (!mod && !e.altKey && !(e.ctrlKey && isMac())) return null;
  return [mod && "Mod", e.ctrlKey && isMac() && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.key.length === 1 ? e.key.toUpperCase() : e.key].filter(Boolean).join("+");
}

/** Teclas a mostrar como keycaps. */
export const caps = (combo: string) => combo.split("+").map((p) => (p === "Mod" ? (isMac() ? "⌘" : "Ctrl") : p === "Shift" ? "⇧" : p === "Alt" ? (isMac() ? "⌥" : "Alt") : p));
