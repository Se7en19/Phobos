import { t } from "@/state/i18n";

// Frases del chat vacío. Cada chat nuevo elige una; la mayoría lleva el nombre del usuario.
const part = (hour: number) => (hour < 5 ? "night" : hour < 12 ? "morning" : hour < 19 ? "afternoon" : "evening");

// Sin punto final (son títulos) y sin frases de relleno; algunas nombran el proyecto abierto.
export function greetings(name: string, hour: number, project = ""): string[] {
  const n = /^you$/i.test(name.trim()) ? "" : name.trim();
  const you = n ? t(", {0}", n[0].toUpperCase() + n.slice(1)) : "";
  const p = project.trim();
  return [
    t("What should we build?"),
    t("What should we build{0}?", you),
    t("Ready when you are{0}", you),
    t("What are we shipping today{0}?", you),
    t(`Good ${part(hour)}{0}. What's the plan?`, you),
    t("Where do we start{0}?", you),
    n ? t("{0}, what are we making?", n[0].toUpperCase() + n.slice(1)) : t("What are we making?"),
    t("What's on your mind{0}?", you),
    t("What are we fixing today{0}?", you),
    ...(p ? [t("What's next for {0}?", p), t("Back in {0}{1}. Where were we?", p, you)] : []),
    ...(hour < 5 ? [t("Still up{0}? What are we fixing?", you)] : []),
  ];
}

export const greet = (name: string, hour = new Date().getHours(), rnd = Math.random, project = "") => {
  const all = greetings(name, hour, project);
  return all[Math.floor(rnd() * all.length)];
};
