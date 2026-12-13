import { t } from "@/state/i18n";
import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronRight, Search, Star } from "lucide-react";
import { VendorIcon, vendorName } from "../ui/vendors";
import { Popover } from "../ui/Popover";
import { listModels, providerNames, type ModelOption, type ProviderId } from "../ipc";
import { EFFORTS, type Prefs, type Effort } from "../state/prefs";

const ORDER: ProviderId[] = ["claude", "codex", "opencode", "command"];
const effortLabel = (s?: Effort) => s ? t(s[0].toUpperCase() + s.slice(1)) : "";
const keyOf = (o: ModelOption) => `${o.provider}/${o.id}`;
const brands = { claude: "anthropic", codex: "openai", command: "command-code", opencode: "opencode" };

function Badge({ vendor }: { vendor: string }) {
  return <span className="model-badge" data-vendor={vendor}><VendorIcon vendor={vendor} size={14} /></span>;
}

export type ModelPreferences = Pick<Prefs, "models" | "modelEfforts" | "favoriteModels">;

export function effortsFor(provider: ProviderId, model: string, catalog: ModelOption[]) {
  return catalog.find((o) => o.provider === provider && o.id === model)?.efforts ?? EFFORTS[provider];
}

export function modelEffort(prefs: ModelPreferences, provider: ProviderId, model: string, catalog: ModelOption[] = []) {
  const levels = effortsFor(provider, model, catalog);
  const override = prefs.modelEfforts?.[`${provider}/${model}`];
  if (override && levels.includes(override)) return override;
  const saved = prefs.models[provider];
  if (saved?.model && saved.model !== model) return;
  return saved?.effort && levels.includes(saved.effort) ? saved.effort : undefined;
}

export function useModelCatalog() {
  const [options, setOptions] = useState<ModelOption[]>([]);
  useEffect(() => {
    void listModels().catch(() => []).then((list) => setOptions(ORDER.flatMap((id) => {
      const own = list.filter((o) => o.provider === id);
      return own.length ? own : [{ provider: id, vendor: brands[id], id: "", label: providerNames[id] }];
    })));
  }, []);
  return options;
}

