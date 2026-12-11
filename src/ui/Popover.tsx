import { useRef, type ReactNode } from "react";

// Panel emergente anclado sobre su botón (popover nativo: Esc y clic fuera lo cierran).
export function Popover({ id, label, trigger, disabled, onOpen, children }: { id: string; label: string; trigger: ReactNode; disabled?: boolean; onOpen?: () => void; children: (close: () => void) => ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  return (
    <>
      <button ref={button} type="button" className="tray-meta" disabled={disabled} popoverTarget={id} aria-label={label}>{trigger}</button>
      <div ref={pop} id={id} popover="auto" className="model-pop model-picker"
        onBeforeToggle={(e) => {
          if (e.newState !== "open") return;
          const r = button.current!.getBoundingClientRect();
          pop.current!.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 348))}px`;
          pop.current!.style.bottom = `${innerHeight - r.top + 8}px`;
          onOpen?.();
        }}>
        {children(() => pop.current?.hidePopover())}
      </div>
    </>
  );
}
