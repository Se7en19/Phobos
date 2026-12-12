import { useRef, type ReactNode } from "react";

// Panel emergente nativo. Esc y clic fuera lo cierran.
export function Popover({ id, label, trigger, disabled, align, width = 340, onOpen, onLeave, children }: {
  id: string; label: string; trigger: ReactNode; disabled?: boolean; align?: "start" | "end"; width?: number;
  onOpen?: () => void; onLeave?: () => void; children: (close: () => void) => ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  function place() {
    const r = button.current!.getBoundingClientRect();
    const panel = pop.current!;
    const left = Math.max(8, Math.min(align === "end" ? r.right - width : r.left, innerWidth - width - 8));
    const bottom = Math.max(8, Math.min(innerHeight - r.top + 8, innerHeight - 215));
    panel.style.left = `${left}px`;
    panel.style.width = `min(${width}px, 100vw - 16px)`;
    panel.style.bottom = `${bottom}px`;
    panel.style.maxHeight = `${innerHeight - bottom - 8}px`;
    panel.dataset.side = left + width + 166 < innerWidth ? "right" : left >= 166 ? "left" : "inside";
  }
  return (
    <>
      <button ref={button} type="button" className="tray-meta" disabled={disabled} popoverTarget={id} aria-label={label}>{trigger}</button>
      <div ref={pop} id={id} popover="auto" className="model-pop model-picker" onMouseLeave={onLeave}
        onBeforeToggle={(e) => {
          if (e.newState === "open") { place(); onOpen?.(); }
        }}>
        {children(() => pop.current?.hidePopover())}
      </div>
    </>
  );
}
