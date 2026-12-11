// Benchmarks livianos: no importan Monaco ni xterm, así miden la app "en frío".
import { invoke } from "@tauri-apps/api/core";
export type BenchResult = { name: string; ok: boolean; error?: string; [k: string]: number | string | boolean | undefined };

export const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function benchStartup(): Promise<BenchResult> {
  await nextFrame();
  const firstPaintMs = Date.now() - (await invoke<number>("startup_epoch_ms"));
  // la animación de entrada de 600 ms cuenta dentro del presupuesto
  return { name: "startup", ok: true, firstPaintMs, withSplashMs: firstPaintMs + 600 };
}

export async function benchMemory(label: string): Promise<BenchResult> {
  await sleep(3000);
  return { name: label, ok: true, memoryMb: await invoke<number>("memory_mb") };
}
