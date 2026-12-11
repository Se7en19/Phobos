import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { MessageText } from "./MessageText";

test("renderiza Markdown, tablas, fórmulas y código sin ejecutar HTML", () => {
  const html = renderToStaticMarkup(<MessageText text={'### Título\n\n**negrita** y $x^2$\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```md\n# Hola\n```\n\n<script>alert(1)</script>'} />);
  expect(html).toContain("<h3>Título</h3>");
  expect(html).toContain("<strong>negrita</strong>");
  expect(html).toContain("<table>");
  expect(html).toContain("katex");
  expect(html).toContain("Markdown");
  expect(html).not.toContain("<script>");
});
