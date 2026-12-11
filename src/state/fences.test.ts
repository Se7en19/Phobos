import { expect, test } from "vitest";
import { languageName, splitFences } from "./fences";

test("identifica lenguajes conocidos y conserva otros nombres", () => {
  expect(["md", "python", "json", "unknown", ""].map(languageName)).toEqual(["Markdown", "Python", "JSON", "unknown", "Code"]);
});

test("separa texto y bloques, y un bloque abierto llega hasta el final", () => {
  expect(splitFences("Corre esto:\n```bash\ncd ~/x\npnpm build\n```\nListo")).toEqual([
    { kind: "text", text: "Corre esto:" },
    { kind: "code", lang: "bash", text: "cd ~/x\npnpm build" },
    { kind: "text", text: "Listo" },
  ]);
  expect(splitFences("a\n```diff\n-x\n+y")).toEqual([{ kind: "text", text: "a" }, { kind: "code", lang: "diff", text: "-x\n+y" }]);
  expect(splitFences("sin bloques")).toEqual([{ kind: "text", text: "sin bloques" }]);
});
