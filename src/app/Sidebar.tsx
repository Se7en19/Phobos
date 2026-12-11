import type { ReactNode } from "react";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import { Mark } from "../ui/Mark";
import type { Project } from "../state/projects";

export type NavTarget = "chat" | "agents" | "workspaces" | "integrations" | "more" | "settings";

type Props = {
  active: NavTarget;
  go: (t: NavTarget) => void;
  user: string;
  project: Project | null;
  recent: Project[];
  openRecent: (p: Project) => void;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  overlay: boolean;
  setOverlay: (v: boolean) => void;
};

const NAV: [NavTarget, string, IconName][] = [
  ["chat", "New task", "plus"],
  ["agents", "Agents", "bot"],
  ["workspaces", "Workspaces", "folder"],
  ["integrations", "Integrations", "link"],
  ["more", "More", "more-horizontal"],
];

const ellipsis = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
const initials = (name: string) => name.slice(0, 2).toUpperCase();

function Avatar({ user, size = 32 }: { user: string; size?: number }) {
  return (
    <div title={user} style={{ width: size, height: size, borderRadius: 9999, background: "var(--surface-highest)", border: "1px solid var(--border-strong)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: size > 30 ? 12 : 11, fontWeight: 500, flexShrink: 0 }}>
      {initials(user)}
    </div>
  );
}

function NavRow({ on, active, icon, children }: { on: () => void; active?: boolean; icon: ReactNode; children: ReactNode }) {
  return (
    <a href="#" className={`nav-row${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}
      onClick={(e) => { e.preventDefault(); on(); }}>
      <span className="nav-icon-col">{icon}</span>
      <span style={ellipsis}>{children}</span>
    </a>
  );
}

export function Sidebar(p: Props) {
  const go = (t: NavTarget) => { p.setOverlay(false); p.go(t); };
  return (
    <>
      <aside className={`sidebar${p.overlay ? " is-overlay" : ""}`} hidden={p.collapsed && !p.overlay}>
        <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
          <div style={{ height: 48, padding: "0 12px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <button type="button" className="btn btn-ghost" style={{ padding: "0 8px" }} onClick={() => go("chat")}>
              <Mark />
              <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)" }}>Phobos</span>
            </button>
            <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
              <button type="button" aria-label="Collapse sidebar" className="btn btn-ghost btn-icon"
                onClick={() => (p.overlay ? p.setOverlay(false) : p.setCollapsed(true))}>
                <Icon name="panel-left" />
              </button>
            </div>
          </div>

          <div className="scroll-area" style={{ padding: "12px 8px" }}>
            <nav aria-label="Primary" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {NAV.map(([t, label, icon]) => (
                <NavRow key={t} on={() => go(t)} active={p.active === t} icon={<Icon name={icon} />}>{label}</NavRow>
              ))}
            </nav>

            <div className="section-label">Projects</div>
            {p.recent.length === 0 ? (
              <div style={{ padding: "4px 8px", fontSize: 13, color: "var(--text-muted)" }}>No projects yet</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {p.recent.map((r) => (
                  <NavRow key={r.path} on={() => { p.setOverlay(false); p.openRecent(r); }} active={p.project?.path === r.path}
                    icon={<Icon name={p.project?.path === r.path ? "folder-open" : "folder"} />}>{r.name}</NavRow>
                ))}
              </div>
            )}

            {p.project && (
              <>
                <div className="section-label">Recent</div>
                <div style={{ padding: "4px 8px", fontSize: 13, color: "var(--text-muted)" }}>No chats yet</div>
              </>
            )}
          </div>
        </div>

        <div style={{ padding: 12, borderTop: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Avatar user={p.user} />
            <div>
              <div style={{ fontSize: 13, fontWeight: 500 }}>{p.user}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Local profile</div>
            </div>
          </div>
          <button type="button" aria-label="Settings" className="btn btn-ghost btn-icon" onClick={() => go("settings")}>
            <Icon name="settings" />
          </button>
        </div>
      </aside>

      <aside className={`rail${p.collapsed ? " is-forced" : ""}`} aria-label="Primary rail">
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
          <button type="button" title="Expand sidebar" aria-label="Expand sidebar" className="rail-btn"
            onClick={() => (p.collapsed ? p.setCollapsed(false) : p.setOverlay(true))}>
            <Mark />
          </button>
          <div style={{ width: 24, height: 1, background: "var(--border)", margin: "2px 0" }} />
          {NAV.slice(0, 4).map(([t, label, icon]) => (
            <button key={t} type="button" title={label} aria-label={label} className={`rail-btn${p.active === t ? " is-active" : ""}`} onClick={() => go(t)}>
              <Icon name={icon} />
            </button>
          ))}
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
          <button type="button" title="Settings" aria-label="Settings" className="rail-btn" onClick={() => go("settings")}>
            <Icon name="settings" />
          </button>
          <Avatar user={p.user} size={30} />
        </div>
      </aside>
      {p.overlay && <div className="sidebar-scrim" onClick={() => p.setOverlay(false)} />}
    </>
  );
}
