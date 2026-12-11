import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";
import { projectConfig, type ProjectConfig } from "../ipc";

// Confiar carga hooks, permisos y servidores MCP del repo: se muestran antes de aceptar.
export function TrustDialog({ path, onTrust, onClose }: { path: string; onTrust: (fingerprint: string) => void; onClose: () => void }) {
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
        <span id="dlg-trust" style={{ fontSize: 14, fontWeight: 600 }}>Trust this project</span>
        <button type="button" aria-label="Close" className="btn btn-ghost btn-icon" onClick={() => ref.current?.close()}><Icon name="x" /></button>
      </div>
      <div className="dialog-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ margin: 0 }}>
          Claude will load this project's settings, hooks and MCP servers. Hooks and servers run commands on your machine. Only trust repositories you know.
        </p>
        {config?.problem && <div className="banner banner-error" role="alert" style={{ fontSize: 12 }}>{config.problem}. This project cannot be trusted until that is fixed.</div>}
        {files === null ? (
          <span className="skeleton skeleton-line" style={{ width: 200 }} />
        ) : files.length === 0 && !config?.problem ? (
          <p style={{ margin: 0, color: "var(--text-primary)" }}>This project has no Claude settings or MCP config right now.</p>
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
        <button type="button" className="btn btn-secondary" onClick={() => ref.current?.close()}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!config?.fingerprint} onClick={() => { onTrust(config!.fingerprint); ref.current?.close(); }}>Trust project</button>
      </div>
    </dialog>
  );
}
