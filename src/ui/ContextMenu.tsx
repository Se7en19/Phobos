import { t } from "@/state/i18n";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { toast } from "./toast";
import type { MenuItem } from "./Menu";

/**
 * Menú contextual (clic derecho, o clic con dos dedos en el touchpad). Cada superficie llama a
 * `openContextMenu` con sus propias acciones; el anfitrión dibuja un solo menú a la vez con
 * popover nativo (Esc y clic fuera lo cierran por script). Lo que nadie personaliza cae en `fallback`.
 */
export type ContextItem = MenuItem & { separator?: boolean };
type Open = { x: number; y: number; items: ContextItem[] } | null;

let state: Open = null;
const listeners = new Set<() => void>();
const set = (next: Open) => { state = next; listeners.forEach((l) => l()); };

export function openContextMenu(e: { clientX: number; clientY: number; preventDefault: () => void; stopPropagation?: () => void }, items: ContextItem[]) {
  e.preventDefault();
  // The innermost surface wins: a row's menu must not be replaced by its list's.
  e.stopPropagation?.();
  if (items.length) set({ x: e.clientX, y: e.clientY, items });
}

export const selectedText = () => window.getSelection()?.toString() ?? "";

export function copyText(text: string) {
  navigator.clipboard.writeText(text).then(() => toast(t("Copied"), "ok", "copy"), () => toast(t("Could not copy"), "error"));
}

/** "Copy selection" first, when the user has text selected; the rest of the items follow. */
export const withSelection = (items: ContextItem[]): ContextItem[] => {
  const text = selectedText();
  return text.trim() ? [{ label: t("Copy selection"), hint: "Ctrl+C", onSelect: () => copyText(text) }, ...items.map((it, n) => (n === 0 ? { ...it, separator: true } : it))] : items;
};

type Field = HTMLInputElement | HTMLTextAreaElement;
const TEXT_INPUT = /^(text|search|url|email|tel|password|number|)$/;

function fieldItems(field: Field): ContextItem[] {
  const start = field.selectionStart ?? 0, end = field.selectionEnd ?? 0;
  const picked = field.value.slice(start, end);
  const readonly = field.readOnly || field.disabled;
  // The menu closes first and focus returns to the field; restore its selection before acting.
  const act = (run: () => void) => () => { field.focus(); field.setSelectionRange(start, end); run(); };
  return [
    { label: t("Cut"), hint: "Ctrl+X", disabled: readonly || !picked, onSelect: act(() => { copyText(picked); document.execCommand("delete"); }) },
    { label: t("Copy"), hint: "Ctrl+C", disabled: !picked, onSelect: act(() => copyText(picked)) },
    { label: t("Paste"), hint: "Ctrl+V", disabled: readonly, onSelect: act(() => void navigator.clipboard.readText().then((text) => document.execCommand("insertText", false, text), () => toast(t("Could not paste"), "error"))) },
    { label: t("Select all"), hint: "Ctrl+A", separator: true, disabled: !field.value, onSelect: () => { field.focus(); field.select(); } },
  ];
}

/** Anything no surface claimed: text fields get edit actions, selected text gets Copy, the rest gets no browser menu. */
function fallback(e: MouseEvent) {
  if (e.defaultPrevented) return;
  const target = e.target instanceof Element ? e.target : null;
  // Monaco draws its own menu (with "Ask Phobos").
  if (target?.closest(".monaco-editor")) return;
  const field = target?.closest<Field>("input, textarea");
  if (field && typeof field.selectionStart === "number" && TEXT_INPUT.test((field as HTMLInputElement).type ?? "")) {
    openContextMenu(e, fieldItems(field));
    return;
  }
  const text = selectedText();
  if (text.trim()) { openContextMenu(e, [{ label: t("Copy"), hint: "Ctrl+C", onSelect: () => copyText(text) }]); return; }
  // Keep the webview's Inspect menu while developing; in a release it only offers Reload and Back.
  if (!import.meta.env.DEV) e.preventDefault();
}

export function ContextMenuHost() {
  const open = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.addEventListener("contextmenu", fallback);
    return () => document.removeEventListener("contextmenu", fallback);
  }, []);

  // popover="manual": with "auto", the mouse-up that ends the right click counts as a click outside and closes the menu at once.
  useEffect(() => {
    const el = menu.current;
    if (!el) return;
    if (!open) { if (el.matches(":popover-open")) el.hidePopover(); return; }
    const before = document.activeElement as HTMLElement | null;
    if (!el.matches(":popover-open")) el.showPopover();
    el.style.left = `${Math.max(8, Math.min(open.x, innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(open.y, innerHeight - el.offsetHeight - 8))}px`;
    el.querySelector<HTMLButtonElement>("[role=menuitem]:not(:disabled)")?.focus();
    const close = () => set(null);
    const away = (e: Event) => { if (!el.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); close(); } };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
    addEventListener("blur", close);
    addEventListener("resize", close);
    document.addEventListener("scroll", away, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
      removeEventListener("blur", close);
      removeEventListener("resize", close);
      document.removeEventListener("scroll", away, true);
      if (el.contains(document.activeElement) || document.activeElement === document.body) before?.focus?.();
    };
  }, [open]);

  const buttons = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ?? [])];
  function onKeyDown(e: React.KeyboardEvent) {
    const list = buttons();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (next === undefined || !list.length) return;
    e.preventDefault();
    list[(next + list.length) % list.length]?.focus();
  }

  return (
    <div ref={menu} popover="manual" role="menu" aria-label={t("Context menu")} className="ctx-menu" onKeyDown={onKeyDown}
      // A second right click on the menu itself must not open the browser's menu.
      onContextMenu={(e) => e.preventDefault()}>
      {open?.items.map((it, n) => (
        <span key={it.label} style={{ display: "contents" }}>
          {(it.separator || (it.danger && n > 0)) && <hr aria-hidden="true" className="menu-sep" style={{ border: 0 }} />}
          <button type="button" role="menuitem" disabled={it.disabled} className={`menu-item${it.danger ? " is-danger" : ""}`}
            onPointerMove={(e) => e.currentTarget.focus()}
            onClick={() => { set(null); it.onSelect(); }}>
            <span>{it.label}</span>
            {it.hint && <span aria-hidden="true" className="font-mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>{it.hint}</span>}
          </button>
        </span>
      ))}
    </div>
  );
}
