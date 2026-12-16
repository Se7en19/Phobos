import { t } from "../state/i18n";
import { useState } from "react";
import { Icon } from "../ui/Icon";
import { Menu } from "../ui/Menu";
import { providerColor, type ProviderStatus } from "../ipc";
import { tildePath } from "../state/projects";
import { toast } from "../ui/toast";

const mono = { fontSize: 12, color: "var(--text-muted)" } as const;

function Status({ p }: { p: ProviderStatus }) {
  if (!p.binary) return <span style={{ fontSize: 12, color: "var(--on-error-subtle)" }}>{t("Not installed")}</span>;
  if (p.signed_in === false) return <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("Not signed in")}</span>;
  if (p.signed_in === null) return <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("Sign-in status unknown")}</span>;
  return (
    <span style={{ fontSize: 12, color: "var(--text-secondary)", display: "inline-flex", alignItems: "center", gap: 6 }}>
      <Icon name="check" /><span>{t("Signed in")}</span>
    </span>
  );
}

function Card({ p, user, test, tested, signIn }: { p: ProviderStatus; user: string; test: () => void; tested?: number | null; signIn: (id: ProviderStatus["id"]) => void }) {
  return (
    <article className="conn-card">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span className="provider-chip"><span className="dot-6" style={{ background: providerColor(p.id) }} /><span>{p.name}</span></span>
          <Status p={p} />
          {p.binary ? (
            <>
              <span className="font-mono" style={mono}>{tildePath(p.binary, user)}</span>
              <span className="font-mono" style={mono}>{p.version ? `v${p.version}` : t("version unknown")}</span>
            </>
          ) : (
            <span className="font-mono" style={mono}>{t("CLI not found in PATH")}</span>
          )}
        </div>
        {!p.binary ? (
          <button type="button" className="btn btn-secondary" disabled title={t("Install it with your package manager, then rescan")}>{t("Install CLI")}</button>
        ) : p.signed_in === false ? (
          <button type="button" className="btn btn-primary" onClick={() => signIn(p.id)}>{t("Sign in")}</button>
        ) : (
          <Menu label={t("Manage")} items={[
            { label: t("Test connection"), hint: tested === undefined ? "CLI" : tested === null ? t("Failed") : t("{0} ms · OK", tested), onSelect: test },
            { label: t("Copy CLI path"), onSelect: () => navigator.clipboard.writeText(p.binary!).then(() => toast(t("Copied"), "ok", "copy"), () => toast(t("Could not copy"), "error")) },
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

export function Connections({ providers, user, rescan, signIn }: { providers: ProviderStatus[] | null; user: string; rescan: () => Promise<ProviderStatus[]>; signIn: (id: ProviderStatus["id"]) => void }) {
  const [tested, setTested] = useState<Record<string, number | null>>({});
  const found = providers?.filter((p) => p.binary) ?? [];

  async function test(id: string) {
    const fresh = await rescan();
    const p = fresh.find((x) => x.id === id);
    setTested((t) => ({ ...t, [id]: p?.version ? p.check_ms : null }));
    if (!p?.version) toast(t("Connection test failed"), "error");
  }

  return (
    <div className="settings-content">
      <header style={{ paddingBottom: 16, borderBottom: "1px solid var(--border)" }}>
        <h1 style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 600, color: "var(--text-primary)" }}>{t("Connections")}</h1>
        <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-secondary)" }}>{t("Check which provider CLIs are installed and where you’re signed in.")}</p>
      </header>
      <div style={{ padding: "10px 14px", borderRadius: "var(--radius-control)", background: "var(--surface)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <span style={{ fontSize: 13, color: "var(--text-secondary)" }} aria-live="polite">
          {providers === null ? t("Scanning PATH for agent CLIs…") : (
            <>{found.length === 0 ? t("No CLIs found") : found.length === 1 ? t("Found one CLI") : t("Found {0} CLIs", found.length)}{found.length > 0 && " ("}
              {found.map((p, i) => (
                <span key={p.id}>{i > 0 && ", "}<span className="font-mono" style={{ fontSize: 12 }}>{p.binary!.split("/").pop()}</span></span>
              ))}{found.length > 0 && ")"}</>
          )}
        </span>
        <button type="button" className="btn btn-ghost" style={{ height: "auto", padding: 0, fontSize: 12, color: "var(--text-primary)", textDecoration: "underline", textUnderlineOffset: 3, background: "none" }}
          onClick={() => rescan()} disabled={providers === null}>
          {t("Rescan paths")}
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
