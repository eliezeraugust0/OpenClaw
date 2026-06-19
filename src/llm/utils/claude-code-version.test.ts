import { describe, expect, it } from "vitest";
import { CLAUDE_CODE_VERSION } from "./claude-code-version.js";

describe("CLAUDE_CODE_VERSION", () => {
  it("exports a non-empty semver-like version string", () => {
    expect(CLAUDE_CODE_VERSION).toMatch(/^\d+\.\d+/);
  });
});
