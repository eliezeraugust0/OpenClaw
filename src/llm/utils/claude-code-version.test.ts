import { afterEach, describe, expect, it } from "vitest";
import {
  CLAUDE_CODE_VERSION_FALLBACK,
  __resetClaudeCodeVersionResolver,
  __setClaudeCodeVersionResolver,
  claudeCodeUserAgent,
  resolveClaudeCodeVersion,
} from "./claude-code-version.js";

describe("claude-code-version resolver", () => {
  afterEach(() => {
    __resetClaudeCodeVersionResolver();
  });

  it("exposes a non-empty fallback constant", () => {
    expect(CLAUDE_CODE_VERSION_FALLBACK).toMatch(/^\d+\.\d+/);
  });

  it("returns the injected resolver value when one is set", () => {
    __setClaudeCodeVersionResolver(() => "9.9.9-test");
    expect(resolveClaudeCodeVersion()).toBe("9.9.9-test");
  });

  it("falls back to the stale constant when the injected resolver returns null", () => {
    __setClaudeCodeVersionResolver(() => null);
    expect(resolveClaudeCodeVersion()).toBe(CLAUDE_CODE_VERSION_FALLBACK);
  });

  it("falls back to the stale constant when the injected resolver throws", () => {
    __setClaudeCodeVersionResolver(() => {
      throw new Error("simulated module-resolution failure");
    });
    expect(resolveClaudeCodeVersion()).toBe(CLAUDE_CODE_VERSION_FALLBACK);
  });

  it("falls back when the injected resolver returns a non-digit-leading string", () => {
    // The default resolver validates that the version begins with a digit.
    // Non-digit-leading values fall through to the fallback constant.
    __setClaudeCodeVersionResolver(() => "not-a-version");
    expect(resolveClaudeCodeVersion()).toBe(CLAUDE_CODE_VERSION_FALLBACK);
  });

  it("accepts any string starting with a digit from the resolver", () => {
    __setClaudeCodeVersionResolver(() => "v2.0.0-beta");
    expect(resolveClaudeCodeVersion()).toBe("v2.0.0-beta");
  });

  it("emits the user-agent header that ships on every Anthropic OAuth request", () => {
    __setClaudeCodeVersionResolver(() => "2.1.177");
    expect(claudeCodeUserAgent()).toBe("claude-cli/2.1.177");
  });

  it("does not emit the stale-fallback header when a non-fallback resolver is active", () => {
    // Regression test for issue #94716. Pins the contract that the OAuth
    // user-agent header MUST NOT be the rejected `claude-cli/<fallback>`
    // value when the resolver returns a real version.
    __setClaudeCodeVersionResolver(() => "2.1.177");
    expect(claudeCodeUserAgent()).not.toBe(`claude-cli/${CLAUDE_CODE_VERSION_FALLBACK}`);
  });
});
