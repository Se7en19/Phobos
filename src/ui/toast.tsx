import { t } from "@/state/i18n";
// Avisos breves abajo a la derecha (diseño "Toasts & Confirmation Dialogs" de Stitch).
import { useSyncExternalStore } from "react";
import { Icon } from "./Icon";
import type { IconName } from "./icons";

type Toast = { id: number; text: string; kind: "ok" | "error"; icon: IconName };
let toasts: Toast[] = [];
let next = 1;
const listeners = new Set<() => void>();
const emit = (list: Toast[]) => { toasts = list; listeners.forEach((l) => l()); };

export function toast(text: string, kind: "ok" | "error" = "ok", icon?: IconName) {
  const id = next++;
  emit([...toasts.slice(-3), { id, text, kind, icon: icon ?? (kind === "error" ? "alert-circle" : "check") }]);
  setTimeout(() => emit(toasts.filter((t) => t.id !== id)), kind === "error" ? 6000 : 2500);
}

export function Toasts() {
  const list = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => toasts);
  return (
    <aside aria-label={t("Notifications")} role="status" style={{ position: "fixed", right: 24, bottom: 24, display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-end", zIndex: 50, pointerEvents: "none" }}>
      {list.map((t) => <div key={t.id} className={`toast${t.kind === "error" ? " toast-error" : ""}`}><Icon name={t.icon} /><span>{t.text}</span></div>)}
    </aside>
  );
}
