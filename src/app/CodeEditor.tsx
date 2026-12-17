import { t } from "@/state/i18n";
import { useEffect, useRef } from "react";
import * as monaco from "monaco-editor/editor/editor.api";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import "monaco-editor/editor/contrib/find/browser/findController.js";
import "monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js";
import "monaco-editor/editor/contrib/comment/browser/comment.js";
import "monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js";
import "monaco-editor/editor/contrib/folding/browser/folding.js";
import "monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js";
import "monaco-editor/editor/contrib/multicursor/browser/multicursor.js";
import "monaco-editor/editor/contrib/stickyScroll/browser/stickyScrollContribution.js";
import "monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter.js";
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

export type Cursor = { line: number; column: number; language: string; selected: number };
export type Selection = { text: string; from: number; to: number };

// Monaco wants #RRGGBB or #RRGGBBAA. The tokens are hex, so a tint is the token plus an alpha byte.
const tint = (color: string, alpha: number) => /^#[0-9a-f]{6}$/i.test(color) ? color + Math.round(alpha * 255).toString(16).padStart(2, "0") : color;

export function CodeEditor({ workspace, project, change, save, cursor, ask }: {
  workspace: Workspace;
  project: string;
  change: (path: string, text: string) => void;
  save: () => void;
  cursor: (position: Cursor | null) => void;
  ask: (selection: Selection) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const models = useRef(new Map<string, { model: monaco.editor.ITextModel; draftVersion?: number }>());
  const positions = useRef(new Map<string, monaco.editor.ICodeEditorViewState>());
  const prefs = usePrefs();
  const ariaLabel = t("Code editor");
  const actions = useRef({ save, change, cursor, ask, active: workspace.active });
  actions.current = { save, change, cursor, ask, active: workspace.active };
  const askLabel = t("Ask Phobos about selection");

  useEffect(() => {
    preparedWorker = new EditorWorker();
    const html = document.documentElement;
    const setTheme = () => {
      const css = getComputedStyle(html);
      const v = (name: string) => css.getPropertyValue(name).trim();
      const syntax = (name: string) => v(name).slice(1);
      const accent = v("--accent"), muted = v("--text-muted"), border = v("--border-strong");
      monaco.editor.defineTheme("phobos", {
        base: html.dataset.theme === "light" ? "vs" : "vs-dark", inherit: true,
        // Colores de sintaxis de Stitch (--syntax-*); Monaco los quiere sin "#".
        rules: [
          { token: "keyword", foreground: syntax("--syntax-keyword") },
          { token: "string", foreground: syntax("--syntax-string") },
          { token: "number", foreground: syntax("--syntax-function") },
          { token: "type.identifier", foreground: syntax("--syntax-function") },
          { token: "comment", foreground: muted.slice(1), fontStyle: "italic" },
        ],
        colors: {
          "editor.background": v("--bg"),
          "editor.foreground": v("--text-primary"),
          "editorLineNumber.foreground": muted,
          "editorLineNumber.activeForeground": accent,
          "editorCursor.foreground": accent,
          "editor.lineHighlightBackground": tint(accent, 0.05),
          "editor.lineHighlightBorder": "#00000000",
          "editor.selectionBackground": tint(accent, 0.3),
          "editor.inactiveSelectionBackground": tint(accent, 0.15),
          "editor.selectionHighlightBackground": tint(accent, 0.14),
          "editor.wordHighlightBackground": tint(accent, 0.14),
          "editor.findMatchBackground": tint(accent, 0.45),
          "editor.findMatchHighlightBackground": tint(accent, 0.2),
          "editorBracketMatch.background": tint(accent, 0.16),
          "editorBracketMatch.border": tint(accent, 0.7),
          "editorIndentGuide.background1": tint(muted, 0.18),
          "editorIndentGuide.activeBackground1": tint(muted, 0.5),
          "editorGutter.background": v("--bg"),
          "editorWidget.background": v("--surface"),
          "editorWidget.border": border,
          "editorSuggestWidget.background": v("--surface"),
          "editorSuggestWidget.border": border,
          "editorSuggestWidget.selectedBackground": v("--surface-high"),
          "editorHoverWidget.background": v("--surface"),
          "editorHoverWidget.border": border,
          "input.background": v("--surface-low"),
          "input.border": border,
          "focusBorder": tint(accent, 0.8),
          "list.hoverBackground": v("--surface-low"),
          "list.activeSelectionBackground": v("--surface-high"),
          "list.focusBackground": v("--surface-high"),
          "scrollbarSlider.background": tint(muted, 0.18),
          "scrollbarSlider.hoverBackground": tint(muted, 0.32),
          "scrollbarSlider.activeBackground": tint(accent, 0.5),
          "minimap.background": v("--bg"),
          "minimapSlider.background": tint(accent, 0.1),
          "minimapSlider.hoverBackground": tint(accent, 0.2),
          "minimapSlider.activeBackground": tint(accent, 0.3),
          "editorStickyScroll.background": v("--surface"),
          "editorStickyScrollHover.background": v("--surface-high"),
          "menu.background": v("--surface"),
          "menu.selectionBackground": v("--surface-high"),
          "menu.separatorBackground": border,
        },
      });
      monaco.editor.setTheme("phobos");
    };
    setTheme();
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || html.dataset.reduceMotion !== undefined;
    const editor = monaco.editor.create(host.current!, {
      model: null, theme: "phobos", fontFamily: `"${prefs.editorFont}", monospace`, fontSize: prefs.fontSize, lineHeight: Math.round(prefs.fontSize * 1.55),
      automaticLayout: true, scrollBeyondLastLine: false, bracketPairColorization: { enabled: false }, ariaLabel,
      // Rasgos de Phobos: cursor suave, sin ruido en los bordes, minimapa discreto.
      minimap: { enabled: true, renderCharacters: false, showSlider: "mouseover", maxColumn: 72 },
      cursorBlinking: reduce ? "solid" : "smooth", cursorSmoothCaretAnimation: reduce ? "off" : "on", smoothScrolling: !reduce,
      padding: { top: 12, bottom: 12 }, lineNumbersMinChars: 3, glyphMargin: false, renderLineHighlight: "line", roundedSelection: true,
      overviewRulerBorder: false, hideCursorInOverviewRuler: true, scrollbar: { useShadows: false, verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
      stickyScroll: { enabled: true, maxLineCount: 3 }, guides: { indentation: true, highlightActiveIndentation: true, bracketPairs: false },
      renderWhitespace: "selection", contextmenu: true,
    });
    instance.current = editor;
    const observer = new MutationObserver(setTheme);
    observer.observe(html, { attributes: true, attributeFilter: ["data-theme", "style"] });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => actions.current.save());
    const report = () => {
      const at = editor.getPosition(), model = editor.getModel();
      const picked = editor.getSelection();
      actions.current.cursor(at && model ? { line: at.lineNumber, column: at.column, language: model.getLanguageId(), selected: picked ? model.getValueInRange(picked).length : 0 } : null);
    };
    const moved = editor.onDidChangeCursorSelection(report);
    const switched = editor.onDidChangeModel(report);
    const askAction = editor.addAction({
      id: "phobos.ask", label: askLabel, keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyI], contextMenuGroupId: "navigation", contextMenuOrder: 0,
      run: (ed) => {
        const model = ed.getModel(), range = ed.getSelection();
        if (!model || !range) return;
        actions.current.ask({ text: range.isEmpty() ? "" : model.getValueInRange(range), from: range.startLineNumber, to: range.endLineNumber });
      },
    });
    const listener = editor.onDidChangeModelContent(() => {
      const model = editor.getModel();
      const path = actions.current.active;
      if (path && model && models.current.get(path)?.model === model) actions.current.change(path, model.getValue(undefined, true));
    });
    return () => {
      listener.dispose();
      moved.dispose();
      switched.dispose();
      askAction.dispose();
      actions.current.cursor(null);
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
