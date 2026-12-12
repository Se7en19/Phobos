import { expect, test } from "vitest";
import { gitPublishRequest } from "./git";

test("recognizes explicit Git publication requests and custom commit messages", () => {
  expect(gitPublishRequest("Haz commit y push, por favor.")).toEqual({ push: true, message: "Update project files" });
  expect(gitPublishRequest("Commit and push")).toEqual({ push: true, message: "Update project files" });
  expect(gitPublishRequest("Por favor, haz el commit y el push.")).toEqual({ push: true, message: "Update project files" });
  expect(gitPublishRequest("/commit-push Corrige el panel")).toEqual({ push: true, message: "Corrige el panel" });
  expect(gitPublishRequest("/push")).toEqual({ push: true, message: null });
  expect(gitPublishRequest("¿Cómo hago commit y push?")).toBeNull();
  expect(gitPublishRequest("No hagas commit y push")).toBeNull();
  expect(gitPublishRequest("Haz commit y push --force")).toBeNull();
});

test("local commits never imply a push or intercept scoped tasks", () => {
  expect(gitPublishRequest("/commit Corrige la terminal")).toEqual({ push: false, message: "Corrige la terminal" });
  expect(gitPublishRequest("Haz un commit, por favor.")).toEqual({ push: false, message: "Update project files" });
  expect(gitPublishRequest("Sube los commits")).toEqual({ push: true, message: null });
  expect(gitPublishRequest("git push")).toEqual({ push: true, message: null });
  expect(gitPublishRequest("No hagas commit")).toBeNull();
  expect(gitPublishRequest("Haz commit solo de app.css")).toBeNull();
  expect(gitPublishRequest("/commit-pushx")).toBeNull();
  expect(gitPublishRequest("/commit mensaje\n/push")).toBeNull();
});
