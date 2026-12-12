import { t } from "@/state/i18n";
import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";

// Visor modal: "image" centra una imagen sobre fondo oscuro; "side" es un panel a la derecha.
// Esc, clic fuera y el botón cierran. WebKitGTK no tiene closedby ni overlay: la salida se anima
// con data-closing y después se llama a close().
export function Viewer({ kind, title, actions, onClose, children }: { kind: "image" | "side"; title: string; actions?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);

  async function close() {
    const d = ref.current;
    if (!d || d.hasAttribute("data-closing")) return;
    d.setAttribute("data-closing", "");
    const running = d.getAnimations({ subtree: true });
    if (running.length) await Promise.race([Promise.allSettled(running.map((a) => a.finished)), new Promise((r) => setTimeout(r, 400))]);
    d.close();
  }

  return (
    <dialog ref={ref} className={`viewer viewer-${kind}`} aria-label={title} onClose={onClose}
      onCancel={(e) => { e.preventDefault(); void close(); }}
      onClick={(e) => {
        // El clic en el fondo llega al propio dialog; en el panel lateral, solo cuenta fuera de su recuadro.
        if (e.target !== ref.current) return;
        const r = ref.current.getBoundingClientRect();
        const inside = kind === "side" && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (!inside) void close();
      }}>
      <header className="viewer-head">
        <span className="viewer-title">{title}</span>
        {actions}
        <button type="button" className="viewer-btn" aria-label={t("Close")} autoFocus onClick={() => void close()}><Icon name="x" /></button>
      </header>
      {children}
    </dialog>
  );
}
