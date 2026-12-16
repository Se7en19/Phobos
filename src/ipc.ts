// Comandos del núcleo Rust (src-tauri/src/providers.rs).
import { invoke as nativeInvoke } from "@tauri-apps/api/core";
import { gitResult, locale, translateError } from "./state/i18n";

function invoke<T>(...args: Parameters<typeof nativeInvoke>): Promise<T> {
  return nativeInvoke<T>(...args).catch(error => { throw translateError(error); });
}

export type ProviderStatus = {
  id: "codex" | "claude" | "opencode" | "command";
  name: string;
  binary: string | null;
  version: string | null;
  signed_in: boolean | null;
  chat_supported: boolean;
  check_ms: number;
};
export type AgentAccess = "standard" | "edit" | "plan" | "auto";
export type ProviderId = ProviderStatus["id"];
export const providerNames: Record<ProviderId, string> = {
  claude: "Claude Code", codex: "Codex", opencode: "OpenCode", command: "Command Code",
};

export const detectProviders = () => invoke<ProviderStatus[]>("detect_providers");
export type GitBranch = { name: string; ahead: number | null };
export const gitBranch = (path: string) => invoke<GitBranch | null>("git_branch", { path });
export const gitBranches = (path: string) => invoke<{ local: string[]; remote: string[] }>("git_branches", { path });
export const gitCheckout = (path: string, branch: string) => invoke<void>("git_checkout", { path, branch });
export const gitCommitPush = (path: string, message: string | null, push: boolean) => invoke<string>("git_commit_push", { path, message, push, language: locale() }).then(gitResult);
export const localUser = () => invoke<string>("local_user");

export type ModelOption = { provider: ProviderId; vendor: string; id: string; label: string; efforts?: import("./state/prefs").Effort[] };
export const listModels = () => invoke<ModelOption[]>("list_models");
export const providerUsage = (provider: ProviderId) => invoke<unknown>("provider_usage", { provider });

export const providerColor = (id: ProviderId) => `var(--provider-${id})`;
export const isReady = (p: ProviderStatus) => !!p.binary && p.chat_supported && p.signed_in !== false;

export const startTurn = (a: { turnId: string; projectPath: string; provider: ProviderId; prompt: string; history?: string; sessionId?: string; model?: string; effort?: string; access: AgentAccess; trustedFingerprint?: string; skill?: string; personalRules?: string; personalMcp?: string; graphAfterTurn: boolean; images?: string[] }) =>
  invoke<void>("start_turn", a);
/** Guarda la imagen pegada en la caché de la app y devuelve su ruta. */
export const readImage = (path: string) => invoke<ArrayBuffer>("read_image", { path });
export const openPdf = (path: string) => invoke<void>("open_pdf", { path });
export const saveImage = async (blob: Blob) => invoke<string>("save_image", new Uint8Array(await blob.arrayBuffer()));
export const steerTurn = (turnId: string, messageId: string, prompt: string, images?: string[]) =>
  invoke<void>("steer_turn", { turnId, messageId, prompt, images });
export const stopTurn = (turnId: string) => invoke<void>("stop_turn", { turnId });
export type ConfigFile = { file: string; content: string };
export type ProjectConfig = { files: ConfigFile[]; fingerprint: string; problem: string | null };
export const projectConfig = (path: string) => invoke<ProjectConfig>("project_config", { path });

