import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import AIReasoning, { type ReasoningStep } from "./kokonut-ai-reasoning";

test("durante la ejecución muestra solo las cinco actividades más recientes", () => {
  const steps: ReasoningStep[] = Array.from({ length: 8 }, (_, i) => ({ id: String(i), kind: "tool", text: `actividad-${i}` }));
  const html = renderToStaticMarkup(<AIReasoning activity streaming steps={steps} />);
  expect(html).not.toContain("actividad-2");
  for (let i = 3; i < 8; i++) expect(html).toContain(`actividad-${i}`);
});
