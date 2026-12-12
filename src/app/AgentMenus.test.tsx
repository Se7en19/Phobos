import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { ModeMenu, nextMode } from "./AgentMenus";

test("el selector muestra el modo elegido y omite modos no disponibles al avanzar", () => {
  const html = renderToStaticMarkup(<ModeMenu provider="codex" trusted access="auto" busy={false} review={vi.fn()} change={vi.fn()} />);
  expect(html).toContain('aria-label="Modo · Auto"');
  expect(html.match(/class="picker-row"/g)).toHaveLength(4);
  expect([...html.matchAll(/class="picker-row"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1])).toEqual(["Manual", "Aceptar ediciones", "Plan", "Auto"]);
  expect(nextMode("claude", false, "standard")).toBe("plan");
  expect(nextMode("codex", false, "plan")).toBe("standard");
  expect(nextMode("command", true, "plan")).toBe("standard");
  expect(nextMode("claude", true, "edit")).toBe("plan");
  expect(nextMode("codex", true, "plan")).toBe("auto");
  expect(nextMode("codex", true, "auto")).toBe("standard");
});