export function ModelPicker({ provider, model, auto, setAuto, prefs, updatePrefs, catalog, ready, disabled, pick }: {
  provider: ProviderId; model: string; auto: boolean; setAuto: (auto: boolean) => void;
  prefs: ModelPreferences; updatePrefs: (change: Partial<ModelPreferences>) => void; catalog?: ModelOption[];
  ready: (id: ProviderId) => boolean; disabled: boolean; pick: (provider: ProviderId, model: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [onlyFav, setOnlyFav] = useState(false);
  const [hover, setHover] = useState<{ item: ModelOption; bottom: number }>();
  const options = catalog ?? [];
  const effort = modelEffort(prefs, provider, model, options);
  const favorites = prefs.favoriteModels ?? [];
  const current = options.find((o) => o.provider === provider && o.id === model);
  const shown = model ? current?.label ?? model : providerNames[provider];
  const favCount = options.filter((o) => favorites.includes(keyOf(o))).length;
  const effortOf = (o: ModelOption) => modelEffort(prefs, o.provider, o.id, options);
  const q = query.trim().toLowerCase();
  const visible = options.filter((o) => (!onlyFav || favorites.includes(keyOf(o)))
    && `${o.label} ${o.id} ${vendorName(o.vendor)} ${providerNames[o.provider]} ${effortOf(o) ?? ""} ${effortLabel(effortOf(o))}`.toLowerCase().includes(q));

  function showEffort(item: ModelOption, row: HTMLElement) {
    if (!ready(item.provider) || !(item.efforts ?? EFFORTS[item.provider]).length) return setHover(undefined);
    const panel = row.closest("[popover]")!.getBoundingClientRect();
    setHover({ item, bottom: Math.max(0, Math.min(panel.height - (50 + 36 * ((item.efforts ?? EFFORTS[item.provider]).length + 1)), panel.bottom - row.getBoundingClientRect().bottom)) });
  }

  function select(item: ModelOption, close: () => void, level?: Effort) {
    if (level) updatePrefs({ modelEfforts: { ...prefs.modelEfforts, [keyOf(item)]: level } });
    pick(item.provider, item.id);
    close();
  }

  return (
    <div className="model-control" data-auto={auto || undefined}>
      <Popover id="model-pop" width={300} label={t("Model: {0} {1}", providerNames[provider], auto ? t("Auto") : shown)} disabled={disabled} onLeave={() => setHover(undefined)}
        onOpen={() => { setQuery(""); setOnlyFav(favCount > 0); setHover(undefined); }}
        trigger={<>
          {!auto && <Badge vendor={current?.vendor ?? brands[provider]} />}
          <span className="tray-model-name">{auto ? t("Auto") : shown}</span>
          {!auto && effort && EFFORTS[provider].length > 0 && <span className="tray-model-effort">{effortLabel(effort)}</span>}
          <ChevronDown size={13} />
        </>}>
        {(close) => (
          <>
            <div className="model-tools" onMouseEnter={() => setHover(undefined)} onFocus={() => setHover(undefined)}>
              <label className="picker-search">
                <Search size={15} />
                <input type="search" aria-label={t("Search models")} placeholder={t("Search models")} value={query} maxLength={80} onChange={(e) => { setQuery(e.target.value); setHover(undefined); }} />
              </label>
              <button type="button" role="switch" aria-checked={auto} className="model-auto" title={t("Use {0}'s default model and effort", providerNames[provider])}
                onClick={() => { setAuto(!auto); close(); }}>
                <span>{t("Auto")} <small>{providerNames[provider]}</small></span><span className="model-switch" />
              </button>
              <div className="picker-tabs" role="group" aria-label={t("Filter models")}>
                <button type="button" aria-pressed={onlyFav} onClick={() => setOnlyFav(true)}><Star size={13} />{t("Favorites")} <span>{favCount}</span></button>
                <button type="button" aria-pressed={!onlyFav} onClick={() => setOnlyFav(false)}>{t("All")} <span>{options.length}</span></button>
              </div>
            </div>
            <div className="picker-list" role="group" aria-label={t("Models")} onScroll={() => setHover(undefined)}>
              {ORDER.map((id) => {
                const items = visible.filter((o) => o.provider === id);
                if (!items.length) return null;
                const available = ready(id);
                return (
                  <div key={id} className="model-group" role="group" aria-label={providerNames[id]}>
                    <div className="model-group-heading" onMouseEnter={() => setHover(undefined)}>
                      <Badge vendor={brands[id]} />{providerNames[id]}
                      <span>{available ? items.length : t("Unavailable")}</span>
                    </div>
                    {items.map((o) => {
                      const key = keyOf(o);
                      const selected = !auto && provider === o.provider && model === o.id;
                      const fav = favorites.includes(key);
                      const level = effortOf(o);
                      const via = `${o.label} · ${providerNames[o.provider]}${available ? "" : " · " + t("Unavailable")}`;
                      return (
                        <div key={key} className="model-row" data-active={hover?.item === o || undefined} title={via}
                          onMouseEnter={(e) => !q && showEffort(o, e.currentTarget)} onFocus={(e) => showEffort(o, e.currentTarget)}>
                          <button type="button" aria-pressed={selected} aria-label={via} disabled={!available} onClick={() => select(o, close)}>
                            <span className="tray-model-name">{o.id ? o.label : t("Default")}</span>
                            {id === "opencode" && o.id && <small>{vendorName(o.vendor)}</small>}
                            {level && <small>{effortLabel(level)}</small>}
                          </button>
                          <button type="button" className="fav-star" aria-label={t("Favorite {0}", via)} aria-pressed={fav}
                            onClick={() => { setHover(undefined); updatePrefs({ favoriteModels: fav ? favorites.filter((k) => k !== key) : [...favorites, key] }); }}>
                            <Star size={13} />
                          </button>
                          {selected && <Check size={15} />}
                          {available && !!(o.efforts ?? EFFORTS[o.provider]).length &&
                            <button type="button" aria-label={t("Effort for {0}", o.label)} onClick={(e) => {
                              showEffort(o, e.currentTarget);
                              requestAnimationFrame(() => document.querySelector<HTMLButtonElement>("#model-pop .model-effort button")?.focus());
                            }}><ChevronRight size={13} /></button>}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              {!visible.length && <div className="picker-empty">{!options.length ? t("Loading models…") : onlyFav && !favCount ? t("Choose All to star a model.") : t("No matching models")}</div>}
            </div>
            {model && !auto && <button type="button" className="reset-model" onClick={() => { pick(provider, ""); close(); }}>{t("Reset model")}</button>}
            {hover && (
              <div className="model-effort" style={{ bottom: hover.bottom }} role="group" aria-label={t("Effort for {0}", hover.item.label)}>
                <div>{t("Effort")}</div>
                {(hover.item.efforts ?? EFFORTS[hover.item.provider]).map((e) =>
                  <button key={e} type="button" aria-pressed={effortOf(hover.item) === e} onClick={() => select(hover.item, close, e)}>
                    {effortLabel(e)}{effortOf(hover.item) === e && <Check size={15} />}
                  </button>)}
                {prefs.modelEfforts?.[keyOf(hover.item)] && <button type="button" onClick={() => {
                  const modelEfforts = { ...prefs.modelEfforts };
                  delete modelEfforts[keyOf(hover.item)];
                  updatePrefs({ modelEfforts });
                  select(hover.item, close);
                }}>{t("Default")}</button>}
              </div>
            )}
          </>
        )}
      </Popover>
      {auto && <button type="button" disabled={disabled} className="model-switch" aria-label={t("Turn off auto model selection")} onClick={() => setAuto(false)} />}
    </div>
  );
}
