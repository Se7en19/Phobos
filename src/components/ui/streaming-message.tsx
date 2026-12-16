"use client";

import { locale, t } from "@/state/i18n";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { parsePatch } from "@/lib/chatcn-diff";
import { TooltipProvider } from "./chatcn/tooltip";
import { CopyButton as CopyPatch } from "./chatcn/copy-button";
import { DiffViewer } from "./diff-viewer";
import { CopyFlight } from "./copy-flight";
import { languageName } from "@/state/fences";
import { cn } from "@/lib/utils";

export type StreamingMessageRole = "assistant" | "user";
export interface StreamingCodeProps { code: string; language: string; open: boolean }
export interface StreamingMessageComponents {
  code?: (props: StreamingCodeProps) => ReactNode;
  inlineCode?: (props: { children: string }) => ReactNode;
  link?: (props: { href: string; children: ReactNode }) => ReactNode;
}
export interface StreamingMessageProps {
  content: string;
  streaming?: boolean;
  role?: StreamingMessageRole;
  lineNumbers?: boolean;
  reviewDiff?: boolean;
  onCopy?: (code: string, language: string) => void;
  components?: StreamingMessageComponents;
  label?: string;
  className?: string;
  children?: ReactNode;
}

const SHELL = new Set(["bash", "sh", "shell", "zsh", "fish", "console", "terminal"]);
const SAFE_URL = /^(https?:\/\/|mailto:|\/(?![\\/])|#|\.{1,2}\/)/i;
const FENCE = /^ {0,3}(`{3,}|~{3,}|\${2,}\s*$)/;
const BARE = /^\s*(#{1,6}|[-*+>]|[-*_]{2}|\d{1,9}[.)]|`{1,2}|~{1,2}|\|)\s*$/;

// Completa sólo lo que aún se está escribiendo. El original se conserva para el siguiente fragmento.
function partialInline(line: string) {
  if (BARE.test(line)) return "";
  const markers: string[] = [];
  const tokens = /\\.|`+|\*\*|__|[*_]|\[|\]\(/g;
  for (const match of line.matchAll(tokens)) {
    const [mark] = match;
    const at = match.index;
    if (mark.startsWith("\\")) continue;
    if (markers.at(-1)?.startsWith("`") && mark !== markers.at(-1)) continue;
    if (mark === "[") {
      const end = line.indexOf("]", at);
      if (end < 0 || end === line.length - 1 || (line[end + 1] === "(" && line.indexOf(")", end + 2) < 0)) {
        line = line.slice(0, at) + line.slice(at + 1, end < 0 ? undefined : end);
        break;
      }
      continue;
    }
    if (mark === "](" || (mark.startsWith("_") && /\w/.test(line[at - 1] ?? "") && /\w/.test(line[at + mark.length] ?? ""))) continue;
    if (markers.at(-1) === mark) markers.pop();
    else if (at + mark.length === line.length) line = line.slice(0, at);
    else if (mark.startsWith("`") || !/\s/.test(line[at + mark.length])) markers.push(mark);
  }
  return line.trimEnd() + markers.reverse().join("");
}

// Conserva listas, fórmulas y bloques de código completos. Las referencias necesitan el documento entero.
export function parseMarkdownBlocks(source: string, partial = false) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  const references = /^ {0,3}\[.+?\]:/m.test(source);
  let start = 0, fence = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const marker = !fence && FENCE.exec(line);
    if (fence) {
      const end = line.trim();
      if (end.startsWith(fence) && end === fence[0].repeat(end.length)) fence = "";
    } else if (marker) {
      fence = marker[1].trim();
    } else if (partial && i === lines.length - 1) {
      lines[i] = partialInline(line);
      // Evita el salto de párrafo a tabla mientras llega la fila separadora.
      const header = lines[start]?.trim();
      if (header.startsWith("|") && header.length > 1 && (i === start || (i === start + 1 && /^[|: -]*$/.test(line)))) {
        const columns = header.replace(/^\||\|$/g, "").split(/(?<!\\)\|/);
        lines[start + 1] = columns.map(() => "| --- ").join("") + "|";
        break;
      }
    } else if (!references && !line.trim() && !/^(?:\s|[-+*>] |\d+[.)] )/.test(lines[i + 1] ?? "")) {
      if (i > start) blocks.push(lines.slice(start, i).join("\n"));
      start = i + 1;
    }
  }
  if (start < lines.length) blocks.push(lines.slice(start).join("\n"));
  return blocks.filter((s) => s.trim());
}

type Element = NonNullable<ExtraProps["node"]>;

// Coloca el cursor dentro del último párrafo, lista o celda sin alterar el Markdown ni el texto copiable.
function appendCaret() {
  return (tree: Pick<Element, "children">) => {
    let target = tree;
    while (true) {
      const last = [...target.children].reverse().find((node) => node.type !== "text" || node.value.trim());
      if (last?.type !== "element") break;
      if (last.tagName === "pre") return;
      if (!/^(p|h[1-6]|blockquote|ol|ul|li|table|thead|tbody|tr|td|th)$/.test(last.tagName)) break;
      target = last;
    }
    target.children.push({ type: "element", tagName: "span", properties: { "data-caret": "", ariaHidden: "true" }, children: [] });
  };
}

