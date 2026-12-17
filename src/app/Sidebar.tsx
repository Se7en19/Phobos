import { t } from "@/state/i18n";
import { Blocks, BookOpenText, Cable, Cpu, FolderCog, Lightbulb, Network, SlidersHorizontal, Workflow, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import { Mark } from "../ui/Mark";
import type { Project } from "../state/projects";
import { Menu } from "../ui/Menu";
import { copyText, openContextMenu } from "../ui/ContextMenu";
import { ResizablePanel } from "../ui/ResizablePanel";

export type NavTarget = "chat" | "agents" | "workspaces" | "integrations" | "board" | "settings";

type Props = {
  active: NavTarget;
  go: (t: NavTarget) => void;
  openSettings: (page: string) => void;
  skillCount?: number;
  servers?: number;
  connected: number;
  user: string;
  project: Project | null;
  recent: Project[];
  openRecent: (p: Project) => void;
  chats: { key: string; title: string; running: boolean }[];
  activeChat: string;
  newChat: () => void;
  openChat: (key: string) => void;
  deleteChat: (key: string) => void;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  overlay: boolean;
  setOverlay: (v: boolean) => void;
  side: "left" | "right";
};

const NAV: [NavTarget, string, IconName][] = [
  ["chat", "New task", "plus"],
  ["agents", "Agents", "bot"],
  ["workspaces", "Workspaces", "folder"],
  ["integrations", "Integrations", "link"],
  ["board", "Code graph", "network"],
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

function NavRow({ on, active, icon, menu, children }: { on: () => void; active?: boolean; icon: ReactNode; menu?: (e: React.MouseEvent) => void; children: ReactNode }) {
  return (
    <a href="#" className={`nav-row${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}
      onClick={(e) => { e.preventDefault(); on(); }} onContextMenu={menu}>
      <span className="nav-icon-col">{icon}</span>
      <span style={ellipsis}>{children}</span>
    </a>
  );
}

export function Sidebar(p: Props) {
  const setup: [string, string, LucideIcon, number?][] = [
    ["Project settings", "Project preferences", FolderCog],
    ["Connections", "AI providers", Cable, p.connected],
    ["Models & defaults", "Models", Cpu],
    ["Plugins", "Plugins", Blocks],
    ["MCP servers", "MCP servers", Network, p.servers],
    ["Skills", "Skills", Lightbulb, p.skillCount],
    ["Rules", "Project instructions", BookOpenText],
    ["Hooks", "Automation hooks", Workflow],
  ];
  const go = (t: NavTarget) => { p.setOverlay(false); p.go(t); };
  return (
    <>
      <ResizablePanel label={t("Sidebar")} className={`sidebar${p.overlay ? " is-overlay" : ""}`} edge={p.side === "right" ? "left" : "right"}
        min={208} max={440} hidden={p.collapsed && !p.overlay}>
        <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
          <div style={{ height: 48, padding: "0 12px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <button type="button" className="btn btn-ghost" style={{ padding: "0 8px" }} onClick={() => go("chat")}>
              <Mark />
              <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)" }}>Phobos</span>
            </button>
            <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
              <button type="button" aria-label={t("Collapse sidebar")} className="btn btn-ghost btn-icon"
                onClick={() => (p.overlay ? p.setOverlay(false) : p.setCollapsed(true))}>
                <Icon name="panel-left" />
              </button>
            </div>
          </div>

          <div className="sidebar-body">
            <div className="scroll-area" style={{ padding: "12px 8px" }}>
              <nav aria-label={t("Primary")} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {NAV.map(([target, label, icon]) => (
                  <NavRow key={target} on={() => target === "chat" ? (p.setOverlay(false), p.newChat()) : go(target)} active={p.active === target} icon={<Icon name={icon} />}>{t(label)}</NavRow>
                ))}
              </nav>

              <div className="section-label">{t("Projects")}</div>
              {p.recent.length === 0 ? (
                <div style={{ padding: "4px 8px", fontSize: 13, color: "var(--text-muted)" }}>{t("No projects yet")}</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  {p.recent.map((r) => (
                    <NavRow key={r.path} on={() => { p.setOverlay(false); p.openRecent(r); }} active={p.project?.path === r.path}
                      menu={(e) => openContextMenu(e, [
                        { label: t("Open project"), disabled: p.project?.path === r.path, onSelect: () => { p.setOverlay(false); p.openRecent(r); } },
                        { label: t("Copy path"), onSelect: () => copyText(r.path) },
                      ])}
                      icon={<Icon name={p.project?.path === r.path ? "folder-open" : "folder"} />}>{r.name}</NavRow>
                  ))}
                </div>
              )}

              {p.project && (
                <>
                  <div className="recent-chats-heading"><span className="section-label">{t("Recent")}</span><button type="button" className="recent-chat-action" aria-label={t("New chat")} title={t("New chat")} onClick={() => { p.setOverlay(false); p.newChat(); }}><Icon name="plus" size={14} /></button></div>
                  {p.chats.length === 0 ? <div style={{ padding: "4px 8px", fontSize: 13, color: "var(--text-muted)" }}>{t("No chats yet")}</div> : p.chats.map((chat) => (
                    <div key={chat.key} className={`recent-chat${p.activeChat === chat.key && p.active === "chat" ? " is-active" : ""}`}
                      onContextMenu={(e) => openContextMenu(e, [
                        { label: t("Open chat"), onSelect: () => { p.setOverlay(false); p.openChat(chat.key); } },
                        { label: t("New chat"), onSelect: () => { p.setOverlay(false); p.newChat(); } },
                        { label: t("Copy title"), onSelect: () => copyText(chat.title) },
                        { label: t("Delete chat"), danger: true, disabled: chat.running, onSelect: () => p.deleteChat(chat.key) },
                      ])}>
                      <button type="button" className="recent-chat-open" aria-current={p.activeChat === chat.key && p.active === "chat" ? "page" : undefined} title={chat.title} onClick={() => { p.setOverlay(false); p.openChat(chat.key); }}>{chat.title}</button>
                      <Menu label={t("Options for {0}", chat.title)} triggerClassName="recent-chat-action" triggerContent={<Icon name="more-horizontal" size={16} />} items={[{ label: t("Delete chat"), danger: true, disabled: chat.running, onSelect: () => p.deleteChat(chat.key) }]} />
                    </div>
                  ))}
                </>
              )}
            </div>

            <details className="sidebar-setup" open>
              <summary><SlidersHorizontal size={15} />{t("Agent setup")}<Icon name="chevron-down" size={14} /></summary>
              <nav aria-label={t("Agent setup")}>
                {setup.map(([page, label, Glyph, count]) => (
                  <button type="button" className="nav-row" key={page} onClick={() => { p.setOverlay(false); p.openSettings(page); }}>
                    <Glyph size={15} aria-hidden="true" /><span style={ellipsis}>{t(label)}</span>
                    {count !== undefined && count > 0 && <small className="tabular-nums">{count}</small>}
                  </button>
                ))}
              </nav>
            </details>
          </div>
        </div>

        <div style={{ padding: 12, borderTop: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Avatar user={p.user} />
            <div>
              <div style={{ fontSize: 13, fontWeight: 500 }}>{p.user}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("Local profile")}</div>
            </div>
          </div>
          <button type="button" aria-label={t("Settings")} className="btn btn-ghost btn-icon" onClick={() => go("settings")}>
            <Icon name="settings" />
          </button>
        </div>
      </ResizablePanel>

      <aside className={`rail${p.collapsed ? " is-forced" : ""}`} aria-label={t("Primary rail")}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
          <button type="button" title={t("Expand sidebar")} aria-label={t("Expand sidebar")} className="rail-btn"
            onClick={() => (p.collapsed ? p.setCollapsed(false) : p.setOverlay(true))}>
            <Mark />
          </button>
          <div style={{ width: 24, height: 1, background: "var(--border)", margin: "2px 0" }} />
          {NAV.map(([target, label, icon]) => (
            <button key={target} type="button" title={t(label)} aria-label={t(label)} className={`rail-btn${p.active === target ? " is-active" : ""}`} onClick={() => target === "chat" ? (p.setOverlay(false), p.newChat()) : go(target)}>
              <Icon name={icon} />
            </button>
          ))}
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
          <button type="button" title={t("Settings")} aria-label={t("Settings")} className="rail-btn" onClick={() => go("settings")}>
            <Icon name="settings" />
          </button>
          <Avatar user={p.user} size={30} />
        </div>
      </aside>
      {p.overlay && <div className="sidebar-scrim" onClick={() => p.setOverlay(false)} />}
    </>
  );
}
