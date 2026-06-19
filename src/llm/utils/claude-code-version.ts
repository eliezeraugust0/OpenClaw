// Resolves the installed Claude Code CLI version for OAuth user-agent headers.
// The user-agent header that ships on every Anthropic OAuth request is
// `claude-cli/<version>`, where `<version>` MUST match the installed
// @anthropic-ai/claude-code package — never an unscoped `claude` package.
// A stale version here causes Anthropic OAuth to reject the bearer request,
// breaking Claude subscription-backed gateway and agent runs.
//
// Evaluated once at module load — never called on the request path.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Last-known-good fallback. The official @anthropic-ai/claude-code package is
// the source of truth; this constant is only used when that package cannot be
// resolved via the runtime's module graph (e.g. minimal dev install without
// the claude CLI). Update alongside upstream version bumps if the fallback
// becomes the de-facto source. Exported so tests can assert fallback behavior
// without re-deriving the constant.
export const CLAUDE_CODE_VERSION_FALLBACK = "2.1.75";

// Resolver type. Returns the resolved version, or `null` if the package
// could not be read. Injectable so tests can run without depending on the
// global Node module graph.
export type ClaudeCodeVersionResolver = () => string | null;

// Default resolver: walks the Node.js module resolution tree from the
// openclaw runtime to find `@anthropic-ai/claude-code/package.json`. The
// unscoped `claude` name was deliberately avoided because it can resolve
// to an unofficial npm package, which would feed a non-Anthropic-controlled
// version into an OAuth identity header.
export const defaultClaudeCodeVersionResolver: ClaudeCodeVersionResolver = () => {
  try {
    const require = createRequire(import.meta.url);
    const pkgPath = require.resolve("@anthropic-ai/claude-code/package.json");
    const raw = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: unknown };
    if (typeof raw.version === "string" && /^\d/.test(raw.version)) {
      return raw.version;
    }
  } catch {
    // @anthropic-ai/claude-code not reachable via module resolution — fall
    // back to the last-known-good constant below.
  }
  return null;
};

// Bound at module load time so the version is fixed for the lifetime of the
// runtime (no per-request resolution cost). Tests can swap the resolver via
// `__setClaudeCodeVersionResolver` before importing the constant.
let resolver: ClaudeCodeVersionResolver = defaultClaudeCodeVersionResolver;

export function __setClaudeCodeVersionResolver(next: ClaudeCodeVersionResolver): void {
  resolver = next;
}

export function __resetClaudeCodeVersionResolver(): void {
  resolver = defaultClaudeCodeVersionResolver;
}

export function resolveClaudeCodeVersion(): string {
  return resolver() ?? CLAUDE_CODE_VERSION_FALLBACK;
}

export const CLAUDE_CODE_VERSION = resolveClaudeCodeVersion();

// Diagnostic accessor for the OAuth header value. Kept as a function so the
// resolved version is observable from tests without re-importing the constant.
export function claudeCodeUserAgent(): string {
  return `claude-cli/${CLAUDE_CODE_VERSION}`;
}
