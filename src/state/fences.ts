export type Part = { kind: "text"; text: string } | { kind: "code"; lang: string; text: string };

const LANGUAGE_NAMES: Record<string, string> = {
  md: "Markdown", markdown: "Markdown", py: "Python", python: "Python",
  json: "JSON", jsonc: "JSON with Comments", js: "JavaScript", javascript: "JavaScript",
  ts: "TypeScript", typescript: "TypeScript", tsx: "TSX", jsx: "JSX",
  html: "HTML", css: "CSS", scss: "SCSS", yaml: "YAML", yml: "YAML",
  sql: "SQL", xml: "XML", toml: "TOML", rs: "Rust", rust: "Rust", go: "Go",
  diff: "Diff", patch: "Patch", c: "C", cpp: "C++", java: "Java", text: "Plain text", txt: "Plain text",
};
export const languageName = (lang: string) => LANGUAGE_NAMES[lang.toLowerCase()] ?? (lang || "Code");

// Corta el texto en tramos normales y bloques ```lang. Un bloque aún abierto (respuesta en curso) llega hasta el final.
export function splitFences(text: string): Part[] {
  const parts: Part[] = [];
  const fence = /^```([\w+-]*)[^\n]*\n([\s\S]*?)(?:\n```[ \t]*(?:\n|(?![\s\S]))|(?![\s\S]))/gm;
  let at = 0;
  for (const m of text.matchAll(fence)) {
    const before = text.slice(at, m.index).replace(/^\n+|\n+$/g, "");
    if (before) parts.push({ kind: "text", text: before });
    parts.push({ kind: "code", lang: m[1].toLowerCase(), text: m[2] });
    at = m.index + m[0].length;
  }
  const rest = text.slice(at).replace(/^\n+|\n+$/g, "");
  if (rest) parts.push({ kind: "text", text: rest });
  return parts;
}
