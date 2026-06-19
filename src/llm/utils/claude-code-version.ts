// Resolves the installed claude CLI version for OAuth user-agent headers.
// Evaluated once at module load time — never called on the request path.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

function resolveClaudeCodeVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    const pkgPath = require.resolve("claude/package.json");
    const raw = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: unknown };
    if (typeof raw.version === "string" && /^\d/.test(raw.version)) {
      return raw.version;
    }
  } catch {
    // claude not reachable via module resolution — use last-known-good fallback
  }
  return "2.1.75";
}

export const CLAUDE_CODE_VERSION = resolveClaudeCodeVersion();
