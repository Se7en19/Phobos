import { t } from "@/state/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { graphStatus, graphView, providerColor, providerNames, refreshGraph, type GraphLayout, type ProviderId } from "../ipc";
import type { ChatState, Search } from "../state/chat";
import { Icon } from "../ui/Icon";
import "../styles/graph.css";

type Seen = Search & { provider: ProviderId; ts?: number };
type View = { scale: number; x: number; y: number };
const MIN_ZOOM = 0.3, MAX_ZOOM = 20, ZOOM_STEP = 1.25, PAN_STEP = 48;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
// Salida fuerte (quart): el movimiento arranca rápido y asienta suave.
const easeOut = (p: number) => 1 - (1 - p) ** 4;

/** El grafo de código del proyecto y, encima, lo que consultaron los agentes: graphify en acento, grep y similares en aviso. */
export function GraphView({ project, chats }: { project: string; chats: [string, ChatState][] }) {
  const searches = useMemo(() => chats.flatMap(([, chat]) => chat.messages.flatMap((m) => m.role === "assistant"
    ? m.tools.flatMap((tool) => tool.search ? [{ ...tool.search, provider: m.provider, ts: m.ts }] : []) : []))
    .sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0)), [chats]);
  const queries = searches.map((s) => s.query).join("\n");
  const [graph, setGraph] = useState<GraphLayout | null | undefined>();
  const [error, setError] = useState("");
  const [building, setBuilding] = useState(false);
  const [done, setDone] = useState(false);
  const wasBuilding = useRef(false);
  const doneTimer = useRef(0);
  const [zoomDraft, setZoomDraft] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; label: string; file: string } | null>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const tween = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    let active = true;
    const load = () => graphView(project, queries ? queries.split("\n") : []).then(
      (g) => { if (active) { setGraph(g); setError(""); } }, (e) => { if (active) setError(String(e)); });
    void load();
    // graph-updated llega al empezar y al terminar la tarea: el estado real lo dice graphStatus.
    const sync = () => graphStatus(project).then((st) => {
      if (!active) return;
      const finished = wasBuilding.current && !st.running;
      wasBuilding.current = st.running;
      setBuilding(st.running);
      if (!st.running && st.error) setError(st.error);
      if (finished) {
        setDone(true);
        window.clearTimeout(doneTimer.current);
        doneTimer.current = window.setTimeout(() => setDone(false), 1600);
      }
    }, () => {});
    void sync();
    const off = listen("graph-updated", () => { void sync(); void load(); });
    return () => { active = false; void off.then((stop) => stop()); };
  }, [project, queries]);
  useEffect(() => () => { window.clearTimeout(doneTimer.current); cancelAnimationFrame(tween.current); }, []);

  useEffect(() => {
    const node = canvas.current?.parentElement;
    if (!node) return;
    const observer = new ResizeObserver(() => setSize({ w: node.clientWidth, h: node.clientHeight }));
    observer.observe(node);
    return () => observer.disconnect();
  }, [graph]);

  const graphCount = searches.filter((s) => s.kind === "graph").length;
  const textCount = searches.length - graphCount;
  // Con una búsqueda elegida se ve solo lo suyo; sin elegir, todo lo consultado.
  const lit = useMemo(() => {
    const out = new Map<number, Search["kind"]>();
    if (!graph) return out;
    searches.forEach((s, i) => {
      if (selected !== null && i !== selected) return;
      for (const node of graph.hits[i] ?? []) if (out.get(node) !== "graph") out.set(node, s.kind);
    });
    return out;
  }, [graph, searches, selected]);

  // Coordenadas de [0, 1] a píxeles, con margen, zoom y desplazamiento.
  const place = (x: number, y: number) => {
    const side = Math.min(size.w, size.h) - 48;
    return [(size.w - side) / 2 + x * side * view.scale + view.x, (size.h - side) / 2 + y * side * view.scale + view.y] as const;
  };

  useEffect(() => {
    const el = canvas.current;
    if (!el || !graph || !size.w) return;
    const dpr = devicePixelRatio || 1;
    el.width = size.w * dpr; el.height = size.h * dpr;
    const ctx = el.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(el);
    const color = (name: string) => css.getPropertyValue(name).trim();
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.globalAlpha = lit.size ? 0.1 : 0.18;
    ctx.strokeStyle = color("--text-muted");
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (const [a, b] of graph.edges) {
      const [ax, ay] = place(graph.nodes[a].x, graph.nodes[a].y), [bx, by] = place(graph.nodes[b].x, graph.nodes[b].y);
      ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
    }
    ctx.stroke();
    ctx.globalAlpha = lit.size ? 0.35 : 0.8;
    graph.nodes.forEach((n, i) => {
      if (lit.has(i)) return;
      const [x, y] = place(n.x, n.y);
      ctx.fillStyle = `hsl(${(n.community * 137.5) % 360} 28% 58%)`;
      ctx.beginPath(); ctx.arc(x, y, 1.5 + Math.sqrt(n.degree) * 0.5, 0, 7); ctx.fill();
    });
    ctx.globalAlpha = 1;
    for (const [i, kind] of lit) {
      const n = graph.nodes[i];
      const [x, y] = place(n.x, n.y);
      ctx.fillStyle = color(kind === "graph" ? "--accent" : "--warning");
      ctx.beginPath(); ctx.arc(x, y, 3 + Math.sqrt(n.degree) * 0.6, 0, 7); ctx.fill();
    }
  });

  // Lleva la vista a `to`; con animación respeta prefers-reduced-motion y se corta si el usuario toma el control.
  const moveTo = (to: View, animate = true) => {
    cancelAnimationFrame(tween.current);
    const from = viewRef.current;
    if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) { setView(to); return; }
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / 180), e = easeOut(p);
      setView({ scale: from.scale + (to.scale - from.scale) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
      if (p < 1) tween.current = requestAnimationFrame(step);
    };
    tween.current = requestAnimationFrame(step);
  };
  const zoomTo = (target: number) => {
    const v = viewRef.current, z = clampZoom(target), k = z / v.scale, cx = size.w / 2, cy = size.h / 2;
    moveTo({ scale: z, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k });
  };
  const panBy = (dx: number, dy: number) => { const v = viewRef.current; moveTo({ ...v, x: v.x + dx, y: v.y + dy }); };
  const commitZoom = () => {
    const n = parseFloat((zoomDraft ?? "").replace(",", "."));
    if (Number.isFinite(n) && n > 0) zoomTo(n / 100);
    setZoomDraft(null);
  };
  const percent = Math.round(view.scale * 100);

  const drag = useRef<{ x: number; y: number } | null>(null);
  const nearest = (px: number, py: number) => {
    let best = -1, bestD = 64;
    graph?.nodes.forEach((n, i) => { const [x, y] = place(n.x, n.y); const d = (x - px) ** 2 + (y - py) ** 2; if (d < bestD) { bestD = d; best = i; } });
    return best;
  };

  const build = () => { wasBuilding.current = true; setDone(false); setBuilding(true); setError(""); refreshGraph(project).catch((e) => { setBuilding(false); setError(String(e)); }); };

  return (
    <div className="graph-view">
      <section className="graph-canvas" aria-label={t("Code graph")} data-building={building || undefined}>
        {graph ? (
          <canvas ref={canvas} style={{ width: size.w, height: size.h }} tabIndex={0}
            onKeyDown={(e) => {
              const pan: Record<string, [number, number]> = { ArrowLeft: [PAN_STEP, 0], ArrowRight: [-PAN_STEP, 0], ArrowUp: [0, PAN_STEP], ArrowDown: [0, -PAN_STEP] };
              if (pan[e.key]) { e.preventDefault(); panBy(...pan[e.key]); }
              else if (e.key === "+" || e.key === "=") zoomTo(view.scale * ZOOM_STEP);
              else if (e.key === "-") zoomTo(view.scale / ZOOM_STEP);
              else if (e.key === "0") moveTo({ scale: 1, x: 0, y: 0 });
            }}
            onPointerDown={(e) => { cancelAnimationFrame(tween.current); drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerUp={() => { drag.current = null; }}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              if (drag.current) {
                const d = drag.current; drag.current = { x: e.clientX, y: e.clientY };
                setView((v) => ({ ...v, x: v.x + e.clientX - d.x, y: v.y + e.clientY - d.y }));
                return;
              }
              const i = nearest(e.clientX - r.left, e.clientY - r.top);
              setHover(i < 0 ? null : { x: e.clientX - r.left, y: e.clientY - r.top, label: graph.nodes[i].label, file: graph.nodes[i].file });
            }}
            onPointerLeave={() => setHover(null)}
            onWheel={(e) => {
              cancelAnimationFrame(tween.current);
              const r = e.currentTarget.getBoundingClientRect();
              const k = Math.exp(-e.deltaY * 0.0015), px = e.clientX - r.left, py = e.clientY - r.top;
              setView((v) => ({ scale: clampZoom(v.scale * k), x: px - (px - v.x) * k, y: py - (py - v.y) * k }));
            }} />
        ) : (
          <div className="graph-empty">
            <p>{graph === undefined && !error ? t("Loading graph…") : t("This project has no code graph yet.")}</p>
            {graph === null && <button type="button" className="btn btn-primary" disabled={building} onClick={build}>{building ? t("Building…") : t("Build graph")}</button>}
          </div>
        )}
        <div className="graph-sweep" aria-hidden="true" />
        {graph && (
          <div className="graph-tools" role="group" aria-label={t("Zoom level")}>
            <button type="button" aria-label={t("Zoom out")} title={t("Zoom out")} disabled={view.scale <= MIN_ZOOM} onClick={() => zoomTo(view.scale / ZOOM_STEP)}><Icon name="minus" /></button>
            <input className="tabular-nums" inputMode="numeric" aria-label={t("Zoom level")} value={zoomDraft ?? `${percent}%`}
              onFocus={(e) => { setZoomDraft(String(percent)); e.currentTarget.select(); }}
              onChange={(e) => setZoomDraft(e.target.value.replace(/[^\d.,]/g, ""))}
              onBlur={commitZoom}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                else if (e.key === "Escape") { setZoomDraft(null); e.currentTarget.blur(); }
                else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); zoomTo(view.scale + (e.key === "ArrowUp" ? 0.1 : -0.1)); setZoomDraft(null); }
              }} />
            <button type="button" aria-label={t("Zoom in")} title={t("Zoom in")} disabled={view.scale >= MAX_ZOOM} onClick={() => zoomTo(view.scale * ZOOM_STEP)}><Icon name="plus" /></button>
            <span className="graph-tools-sep" aria-hidden="true" />
            <button type="button" aria-label={t("Reset view")} title={t("Reset view")} onClick={() => moveTo({ scale: 1, x: 0, y: 0 })}><Icon name="maximize" /></button>
          </div>
        )}
        {hover && <div className="graph-tip" style={{ left: hover.x + 12, top: hover.y + 12 }}><strong>{hover.label}</strong>{hover.file && <span className="font-mono">{hover.file}</span>}</div>}
        {error && <p role="alert" className="graph-error">{error}</p>}
      </section>
      <aside className="graph-side">
        <div className="graph-stats">
          <div><span className="graph-num tabular-nums">{searches.length ? Math.round((graphCount / searches.length) * 100) : 0} %</span><span>{t("of searches used the graph")}</span></div>
          <p className="graph-legend">
            <span><i style={{ background: "var(--accent)" }} />{t("Graph: {0}", graphCount)}</span>
            <span><i style={{ background: "var(--warning)" }} />{t("Text search: {0}", textCount)}</span>
          </p>
          {graph && <p className="graph-meta tabular-nums" role="status">
            <span>{building ? t("Building…") : done ? t("Graph rebuilt") : t("{0} nodes · {1} edges", graph.nodes.length, graph.edges.length)}</span>
            <button type="button" className="btn btn-ghost btn-icon graph-refresh" data-state={building ? "building" : done ? "done" : "idle"}
              aria-label={t("Rebuild graph")} title={t("Rebuild graph")} disabled={building} onClick={build}>
              <span className="graph-refresh-icon is-refresh"><Icon name="refresh-cw" /></span>
              <span className="graph-refresh-icon is-done"><Icon name="check" /></span>
            </button></p>}
        </div>
        {searches.length === 0 ? <p className="graph-note">{t("Searches from this project’s chats show up here as agents run them.")}</p> : (
          <ol className="graph-list">
            {searches.map((s, i) => (
              <li key={i}>
                <button type="button" aria-pressed={selected === i} onClick={() => setSelected(selected === i ? null : i)}>
                  <span className="dot-6" style={{ background: providerColor(s.provider) }} title={providerNames[s.provider]} />
                  <span className={s.kind === "graph" ? "graph-kind is-graph" : "graph-kind"}>{s.kind === "graph" ? "graphify" : t("text")}</span>
                  <span className="font-mono graph-query">{s.query || "…"}</span>
                  <span className="tabular-nums graph-count">{graph?.hits[i]?.length ?? 0}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}
