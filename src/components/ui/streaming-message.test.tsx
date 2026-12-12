import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import StreamingMessage from "@/components/ui/streaming-message";

test("renderiza Markdown, tablas, fórmulas y código sin ejecutar HTML", () => {
  const html = renderToStaticMarkup(<StreamingMessage content={'### Título\n\n**negrita** y $x^2$\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```md\n# Hola\n```\n\n<script>alert(1)</script>'} />);
  expect(html).toContain("<h3>Título</h3>");
  expect(html).toContain("<strong>negrita</strong>");
  expect(html).toContain("<table>");
  expect(html).toContain("katex");
  expect(html).toContain("Markdown");
  expect(html).not.toContain("<script>");
});

test("completa el último fragmento y limita los anuncios y el cursor al turno activo", () => {
  const render = (content: string) => renderToStaticMarkup(<StreamingMessage content={content} streaming />);
  expect(render("Ya está **lis")).toContain("<strong>lis</strong>");
  expect(render("Usa `npm")).toContain("<code>npm</code>");
  expect(render("[ver más](https://par")).not.toContain("https");
  expect(render("Resumen\n\n##")).not.toContain("##");
  expect(render("")).toContain("data-caret");
  const list = render("1. Uno\n2. Dos\n   - **Tres");
  expect(list).toContain('<strong>Tres</strong><span data-caret');
  expect(list.match(/data-caret/g)).toHaveLength(1);
  expect(list).toContain('aria-busy="true"');
});

test("respeta cercas de distinta longitud, líneas vacías, numeración y código parcial", () => {
  const content = "~~~~ts\r\n1\r\n\r\n~~~\r\n**";
  const html = renderToStaticMarkup(<StreamingMessage content={content} streaming lineNumbers />);
  expect(html).toContain("writing");
  expect(html.match(/class="line-number"/g)).toHaveLength(4);
  expect(html).toContain("**<span");
  expect(html.match(/data-caret/g)).toHaveLength(1);
  const done = renderToStaticMarkup(<StreamingMessage content={content + "\n~~~~"} />);
  expect(done).not.toMatch(/writing|data-caret|line-number/);
});

test("filtra URLs antes de invocar los renderizadores y conserva referencias entre párrafos", () => {
  const html = renderToStaticMarkup(<StreamingMessage role="user"
    content={"[mal](javascript:alert) [red](//example.com) [guía][ref]\n\n[ref]: https://example.com\n\n`foo`"}
    components={{ link: ({ href, children }) => <a href={href}>{children}</a>, inlineCode: ({ children }) => <kbd>{children}</kbd> }} />);
  expect(html).toContain('aria-label="Your message"');
  expect(html.match(/href=/g)).toHaveLength(1);
  expect(html).toContain('href="https://example.com"');
  expect(html).toContain("<kbd>foo</kbd>");
  expect(html).not.toContain("javascript:");
});

test("mantiene la tabla desde la primera fila y no modifica el texto de una cerca", () => {
  for (const content of ["| Día | Total |", "| Día | Total |\n| --", "| Día | Total |\n|---|---|\n| 1 | 2 |"]) {
    const html = renderToStaticMarkup(<StreamingMessage content={content} streaming />);
    expect(html).toContain("<table>");
    expect(html.match(/data-caret/g)).toHaveLength(1);
  }
  expect(renderToStaticMarkup(<StreamingMessage content={"~~~\n| Día | Total |"} streaming />)).not.toContain("<table>");
});
