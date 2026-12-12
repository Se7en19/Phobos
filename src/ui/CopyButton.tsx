import { t } from "@/state/i18n";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

// Copia y lo confirma en el mismo sitio: el icono pasa a check y el texto de estado lo anuncia.
// No se desactiva mientras avisa: copiar dos veces no hace daño y permite reintentar si falla.
export function CopyButton({ text, label, showLabel, onCopy }: { text: string; label: string; showLabel?: boolean; onCopy?: () => void }) {
  const [state, setState] = useState<"" | "Copied" | "Copy failed">("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    clearTimeout(timer.current);
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; }
    catch { /* Se anuncia el fallo junto al botón. */ }
    setState(copied ? "Copied" : "Copy failed");
    timer.current = setTimeout(() => setState(""), 1600);
    if (copied) onCopy?.();
  }
  return (
    <span className="copy">
      <button type="button" className="viewer-btn" aria-label={label} data-copied={state === "Copied" || undefined} onClick={() => void copy()}>
        {state === "Copied" ? <Check size={14} /> : <Copy size={14} />}
        {showLabel && t(state || "Copy")}
      </button>
      <span className={showLabel ? "sr-only" : "copy-tip"} role="status">{state && t(state)}</span>
    </span>
  );
}
