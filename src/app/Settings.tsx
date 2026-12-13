import { t } from "../state/i18n";
import { Fragment, useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { Icon } from "../ui/Icon";
import { Toasts } from "../ui/toast";

export type SettingsPage = string;

// Secciones y páginas tal cual el diseño de Stitch.
const SECTIONS: [string, string[]][] = [
  ["General", ["Overview", "Appearance", "Language & region", "Startup"]],
  ["Providers", ["Connections", "Models & defaults", "Usage & limits"]],
  ["Agent configuration", ["Skills", "Hooks", "MCP servers", "Plugins", "Rules", "Project settings"]],
  ["Projects & workspace", ["Projects folder", "Git", "Graph"]],
  ["Editor", ["Font & theme", "Terminal", "Keybindings"]],
  ["Account", ["Profile", "Sign-in methods", "About & updates"]],
  ["Advanced", ["Logs", "Data & cache location", "Reset", "Developer options"]],
];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// Ventana emergente: el diálogo nativo la centra y la barra de título permite moverla sin sacarla de la pantalla.
export function Settings({ page, setPage, back, children }: { page: SettingsPage; setPage: (p: SettingsPage) => void; back: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    const recenter = () => { dialog.current!.style.translate = ""; };
    addEventListener("resize", recenter);
    return () => removeEventListener("resize", recenter);
  }, []);

  function drag(down: PointerEvent<HTMLElement>) {
    if (down.button !== 0 || (down.target as Element).closest("button")) return;
    const bar = down.currentTarget, box = dialog.current!, rect = box.getBoundingClientRect();
    const [x = 0, y = x] = box.style.translate.split(" ").filter(Boolean).map(parseFloat);
    bar.setPointerCapture(down.pointerId);
    bar.onpointermove = (move) => {
      box.style.translate = `${x + clamp(move.clientX - down.clientX, -rect.left, innerWidth - rect.right)}px ${y + clamp(move.clientY - down.clientY, -rect.top, innerHeight - rect.bottom)}px`;
    };
    bar.onlostpointercapture = () => { bar.onpointermove = null; };
  }

  return (
    // Los diálogos anidados (p. ej. ver una skill) también emiten close: solo cuenta el propio.
    <dialog ref={dialog} className="dialog settings-dialog" aria-labelledby="dlg-settings" onClose={(e) => { if (e.target === e.currentTarget) back(); }}>
      <header className="dialog-head settings-titlebar" onPointerDown={drag}>
        <span id="dlg-settings" style={{ fontSize: 14, fontWeight: 600 }}>{t("Settings")}</span>
        <button type="button" className="btn btn-ghost btn-icon" aria-label={t("Back to workspace")} onClick={back}><Icon name="x" /></button>
      </header>
      <div className="settings-window-body">
        <aside className="settings-nav">
          <nav aria-label={t("Settings sections")} className="scroll-area" style={{ padding: "12px 8px", display: "flex", flexDirection: "column", gap: 2 }}>
            {SECTIONS.map(([section, pages]) => (
              <Fragment key={section}>
                <div className="settings-group">{t(section)}</div>
                {pages.map((p) => (
                  <a key={p} href="#" className={`nav-row${page === p ? " is-active" : ""}`} aria-current={page === p ? "page" : undefined}
                    onClick={(e) => { e.preventDefault(); setPage(p); }}>{t(p)}</a>
                ))}
              </Fragment>
            ))}
          </nav>
        </aside>
        <main className="scroll-area" style={{ flex: 1, minWidth: 0, padding: "24px 32px" }}>{children}</main>
      </div>
      <Toasts />
    </dialog>
  );
}
