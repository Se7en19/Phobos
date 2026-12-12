import { t } from "@/state/i18n";
import type { AgentAccess, ProviderId } from "../ipc";
import { Icon } from "../ui/Icon";
import { Popover } from "../ui/Popover";

function modes(provider: ProviderId, trusted: boolean) {
  const claude = provider === "claude";
  return [
    { id: "standard", title: t("Manual"), disabled: false },
    { id: "edit", title: t("Accept edits"), disabled: claude && !trusted },
    { id: "plan", title: t("Plan"), disabled: false },
    { id: "auto", title: t("Auto"), disabled: !trusted || !(claude || provider === "codex") },
  ] as const;
}

export function nextMode(provider: ProviderId, trusted: boolean, access: AgentAccess): AgentAccess {
  const available = modes(provider, trusted).filter((mode) => !mode.disabled);
  return available[(available.findIndex((mode) => mode.id === access) + 1) % available.length].id;
}

export function ModeMenu({ provider, access, trusted, busy, review, change }: {
  provider: ProviderId; access: AgentAccess; trusted: boolean; busy: boolean;
  review: () => void; change: (access: AgentAccess) => void;
}) {
  const choices = modes(provider, trusted);
  const current = choices.find((mode) => mode.id === access)!;
  return (
    <Popover id="mode-pop" width={188} label={t("Mode · {0}", current.title)} disabled={busy}
      trigger={<><span title="Shift + Tab">{current.title}</span><Icon name="chevron-down" size={13} /></>}>
      {(close) => (
        <div className="agent-options" role="group" aria-label={t("Work mode")}>
          {[...choices.filter((m) => m !== current), current].map(({ id, title, disabled }) => (
            <button key={id} type="button" className="picker-row" aria-pressed={id === access} disabled={disabled}
              onClick={() => { change(id); close(); }}>
              {title}
            </button>
          ))}
          {!trusted && (provider === "claude" || provider === "codex") &&
            <button type="button" className="btn btn-secondary" onClick={() => { close(); review(); }}>{t("Review trust")}</button>}
        </div>
      )}
    </Popover>
  );
}
