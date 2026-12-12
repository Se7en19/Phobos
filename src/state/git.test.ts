import { expect, test } from "vitest";
import { gitPublishRequest } from "./git";

test("recognizes explicit Git publication requests and custom commit messages", () => {
  expect(gitPublishRequest("Haz commit y push, por favor.")).toEqual({ message: "Update project files" });
  expect(gitPublishRequest("Commit and push")).toEqual({ message: "Update project files" });
  expect(gitPublishRequest("Por favor, haz el commit y el push.")).toEqual({ message: "Update project files" });
  expect(gitPublishRequest("/commit-push Corrige el panel")).toEqual({ message: "Corrige el panel" });
  expect(gitPublishRequest("/push")).toEqual({ message: null });
  expect(gitPublishRequest("¿Cómo hago commit y push?")).toBeNull();
  expect(gitPublishRequest("No hagas commit y push")).toBeNull();
  expect(gitPublishRequest("Haz commit y push --force")).toBeNull();
});
