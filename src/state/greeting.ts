// Frases del chat vacío. Cada chat nuevo elige una; la mayoría lleva el nombre del usuario.
const part = (hour: number) => (hour < 5 ? "night" : hour < 12 ? "morning" : hour < 19 ? "afternoon" : "evening");

// Sin punto final (son títulos) y sin frases de relleno; algunas nombran el proyecto abierto.
export function greetings(name: string, hour: number, project = ""): string[] {
  const n = /^you$/i.test(name.trim()) ? "" : name.trim();
  const you = n ? `, ${n[0].toUpperCase()}${n.slice(1)}` : "";
  const p = project.trim();
  return [
    "What should we build?",
    `What should we build${you}?`,
    `Ready when you are${you}`,
    `What are we shipping today${you}?`,
    `Good ${part(hour)}${you}. What's the plan?`,
    `Where do we start${you}?`,
    n ? `${n[0].toUpperCase()}${n.slice(1)}, what are we making?` : "What are we making?",
    `What's on your mind${you}?`,
    `What are we fixing today${you}?`,
    ...(p ? [`What's next for ${p}?`, `Back in ${p}${you}. Where were we?`] : []),
    ...(hour < 5 ? [`Still up${you}? What are we fixing?`] : []),
  ];
}

export const greet = (name: string, hour = new Date().getHours(), rnd = Math.random, project = "") => {
  const all = greetings(name, hour, project);
  return all[Math.floor(rnd() * all.length)];
};
