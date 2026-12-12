import { useEffect, useState } from "react";
import { ArrowUp, CircleX, Terminal, TriangleAlert } from "lucide-react";
import { gitBranch, type GitBranch } from "../ipc";
import { useLog } from "../state/log";
import { Icon } from "../ui/Icon";
import { BranchMenu } from "./BranchMenu";

export function StatusBar({ path, locked, terminal, toggleTerminal, active, connected, openLogs, openAgents, openConnections }: {
  path?: string; locked: boolean; terminal: boolean; toggleTerminal: () => void;
  active: number; connected: number; openLogs: () => void; openAgents: () => void; openConnections: () => void;
}) {
  const [branch, setBranch] = useState<GitBranch | null>(null);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((n) => n + 1);
  useEffect(() => {
    if (!path) return;
    let live = true;
    let timer: number;
    async function read(path: string) {
      const value = await gitBranch(path).catch(() => null);
      if (!live) return;
      setBranch(value);
      // También hay commits desde la terminal integrada y otros programas.
      if (!document.hidden) timer = window.setTimeout(() => read(path), 5000);
    }
    void read(path);
    window.addEventListener("focus", refresh);
    return () => { live = false; clearTimeout(timer); window.removeEventListener("focus", refresh); };
  }, [path, revision, locked]);

  const entries = useLog();
  const errors = entries.filter((entry) => entry.level === "error").length;
  const warnings = entries.filter((entry) => entry.level === "warn").length;
  const ahead = branch?.ahead;
  const distance = ahead == null ? "Tracking branch unavailable" : `${ahead} ${ahead === 1 ? "commit" : "commits"} ahead of upstream`;
  return (
    <footer className="statusbar" aria-label="Workspace status">
      <div>
        <button type="button" title="Toggle integrated terminal" aria-label="Toggle integrated terminal" aria-pressed={terminal}
          disabled={!path} onClick={toggleTerminal}><Terminal size={15} /></button>
        {path ? <BranchMenu path={path} branch={branch?.name ?? null} disabled={locked} changed={refresh} /> : <span>No project</span>}
        {path && <button type="button" className="status-sync" title={`${distance} · Refresh Git`} aria-label={`${distance} · Refresh Git`} onClick={refresh}>
          {ahead != null && <span data-ahead={ahead > 0}><ArrowUp size={13} />{ahead}</span>}
          <Icon name="refresh-cw" size={13} />
        </button>}
        <button type="button" className="status-logs" title="Open Phobos logs" aria-label={`Phobos logs · ${errors} errors · ${warnings} warnings`} onClick={openLogs}>
          <CircleX size={13} />{errors}<TriangleAlert size={13} />{warnings}
        </button>
      </div>
      <div>
        <button type="button" onClick={openAgents}><Icon name="bot" size={15} />{active} active {active === 1 ? "agent" : "agents"}</button>
        <button type="button" onClick={openConnections}><span className="status-signal" data-connected={connected > 0} />{connected} {connected === 1 ? "provider" : "providers"} connected</button>
      </div>
    </footer>
  );
}