type Options = Pick<StreamingMessageProps, "components" | "reviewDiff" | "lineNumbers" | "onCopy">;

function CodeBlock({ language, code, open, options }: StreamingCodeProps & { options: Options }) {
  if (options.components?.code) return options.components.code({ code, language, open });
  const shell = SHELL.has(language);
  if (language === "diff" || language === "patch") {
    const files = parsePatch(code, { streaming: open });
    if (files.length) return <TooltipProvider>
      {files.map((file, i) => <DiffViewer key={i} file={file} streaming={open && i === files.length - 1}
        review={!!options.reviewDiff && !open}
        actions={i === 0 && <CopyPatch size="icon-xs" label={t("Copy {0}", "Diff")} value={code} onCopy={() => options.onCopy?.(code, language)} />} />)}
    </TooltipProvider>;
  }
  return <Fence language={language} code={code} open={open} shell={shell} options={options} />;
}

function Fence({ language, code, open, shell, options }: StreamingCodeProps & { shell: boolean; options: Options }) {
  const pre = useRef<HTMLPreElement>(null);
  const label = shell ? t("Terminal") : language ? languageName(language) : t("text");
  const lines = code.split("\n");
  return (
    <figure className="code-block" data-shell={shell || undefined}>
      <figcaption className="code-head">
        <span>{label}{open && <small> · {t("writing")}</small>}</span>
        <CopyFlight size="xs" value={code} from={pre} aria-label={shell ? t("Copy commands") : t("Copy {0}", label)} onCopy={() => options.onCopy?.(code, language)} />
      </figcaption>
      <pre ref={pre} tabIndex={0}><code>{lines.map((line, i) => (
        <span key={i} className="code-line">
          {options.lineNumbers && <span className="line-number" aria-hidden="true">{i + 1}</span>}
          <span data-prompt={shell && line.trim() && !line.startsWith("#") && !lines[i - 1]?.endsWith("\\") || undefined}>
            {line}{open && i === lines.length - 1 && <span aria-hidden="true" data-caret="" />}
          </span>
        </span>
      ))}</code></pre>
    </figure>
  );
}

const BlockView = memo(function BlockView({ raw, tail, options }: { raw: string; tail: boolean; options: Options }) {
  const views: Components = {
    pre({ node, children }) {
      const code = node?.children[0];
      if (code?.type !== "element" || code.tagName !== "code") return <pre>{children}</pre>;
      const value = code.children.map((child) => child.type === "text" ? child.value : "").join("").replace(/\n$/, "");
      const classes = code.properties.className;
      const lang = (Array.isArray(classes) ? classes : []).find((name) => typeof name === "string" && name.startsWith("language-"));
      const source = raw.slice(node?.position?.start.offset, node?.position?.end.offset);
      const marker = FENCE.exec(source)?.[1];
      const end = source.split("\n").at(-1)!.trim();
      const open = tail && !!marker && !(source.includes("\n") && end.startsWith(marker) && end === marker[0].repeat(end.length));
      return <CodeBlock language={typeof lang === "string" ? lang.slice(9).toLowerCase() : ""} code={value} open={open} options={options} />;
    },
    code({ children, className }) {
      if (!className && typeof children === "string" && options.components?.inlineCode) return options.components.inlineCode({ children });
      return <code className={className}>{children}</code>;
    },
    a({ href, children }) {
      if (!href || !SAFE_URL.test(href)) return <>{children}</>;
      if (options.components?.link) return options.components.link({ href, children });
      return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
    },
    table({ children }) { return <div className="message-table"><table>{children}</table></div>; },
  };
  return (
    <div className="message-block">
      <Markdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={tail ? [rehypeKatex, appendCaret] : [rehypeKatex]} components={views}>{raw}</Markdown>
    </div>
  );
});

export function StreamingMessage({ content, streaming = false, role = "assistant", reviewDiff, lineNumbers, onCopy, components, label, className, children }: StreamingMessageProps) {
  const user = role === "user";
  const options = useMemo(() => ({ components, reviewDiff, lineNumbers, onCopy }), [components, reviewDiff, lineNumbers, onCopy, locale()]);
  const blocks = useMemo(() => parseMarkdownBlocks(content, streaming), [content, streaming]);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    setAnnouncement((prev) => streaming ? "Response started" : prev ? "Response complete" : "");
  }, [streaming]);
  return (
    <>
      <article aria-label={label ?? (user ? t("Your message") : t("Assistant message"))} aria-busy={streaming || undefined}
        className={cn("message-markdown", user && "message-bubble", className)}>
        {children}
        {blocks.map((raw, i) => <BlockView key={i} raw={raw} tail={streaming && i === blocks.length - 1} options={options} />)}
        {streaming && !blocks.length && <span aria-hidden="true" data-caret="" />}
      </article>
      {!user && <span className="sr-only" role="status">{t(announcement)}</span>}
    </>
  );
}

export default StreamingMessage;
