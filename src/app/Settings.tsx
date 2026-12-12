import { t } from "../state/i18n";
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
            <span style={{ fontSize: 14, fontWeight: 600 }}>{t("Settings")}</span>
          </a>
        </div>
        <nav aria-label={t("Settings sections")} className="scroll-area" style={{ padding: "12px 8px", display: "flex", flexDirection: "column", gap: 2 }}>
          {SECTIONS.map(([section, pages]) => (
            <Fragment key={section}>
              <div className="settings-group">{t(section)}</div>
              {pages.map((p) => (
                <a key={p} href="#" className={`nav-row${page === p ? " is-active" : ""}`} aria-current={page === p ? "page" : undefined}
                  onClick={(e) => { e.preventDefault(); setPage(p); }}>{t(p)}</a>
              ))}
            </Fragment>
          ))}
        </nav>
      </aside>

      <header className="settings-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button type="button" className="btn btn-ghost btn-icon" aria-label={t("Back to workspace")} onClick={back}><Icon name="arrow-left" /></button>
          <span style={{ fontSize: 14, fontWeight: 600 }}>{t("Settings")}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <label htmlFor="sec-select" style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("Section")}</label>
          <select id="sec-select" className="select-menu" value={page} onChange={(e) => setPage(e.target.value)}>
            {SECTIONS.flatMap(([section, pages]) => pages.map((p) => <option key={p} value={p}>{`${t(section)} · ${t(p)}`}</option>))}
          </select>
        </div>
      </header>

      <main className="main-col">
        <div className="scroll-area" style={{ padding: "32px 40px" }}>{children}</div>
      </main>
    </div>
  );
}
