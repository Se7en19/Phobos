import { t } from "@/state/i18n";
import { useEffect } from "react";
import { SplashMark } from "../ui/Mark";

const DURATION_MS = 1500;

// Animación de entrada de cada arranque (1.5 s), se salta con Skip o Esc.
export function Splash({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, DURATION_MS + 200);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    addEventListener("keydown", onKey);
    return () => { clearTimeout(t); removeEventListener("keydown", onKey); };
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
      </main>
      <div />
    </div>
  );
}
