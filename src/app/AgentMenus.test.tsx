import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { locale, setLanguage } from "@/state/i18n";
import { ModeMenu, nextMode } from "./AgentMenus";

test("el selector muestra el modo elegido y omite modos no disponibles al avanzar", () => {
  const html = renderToStaticMarkup(<ModeMenu provider="codex" trusted access="auto" busy={false} review={vi.fn()} change={vi.fn()} />);
  expect(html).toContain('aria-label="Mode · Auto"');
  expect(html.match(/class="picker-row"/g)).toHaveLength(4);
  expect([...html.matchAll(/class="picker-row"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1])).toEqual(["Manual", "Accept edits", "Plan", "Auto"]);
  expect(nextMode("claude", false, "standard")).toBe("plan");
  expect(nextMode("codex", false, "plan")).toBe("standard");
  expect(nextMode("command", true, "plan")).toBe("standard");
  expect(nextMode("claude", true, "edit")).toBe("plan");
  expect(nextMode("codex", true, "plan")).toBe("auto");
  expect(nextMode("codex", true, "auto")).toBe("standard");
});

test("el modo se traduce al cambiar de idioma y conserva el identificador de acceso", () => {
  const original = locale();
  try {
    for (const [language, mode, edit] of [
      ["es-MX", "Modo", "Aceptar ediciones"],
      ["es-ES", "Modo", "Aceptar ediciones"],
      ["zh-CN", "模式", "接受编辑"],
      ["hi-IN", "मोड", "बदलाव स्वीकार करें"],
      ["ar", "الوضع", "قبول التعديلات"],
      ["en-US", "Mode", "Accept edits"],
    ]) {
      setLanguage(language);
      const html = renderToStaticMarkup(<ModeMenu provider="codex" trusted access="edit" busy={false} review={vi.fn()} change={vi.fn()} />);
      expect(html.replace(/[\u2068\u2069]/g, "")).toContain(`aria-label="${mode} · ${edit}"`);
      expect(html).toContain(`aria-pressed="true">${edit}</button>`);
      expect(nextMode("codex", true, "edit")).toBe("plan");
    }
  } finally {
    setLanguage(original);
  }
});
