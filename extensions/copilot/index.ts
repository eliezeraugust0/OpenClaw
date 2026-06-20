// Copilot plugin entrypoint registers its OpenClaw integration.
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createCopilotAgentHarness, type CopilotSessionBinding } from "./harness.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readPoolOptions(pluginConfig: unknown): { idleTtlMs: number } | undefined {
  if (!isRecord(pluginConfig)) {
    return undefined;
  }

  const pool = pluginConfig.pool;
  if (!isRecord(pool)) {
    return undefined;
  }

  const idleTtlMs = pool.idleTtlMs;
  if (typeof idleTtlMs !== "number" || !Number.isFinite(idleTtlMs) || idleTtlMs < 1) {
    return undefined;
  }

  return { idleTtlMs };
}

export default definePluginEntry({
  id: "copilot",
  name: "GitHub Copilot agent runtime",
  description: "Registers the GitHub Copilot agent runtime.",
  register(api) {
    // Guard: runtime.state is unavailable during cli-metadata registration
    // (buildPluginApi passes {} as PluginRuntime for non-setup-runtime modes).
    // Silently return — the plugin will be fully registered later via setup-runtime.
    if (!api.runtime.state) {
      return;
    }
    const poolOptions = readPoolOptions(api.pluginConfig);
    const sessionStore = api.runtime.state.openSyncKeyedStore<CopilotSessionBinding>({
      namespace: "sdk-sessions",
      maxEntries: 5000,
      defaultTtlMs: 90 * 24 * 60 * 60 * 1000,
    });

    api.registerAgentHarness(
      createCopilotAgentHarness({
        ...(poolOptions ? { poolOptions } : {}),
        sessionStore,
      }),
    );
  },
});
