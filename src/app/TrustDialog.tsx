import { t, translateError } from "@/state/i18n";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";
import { projectConfig, type ProjectConfig } from "../ipc";

// Confiar carga hooks, permisos y servidores MCP del repo: se muestran antes de aceptar.
export function TrustDialog({ path, onTrust, onClose }: { path: string; onTrust: (config: ProjectConfig) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [config, setConfig] = useState<ProjectConfig | null>(null);
  const files = config?.files ?? null;

  useEffect(() => {
    ref.current?.showModal();
    projectConfig(path).then(setConfig, () => setConfig({ files: [], fingerprint: "", problem: "Could not read the project configuration" }));
  }, [path]);

  return (
    <dialog ref={ref} className="dialog trust-dialog" aria-labelledby="dlg-trust" onClose={onClose}>
      <div className="dialog-head">
        <span id="dlg-trust" style={{ fontSize: 14, fontWeight: 600 }}>{t("Trust this project")}</span>
        <button type="button" aria-label={t("Close")} className="btn btn-ghost btn-icon" onClick={() => ref.current?.close()}><Icon name="x" /></button>
      </div>
      <div className="dialog-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ margin: 0 }}>
          {t("Phobos sends shared rules and the selected skill to the active provider. Claude Code and Codex can contact the shared MCP endpoints below. Claude Code can run commands from hooks, native settings, local MCP servers and installed plugins. Review the scripts and plugins separately from these settings.")}
        </p>
        <p style={{ margin: 0 }}>{t("In Auto mode, Claude Code and Codex can automatically review and approve requests for extra permissions, including Git writes and network access.")}</p>
        {config?.problem && <div className="banner banner-error" role="alert" style={{ fontSize: 12 }}>{translateError(config.problem)} {t("This project cannot be trusted until that is fixed.")}</div>}
        {files === null ? (
          <span className="skeleton skeleton-line" style={{ width: 200 }} />
        ) : files.length === 0 && !config?.problem ? (
          <p style={{ margin: 0, color: "var(--text-primary)" }}>{t("There are no project configuration files to review.")}</p>
        ) : (
          files.map((f) => (
            <section key={f.file} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="font-mono" style={{ fontSize: 12, color: "var(--text-primary)" }}>{f.file}</span>
              <pre className="font-mono trust-code">{f.content}</pre>
            </section>
          ))
        )}
      </div>
      <div className="dialog-foot">
        <button type="button" className="btn btn-secondary" onClick={() => ref.current?.close()}>{t("Cancel")}</button>
        <button type="button" className="btn btn-primary" disabled={!config?.fingerprint} onClick={() => { if (config?.fingerprint) onTrust(config); ref.current?.close(); }}>{t("Trust project")}</button>
      </div>
    </dialog>
  );
}
