export function gitPublishRequest(text: string): { message: string | null } | null {
  // shortcut: standalone requests only, use /commit-push to supply a commit message.
  const trimmed = text.trim();
  const command = trimmed.match(/^\/commit-push(?:[ \t]+([^\r\n]+))?$/i);
  const request = trimmed.toLowerCase().replace(/^(?:por favor|please),?\s+/, "").replace(/[.!]+$/, "").replace(/,?\s+(?:por favor|please)$/, "").replace(/\s+/g, " ");
  if (command || /^(?:(?:haz|hace|hacer) (?:(?:un|el) )?)?(?:git )?commit (?:y|and|&) (?:(?:el|git) )?push$/.test(request)) {
    return { message: command?.[1]?.trim() || "Update project files" };
  }
  if (/^(?:\/push|(?:(?:haz|hace|hacer) )?push)$/.test(request)) return { message: null };
  return null;
}
