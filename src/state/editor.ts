import type { DiskDocument } from "../ipc";
import { EDITS, type Msg } from "./chat";

export type OpenDocument = DiskDocument & { path: string; saved: string; draftVersion?: number };
export type Workspace = { active: string | null; files: OpenDocument[] };
export const emptyWorkspace: Workspace = { active: null, files: [] };

export function markSaved(workspace: Workspace, path: string, text: string, revision: string): Workspace {
  return {
    ...workspace,
    files: workspace.files.map((file) => file.path === path ? { ...file, saved: text, revision } : file),
  };
}

/** Files (relative to the project) that the agent edited in this chat. */
export function agentTouched(messages: Msg[], root: string) {
  const prefix = `${root.replace(/\/$/, "")}/`;
  return new Set(messages.flatMap((m) => m.role === "assistant"
    ? m.tools.filter((tool) => EDITS.test(tool.name) && tool.summary.startsWith(prefix)).map((tool) => tool.summary.slice(prefix.length)) : []));
}
