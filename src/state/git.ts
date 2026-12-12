export function gitPublishRequest(text: string): { message: string | null; push: boolean } | null {
  // Solo solicitudes independientes. Las instrucciones con más tareas las interpreta el agente.
  const trimmed = text.trim();
  const command = trimmed.match(/^\/commit(-push)?(?:[ \t]+([^\r\n]+))?$/i);
  const request = trimmed.toLowerCase().replace(/^(?:por favor|please),?\s+/, "").replace(/[.!]+$/, "").replace(/,?\s+(?:por favor|please)$/, "").replace(/\s+/g, " ");
  const commit = request.match(/^(?:(?:haz|hace|hacer) (?:(?:un|el) )?)?(?:git )?commit( (?:y|and|&) (?:(?:el|git) )?push)?$/);
  if (command || commit) {
    return { message: command?.[2]?.trim() || "Update project files", push: !!(command?.[1] || commit?.[1]) };
  }
  if (/^(?:\/push|(?:(?:haz|hace|hacer) )?(?:git )?push|sube (?:el commit|los commits))$/.test(request)) return { message: null, push: true };
  return null;
}
