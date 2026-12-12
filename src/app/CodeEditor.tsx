import { t } from "@/state/i18n";
import { useEffect, useRef } from "react";
import * as monaco from "monaco-editor/editor/editor.api";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import "monaco-editor/editor/contrib/find/browser/findController.js";
import "monaco-editor/languages/definitions/css/register.js";
import "monaco-editor/languages/definitions/go/register.js";
import "monaco-editor/languages/definitions/html/register.js";
import "monaco-editor/languages/definitions/javascript/register.js";
import "monaco-editor/languages/definitions/markdown/register.js";
import "monaco-editor/languages/definitions/python/register.js";
import "monaco-editor/languages/definitions/rust/register.js";
import "monaco-editor/languages/definitions/shell/register.js";
import "monaco-editor/languages/definitions/typescript/register.js";
import "monaco-editor/languages/definitions/yaml/register.js";
import type { Workspace } from "../state/editor";
import { usePrefs } from "../state/prefs";

let preparedWorker: Worker | undefined;
globalThis.MonacoEnvironment = {
  getWorker: () => {
    const worker = preparedWorker ?? new EditorWorker();
    preparedWorker = undefined;
    return worker;
  },
};

export function CodeEditor({ workspace, project, change, save }: {
  workspace: Workspace;
  project: string;
  change: (path: string, text: string) => void;
  save: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const models = useRef(new Map<string, { model: monaco.editor.ITextModel; draftVersion?: number }>());
  const positions = useRef(new Map<string, monaco.editor.ICodeEditorViewState>());
  const prefs = usePrefs();
  const ariaLabel = t("Code editor");
  const actions = useRef({ save, change, active: workspace.active });
  actions.current = { save, change, active: workspace.active };

  useEffect(() => {
    preparedWorker = new EditorWorker();
    const html = document.documentElement;
    const setTheme = () => {
      const css = getComputedStyle(html);
      monaco.editor.defineTheme("phobos", {
        base: html.dataset.theme === "light" ? "vs" : "vs-dark", inherit: true,
        // Colores de sintaxis de Stitch (--syntax-*); Monaco los quiere sin "#".
        rules: [
          { token: "keyword", foreground: css.getPropertyValue("--syntax-keyword").trim().slice(1) },
          { token: "string", foreground: css.getPropertyValue("--syntax-string").trim().slice(1) },
          { token: "type.identifier", foreground: css.getPropertyValue("--syntax-function").trim().slice(1) },
        ],
        colors: {
          "editor.background": css.getPropertyValue("--bg").trim(),
          "editor.foreground": css.getPropertyValue("--text-primary").trim(),
          "editorLineNumber.foreground": css.getPropertyValue("--text-muted").trim(),
          "editorCursor.foreground": css.getPropertyValue("--accent").trim(),
        },
      });
      monaco.editor.setTheme("phobos");
    };
    setTheme();
    const editor = monaco.editor.create(host.current!, {
      model: null, theme: "phobos", fontFamily: `"${prefs.editorFont}", monospace`, fontSize: prefs.fontSize, lineHeight: Math.round(prefs.fontSize * 1.55),
      automaticLayout: true, scrollBeyondLastLine: false, bracketPairColorization: { enabled: false }, ariaLabel, minimap: { enabled: true, renderCharacters: false },
    });
    instance.current = editor;
    const observer = new MutationObserver(setTheme);
    observer.observe(html, { attributes: true, attributeFilter: ["data-theme", "style"] });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => actions.current.save());
    const listener = editor.onDidChangeModelContent(() => {
      const model = editor.getModel();
      const path = actions.current.active;
      if (path && model && models.current.get(path)?.model === model) actions.current.change(path, model.getValue(undefined, true));
    });
    return () => {
      listener.dispose();
      observer.disconnect();
      editor.dispose();
      for (const { model } of models.current.values()) model.dispose();
      models.current.clear();
      positions.current.clear();
      instance.current = null;
      preparedWorker?.terminate();
      preparedWorker = undefined;
    };
  }, []);

  useEffect(() => {
    instance.current?.updateOptions({ ariaLabel, fontFamily: `"${prefs.editorFont}", monospace`, fontSize: prefs.fontSize, lineHeight: Math.round(prefs.fontSize * 1.55) });
  }, [ariaLabel, prefs.editorFont, prefs.fontSize]);

  useEffect(() => {
    const editor = instance.current;
    if (!editor) return;
    const file = workspace.files.find((item) => item.path === workspace.active);
    let entry = file ? models.current.get(file.path) : undefined;
    if (file && !entry) {
      const model = monaco.editor.createModel(file.text, undefined, monaco.Uri.file(`${project}/${file.path}`));
      entry = { model, draftVersion: file.draftVersion };
      models.current.set(file.path, entry);
    } else if (file && entry && entry.draftVersion !== file.draftVersion) {
      entry.draftVersion = file.draftVersion;
      entry.model.pushStackElement();
      entry.model.pushEditOperations([], [{ range: entry.model.getFullModelRange(), text: file.text }], () => null);
      entry.model.pushStackElement();
    }
    const model = entry?.model;
    if (editor.getModel() !== (model ?? null)) {
      const previous = editor.getModel();
      const position = editor.saveViewState();
      if (previous && position) positions.current.set(previous.uri.toString(), position);
      editor.setModel(model ?? null);
      const saved = model && positions.current.get(model.uri.toString());
      if (saved) editor.restoreViewState(saved);
    }
    for (const [path, { model: openModel }] of models.current) {
      if (workspace.files.some((item) => item.path === path)) continue;
      positions.current.delete(openModel.uri.toString());
      openModel.dispose();
      models.current.delete(path);
    }
  }, [project, workspace]);

  return <div className="editor-code" ref={host} hidden={!workspace.active} />;
}
