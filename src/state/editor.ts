import type { DiskDocument } from "../ipc";

export type OpenDocument = DiskDocument & { path: string; saved: string; draftVersion?: number };
export type Workspace = { active: string | null; files: OpenDocument[] };
export const emptyWorkspace: Workspace = { active: null, files: [] };

export function markSaved(workspace: Workspace, path: string, text: string, revision: string): Workspace {
  return {
    ...workspace,
    files: workspace.files.map((file) => file.path === path ? { ...file, saved: text, revision } : file),
  };
}
