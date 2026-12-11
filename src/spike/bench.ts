// Benchmarks del spike de rendimiento (desechables). Ver docs/superpowers/plans.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/editor/editor.worker?worker";
import tsWorker from "monaco-editor/language/typescript/ts.worker?worker";
import { Terminal } from "@xterm/xterm";
import { WebglAddon } from "@xterm/addon-webgl";
import "@xterm/xterm/css/xterm.css";
import { frameStats } from "./frames";


/** Empieza a medir deltas de frame; devuelve la función que detiene y entrega las estadísticas. */
export function meterFrames() {
  const deltas: number[] = [];
  let last = performance.now();
  let raf = requestAnimationFrame(function tick(t) {
    deltas.push(t - last);
    last = t;
    raf = requestAnimationFrame(tick);
  });
  return () => {
    cancelAnimationFrame(raf);
    return frameStats(deltas);
  };
}

import { nextFrame, type BenchResult } from "./light";

export async function benchStreaming(setText: (s: string) => void): Promise<BenchResult> {
  const words = "refactor session middleware stateless jwt verification rate limit tests".split(" ");
  let buffer = "", shown = "", sent = 0;
  const stop = meterFrames();
  // 2000 tokens a ~250 tok/s (más duro que un modelo real); flush una vez por frame
  await new Promise<void>((done) => {
    const feed = setInterval(() => {
      buffer += words[sent % words.length] + " ";
      if (++sent >= 2000) clearInterval(feed);
    }, 4);
    (function flush() {
      if (buffer) { shown += buffer; buffer = ""; setText(shown); }
      sent >= 2000 && !buffer ? done() : requestAnimationFrame(flush);
    })();
  });
  return { name: "streaming", ok: true, tokens: 2000, ...stop() };
}

export async function benchMonaco(container: HTMLElement): Promise<BenchResult> {
  (self as any).MonacoEnvironment = {
    getWorker: (_: unknown, label: string) => (label === "typescript" ? new tsWorker() : new editorWorker()),
  };
  const lines = Array.from({ length: 20000 }, (_, i) => `export function fn${i}(a: number): number { return a + ${i}; }`);
  const t0 = performance.now();
  const editor = monaco.editor.create(container, { value: lines.join("\n"), language: import.meta.env.VITE_SPIKE_LANG ?? "typescript", theme: "vs-dark", automaticLayout: true });
  await nextFrame();
  await nextFrame();
  const ms = performance.now() - t0;
  const lineCount = editor.getModel()!.getLineCount();
  const visible = editor.getVisibleRanges().length > 0;
  return { name: "monaco", ok: lineCount === 20000 && visible, openMs: ms, lineCount, visible };
}

export async function benchTerminal(container: HTMLElement): Promise<BenchResult> {
  const term = new Terminal({ scrollback: 5000, fontSize: 12 });
  term.open(container);
  let webgl = true;
  try { term.loadAddon(new WebglAddon()); } catch { webgl = false; }
  let received = 0;
  const unlisten = await listen<string>("pty-data", (e) => { received += e.payload.length; term.write(e.payload); });
  const stop = meterFrames();
  const t0 = performance.now();
  const sent = await invoke<number>("pty_flood", { bytes: 10_000_000 });
  await new Promise<void>((r) => term.write("", r)); // espera a que xterm procese todo
  const totalMs = performance.now() - t0;
  unlisten();
  return { name: "terminal", ok: true, webgl, bytesSent: sent, bytesReceived: received, totalMs, ...stop() };
}
