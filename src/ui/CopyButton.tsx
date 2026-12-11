import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

// Copia y lo confirma en el mismo sitio: el icono pasa a check y el texto de estado lo anuncia.
// No se desactiva mientras avisa: copiar dos veces no hace daño y permite reintentar si falla.
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"" | "Copied" | "Copy failed">("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    clearTimeout(timer.current);
    try { await navigator.clipboard.writeText(text); setState("Copied"); }
    catch { setState("Copy failed"); }
    timer.current = setTimeout(() => setState(""), 1600);
  }
  return (
    <span className="copy">
      <button type="button" className="viewer-btn" aria-label={label} data-copied={state === "Copied" || undefined} onClick={() => void copy()}>
        <Icon name={state === "Copied" ? "check" : "copy"} size={14} />
      </button>
      <span className="copy-tip" role="status">{state}</span>
    </span>
  );
}
