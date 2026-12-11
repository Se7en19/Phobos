import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { benchMemory, benchStartup, type BenchResult } from "./light";

const BUDGETS = {
  streaming: "p95 frame <= 16.7 ms",
  monaco: "openMs < 300",
  terminal: "maxMs (frame) <= 100",
  startup: "withSplashMs < 1500",
  memory: "memoryMb < 250",
};

// Pantalla desechable: solo corre con PHOBOS_SPIKE=1; si no, no hace nada.
export default function Spike() {
  const [text, setText] = useState("");
  useEffect(() => {
    (async () => {
      if (!(await invoke<boolean>("spike_enabled"))) return;
      const el = (id: string) => document.getElementById(id)!;
      const results: BenchResult[] = [];
      const run = async (name: string, fn: () => Promise<BenchResult>) => {
        try { results.push(await fn()); }
        catch (e) { results.push({ name, ok: false, error: String(e) }); }
      };
      // fase liviana primero: Monaco y xterm aún no están cargados (como la app real)
      await run("startup", benchStartup);
      await run("memoryIdle", () => benchMemory("memoryIdle"));
      const b = await import("./bench"); // carga perezosa, como el modo Editor
      await run("streaming", () => b.benchStreaming(setText));
      await run("monaco", () => b.benchMonaco(el("spike-monaco")));
      await run("terminal", () => b.benchTerminal(el("spike-term")));
      await run("memoryAfter", () => benchMemory("memoryAfter"));
      await invoke("spike_report", { json: JSON.stringify({ results, budgets: BUDGETS, userAgent: navigator.userAgent }, null, 2) });
    })();
  }, []);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, padding: 8, height: "calc(100vh - 80px)" }}>
      <pre style={{ whiteSpace: "pre-wrap", overflow: "auto", margin: 0 }}>{text}</pre>
      <div style={{ display: "grid", gridTemplateRows: "1fr 1fr", gap: 8, minHeight: 0 }}>
        <div id="spike-monaco" style={{ minHeight: 0 }} />
        <div id="spike-term" style={{ minHeight: 0, overflow: "hidden" }} />
      </div>
    </div>
  );
}
