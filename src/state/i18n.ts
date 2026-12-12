export const languages = [
  ["es-MX", "Español (Latinoamérica · México)"], ["es-ES", "Español (España)"],
  ["en-US", "English"], ["zh-CN", "简体中文"], ["hi-IN", "हिन्दी"], ["ar", "العربية"],
] as const;
export type Locale = typeof languages[number][0];

export function resolveLocale(value: string, system = globalThis.navigator?.language): Locale {
  const raw = value === "system" ? system : value;
  const tag = typeof raw === "string" ? raw.toLowerCase().replaceAll("_", "-") : "";
  switch (tag.split("-")[0]) {
    case "es": return tag.split("-").includes("es", 1) ? "es-ES" : "es-MX";
    case "zh": return "zh-CN";
    case "hi": return "hi-IN";
    case "ar": return "ar";
    case "en": return "en-US";
    default: return "es-MX";
  }
}

export const catalogs = import.meta.glob<Record<string, readonly string[]>>("../locales/*.ts", { eager: true, import: "default" });
const messages = new Map(Object.values(catalogs).flatMap(catalog => Object.entries(catalog)));
const columns = { "es-MX": 0, "zh-CN": 1, "hi-IN": 2, ar: 3, "es-ES": 4 } as const;
let current: Locale = "en-US";
export const locale = () => current;
export function setLanguage(value: string) {
  current = resolveLocale(value);
  if (typeof document !== "undefined") {
    document.documentElement.lang = current;
    document.documentElement.dir = current === "ar" ? "rtl" : "ltr";
  }
}

export function t(source: string, ...values: unknown[]): string {
  const row = messages.get(source);
  const text = row && current !== "en-US" ? row[columns[current]] || row[0] : source;
  if (!values.length) return text;
  return text.replace(/\{(\d+)\}/g, (_, index) => {
    const value = values[Number(index)];
    const formatted = typeof value === "number" ? value.toLocaleString(current) : String(value ?? "");
    return current === "ar" ? "\u2068" + formatted + "\u2069" : formatted;
  });
}

// Match only Phobos diagnostics. Never rewrite arbitrary CLI output, paths or file contents.
export function translateError(error: unknown): string {
  const text = String(error);
  if (current === "en-US") return text;
  if (messages.has(text)) return t(text);
  if (text === "Missing home directory") return t("Home directory is unavailable");
  if (text === "Skill is too large") return t("Skill exceeds 64 MiB");
  const turn = text.match(/^(Codex|Command Code|OpenCode) turn failed$/);
  if (turn) return t("{0} turn failed", turn[1]);
  const server = text.match(/^MCP server (.+) needs an HTTPS endpoint without credentials, query or fragment$/);
  if (server) return t("MCP server {0} needs an HTTPS endpoint without credentials, query or fragment", server[1]);
  const json = text.match(/^(?:Invalid hooks JSON|Use a JSON object with a claude array|Use a JSON array of servers with name and url) \(line (\d+), column (\d+)\)$/);
  if (json) return t("Invalid JSON at line {0}, column {1}.", json[1], json[2]);
  const missing = text.match(/^(Claude Code|Graphify|Git|Codex|OpenCode|Command Code) is not installed$/);
  if (missing) return t("{0} is not installed", missing[1]);
  const variable = text.match(/^Missing MCP environment variable ([A-Z0-9_]+)$/);
  if (variable) return t("Missing MCP environment variable {0}", variable[1]);
  const config = text.match(/^(\.phobos\/[^:]+) cannot be used: (.+)$/);
  if (config) return t("{0} cannot be used: {1}", config[1], t(config[2]));
  const limit = text.match(/^(?:This file is larger than |(?:Shared (?:rules|MCP configuration|plugin settings|hooks)|Skill instructions) (?:are|is) limited to |The imported (?:hooks|plugins|MCP configuration) exceed[s]? )(\d+) KiB$/);
  if (limit) return t("The file exceeds {0} KiB.", limit[1]);
  return text;
}

export function gitResult(text: string): string {
  if (current === "en-US") return text;
  return t(text)
    .replace(/^Created commit (`[a-f0-9]+`)\./, (_, hash) => t("Created commit {0}.", hash))
    .replace(/^Local commit (`[a-f0-9]+`) is ready\./, (_, hash) => t("Local commit {0} is ready.", hash))
    .replace(/ Pushed to (`.+`)\.$/, (_, branch) => " " + t("Pushed to {0}.", branch));
}

export function logMessage(text: string): string {
  if (current === "en-US") return text;
  const graph = text.match(/^Graph updated: (\d+) nodes, (\d+) edges$/);
  if (graph) return t("Nodes: {0} · Edges: {1}", +graph[1], +graph[2]);
  const turn = text.match(/^([^:]+): turn (started|finished|failed)( \(board task\))?(?: with (.*)|: (.*))?$/);
  if (!turn) return translateError(text);
  const [, provider, status, board, model, error] = turn;
  const action = status === "started" ? t("Turn started") : status === "finished" ? t("Turn finished") : t("Turn failed");
  return [provider, action, board && t("Board task"), model, error && translateError(error)].filter(Boolean).join(" · ");
}
