import { t } from "@/state/i18n";
import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import "@xterm/xterm/css/xterm.css";
import { closeTerminal, readTerminal, resizeTerminal, startTerminal, writeTerminal, type ProviderId } from "../ipc";
import { Icon } from "../ui/Icon";
import { loadPrefs } from "../state/prefs";

export default function TerminalPane({ project, close, doctor = false, login }: { project: string; doctor?: boolean; login?: ProviderId; close: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("Starting…");

  useEffect(() => {
    const container = host.current!;
    const prefs = loadPrefs();
    const terminal = new Terminal({ fontFamily: `"${prefs.editorFont}", monospace`, fontSize: Math.max(10, prefs.fontSize - 1), scrollback: Math.min(Math.max(prefs.scrollback, 100), 100000), cursorBlink: false, screenReaderMode: true });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    const theme = () => {
      const styles = getComputedStyle(container);
      terminal.options.theme = {
        background: styles.getPropertyValue("--bg").trim(),
        foreground: styles.getPropertyValue("--text-primary").trim(),
        cursor: styles.getPropertyValue("--accent").trim(),
      };
    };
    theme();
    terminal.open(container);
    try { terminal.loadAddon(new WebglAddon()); } catch { /* xterm keeps its native renderer */ }
    fit.fit();
    const themeObserver = new MutationObserver(theme);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });
    const observer = new ResizeObserver(() => { if (container.clientWidth && container.clientHeight) fit.fit(); });
    observer.observe(container);

    let active = true;
    let id: number | undefined;
    let writes = Promise.resolve();
    const fail = (error: unknown) => { if (active) setStatus(String(error)); };
    const data = terminal.onData((input) => {
      writes = writes.then(async () => {
        if (!active || id === undefined) return;
        // Bound a pasted value on the IPC boundary without splitting a surrogate pair.
        for (let i = 0; i < input.length;) {
          let end = Math.min(i + 4000, input.length);
          if (end < input.length && /[\uD800-\uDBFF]/.test(input[end - 1])) end--;
          if (!active) return;
          await writeTerminal(id, input.slice(i, end));
          i = end;
        }
      }).catch(fail);
    });
    const resize = terminal.onResize(({ cols, rows }) => {
      if (id !== undefined) void resizeTerminal(id, cols, rows).catch(fail);
    });

    void (async () => {
      const session = await startTerminal(project, terminal.cols, terminal.rows, prefs.shell, doctor, login);
      if (!active) { await closeTerminal(session); return; }
      id = session;
      await resizeTerminal(session, terminal.cols, terminal.rows);
      if (!active) return;
      setStatus("");
      terminal.focus();
      while (active) {
        const frame = new Uint8Array(await readTerminal(session));
        if (!active || frame.length === 0) break;
        if (frame[0] === 1) {
          await new Promise<void>((done) => requestAnimationFrame(() => {
            if (active) terminal.write(frame.subarray(1), done);
            else done();
          }));
        }
      }
      if (active) setStatus(login ? "Sign-in finished" : doctor ? "Diagnostic finished" : "Shell exited");
      if (id === session) { id = undefined; await closeTerminal(session); }
    })().catch(fail);

    return () => {
      active = false;
      if (id !== undefined) void closeTerminal(id).catch(() => {});
      id = undefined;
      observer.disconnect();
      themeObserver.disconnect();
      data.dispose();
      resize.dispose();
      terminal.dispose();
    };
  }, [project, doctor, login]);

  return (
    <>
      <div className="panel-head">
        <div role="tablist" aria-label={t("Terminal sessions")} style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
          <button role="tab" aria-selected="true" type="button" className="btn" style={{ height: 26, padding: "0 10px", background: "var(--bg)", color: "var(--text-primary)", borderColor: "var(--border)" }}>
            <Icon name="terminal" size={14} /><span className="font-mono" style={{ fontSize: 12 }}>{project.slice(project.lastIndexOf("/") + 1)}</span>
          </button>
          {status && <span className="editor-terminal-status" role="status">{t(status)}</span>}
        </div>
        <button className="btn btn-ghost btn-icon" style={{ width: 26, height: 26 }} type="button" aria-label={t("Close terminal")} onClick={close}><Icon name="x" size={14} /></button>
      </div>
      <div className="terminal-screen" ref={host} />
    </>
  );
}
