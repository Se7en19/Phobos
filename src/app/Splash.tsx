import { t } from "@/state/i18n";
import { useEffect, useRef } from "react";
import { SplashMark } from "../ui/Mark";

const MIN_MS = 1500;
const MAX_MS = 4000;
// Muelle críticamente amortiguado (damping 1.0, response 0.4 s): sin rebote, y parte del valor actual.
const OMEGA = (2 * Math.PI) / 0.4;

// Pantalla de arranque con barra de carga al estilo iOS. Espera a que los agentes estén detectados,
// con un mínimo de 1.5 s y un máximo de 4 s. Se salta con Skip o Esc.
export function Splash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const isReady = useRef(ready);
  isReady.current = ready;

  useEffect(() => {
    const start = performance.now();
    let last = start, x = 0, v = 0, id = 0, finish = 0;
    const tick = (now: number) => {
      const elapsed = now - start;
      // Avanza hasta el 90 % mientras carga y completa al estar listo.
      const done = elapsed >= MAX_MS || (isReady.current && elapsed >= MIN_MS);
      const target = done ? 1 : Math.min(0.9, (elapsed / MIN_MS) * 0.9);
      for (let dt = Math.min((now - last) / 1000, 0.05); dt > 0; dt -= 1 / 240) {
        const h = Math.min(dt, 1 / 240);
        v += (OMEGA * OMEGA * (target - x) - 2 * OMEGA * v) * h;
        x += v * h;
      }
      last = now;
      if (bar.current) bar.current.style.width = `${Math.max(0, Math.min(1, x)) * 100}%`;
      if (done && x > 0.995) finish = window.setTimeout(onDone, 220);
      else id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    addEventListener("keydown", onKey);
    return () => { cancelAnimationFrame(id); clearTimeout(finish); removeEventListener("keydown", onKey); };
  }, [onDone]);

  return (
    <div className="splash-root">
      <header className="splash-top">
        <button type="button" className="btn btn-secondary" onClick={onDone}>
          <span>{t("Skip")}</span>
          <kbd className="keycap">Esc</kbd>
        </button>
      </header>
      <main className="splash-center">
        <SplashMark />
        <div className="anim-word">
          <h1 style={{ margin: "0 0 4px", fontSize: 28, fontWeight: 600, lineHeight: "36px", letterSpacing: "-0.02em" }}>Phobos</h1>
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>{t("Multi-provider agent orchestrator")}</p>
        </div>
        <div className="splash-progress" role="progressbar" aria-label={t("Loading Phobos")}>
          <div ref={bar} className="splash-progress-fill" />
        </div>
      </main>
      <div />
    </div>
  );
}
