import { Icon } from "../ui/Icon";
import { CopyButton } from "../ui/CopyButton";
import { languageName } from "../state/fences";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";

const SHELL = new Set(["bash", "sh", "shell", "zsh", "fish", "console", "terminal"]);

export function MessageText({ text }: { text: string }) {
  return (
    <div className="message-markdown">
      <Markdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]} components={{
        pre({ node, children }) {
          const code = node?.children[0];
          if (code?.type !== "element" || code.tagName !== "code") return <pre>{children}</pre>;
          const value = code.children.map((child) => child.type === "text" ? child.value : "").join("").replace(/\n$/, "");
          const classes = code.properties?.className;
          const lang = (Array.isArray(classes) ? classes : []).find((name) => typeof name === "string" && name.startsWith("language-"));
          return <CodeBlock lang={typeof lang === "string" ? lang.slice(9).toLowerCase() : ""} code={value} />;
        },
        a({ href, children }) { return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>; },
      }}>{text}</Markdown>
    </div>
  );
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const shell = SHELL.has(lang);
  const diff = lang === "diff" || lang === "patch";
  const label = shell ? "Terminal" : languageName(lang);
  const lines = code.split("\n");
  return (
    <figure className="code-block" data-shell={shell || undefined}>
      <figcaption className="code-head">
        <Icon name={shell ? "terminal" : "file-code"} size={14} />
        <span>{label}</span>
        <CopyButton text={code} label={shell ? "Copy commands" : `Copy ${label}`} />
      </figcaption>
      <pre tabIndex={0}><code>{lines.map((line, i) => (
        // En terminal, el $ va en CSS: no se copia. Las líneas que siguen a una con \ no llevan $.
        <span key={i} className="code-line"
          data-prompt={shell && line.trim() && !line.startsWith("#") && !lines[i - 1]?.endsWith("\\") || undefined}
          data-diff={diff ? (line.startsWith("+++") || line.startsWith("---") ? "file" : line[0] === "+" ? "add" : line[0] === "-" ? "del" : line.startsWith("@@") ? "hunk" : undefined) : undefined}>
          {line}{"\n"}
        </span>
      ))}</code></pre>
    </figure>
  );
}
