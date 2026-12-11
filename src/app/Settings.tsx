import { Fragment, type ReactNode } from "react";
import { Icon } from "../ui/Icon";

export type SettingsPage = string;

// Secciones y páginas tal cual el diseño de Stitch.
const SECTIONS: [string, string[]][] = [
  ["General", ["Overview", "Appearance", "Language & region", "Startup"]],
  ["Providers", ["Connections", "Models & defaults", "Usage & limits"]],
  ["Agent configuration", ["Skills", "Hooks", "MCP servers", "Plugins", "Rules", "Project settings"]],
  ["Projects & workspace", ["Projects folder", "Git", "Graph"]],
  ["Editor", ["Font & theme", "Terminal", "Keybindings"]],
  ["Account", ["Profile", "Sign-in methods", "About & updates"]],
  ["Advanced", ["Logs", "Data & cache location", "Reset", "Developer options"]],
];

export function Settings({ page, setPage, back, children }: { page: SettingsPage; setPage: (p: SettingsPage) => void; back: () => void; children: ReactNode }) {
  return (
    <div className="app-shell settings-shell">
      <aside className="settings-nav">
        <div style={{ padding: 12, borderBottom: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 10 }}>
          <a href="#" className="nav-row" style={{ padding: "0 6px", color: "var(--text-primary)" }} onClick={(e) => { e.preventDefault(); back(); }}>
            <span className="nav-icon-col"><Icon name="arrow-left" /></span>
            <span style={{ fontSize: 14, fontWeight: 600 }}>Settings</span>
          </a>
        </div>
        <nav aria-label="Settings sections" className="scroll-area" style={{ padding: "12px 8px", display: "flex", flexDirection: "column", gap: 2 }}>
          {SECTIONS.map(([section, pages]) => (
            <Fragment key={section}>
              <div className="settings-group">{section}</div>
              {pages.map((p) => (
                <a key={p} href="#" className={`nav-row${page === p ? " is-active" : ""}`} aria-current={page === p ? "page" : undefined}
                  onClick={(e) => { e.preventDefault(); setPage(p); }}>{p}</a>
              ))}
            </Fragment>
          ))}
        </nav>
      </aside>

      <header className="settings-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button type="button" className="btn btn-ghost btn-icon" aria-label="Back to workspace" onClick={back}><Icon name="arrow-left" /></button>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Settings</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <label htmlFor="sec-select" style={{ fontSize: 12, color: "var(--text-muted)" }}>Section</label>
          <select id="sec-select" className="select-menu" value={page} onChange={(e) => setPage(e.target.value)}>
            {SECTIONS.flatMap(([section, pages]) => pages.map((p) => <option key={p} value={p}>{`${section} · ${p}`}</option>))}
          </select>
        </div>
      </header>

      <main className="main-col">
        <div className="scroll-area" style={{ padding: "32px 40px" }}>{children}</div>
      </main>
    </div>
  );
}

export function NotBuilt({ title }: { title: string }) {
  return (
    <div className="settings-content">
      <header style={{ paddingBottom: 16, borderBottom: "1px solid var(--border)" }}>
        <h1 style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 600, color: "var(--text-primary)" }}>{title}</h1>
      </header>
      <div className="empty-state">
        <div className="empty-state-icon"><Icon name="settings" /></div>
        <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>This section arrives in a later phase.</p>
      </div>
    </div>
  );
}
