import { t } from "@/state/i18n";
import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import "@xterm/xterm/css/xterm.css";
import { closeTerminal, readTerminal, resizeTerminal, startTerminal, writeTerminal, type ProviderId } from "../ipc";
import { Icon } from "../ui/Icon";
import { loadPrefs } from "../state/prefs";
import { copyText, openContextMenu, type ContextItem } from "../ui/ContextMenu";

const MAX_TABS = 8;
const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);

// One shell. Stays mounted while its tab is in the background, so the session keeps running.
// `onExit` closes a plain shell's tab when the shell ends (`exit`); sign-in and doctor keep their last output.
function Session({ project, doctor, login, visible, onExit, extra }: { project: string; doctor?: boolean; login?: ProviderId; visible: boolean; onExit?: () => void; extra?: () => ContextItem[] }) {
  const host = useRef<HTMLDivElement>(null);
  const shell = useRef<Terminal | null>(null);
  const [status, setStatus] = useState("Starting…");
  const latest = useRef({ onExit, extra });
  latest.current = { onExit, extra };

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
    shell.current = terminal;
    terminal.open(container);
    const menu = (e: MouseEvent) => openContextMenu(e, [
      { label: t("Copy"), disabled: !terminal.hasSelection(), onSelect: () => copyText(terminal.getSelection()) },
      { label: t("Paste"), onSelect: () => void navigator.clipboard.readText().then((text) => terminal.paste(text)).catch(() => {}) },
      { label: t("Select all"), onSelect: () => terminal.selectAll() },
      { label: t("Clear"), separator: true, onSelect: () => terminal.clear() },
      ...(latest.current.extra?.().map((it, n) => (n === 0 ? { ...it, separator: true } : it)) ?? []),
    ]);
    container.addEventListener("contextmenu", menu);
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
      if (id === session) { id = undefined; await closeTerminal(session); }
      if (!active) return;
      if (login || doctor || !latest.current.onExit) setStatus(login ? "Sign-in finished" : doctor ? "Diagnostic finished" : "Shell exited");
      else latest.current.onExit();
    })().catch(fail);

    return () => {
      active = false;
      if (id !== undefined) void closeTerminal(id).catch(() => {});
      id = undefined;
      container.removeEventListener("contextmenu", menu);
      shell.current = null;
      observer.disconnect();
      themeObserver.disconnect();
      data.dispose();
      resize.dispose();
      terminal.dispose();
    };
  }, [project, doctor, login]);

  useEffect(() => { if (visible) shell.current?.focus(); }, [visible]);

  return (
    <div className="terminal-session" hidden={!visible}>
      {status && <p className="editor-terminal-status" role="status">{t(status)}</p>}
      <div className="terminal-screen" ref={host} />
    </div>
  );
}

type Props = { project: string; doctor?: boolean; login?: ProviderId; close: () => void };

// Doctor and sign-in: one session, no tabs.
function Single({ project, doctor, login, close }: Props) {
  return (
    <>
      <div className="panel-head">
        <button role="tab" aria-selected="true" type="button" className="btn" style={{ height: 26, padding: "0 10px", background: "var(--bg)", color: "var(--text-primary)", borderColor: "var(--border)", minWidth: 0 }}>
          <Icon name="terminal" size={14} /><span className="font-mono" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis" }}>{basename(project)}</span>
        </button>
        <button className="btn btn-ghost btn-icon" style={{ width: 26, height: 26 }} type="button" aria-label={t("Close terminal")} onClick={close}><Icon name="x" size={14} /></button>
      </div>
      <Session project={project} doctor={doctor} login={login} visible />
    </>
  );
}

// Several shells in one panel, one tab each. `exit` in a shell closes its tab; the last one closes the panel.
function Tabs({ project, close }: { project: string; close: () => void }) {
  const next = useRef(2);
  const [tabs, setTabs] = useState([1]);
  const [active, setActive] = useState(1);
  const add = () => {
    if (tabs.length >= MAX_TABS) return;
    const id = next.current++;
    setTabs([...tabs, id]);
    setActive(id);
  };
  const drop = (id: number) => {
    const rest = tabs.filter((n) => n !== id);
    if (!rest.length) return close();
    setTabs(rest);
    if (active === id) setActive(rest[Math.min(tabs.indexOf(id), rest.length - 1)]);
  };
  const keep = (id: number) => { setTabs([id]); setActive(id); };
  const items = (id: number): ContextItem[] => [
    { label: t("New terminal"), disabled: tabs.length >= MAX_TABS, onSelect: add },
    { label: t("Close terminal"), separator: true, onSelect: () => drop(id) },
    { label: t("Close others"), disabled: tabs.length < 2, onSelect: () => keep(id) },
    { label: t("Close all"), onSelect: close },
  ];
  const label = (id: number) => (id === tabs[0] ? basename(project) : `${basename(project)} ${id}`);
  const move = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const id = tabs[(tabs.indexOf(active) + step + tabs.length) % tabs.length];
    setActive(id);
    document.getElementById(`term-tab-${id}`)?.focus();
  };
  return (
    <>
      <div className="panel-head">
        <div role="tablist" aria-label={t("Terminal sessions")} className="term-tabs" onKeyDown={move}>
          {tabs.map((id) => (
            <div key={id} className="term-tab" aria-selected={id === active}>
              <button type="button" role="tab" id={`term-tab-${id}`} aria-selected={id === active} tabIndex={id === active ? 0 : -1} aria-controls={`term-pane-${id}`}
                onClick={() => setActive(id)} onAuxClick={(e) => { if (e.button === 1) drop(id); }} onContextMenu={(e) => openContextMenu(e, items(id))}>
                <Icon name="terminal" size={14} /><span className="font-mono">{label(id)}</span>
              </button>
              <button type="button" tabIndex={-1} aria-label={t("Close {0}", label(id))} onClick={() => drop(id)}><Icon name="x" size={12} /></button>
            </div>
          ))}
          <button type="button" className="btn btn-ghost btn-icon" style={{ width: 26, height: 26 }} aria-label={t("New terminal")} title={t("New terminal")} disabled={tabs.length >= MAX_TABS} onClick={add}><Icon name="plus" size={14} /></button>
        </div>
        <button className="btn btn-ghost btn-icon" style={{ width: 26, height: 26 }} type="button" aria-label={t("Close terminal")} onClick={close}><Icon name="x" size={14} /></button>
      </div>
      {tabs.map((id) => <div key={id} id={`term-pane-${id}`} role="tabpanel" aria-labelledby={`term-tab-${id}`} className="terminal-pane" hidden={id !== active}>
        <Session project={project} visible={id === active} onExit={() => drop(id)} extra={() => items(id)} />
      </div>)}
    </>
  );
}

export default function TerminalPane(props: Props) {
  return props.doctor || props.login ? <Single {...props} /> : <Tabs project={props.project} close={props.close} />;
}
