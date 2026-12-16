import { t } from "@/state/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { graphView, providerColor, providerNames, refreshGraph, type GraphLayout, type ProviderId } from "../ipc";
import type { ChatState, Search } from "../state/chat";
import { Icon } from "../ui/Icon";
import "../styles/graph.css";

type Seen = Search & { provider: ProviderId; ts?: number };
type View = { scale: number; x: number; y: number };

/** El grafo de código del proyecto y, encima, lo que consultaron los agentes: graphify en acento, grep y similares en aviso. */
export function GraphView({ project, chats }: { project: string; chats: [string, ChatState][] }) {
  const searches = useMemo(() => chats.flatMap(([, chat]) => chat.messages.flatMap((m) => m.role === "assistant"
    ? m.tools.flatMap((tool) => tool.search ? [{ ...tool.search, provider: m.provider, ts: m.ts }] : []) : []))
    .sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0)), [chats]);
  const queries = searches.map((s) => s.query).join("\n");
  const [graph, setGraph] = useState<GraphLayout | null | undefined>();
  const [error, setError] = useState("");
  const [building, setBuilding] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; label: string; file: string } | null>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    let active = true;
    const load = () => graphView(project, queries ? queries.split("\n") : []).then(
      (g) => { if (active) { setGraph(g); setError(""); } }, (e) => { if (active) setError(String(e)); });
    void load();
    const off = listen("graph-updated", () => { setBuilding(false); void load(); });
    return () => { active = false; void off.then((stop) => stop()); };
  }, [project, queries]);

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

  const drag = useRef<{ x: number; y: number } | null>(null);
  const nearest = (px: number, py: number) => {
    let best = -1, bestD = 64;
    graph?.nodes.forEach((n, i) => { const [x, y] = place(n.x, n.y); const d = (x - px) ** 2 + (y - py) ** 2; if (d < bestD) { bestD = d; best = i; } });
    return best;
  };

  const build = () => { setBuilding(true); setError(""); refreshGraph(project).catch((e) => { setBuilding(false); setError(String(e)); }); };

  return (
    <div className="graph-view">
      <section className="graph-canvas" aria-label={t("Code graph")}>
        {graph ? (
          <canvas ref={canvas} style={{ width: size.w, height: size.h }}
            onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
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
              const r = e.currentTarget.getBoundingClientRect();
              const k = Math.exp(-e.deltaY * 0.0015), px = e.clientX - r.left, py = e.clientY - r.top;
              setView((v) => ({ scale: Math.min(20, Math.max(0.3, v.scale * k)), x: px - (px - v.x) * k, y: py - (py - v.y) * k }));
            }} />
        ) : (
          <div className="graph-empty">
            <p>{graph === undefined && !error ? t("Loading graph…") : t("This project has no code graph yet.")}</p>
            {graph === null && <button type="button" className="btn btn-primary" disabled={building} onClick={build}>{building ? t("Building…") : t("Build graph")}</button>}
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
          {graph && <p className="graph-meta tabular-nums">{t("{0} nodes · {1} edges", graph.nodes.length, graph.edges.length)}
            <button type="button" className="btn btn-ghost btn-icon" aria-label={t("Rebuild graph")} title={t("Rebuild graph")} disabled={building} onClick={build}><Icon name="refresh-cw" /></button></p>}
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
