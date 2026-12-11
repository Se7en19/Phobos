import { useId, useRef, type ReactNode } from "react";

export type MenuItem = { label: string; hint?: string; danger?: boolean; disabled?: boolean; onSelect: () => void };

const anchored = () => CSS.supports("position-area", "block-end");

/**
 * Menú desplegable con popover nativo (Esc y clic fuera lo cierran solos).
 * WebKit no tiene focusgroup: flechas, Home y End van por script, con role=menu/menuitem.
 */
export function Menu({ label, items, extra, triggerContent, triggerClassName }: { label: string; items: MenuItem[]; extra?: ReactNode; triggerContent?: ReactNode; triggerClassName?: string }) {
  const id = useId().replace(/:/g, "");
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const byPointer = useRef(false);
  const anchorName = `--menu-${id}`;

  const buttons = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];

  function onToggle(e: React.ToggleEvent<HTMLDivElement>) {
    const open = e.newState === "open";
    trigger.current?.setAttribute("aria-expanded", String(open));
    if (!open) return;
    if (!anchored() && trigger.current && menu.current) {
      const r = trigger.current.getBoundingClientRect();
      menu.current.style.left = `${r.right - menu.current.offsetWidth}px`;
      menu.current.style.top = `${r.bottom + 6}px`;
    }
    if (!byPointer.current) buttons()[0]?.focus();
    byPointer.current = false;
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const list = buttons();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    list[(next + list.length) % list.length]?.focus();
  }

  function select(item: MenuItem) {
    item.onSelect();
    menu.current?.hidePopover();
    trigger.current?.focus();
  }

  return (
    <div className="menu-anchor">
      <button ref={trigger} type="button" className={triggerClassName ?? "btn btn-secondary"} aria-label={triggerContent ? label : undefined} aria-haspopup="menu" aria-expanded="false"
        popoverTarget={`m-${id}`} style={{ anchorName } as React.CSSProperties}
        onPointerDown={() => (byPointer.current = true)}
        onKeyDown={(e) => e.key === "ArrowDown" && (e.preventDefault(), trigger.current?.click())}>
        {triggerContent ?? label}
      </button>
      <div ref={menu} id={`m-${id}`} popover="auto" role="menu" aria-label={label} className="menu-popover"
        style={{ positionAnchor: anchorName } as React.CSSProperties} onToggle={onToggle} onKeyDown={onKeyDown}>
        {items.map((it, n) => (
          <span key={it.label} style={{ display: "contents" }}>
            {it.danger && n > 0 && <hr aria-hidden="true" className="menu-sep" style={{ border: 0 }} />}
            <button type="button" role="menuitem" disabled={it.disabled} className={`menu-item${it.danger ? " is-danger" : ""}`}
              onPointerMove={(e) => e.currentTarget.focus()} onClick={() => select(it)}>
              <span>{it.label}</span>
              {it.hint && <span aria-hidden="true" className="font-mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>{it.hint}</span>}
            </button>
          </span>
        ))}
        {extra}
      </div>
    </div>
  );
}
