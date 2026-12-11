// Estadísticas de frames (puro, testeable).
export function frameStats(deltas: number[]) {
  const n = deltas.length;
  const sorted = [...deltas].sort((a, b) => a - b);
  const mean = n ? deltas.reduce((a, b) => a + b, 0) / n : 0;
  return {
    frames: n,
    p95Ms: n ? sorted[Math.ceil(n * 0.95) - 1] : 0,
    maxMs: n ? sorted[n - 1] : 0,
    fps: mean ? 1000 / mean : 0,
    valid: n >= 10, // rAF se pausa con la ventana oculta: pocos frames = medición inválida
  };
}
