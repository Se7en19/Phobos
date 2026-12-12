import { t } from "@/state/i18n";
import { useState } from "react";
import { Icon } from "../ui/Icon";
import { Popover } from "../ui/Popover";
import { toast } from "../ui/toast";
import { gitBranches, gitCheckout } from "../ipc";

type Tab = "local" | "remote";

// Rama del proyecto: ramas locales o remotas. Elegir una remota crea su rama local de seguimiento.
export function BranchMenu({ path, branch, disabled, changed }: { path: string; branch: string | null; disabled: boolean; changed: () => void }) {
  const [all, setAll] = useState<{ local: string[]; remote: string[] }>({ local: [], remote: [] });
  const [tab, setTab] = useState<Tab>("local");
  const [query, setQuery] = useState("");

  async function pick(name: string, close: () => void) {
    close();
    if (name === branch) return;
    try { await gitCheckout(path, name); toast(t("Switched to {0}", name), "ok", "git-branch"); }
    catch (e) { toast(String(e), "error"); }
    changed();
  }

  if (!branch) return <span className="tray-meta" data-static title={t("This folder is not a git repository")}><Icon name="git-branch" size={14} /><span>{t("No repository")}</span></span>;
  return (
    <Popover id="branch-pop" label={t("Branch {0}", branch)} disabled={disabled}
      onOpen={() => { setQuery(""); void gitBranches(path).then(setAll); }}
      trigger={<><Icon name="git-branch" size={14} /><span className="font-mono">{branch}</span><Icon name="chevron-down" size={14} /></>}>
      {(close) => {
        const q = query.trim().toLowerCase();
        const list = (tab === "local" && !all.local.length ? [branch] : all[tab]).filter((b) => b.toLowerCase().includes(q));
        return (
          <>
            <div className="picker-tabs" role="tablist" aria-label={t("Branch type")}>
              {(["local", "remote"] as const).map((kind) => (
                <button key={kind} type="button" role="tab" aria-selected={tab === kind} onClick={() => setTab(kind)}>
                  {kind === "local" ? t("Local") : t("Remote")}<span>{all[kind].length || ""}</span>
                </button>
              ))}
            </div>
            {all[tab].length > 8 && (
              <div className="picker-search"><Icon name="search" size={14} />
                <input type="text" aria-label={t("Search branches")} placeholder={t("Search branches")} value={query} maxLength={80} onChange={(e) => setQuery(e.target.value)} />
              </div>
            )}
            <div className="picker-list" role="listbox" aria-label={tab === "local" ? t("Local branches") : t("Remote branches")}>
              {list.map((b) => (
                <button key={b} type="button" role="option" aria-selected={b === branch} className="picker-row project-row" onClick={() => void pick(b, close)}>
                  <span className="font-mono">{b}</span>{b === branch && <Icon name="check" size={14} />}
                </button>
              ))}
              {list.length === 0 && <div className="picker-empty">{tab === "remote" && !all.remote.length ? t("No remote branches. Run git fetch to see them") : t("No branch matches")}</div>}
            </div>
          </>
        );
      }}
    </Popover>
  );
}
