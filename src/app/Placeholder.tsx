import { Icon } from "../ui/Icon";

// Vista que todavía no se construye: lo dice en vez de fingir que funciona.
export function Placeholder({ title, phase }: { title: string; phase: string }) {
  return (
    <main className="scroll-area" style={{ padding: "48px 24px", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div className="empty-state" style={{ maxWidth: 520, width: "100%" }}>
        <div className="empty-state-icon"><Icon name="terminal" /></div>
        <div>
          <h1 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 600 }}>{title}</h1>
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>Arrives in {phase}.</p>
        </div>
      </div>
    </main>
  );
}
