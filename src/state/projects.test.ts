import { expect, test } from "vitest";
import { addRecent, type Project } from "./projects";

const p = (path: string, openedAt = 0): Project => ({ name: path.split("/").pop()!, path, openedAt });

test("addRecent: el más reciente primero, sin duplicados, con tope", () => {
  let list: Project[] = [];
  list = addRecent(list, p("/a", 1));
  list = addRecent(list, p("/b", 2));
  list = addRecent(list, p("/a", 3));
  expect(list.map((x) => x.path)).toEqual(["/a", "/b"]);
  expect(list[0].openedAt).toBe(3);
  for (let i = 0; i < 10; i++) list = addRecent(list, p(`/x${i}`, 10 + i), 8);
  expect(list).toHaveLength(8);
  expect(list[0].path).toBe("/x9");
});

import { tildePath, timeAgo } from "./projects";

test("timeAgo y tildePath", () => {
  const now = 1_000_000_000_000;
  expect(timeAgo(now - 30_000, now)).toBe("Just now");
  expect(timeAgo(now - 5 * 60_000, now)).toBe("5m ago");
  expect(timeAgo(now - 2 * 3_600_000, now)).toBe("2h ago");
  expect(timeAgo(now - 30 * 3_600_000, now)).toBe("Yesterday");
  expect(timeAgo(now - 4 * 86_400_000, now)).toBe("4d ago");
  expect(tildePath("/home/relka/dev/x", "relka")).toBe("~/dev/x");
  expect(tildePath("/home/relkab/x", "relka")).toBe("/home/relkab/x");
});
