import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { Sidebar } from "./Sidebar";

test("Recent muestra el chat, un botón para crear y opciones para eliminar", () => {
  const noop = vi.fn();
  const html = renderToStaticMarkup(<Sidebar active="chat" go={noop} openSettings={noop} skillCount={7} servers={2} connected={3} user="test" project={{ name: "Demo", path: "/p", openedAt: 1 }} recent={[]} openRecent={noop}
    chats={[{ key: "chat:1", title: "Revisar proyecto", running: false }]} activeChat="chat:1" newChat={noop} openChat={noop} deleteChat={noop}
    collapsed={false} setCollapsed={noop} overlay={false} setOverlay={noop} side="right" />);
  expect(html).toContain("Agent setup");
  expect(html.indexOf("Revisar proyecto")).toBeLessThan(html.indexOf("Agent setup"));
  expect(html).toContain('Skills</span><small class="tabular-nums">7</small>');
  expect(html).toContain("Revisar proyecto");
  expect(html).toContain('aria-label="New chat"');
  expect(html).toContain('aria-label="Options for Revisar proyecto"');
  expect(html).toContain('data-edge="left" role="separator"');
  expect(html).toContain("Delete chat");
});
