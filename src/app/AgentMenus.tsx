import { Bot, ClipboardList, Eye, KeyRound, ShieldCheck, ShieldAlert, type LucideIcon } from "lucide-react";
import { providerNames, type AgentAccess, type ProviderId } from "../ipc";
import { Icon } from "../ui/Icon";
import { Popover } from "../ui/Popover";

function Choice({ icon: Symbol, title, detail, selected, disabled, choose }: {
  icon: LucideIcon; title: string; detail: string; selected: boolean; disabled?: boolean; choose: () => void;
}) {
  return (
    <button type="button" className="picker-row" aria-pressed={selected} disabled={disabled} onClick={choose}>
      <Symbol size={16} aria-hidden="true" />
      <span>{title}<small>{detail}</small></span>
      {selected && <Icon name="check" size={15} />}
    </button>
  );
}

export function AgentMenus({ provider, access, trusted, busy, queued, review, change }: {
  provider: ProviderId; access: AgentAccess | "full"; trusted: boolean; busy: boolean; queued: boolean;
  review: () => void; change: (access: AgentAccess | "full") => void;
}) {
  const claude = provider === "claude";
  const supportsFull = claude || provider === "codex";
  const planning = access === "plan";
  const mode = planning ? "Planificar" : "Agente";
  const standard = claude ? "Manual" : provider === "codex" ? "Solo lectura" : "Restringido";
  const permission = planning ? "Solo lectura" : access === "full" ? "Acceso total" : access === "edit" ? "Asistido" : standard;
  const Shield = access === "full" ? ShieldAlert : ShieldCheck;

  return (
    <>
      <Popover id="mode-pop" label={`Modo de trabajo · ${mode}`} disabled={busy}
        trigger={<><span>{mode}</span><Icon name="chevron-down" size={13} /></>}>
        {(close) => (
          <div className="agent-options" role="group" aria-label="Modo de trabajo">
            <div className="picker-head">Modo de trabajo<span className="picker-via">{providerNames[provider]}</span></div>
            <Choice icon={Bot} title="Agente" detail={planning ? `Vuelve a trabajar con el permiso «${standard}».` : "Resuelve la tarea con los permisos elegidos."} selected={!planning}
              choose={() => { if (planning) change("standard"); close(); }} />
            <Choice icon={ClipboardList} title="Planificar" detail="Analiza el proyecto y propone pasos sin editar archivos." selected={planning}
              choose={() => { change("plan"); close(); }} />
          </div>
        )}
      </Popover>
      <Popover id="permissions-pop" label={`Permisos del agente · ${permission}`} disabled={busy}
        trigger={<><Shield size={15} aria-hidden="true" /><span>{permission}</span><Icon name="chevron-down" size={13} /></>}>
        {(close) => (
          <div className="agent-options" role="group" aria-label="Permisos del agente">
            <div className="picker-head">Alcance del agente<span className="picker-via">{providerNames[provider]}</span></div>
            {planning ? <Choice icon={Eye} title="Solo lectura" detail="Vuelve al modo Agente para cambiar los permisos." selected choose={close} /> : <>
              <Choice icon={claude ? KeyRound : Eye} title={standard} selected={access === "standard"}
                detail={claude ? "Usa tus reglas de Claude sin aprobar ediciones automáticamente." : provider === "codex" ? "Puede consultar archivos sin modificarlos." : "Usa el modo de planificación del proveedor."}
                choose={() => { change("standard"); close(); }} />
              <Choice icon={ShieldCheck} title="Asistido" selected={access === "edit"} disabled={claude && !trusted}
                detail={provider === "codex" ? "Puede editar archivos en el espacio de trabajo." : "Acepta ediciones automáticamente y conserva los límites del proveedor."}
                choose={() => { change("edit"); close(); }} />
              {supportsFull && <Choice icon={ShieldAlert} title="Acceso total" selected={access === "full"} disabled={!trusted || queued}
                detail={queued ? "Disponible cuando termine la cola." : "Solo el próximo mensaje. Puede actuar fuera del proyecto sin pedir permiso."}
                choose={() => { change("full"); close(); }} />}
              {supportsFull && !trusted && <button type="button" className="btn btn-secondary" onClick={() => { close(); review(); }}>Revisar confianza del proyecto</button>}
            </>}
          </div>
        )}
      </Popover>
    </>
  );
}
