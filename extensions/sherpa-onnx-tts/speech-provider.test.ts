// Sherpa ONNX TTS tests cover the plugin-owned speech provider wrapper.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
import { withTempDir } from "openclaw/plugin-sdk/test-env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runFfmpegMock = vi.hoisted(() => vi.fn<(args: string[]) => Promise<string | void>>());
const runCommandWithTimeoutMock = vi.hoisted(() => vi.fn());
const logDebugMock = vi.hoisted(() => vi.fn());

vi.mock("openclaw/plugin-sdk/media-runtime", () => ({
  runFfmpeg: runFfmpegMock,
}));

vi.mock("openclaw/plugin-sdk/process-runtime", () => ({
  runCommandWithTimeout: runCommandWithTimeoutMock,
}));

vi.mock("openclaw/plugin-sdk/runtime-env", () => ({
  createSubsystemLogger: () => ({ debug: logDebugMock }),
}));

import { buildSherpaOnnxSpeechProvider, resolveSherpaOnnxWrapperPath } from "./speech-provider.js";

const TEST_CFG = {} as OpenClawConfig;

function withEnv<T>(env: Record<string, string | undefined>, run: () => T): T {
  const previous = new Map<string, string | undefined>();
  for (const key of Object.keys(env)) {
    previous.set(key, process.env[key]);
    const value = env[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    return run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

function createConfiguredStateFixture(root: string): string {
  const runtimeBin = path.join(root, "tools", "sherpa-onnx-tts", "runtime", "bin");
  const modelDir = path.join(
    root,
    "tools",
    "sherpa-onnx-tts",
    "models",
    "vits-piper-en_US-lessac-high",
  );
  mkdirSync(runtimeBin, { recursive: true });
  mkdirSync(path.join(modelDir, "espeak-ng-data"), { recursive: true });
  writeFileSync(
    path.join(
      runtimeBin,
      process.platform === "win32" ? "sherpa-onnx-offline-tts.exe" : "sherpa-onnx-offline-tts",
    ),
    "",
  );
  writeFileSync(path.join(modelDir, "model.onnx"), "");
  writeFileSync(path.join(modelDir, "tokens.txt"), "");
  return root;
}

function defaultModelDir(stateDir: string): string {
  return path.join(stateDir, "tools", "sherpa-onnx-tts", "models", "vits-piper-en_US-lessac-high");
}

function installSuccessfulCommand() {
  runCommandWithTimeoutMock.mockImplementation(async (args: string[]) => {
    const outputIndex = args.indexOf("--output");
    const outputPath = outputIndex >= 0 ? args[outputIndex + 1] : undefined;
    if (outputPath) {
      writeFileSync(outputPath, Buffer.from("wav-audio"));
    }
    return {
      stdout: "",
      stderr: "",
      code: 0,
      signal: null,
      killed: false,
      termination: "exit",
    };
  });
}

function requireCommandArgs(): string[] {
  const args = runCommandWithTimeoutMock.mock.calls[0]?.[0] as string[] | undefined;
  if (!args) {
    throw new Error("expected command args");
  }
  return args;
}

function expectArgsContainSequence(args: string[], sequence: string[]) {
  const startIndex = args.findIndex((arg, index) =>
    sequence.every((expected, offset) => args[index + offset] === expected),
  );
  expect(startIndex).toBeGreaterThanOrEqual(0);
}

describe("buildSherpaOnnxSpeechProvider", () => {
  const provider = buildSherpaOnnxSpeechProvider();

  beforeEach(() => {
    runCommandWithTimeoutMock.mockReset();
    runFfmpegMock.mockImplementation(async (args) => {
      const outputPath = args.at(-1);
      if (typeof outputPath !== "string") {
        throw new Error("missing ffmpeg output path");
      }
      const extension = args.includes("s16le")
        ? ".pcm"
        : args.includes("opus")
          ? ".opus"
          : path.extname(outputPath.replace(/\.part$/, ""));
      writeFileSync(outputPath, Buffer.from(`converted:${extension}`));
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("registers as the Sherpa ONNX provider with the short alias", () => {
    expect(provider.id).toBe("sherpa-onnx-tts");
    expect(provider.aliases).toEqual(["sherpa"]);
    expect(provider.label).toBe("Sherpa ONNX TTS");
  });

  it("prefers canonical provider config over the sherpa alias", () => {
    expect(
      provider.resolveConfig?.({
        cfg: TEST_CFG,
        rawConfig: {
          providers: {
            sherpa: { modelDir: "alias-model" },
            "sherpa-onnx-tts": { modelDir: "canonical-model" },
          },
        },
        timeoutMs: 1000,
      }),
    ).toEqual({ modelDir: "canonical-model" });
  });

  it("reports configured when the default downloaded runtime and model are present", async () => {
    await withTempDir("openclaw-sherpa-provider-", async (root) => {
      const stateDir = createConfiguredStateFixture(root);
      withEnv(
        {
          OPENCLAW_STATE_DIR: stateDir,
          OPENCLAW_CONFIG_PATH: "",
          OPENCLAW_HOME: "",
          SHERPA_ONNX_RUNTIME_DIR: "",
          SHERPA_ONNX_MODEL_DIR: "",
        },
        () => {
          expect(provider.isConfigured?.({ providerConfig: {}, timeoutMs: 1000 })).toBe(true);
        },
      );
    });
  });

  it("reports configured from provider env runtime and model overrides", async () => {
    await withTempDir("openclaw-sherpa-provider-", async (root) => {
      const stateDir = createConfiguredStateFixture(root);
      withEnv(
        {
          OPENCLAW_STATE_DIR: "",
          OPENCLAW_CONFIG_PATH: "",
          OPENCLAW_HOME: "",
          SHERPA_ONNX_RUNTIME_DIR: "",
          SHERPA_ONNX_MODEL_DIR: "",
        },
        () => {
          expect(
            provider.isConfigured?.({
              providerConfig: {
                env: {
                  SHERPA_ONNX_RUNTIME_DIR: path.join(
                    stateDir,
                    "tools",
                    "sherpa-onnx-tts",
                    "runtime",
                  ),
                  SHERPA_ONNX_MODEL_DIR: defaultModelDir(stateDir),
                },
              },
              timeoutMs: 1000,
            }),
          ).toBe(true);
        },
      );
    });
  });

  it.each([
    {
      name: "OPENCLAW_STATE_DIR",
      fixtureDir: (root: string) => root,
      providerEnv: (stateDir: string) => ({ OPENCLAW_STATE_DIR: stateDir }),
    },
    {
      name: "OPENCLAW_CONFIG_PATH",
      fixtureDir: (root: string) => path.join(root, "profile"),
      providerEnv: (stateDir: string) => ({
        OPENCLAW_CONFIG_PATH: path.join(stateDir, "openclaw.json"),
      }),
    },
    {
      name: "OPENCLAW_HOME",
      fixtureDir: (root: string) => path.join(root, "home", ".openclaw"),
      providerEnv: (stateDir: string) => ({ OPENCLAW_HOME: path.dirname(stateDir) }),
    },
  ])("reports configured from provider env $name", async ({ fixtureDir, providerEnv }) => {
    await withTempDir("openclaw-sherpa-provider-", async (root) => {
      const stateDir = createConfiguredStateFixture(fixtureDir(root));
      withEnv(
        {
          OPENCLAW_STATE_DIR: "",
          OPENCLAW_CONFIG_PATH: "",
          OPENCLAW_HOME: "",
          SHERPA_ONNX_RUNTIME_DIR: "",
          SHERPA_ONNX_MODEL_DIR: "",
        },
        () => {
          expect(
            provider.isConfigured?.({
              providerConfig: {
                env: providerEnv(stateDir),
              },
              timeoutMs: 1000,
            }),
          ).toBe(true);
        },
      );
    });
  });

  it("does not report configured for implicit multi-model directories", async () => {
    await withTempDir("openclaw-sherpa-provider-", async (root) => {
      const stateDir = createConfiguredStateFixture(root);
      writeFileSync(path.join(defaultModelDir(stateDir), "alternate.onnx"), "");
      withEnv(
        {
          OPENCLAW_STATE_DIR: stateDir,
          OPENCLAW_CONFIG_PATH: "",
          OPENCLAW_HOME: "",
          SHERPA_ONNX_RUNTIME_DIR: "",
          SHERPA_ONNX_MODEL_DIR: "",
          SHERPA_ONNX_MODEL_FILE: "",
        },
        () => {
          expect(provider.isConfigured?.({ providerConfig: {}, timeoutMs: 1000 })).toBe(false);
        },
      );
    });
  });

  it("resolves the wrapper from the package root when the provider runs from dist", async () => {
    await withTempDir("openclaw-sherpa-package-", async (root) => {
      const wrapperPath = path.join(root, "skills", "sherpa-onnx-tts", "bin", "sherpa-onnx-tts");
      mkdirSync(path.dirname(wrapperPath), { recursive: true });
      writeFileSync(wrapperPath, "");
      const compiledProviderUrl = pathToFileURL(path.join(root, "dist", "speech-provider.js")).href;

      expect(resolveSherpaOnnxWrapperPath(compiledProviderUrl)).toBe(wrapperPath);
    });
  });

  it("synthesizes WAV output through the plugin wrapper", async () => {
    installSuccessfulCommand();

    const result = await provider.synthesize({
      text: "hello world",
      cfg: TEST_CFG,
      providerConfig: { runtimeDir: "/runtime", modelDir: "/model" },
      providerOverrides: {},
      timeoutMs: 1000,
      target: "audio-file",
    });

    expect(requireCommandArgs()[0]).toBe(process.execPath);
    expectArgsContainSequence(requireCommandArgs(), ["--runtime-dir", "/runtime"]);
    expectArgsContainSequence(requireCommandArgs(), ["--model-dir", "/model"]);
    expectArgsContainSequence(requireCommandArgs(), ["--text", "hello world"]);
    expect(result).toEqual({
      audioBuffer: Buffer.from("wav-audio"),
      outputFormat: "wav",
      fileExtension: ".wav",
      voiceCompatible: false,
    });
    expect(runFfmpegMock).not.toHaveBeenCalled();
    expect(logDebugMock).toHaveBeenCalledWith("synthesize: textLength=11");
    expect(logDebugMock).not.toHaveBeenCalledWith(expect.stringContaining("hello world"));
  });

  it("passes option-looking speech through the explicit text flag", async () => {
    installSuccessfulCommand();

    await provider.synthesize({
      text: "--runtime-dir",
      cfg: TEST_CFG,
      providerConfig: {},
      providerOverrides: {},
      timeoutMs: 1000,
      target: "audio-file",
    });

    expectArgsContainSequence(requireCommandArgs(), ["--text", "--runtime-dir"]);
  });

  it("uses the request timeout when provider config does not override it", async () => {
    installSuccessfulCommand();

    await provider.synthesize({
      text: "slow reply",
      cfg: TEST_CFG,
      providerConfig: {},
      providerOverrides: {},
      timeoutMs: 25,
      target: "audio-file",
    });

    expect(runCommandWithTimeoutMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ timeoutMs: 25 }),
    );
  });

  it("requests process-tree termination for wrapper timeouts", async () => {
    installSuccessfulCommand();

    await provider.synthesize({
      text: "slow reply",
      cfg: TEST_CFG,
      providerConfig: {},
      providerOverrides: {},
      timeoutMs: 25,
      target: "audio-file",
    });

    expect(runCommandWithTimeoutMock).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({
        killProcessTree: true,
        timeoutMs: 25,
      }),
    );
  });

  it("reports wrapper timeouts from the process runner", async () => {
    runCommandWithTimeoutMock.mockResolvedValue({
      stdout: "",
      stderr: "",
      code: 124,
      signal: "SIGTERM",
      killed: true,
      termination: "timeout",
    });

    await expect(
      provider.synthesize({
        text: "slow reply",
        cfg: TEST_CFG,
        providerConfig: {},
        providerOverrides: {},
        timeoutMs: 25,
        target: "audio-file",
      }),
    ).rejects.toThrow("Sherpa ONNX TTS timed out after 25ms");
  });

  it("reports wrapper launch failures with provider context", async () => {
    runCommandWithTimeoutMock.mockRejectedValue(new Error("spawn failed"));

    await expect(
      provider.synthesize({
        text: "hello",
        cfg: TEST_CFG,
        providerConfig: {},
        providerOverrides: {},
        timeoutMs: 1000,
        target: "audio-file",
      }),
    ).rejects.toThrow("Sherpa ONNX TTS failed: spawn failed");
  });

  it("lets provider config override the request timeout", async () => {
    installSuccessfulCommand();

    await provider.synthesize({
      text: "slow reply",
      cfg: TEST_CFG,
      providerConfig: { timeoutMs: 40 },
      providerOverrides: {},
      timeoutMs: 25,
      target: "audio-file",
    });

    expect(runCommandWithTimeoutMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ timeoutMs: 40 }),
    );
  });

  it("converts wrapper output for voice-note targets", async () => {
    installSuccessfulCommand();

    const result = await provider.synthesize({
      text: "voice note",
      cfg: TEST_CFG,
      providerConfig: {},
      providerOverrides: {},
      timeoutMs: 1000,
      target: "voice-note",
    });

    expect(result).toEqual({
      audioBuffer: Buffer.from("converted:.opus"),
      outputFormat: "opus",
      fileExtension: ".ogg",
      voiceCompatible: true,
    });
    expectArgsContainSequence(runFfmpegMock.mock.calls[0]?.[0] ?? [], [
      "-c:a",
      "libopus",
      "-b:a",
      "64k",
    ]);
  });

  it("converts wrapper output to raw telephony PCM", async () => {
    installSuccessfulCommand();

    const result = await provider.synthesizeTelephony?.({
      text: "phone reply",
      cfg: TEST_CFG,
      providerConfig: {},
      timeoutMs: 1000,
    });

    expect(result).toEqual({
      audioBuffer: Buffer.from("converted:.pcm"),
      outputFormat: "pcm",
      sampleRate: 16000,
    });
    expectArgsContainSequence(runFfmpegMock.mock.calls[0]?.[0] ?? [], [
      "-ar",
      "16000",
      "-ac",
      "1",
      "-f",
      "s16le",
    ]);
    expect(logDebugMock).toHaveBeenCalledWith("synthesizeTelephony: textLength=11");
    expect(logDebugMock).not.toHaveBeenCalledWith(expect.stringContaining("phone reply"));
  });
});
