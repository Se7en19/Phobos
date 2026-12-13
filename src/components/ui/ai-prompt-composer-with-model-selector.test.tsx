import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import AIComposer from "./ai-prompt-composer-with-model-selector";
import { ModelPicker, modelEffort } from "@/app/ModelPicker";

test("el selector distingue el modo de acceso del modelo automático y separa el esfuerzo por proveedor", () => {
  const prefs = { models: { claude: { model: "a", effort: "low" } }, modelEfforts: { "claude/b": "high" } } as const;
  expect(modelEffort(prefs, "claude", "a")).toBe("low");
  expect(modelEffort(prefs, "claude", "b")).toBe("high");
  expect(modelEffort(prefs, "codex", "b")).toBeUndefined();
  const html = renderToStaticMarkup(<AIComposer input={{ defaultValue: "texto" }}
    mode={{ provider: "claude", access: "plan", trusted: true, busy: false, change: vi.fn(), review: vi.fn() }}
    model={{ provider: "claude", model: "b", prefs, updatePrefs: vi.fn(), ready: () => true, auto: true, disabled: false, pick: vi.fn(), setAuto: vi.fn() }}
    onDictate={vi.fn()} onSubmit={vi.fn()} onAttach={vi.fn()} canSend />);
  expect(html).toContain('aria-label="Mode · Plan"');
  expect(html).toContain('aria-label="Model: Claude Code Auto"');
  expect(html).toContain('aria-label="Attach files"');
  expect(html).toContain('aria-label="Send task"');
});

test("agrupa modelos del mismo proveedor incluso si el catálogo viene intercalado", () => {
  const html = renderToStaticMarkup(<ModelPicker provider="codex" model="b" auto={false} disabled={false}
    prefs={{ models: {} }} updatePrefs={vi.fn()} ready={() => true} pick={vi.fn()} setAuto={vi.fn()}
    catalog={[
      { provider: "claude", vendor: "anthropic", id: "a", label: "Sonnet" },
      { provider: "codex", vendor: "openai", id: "b", label: "GPT" },
      { provider: "claude", vendor: "anthropic", id: "c", label: "Opus" },
    ]} />);
  const groups = html.split('class="model-group"').slice(1);
  expect(groups).toHaveLength(2);
  expect(groups[0]).toMatch(/aria-label="Claude Code".*Sonnet.*Opus/);
  expect(groups[1]).toMatch(/aria-label="Codex".*GPT/);
});

test("el esfuerzo se limita al modelo elegido y a las capacidades publicadas", () => {
  const prefs = { models: { codex: { model: "a", effort: "high" } }, modelEfforts: { "codex/b": "ultra" } } as const;
  const catalog = [{ provider: "codex" as const, vendor: "openai", id: "b", label: "B", efforts: ["ultra" as const] }];
  expect(modelEffort(prefs, "codex", "b", catalog)).toBe("ultra");
  expect(modelEffort(prefs, "codex", "b", [])).toBeUndefined();
  expect(modelEffort(prefs, "codex", "c", catalog)).toBeUndefined();
  expect(modelEffort(prefs, "codex", "a", catalog)).toBe("high");
  expect(modelEffort(prefs, "codex", "a", [{ ...catalog[0], id: "a", efforts: [] }])).toBeUndefined();
  expect(modelEffort(prefs, "opencode", "a", catalog)).toBeUndefined();
});
