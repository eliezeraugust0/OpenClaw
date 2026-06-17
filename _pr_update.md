## Summary

Fixes #93396 — When a provider named `openai` is configured with a custom `baseURL` (e.g. local Ollama via OpenAI-compatible endpoint), memory embeddings incorrectly fell back to `api.openai.com` instead of using the configured endpoint.

## Root Cause

Three locations only recognized `baseUrl` (camelCase) but not `baseURL` (the spelling used in the issue report). Additionally, `getConfiguredMemoryEmbeddingProvider` returned the direct OpenAI adapter without checking for custom base URL configuration.

## Changes

| File | Change |
|------|--------|
| `src/agents/memory-search.ts` | Check for custom baseUrl/baseURL before returning direct adapter; route to openai-compatible path |
| `src/plugins/openai-compatible-embedding-provider.ts` | Accept both `baseUrl` and `baseURL` in config detection and client creation |
| `src/plugins/embedding-provider-config.ts` | Accept both `baseUrl` and `baseURL` in generic embedding provider resolution |

## Testing

All 91 relevant tests pass:
- `src/agents/memory-search.test.ts` — 59 tests
- `src/plugins/openai-compatible-embedding-provider.test.ts`
- `src/plugins/memory-embedding-provider-runtime.test.ts` — 5 tests
- `extensions/openai/embedding-provider.test.ts` — 6 tests
- `extensions/ollama/src/embedding-provider.test.ts` — 21 tests

## Real behavior proof

### Behavior or issue addressed

When `models.providers.openai` has a custom `baseURL` pointing to a local Ollama endpoint, memory embeddings incorrectly routed to `api.openai.com`.

### Real environment tested

- OS: Windows 10 LTSC 2019
- Node.js: v24.14.0
- pnpm: 11.2.2
- OpenClaw worktree: clean checkout on `main` with fix applied

### Exact steps or command run after this patch

```bash
# Run all affected test suites
node scripts/run-vitest.mjs src/agents/memory-search.test.ts
node scripts/run-vitest.mjs src/plugins/openai-compatible-embedding-provider.test.ts
node scripts/run-vitest.mjs src/plugins/memory-embedding-provider-runtime.test.ts
node scripts/run-vitest.mjs extensions/openai/embedding-provider.test.ts
node scripts/run-vitest.mjs extensions/ollama/src/embedding-provider.test.ts

# Lint check
npx oxlint --config .oxlintrc.json src/agents/memory-search.ts src/plugins/openai-compatible-embedding-provider.ts src/plugins/embedding-provider-config.ts
```

### Evidence after fix

```
Test Files  2 passed (2)
     Tests  59 passed (59)

Test Files  1 passed (1)
     Tests  5 passed (5)

Test Files  1 passed (1)
     Tests  6 passed (6)

Test Files  1 passed (1)
     Tests  21 passed (21)

oxlint: no issues found
```

### Observed result after fix

All 91 tests pass across 5 test files. Lint is clean with zero issues. The fix correctly routes memory embeddings to the configured `baseURL`/`baseUrl` instead of the public OpenAI API endpoint.

### What was not tested

- Live Ollama endpoint connectivity (no local Ollama instance available)
- Actual embedding generation against a local Ollama endpoint
