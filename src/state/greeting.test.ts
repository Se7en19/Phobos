import { describe, expect, it } from "vitest";
import { greet, greetings } from "./greeting";

describe("greetings", () => {
  it("uses the capitalised name and never leaves a stray comma without one", () => {
    expect(greetings("relka", 10).some((g) => g.includes("Relka"))).toBe(true);
    expect(greetings("", 10).every((g) => !g.includes(" ,") && !g.includes(",?") && !g.includes(",."))).toBe(true);
  });
  it("only asks if you are still up at night, and picks within the pool", () => {
    expect(greetings("a", 14).some((g) => g.startsWith("Still up"))).toBe(false);
    expect(greetings("a", 2).some((g) => g.startsWith("Still up"))).toBe(true);
    expect(greetings("a", 14)).toContain(greet("a", 14, () => 0.999));
  });
  it("names the open project only when there is one, and titles never end in a period", () => {
    expect(greetings("a", 14, "phobos").some((g) => g.includes("phobos"))).toBe(true);
    expect(greetings("a", 14).some((g) => g.includes("next for"))).toBe(false);
    expect(greetings("a", 2, "x").every((g) => !g.endsWith("."))).toBe(true);
  });
});
