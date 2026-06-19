import { describe, expect, it } from "vitest";
import {
  CLAUDE_CODE_VERSION,
  CLAUDE_CODE_VERSION_FALLBACK,
  claudeCodeUserAgent,
} from "./claude-code-version.js";

describe("CLAUDE_CODE_VERSION", () => {
  it("exports a non-empty semver-like version string", () => {
    expect(CLAUDE_CODE_VERSION).toMatch(/^\d+\.\d+/);
  });

  it("does not fall back to the stale constant when @anthropic-ai/claude-code is installed", () => {
    // Regression test for issue #94716. If the resolver falls back to the
    // last-known-good constant while the official Claude Code package IS
    // installed, this test fails — surfacing the bug instead of silently
    // shipping a stale user-agent header.
    expect(CLAUDE_CODE_VERSION).not.toBe(CLAUDE_CODE_VERSION_FALLBACK);
  });

  it("emits the user-agent header that ships on every Anthropic OAuth request", () => {
    expect(claudeCodeUserAgent()).toBe(`claude-cli/${CLAUDE_CODE_VERSION}`);
    expect(claudeCodeUserAgent()).toMatch(/^claude-cli\/\d+\.\d+/);
  });
});