export type FileEntry = { name: string; directory: boolean };
export type DiskDocument = { text: string; revision: string };
export const listFiles = (project: string, directory: string) => invoke<FileEntry[]>("editor_list", { project, directory });
export const searchFiles = (project: string, query: string) => invoke<{ path: string; directory: boolean }[]>("editor_search", { project, query });
export const readDocument = (project: string, path: string) => invoke<DiskDocument>("editor_read", { project, path });
export const sharedRulesPath = ".phobos/rules.md";
export const openRules = (project: string) => invoke<DiskDocument>("editor_open_rules", { project });
export const readClaudeRules = () => invoke<string>("editor_claude_rules");
export const sharedSkillsPath = ".phobos/skills";
export const openSkill = (project: string, name: string) => invoke<DiskDocument>("editor_open_skill", { project, name });
export const readSkill = (file: string) => invoke<[string, string]>("editor_read_skill", { file });
export const listPersonalSkills = () => invoke<[string, boolean][]>("list_personal_skills");
export const setPersonalSkill = (name: string, active: boolean) => invoke<void>("set_personal_skill", { name, active });
export const importPersonalSkill = (file: string) => invoke<void>("import_personal_skill", { file });
export const sharedMcpPath = ".phobos/mcp.json";
export const openMcp = (project: string) => invoke<DiskDocument>("editor_open_mcp", { project });
export const readClaudeMcp = (project: string, file: string) => invoke<string>("editor_read_claude_mcp", { project, file });
export const personalDefaults = () => invoke<{ personalRules: string; personalMcp: string; previousRules?: string | null; previousMcp?: string | null } | null>("personal_defaults");
export const validatePersonalMcp = (text: string) => invoke<void>("validate_personal_mcp", { text });
export const sharedHooksPath = ".phobos/hooks.json";
export const openHooks = (project: string) => invoke<DiskDocument>("editor_open_hooks", { project });
export const readClaudeHooks = () => invoke<string>("editor_claude_hooks");
export const sharedPluginsPath = ".phobos/plugins.json";
export const openPlugins = (project: string) => invoke<DiskDocument>("editor_open_plugins", { project });
export const readClaudePlugins = () => invoke<string>("editor_claude_plugins");
export const exportRules = (project: string, filename: "AGENTS.md" | "CLAUDE.md", revision: string) =>
  invoke<void>("editor_export_rules", { project, filename, revision });
export const saveDocument = (project: string, path: string, body: DiskDocument) => invoke<string>("editor_save", { project, path, ...body });

export const startTerminal = (project: string, cols: number, rows: number, shell?: string, doctor = false, login?: ProviderId) => invoke<number>("terminal_start", { project, cols, rows, doctor, login: login ?? null, shell: shell || null });
export const terminalShells = () => invoke<string[]>("terminal_shells");
export type AppInfo = { version: string; arch: string; data_dir: string; cache_dir: string };
export const appInfo = () => invoke<AppInfo>("app_info");
export const openAppFolder = (kind: "data" | "cache") => invoke<void>("open_app_folder", { kind });
export const readTerminal = (id: number) => invoke<ArrayBuffer>("terminal_read", { id });
export const writeTerminal = (id: number, data: string) => invoke<void>("terminal_write", { id, data });
export const resizeTerminal = (id: number, cols: number, rows: number) => invoke<void>("terminal_resize", { id, cols, rows });
export const closeTerminal = (id: number) => invoke<void>("terminal_close", { id });

export type GraphStatus = {
  available: boolean;
  running: boolean;
  error: string | null;
  snapshot: { nodes: number; edges: number; updated_at: number; hubs: { label: string; file: string; connections: number }[] } | null;
};
export const graphStatus = (project: string) => invoke<GraphStatus>("graph_status", { project });
export type Fact = { bare: string; instead: string; confirmed: number };
/** Lo que Phobos aprendió del shell del proyecto: se cuenta desde 3 confirmaciones. */
export const factsList = (project: string) => invoke<Fact[]>("facts_list", { project });
export const factsForget = (project: string) => invoke<void>("facts_forget", { project });
export const refreshGraph = (project: string) => invoke<void>("graph_refresh", { project });
export type GraphNode = { label: string; file: string; community: number; x: number; y: number; degree: number };
/** El grafo del proyecto con su disposición ya calculada en Rust, y los nodos que nombra cada búsqueda. */
export type GraphLayout = { nodes: GraphNode[]; edges: [number, number][]; hits: number[][]; updated_at: number };
export const graphView = (project: string, queries: string[]) => invoke<GraphLayout | null>("graph_view", { project, queries });
