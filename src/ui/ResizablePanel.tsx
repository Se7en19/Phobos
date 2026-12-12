import { t } from "@/state/i18n";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

type Edge = "left" | "right" | "top";

export function resizedPanelSize(edge: Edge, size: number, movement: number, min: number, max: number) {
  const direction = edge === "right" ? 1 : -1;
  return Math.min(max, Math.max(min, size + movement * direction));
}

type Props = {
  as?: "aside" | "section";
  label: string;
  className: string;
  edge: Edge;
  min: number;
  max: number;
  maxPercent?: number;
  hidden?: boolean;
  children: ReactNode;
};

export function ResizablePanel({ as: Panel = "aside", label, className, edge, min, max, maxPercent, hidden, children }: Props) {
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; start: number; size: number } | null>(null);
  const [size, setSize] = useState<number>();
  const vertical = edge === "top";
  const dimension = vertical ? "offsetHeight" : "offsetWidth";
  const axis = vertical ? "clientY" : "clientX";
  const maxSize = maxPercent ? `min(${max}px, ${maxPercent}%)` : max;

  useEffect(() => {
    const element = panel.current!;
    const separator = handle.current!;
    const parent = element.parentElement!;
    const observer = new ResizeObserver(() => {
      if (!element[dimension]) return;
      const available = vertical ? parent.clientHeight : parent.clientWidth;
      const limit = maxPercent ? Math.floor(available * maxPercent / 100) : max;
      separator.setAttribute("aria-valuemax", String(Math.max(min, Math.min(max, limit))));
      separator.setAttribute("aria-valuenow", String(element[dimension]));
    });
    observer.observe(element);
    if (maxPercent) observer.observe(parent);
    return () => observer.disconnect();
  }, [dimension, vertical, min, max, maxPercent]);

  return (
    <Panel ref={panel} id={id} className={`${className} resizable-panel`} aria-label={label} hidden={hidden}
      style={vertical ? { height: size, minHeight: min, maxHeight: maxSize } : { width: size, minWidth: min, maxWidth: maxSize }}>
      <div ref={handle} className="panel-resize-handle" data-edge={edge} role="separator" tabIndex={0}
        aria-label={t("Resize {0}", label.toLowerCase())} aria-controls={id} aria-orientation={vertical ? "horizontal" : "vertical"}
        aria-valuemin={min} aria-valuemax={max} aria-valuenow={min}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.preventDefault();
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, start: e[axis], size: panel.current![dimension] };
          e.currentTarget.dataset.resizing = "";
        }}
        onPointerMove={(e) => {
          const current = drag.current;
          if (current?.id !== e.pointerId) return;
          const limit = Number(e.currentTarget.getAttribute("aria-valuemax"));
          setSize(resizedPanelSize(edge, current.size, e[axis] - current.start, min, limit));
        }}
        onLostPointerCapture={(e) => {
          drag.current = null;
          delete e.currentTarget.dataset.resizing;
        }}
        onKeyDown={(e) => {
          const limit = Number(e.currentTarget.getAttribute("aria-valuemax"));
          if (e.key === "Home") setSize(min);
          else if (e.key === "End") setSize(limit);
          else if (e.key === (vertical ? "ArrowUp" : "ArrowLeft") || e.key === (vertical ? "ArrowDown" : "ArrowRight")) {
            const movement = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -16 : 16;
            setSize(resizedPanelSize(edge, panel.current![dimension], movement, min, limit));
          } else return;
          e.preventDefault();
          e.stopPropagation();
        }} />
      {children}
    </Panel>
  );
}
