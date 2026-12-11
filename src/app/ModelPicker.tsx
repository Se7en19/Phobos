import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../ui/Icon";
import { VendorIcon, vendorName } from "../ui/vendors";
import { listModels, providerColor, providerNames, type ModelOption, type ProviderId } from "../ipc";
import { EFFORTS, updatePrefs, loadPrefs, type Effort } from "../state/prefs";

const ORDER: ProviderId[] = ["claude", "codex", "opencode", "command"];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

// Una sección por proveedor del modelo (Anthropic, OpenAI, Google…) con su marca oficial;
// cada una indica con qué CLI se ejecuta. Los modelos salen de los propios CLI, no de una lista fija.
export function ModelPicker({ provider, model, effort, ready, disabled, pick }: {
  provider: ProviderId; model: string; effort?: string; ready: (id: ProviderId) => boolean; disabled: boolean; pick: (provider: ProviderId, model: string) => void;
}) {
  const [options, setOptions] = useState<ModelOption[]>([]);
  const [query, setQuery] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Un proveedor sin lista propia (Command Code) entra con su modelo por defecto para poder elegirlo.
    const withDefaults = (list: ModelOption[]) => ORDER.flatMap((id) => {
      const own = list.filter((o) => o.provider === id);
      return own.length ? own : [{ provider: id, vendor: id === "command" ? "command-code" : id, id: "", label: providerNames[id] }];
    });
    void listModels().then((l) => setOptions(withDefaults(l)), () => setOptions(withDefaults([])));
  }, []);

  const current = options.find((o) => o.provider === provider && o.id === model);
  const vendor = current?.vendor ?? (provider === "claude" ? "anthropic" : provider === "codex" ? "openai" : provider);
  const shown = model ? current?.label ?? model : providerNames[provider];

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, ModelOption[]>();
    for (const o of options) {
      if (q && !`${o.label} ${o.id} ${vendorName(o.vendor)}`.toLowerCase().includes(q)) continue;
      const key = `${o.provider}/${o.vendor}`;
      map.set(key, [...(map.get(key) ?? []), o]);
    }
    return [...map.entries()].sort(([a], [b]) => ORDER.indexOf(a.split("/")[0] as ProviderId) - ORDER.indexOf(b.split("/")[0] as ProviderId));
  }, [options, query]);

  const place = () => {
    const r = button.current!.getBoundingClientRect();
    pop.current!.style.right = `${Math.max(8, innerWidth - r.right)}px`;
    pop.current!.style.bottom = `${innerHeight - r.top + 8}px`;
  };
  const choose = (p: ProviderId, id: string) => { pick(p, id); pop.current?.hidePopover(); };
  const prefs = loadPrefs();
  const efforts = EFFORTS[provider];
  const setEffort = (e: Effort) => updatePrefs({ models: { ...prefs.models, [provider]: { model: prefs.models[provider]?.model ?? "", effort: e } } });

  return (
    <>
      <button ref={button} type="button" className="tray-model" disabled={disabled} popoverTarget="model-pop" aria-label={`Model: ${providerNames[provider]} ${shown}`}>
        <VendorIcon vendor={vendor} size={14} />
        <span className="tray-model-name">{shown}</span>
        {effort && efforts.length > 0 && <span className="tray-model-effort">{cap(effort)}</span>}
        <Icon name="chevron-down" size={14} />
      </button>
      <div ref={pop} id="model-pop" popover="auto" className="model-pop model-picker"
        onBeforeToggle={(e) => { if (e.newState === "open") { place(); setQuery(""); } }}>
        <div className="picker-search">
          <Icon name="search" size={14} />
          <input type="text" aria-label="Search models" placeholder="Search models" value={query} maxLength={80} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="picker-list" role="listbox" aria-label="Models">
          {groups.map(([key, items]) => {
            const [p, v] = [items[0].provider, items[0].vendor];
            return (
              <div key={key} role="group" aria-label={`${vendorName(v)} via ${providerNames[p]}`}>
                <div className="picker-head">
                  <VendorIcon vendor={v} size={14} /><span>{vendorName(v)}</span>
                  <span className="picker-via"><span className="dot-6" style={{ background: providerColor(p) }} />{providerNames[p]}{!ready(p) && <span className="picker-unavailable">Unavailable</span>}</span>
                </div>
                {items.map((o) => (
                  <button key={o.id} type="button" role="option" aria-selected={provider === p && model === o.id} className="picker-row" disabled={!ready(p)} onClick={() => choose(p, o.id)}>
                    <span>{o.label}</span>
                    {provider === p && model === o.id && <Icon name="check" size={14} />}
                  </button>
                ))}
              </div>
            );
          })}
          {groups.length === 0 && <div className="picker-empty">{options.length ? "No model matches" : "Loading models…"}</div>}
        </div>
        <div className="picker-foot">
          {model ? <button type="button" className="btn btn-secondary" style={{ height: 28, padding: "0 10px" }} onClick={() => choose(provider, "")}>Reset model</button> : <span />}
          {efforts.length > 0 && (
            <label className="picker-effort"><span>Effort</span>
              <select className="select" value={effort ?? "medium"} onChange={(e) => setEffort(e.target.value as Effort)}>
                {efforts.map((e) => <option key={e} value={e}>{cap(e)}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>
    </>
  );
}
