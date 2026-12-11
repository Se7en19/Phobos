// Comandos del núcleo Rust (src-tauri/src/providers.rs).
import { invoke } from "@tauri-apps/api/core";

export type ProviderStatus = {
  id: "codex" | "claude" | "opencode" | "command";
  name: string;
  binary: string | null;
  version: string | null;
  signed_in: boolean | null;
  check_ms: number;
};

export const detectProviders = () => invoke<ProviderStatus[]>("detect_providers");
export const gitBranch = (path: string) => invoke<string | null>("git_branch", { path });
export const localUser = () => invoke<string>("local_user");

export const providerColor = (id: ProviderStatus["id"]) => `var(--provider-${id})`;
export const isReady = (p: ProviderStatus) => !!p.binary && p.signed_in !== false;

export const startTurn = (a: { turnId: string; projectPath: string; prompt: string; sessionId?: string; autoEdit: boolean; trustedFingerprint?: string }) =>
  invoke<void>("start_turn", a);
export const stopTurn = (turnId: string) => invoke<void>("stop_turn", { turnId });
export type ConfigFile = { file: string; content: string };
export type ProjectConfig = { files: ConfigFile[]; fingerprint: string; problem: string | null };
export const projectConfig = (path: string) => invoke<ProjectConfig>("project_config", { path });
