import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { listFiles, readDocument, saveDocument, type FileEntry } from "../ipc";
import { markSaved, type Workspace } from "../state/editor";
import type { Project } from "../state/projects";
import { Icon } from "../ui/Icon";
import { CodeEditor } from "./CodeEditor";
import "../styles/editor.css";

const Terminal = lazy(() => import("./Terminal"));
const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);

type TreeProps = { project: string; active: string | null; refresh: number; open: (path: string) => void };

function Folder({ entry, path, level, ...tree }: TreeProps & { entry: FileEntry; path: string; level: number }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" className="editor-tree-row" style={{ paddingInlineStart: 8 + level * 12 }} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={14} /><span>{entry.name}</span>
      </button>
      {open && <Directory {...tree} directory={path} level={level + 1} />}
    </li>
  );
}

function Directory({ directory, level, ...tree }: TreeProps & { directory: string; level: number }) {
  const [entries, setEntries] = useState<FileEntry[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    listFiles(tree.project, directory).then((result) => {
      if (current) { setEntries(result); setError(""); }
    }, (reason) => { if (current) setError(String(reason)); });
    return () => { current = false; };
  }, [tree.project, directory, tree.refresh]);
  if (error) return <p className="editor-tree-message" role="alert">{error}</p>;
  if (!entries) return <p className="editor-tree-message" role="status">Loading files…</p>;
  if (entries.length === 0) return <p className="editor-tree-message">Empty folder</p>;
  return (
    <ul className="editor-tree-list">
      {entries.map((entry) => {
        const path = directory ? `${directory}/${entry.name}` : entry.name;
        return entry.directory ? <Folder key={path} entry={entry} path={path} level={level} {...tree} /> : (
          <li key={path}>
            <button type="button" className="editor-tree-row" style={{ paddingInlineStart: 8 + level * 12 }} aria-current={tree.active === path || undefined} onClick={() => tree.open(path)}>
              <Icon name="file-code" size={14} /><span>{entry.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function Editor({ project, workspace, update, openProject }: {
  project: Project | null;
  workspace: Workspace;
  update: (change: (workspace: Workspace) => Workspace) => void;
  openProject: () => void;
}) {
  const [refresh, setRefresh] = useState(0);
  const [terminal, setTerminal] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const request = useRef(0);
  const writing = useRef(false);
  const current = workspace.files.find((file) => file.path === workspace.active);

  if (!project) return (
    <div className="editor-welcome">
      <h1>Open a project to edit files</h1>
      <button type="button" className="btn btn-primary" onClick={openProject}>Open a project</button>
    </div>
  );
  const path = project.path;

  async function openDocument(filePath: string) {
    const id = ++request.current;
    setError("");
    if (workspace.files.some((file) => file.path === filePath)) {
      update((s) => ({ ...s, active: filePath }));
      return;
    }
    try {
      const doc = await readDocument(path, filePath);
      if (request.current !== id) return;
      update((s) => ({ active: filePath, files: [...s.files, { ...doc, path: filePath, saved: doc.text }] }));
    } catch (reason) { if (request.current === id) setError(String(reason)); }
  }

  async function save() {
    if (!current || current.text === current.saved || writing.current) return;
    writing.current = true;
    setSaving(true);
    setError("");
    try {
      const revision = await saveDocument(path, current.path, { text: current.text, revision: current.revision });
      update((s) => markSaved(s, current.path, current.text, revision));
    } catch (reason) { setError(String(reason)); }
    finally { writing.current = false; setSaving(false); }
  }

  function closeDocument(filePath: string) {
    const file = workspace.files.find((item) => item.path === filePath);
    if (!file || (file.text !== file.saved && !window.confirm(`Discard unsaved changes to ${basename(filePath)}?`))) return;
    update((s) => {
      const files = s.files.filter((item) => item.path !== filePath);
      return { files, active: s.active === filePath ? files.at(-1)?.path ?? null : s.active };
    });
  }

  return (
    <div className="editor-workspace">
      <aside className="editor-explorer" aria-label="File explorer">
        <div className="editor-toolbar">
          <span className="editor-toolbar-label"><Icon name="folder" /> {project.name}</span>
          <button type="button" className="btn btn-ghost btn-icon" aria-label="Refresh files" onClick={() => setRefresh((n) => n + 1)}><Icon name="refresh-cw" /></button>
        </div>
        <div className="editor-tree" aria-label="Project files">
          <Directory project={path} active={workspace.active} refresh={refresh} directory="" level={0} open={openDocument} />
        </div>
      </aside>
      <main className="editor-main">
        <div className="editor-toolbar">
          <div className="editor-files" aria-label="Open files">
            {workspace.files.map((file) => (
              <div className="editor-file" key={file.path} data-current={file.path === workspace.active}>
                <button type="button" aria-pressed={file.path === workspace.active} title={file.path} onClick={() => openDocument(file.path)}>
                  <Icon name="file-code" size={14} /><span>{basename(file.path)}</span>
                  {file.saved !== file.text && <span className="dot-6 editor-unsaved" aria-label="Unsaved changes" />}
                </button>
                <button type="button" aria-label={`Close ${basename(file.path)}`} disabled={saving} onClick={() => closeDocument(file.path)}><Icon name="x" size={14} /></button>
              </div>
            ))}
          </div>
          <button type="button" className="btn btn-secondary" disabled={saving || !current || current.text === current.saved} onClick={save}>{saving ? "Saving…" : "Save"}</button>
          <button type="button" className="btn btn-secondary" aria-pressed={terminal} onClick={() => setTerminal(!terminal)}><Icon name="terminal" /> Terminal</button>
        </div>
        {error && <div className="editor-error banner banner-error" role="alert">{error}</div>}
        <CodeEditor workspace={workspace} project={path} save={save} change={(filePath, text) => update((s) => ({ ...s, files: s.files.map((file) => file.path === filePath ? { ...file, text } : file) }))} />
        {!current && <div className="editor-welcome"><h1>Select a file in the explorer</h1></div>}
        {terminal && <Suspense fallback={<div className="editor-terminal" role="status">Loading terminal…</div>}><Terminal project={path} close={() => setTerminal(false)} /></Suspense>}
      </main>
    </div>
  );
}
