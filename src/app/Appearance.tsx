import { locale, t } from "../state/i18n";
import { useState, type ReactElement } from "react";
import { loadPrefs, savePrefs, type Prefs, type ThemePref } from "../state/prefs";

const ACCENTS: [string | null, string, string][] = [
  [null, "Martian Rust (default)", "#C85A32"],
  ["#B8864B", "Sandstone", "#B8864B"],
  ["#5C8D89", "Mineral Teal", "#5C8D89"],
  ["#5E749E", "Slate Blue", "#5E749E"],
  ["#8F6B58", "Clay", "#8F6B58"],
  ["#8790A2", "Steel Neutral", "#8790A2"],
];

const dot = (bg: string) => <span style={{ width: 6, height: 6, borderRadius: 9999, background: bg }} />;
const bar = (w: number, bg: string, extra = {}) => <span style={{ height: 4, width: w, borderRadius: 9999, background: bg, ...extra }} />;

// Miniaturas de tema con los colores fijos de cada tema (tal cual Stitch), no con los del tema activo.
const PREVIEWS: Record<ThemePref, ReactElement> = {
  dark: (
    <div style={{ width: "100%", height: 60, borderRadius: 6, background: "#0B0D11", border: "1px solid var(--border)", padding: 8, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>{dot("#C85A32")}{bar(40, "#252B36")}</div>
      <div style={{ height: 6, width: 64, borderRadius: 3, background: "#1D222B" }} />
    </div>
  ),
  light: (
    <div style={{ width: "100%", height: 60, borderRadius: 6, background: "#F6F7F9", border: "1px solid rgba(20, 24, 32, 0.12)", padding: 8, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>{dot("#B2441E")}{bar(40, "#5C6578")}</div>
      <div style={{ height: 6, width: 64, borderRadius: 3, background: "#FFFFFF", border: "1px solid rgba(20, 24, 32, 0.09)" }} />
    </div>
  ),
  system: (
    <div style={{ width: "100%", height: 60, borderRadius: 6, background: "linear-gradient(90deg, #0B0D11 50%, #F6F7F9 50%)", border: "1px solid var(--border)", padding: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{dot("#C85A32")}{bar(24, "#252B36")}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>{dot("#B2441E")}{bar(24, "#D9DEE7")}</div>
    </div>
  ),
};

const row = (last = false) => ({ padding: "14px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, borderBottom: last ? undefined : "1px solid var(--border)" });

function Label({ title, sub }: { title: string; sub: string }) {
  return (
    <div>
      <div style={{ fontSize: 13, fontWeight: 500, color: "var(--text-primary)" }}>{title}</div>
      <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>{sub}</div>
    </div>
  );
}

export function Appearance() {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const update = (patch: Partial<Prefs>) => { const next = { ...prefs, ...patch }; setPrefs(next); savePrefs(next); };

  return (
    <div className="settings-content" style={{ gap: 24 }}>
      <header style={{ paddingBottom: 16, borderBottom: "1px solid var(--border)" }}>
        <h1 style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 600, color: "var(--text-primary)" }}>{t("Appearance")}</h1>
        <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-secondary)" }}>{t("Choose a theme, accent color, spacing, and animations.")}</p>
      </header>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text-primary)" }}>{t("Theme")}</span>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
          {(["dark", "light", "system"] as ThemePref[]).map((theme) => (
            <button key={theme} type="button" aria-pressed={prefs.theme === theme} className="theme-card" onClick={() => update({ theme })}>
              {PREVIEWS[theme]}
              <span style={{ fontSize: 12, fontWeight: 500, color: prefs.theme === theme ? "var(--text-primary)" : "var(--text-secondary)", textTransform: "capitalize" }}>{t(theme)}</span>
            </button>
          ))}
        </div>
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text-primary)" }}>{t("Accent color")}</span>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {ACCENTS.map(([value, label, color]) => (
            <button key={label} type="button" aria-label={t(label)} title={t(label)} aria-pressed={prefs.accent === value} className="swatch"
              style={{ background: color }} onClick={() => update({ accent: value })} />
          ))}
        </div>
      </section>

      <section className="card" style={{ overflow: "hidden" }}>
        <div style={row()}>
          <Label title={t("UI density")} sub={t("Adjust spacing in sidebars, tables, and task cards.")} />
          <div role="tablist" aria-label={t("UI density")} className="segmented">
            {([["comfortable", "Comfortable"], ["compact", "Compact"]] as const).map(([id, text]) => (
              <button key={id} role="tab" aria-selected={prefs.density === id} type="button" className="segmented-item" onClick={() => update({ density: id })}>{t(text)}</button>
            ))}
          </div>
        </div>
        <div style={row()}>
          <Label title={t("Sidebar position")} sub={t("Choose which side the sidebar appears on.")} />
          <div role="tablist" aria-label={t("Sidebar position")} className="segmented">
            {([["left", "Left"], ["right", "Right"]] as const).map(([id, text]) => (
              <button key={id} role="tab" aria-selected={prefs.sidebar === id} type="button" className="segmented-item" onClick={() => update({ sidebar: id })}>{t(text)}</button>
            ))}
          </div>
        </div>
        <div style={row(true)}>
          <Label title={t("Reduce motion")} sub={t("Turn off panel transitions and the startup animation.")} />
          <button type="button" role="switch" aria-checked={prefs.reduceMotion} aria-label={t("Reduce motion")} className="toggle"
            onClick={() => update({ reduceMotion: !prefs.reduceMotion })}>
            <span className="toggle-knob" />
          </button>
        </div>
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 500, color: "var(--text-muted)" }}>{t("Live preview")}</span>
        <div className="panel" style={{ padding: "14px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="provider-chip"><span className="dot-6" style={{ background: "var(--provider-codex)" }} /><span>Codex</span></span>
            <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>{t("Sample task")}</span>
            <span className="font-mono tabular-nums" style={{ fontSize: 12, color: "var(--text-muted)" }}>{(14.2).toLocaleString(locale(), { style: "unit", unit: "second" })}</span>
          </div>
          <button type="button" className="btn btn-primary" tabIndex={-1}>{t("Run task")}</button>
        </div>
      </section>
    </div>
  );
}
