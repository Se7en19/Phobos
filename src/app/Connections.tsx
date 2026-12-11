import { useState } from "react";
import { Icon } from "../ui/Icon";
import { Menu } from "../ui/Menu";
import { providerColor, type ProviderStatus } from "../ipc";
import { tildePath } from "../state/projects";
import { toast } from "../ui/toast";

const mono = { fontSize: 12, color: "var(--text-muted)" } as const;

function Status({ p }: { p: ProviderStatus }) {
  if (!p.binary) return <span style={{ fontSize: 12, color: "var(--on-error-subtle)" }}>Not installed</span>;
  if (p.signed_in === false) return <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Not signed in</span>;
  if (p.signed_in === null) return <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Sign-in status unknown</span>;
  return (
    <span style={{ fontSize: 12, color: "var(--text-secondary)", display: "inline-flex", alignItems: "center", gap: 6 }}>
      <Icon name="check" /><span>Signed in</span>
    </span>
  );
}

function Card({ p, user, test, tested, signIn }: { p: ProviderStatus; user: string; test: () => void; tested?: string; signIn: () => void }) {
  return (
    <article className="conn-card">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span className="provider-chip"><span className="dot-6" style={{ background: providerColor(p.id) }} /><span>{p.name}</span></span>
          <Status p={p} />
          {p.binary ? (
            <>
              <span className="font-mono" style={mono}>{tildePath(p.binary, user)}</span>
              <span className="font-mono" style={mono}>{p.version ? `v${p.version}` : "version unknown"}</span>
            </>
          ) : (
            <span className="font-mono" style={mono}>binary not found in PATH</span>
          )}
        </div>
        {!p.binary ? (
          <button type="button" className="btn btn-secondary" disabled title="Install it with your package manager, then rescan">Install CLI</button>
        ) : p.signed_in === false ? (
          <button type="button" className="btn btn-primary" onClick={signIn}>Sign in</button>
        ) : (
          <Menu label="Manage" items={[
            { label: "Test connection", hint: tested ?? "CLI", onSelect: test },
            { label: "Copy CLI path", onSelect: () => navigator.clipboard.writeText(p.binary!).then(() => toast("Copied", "ok", "copy"), () => toast("Could not copy", "error")) },
          ]} />
        )}
      </div>
    </article>
  );
}

function Skeleton() {
  return (
    <article className="conn-card" aria-hidden="true">
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span className="skeleton" style={{ width: 96, height: 24 }} />
        <span className="skeleton skeleton-line" style={{ width: 72 }} />
        <span className="skeleton skeleton-line" style={{ width: 160 }} />
      </div>
    </article>
  );
}

export function Connections({ providers, user, rescan, signIn }: { providers: ProviderStatus[] | null; user: string; rescan: () => Promise<ProviderStatus[]>; signIn: () => void }) {
  const [tested, setTested] = useState<Record<string, string>>({});
  const found = providers?.filter((p) => p.binary) ?? [];

  async function test(id: string) {
    const fresh = await rescan();
    const p = fresh.find((x) => x.id === id);
    setTested((t) => ({ ...t, [id]: p?.version ? `${p.check_ms}ms OK` : "Failed" }));
    if (!p?.version) toast("Connection test failed", "error");
  }

  return (
    <div className="settings-content">
      <header style={{ paddingBottom: 16, borderBottom: "1px solid var(--border)" }}>
        <h1 style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 600, color: "var(--text-primary)" }}>Connections</h1>
        <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-secondary)" }}>Detected CLI binaries, subscription status, and session management per provider.</p>
      </header>
      <div style={{ padding: "10px 14px", borderRadius: "var(--radius-control)", background: "var(--surface)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <span style={{ fontSize: 13, color: "var(--text-secondary)" }} aria-live="polite">
          {providers === null ? "Scanning PATH for agent CLIs…" : (
            <>Detected {found.length} CLI{found.length === 1 ? "" : "s"} on this machine{found.length > 0 && " ("}
              {found.map((p, i) => (
                <span key={p.id}>{i > 0 && ", "}<span className="font-mono" style={{ fontSize: 12 }}>{p.binary!.split("/").pop()}</span></span>
              ))}{found.length > 0 && ")"}.</>
          )}
        </span>
        <button type="button" className="btn btn-ghost" style={{ height: "auto", padding: 0, fontSize: 12, color: "var(--text-primary)", textDecoration: "underline", textUnderlineOffset: 3, background: "none" }}
          onClick={() => rescan()} disabled={providers === null}>
          Rescan paths
        </button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {providers === null
          ? [0, 1, 2, 3].map((i) => <Skeleton key={i} />)
          : providers.map((p) => <Card key={p.id} p={p} user={user} test={() => test(p.id)} tested={tested[p.id]} signIn={signIn} />)}
      </div>
    </div>
  );
}
