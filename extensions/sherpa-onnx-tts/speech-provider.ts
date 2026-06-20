// Sherpa ONNX TTS provider wraps the plugin-owned offline CLI helper.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runFfmpeg } from "openclaw/plugin-sdk/media-runtime";
import { createSubsystemLogger } from "openclaw/plugin-sdk/runtime-env";
import { writeExternalFileWithinRoot } from "openclaw/plugin-sdk/security-runtime";
import type {
  SpeechProviderConfig,
  SpeechProviderPlugin,
  SpeechSynthesisRequest,
  SpeechTelephonySynthesisRequest,
} from "openclaw/plugin-sdk/speech-core";
import { tempWorkspace, resolvePreferredOpenClawTmpDir } from "openclaw/plugin-sdk/temp-path";

const log = createSubsystemLogger("sherpa-onnx-tts");

const VALID_OUTPUT_FORMATS = ["mp3", "opus", "wav"] as const;
type OutputFormat = (typeof VALID_OUTPUT_FORMATS)[number];

type SherpaConfig = {
  runtimeDir?: string;
  modelDir?: string;
  modelFile?: string;
  tokensFile?: string;
  dataDir?: string;
  outputFormat?: OutputFormat;
  timeoutMs?: number;
  env?: Record<string, string>;
};

const DEFAULT_TIMEOUT_MS = 120_000;
const WRAPPER_RELATIVE_PATH = path.join("skills", "sherpa-onnx-tts", "bin", "sherpa-onnx-tts");

export function resolveSherpaOnnxWrapperPath(moduleUrl: string = import.meta.url): string {
  const moduleDir = path.dirname(fileURLToPath(moduleUrl));
  for (const root of [moduleDir, path.dirname(moduleDir)]) {
    const candidate = path.join(root, WRAPPER_RELATIVE_PATH);
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return path.join(moduleDir, WRAPPER_RELATIVE_PATH);
}

const WRAPPER_PATH = resolveSherpaOnnxWrapperPath();

function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asRecord(value: unknown): Record<string, string> | undefined {
  const obj = asObject(value);
  if (!obj) {
    return undefined;
  }
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(obj)) {
    if (typeof entry === "string") {
      result[key] = entry;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function normalizeString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizeOutputFormat(value: unknown): OutputFormat {
  if (typeof value !== "string") {
    return "wav";
  }
  const lower = value.toLowerCase().trim();
  return VALID_OUTPUT_FORMATS.includes(lower as OutputFormat) ? (lower as OutputFormat) : "wav";
}

function readProviderConfig(raw: SpeechProviderConfig): SherpaConfig {
  return {
    runtimeDir: normalizeString(raw.runtimeDir),
    modelDir: normalizeString(raw.modelDir),
    modelFile: normalizeString(raw.modelFile),
    tokensFile: normalizeString(raw.tokensFile),
    dataDir: normalizeString(raw.dataDir),
    outputFormat: normalizeOutputFormat(raw.outputFormat),
    timeoutMs: typeof raw.timeoutMs === "number" ? raw.timeoutMs : undefined,
    env: asRecord(raw.env),
  };
}

function resolveProviderConfig(rawConfig: Record<string, unknown>): SpeechProviderConfig {
  const providers = asObject(rawConfig.providers);
  return asObject(providers?.["sherpa-onnx-tts"]) ?? asObject(providers?.sherpa) ?? {};
}

function normalizeEnv(value: string | undefined): string {
  const trimmed = value?.trim();
  return !trimmed || trimmed === "undefined" || trimmed === "null" ? "" : trimmed;
}

function resolveConfigEnv(config: SherpaConfig, key: string): string {
  return normalizeEnv(config.env?.[key] ?? process.env[key]);
}

function resolveOsHomeDir(config: SherpaConfig): string {
  const envHome = resolveConfigEnv(config, "HOME") || resolveConfigEnv(config, "USERPROFILE");
  if (envHome) {
    return path.resolve(envHome);
  }
  try {
    return normalizeEnv(os.homedir()) || process.cwd();
  } catch {
    return process.cwd();
  }
}

function resolveHomeDir(config: SherpaConfig): string {
  const explicit = resolveConfigEnv(config, "OPENCLAW_HOME");
  if (!explicit) {
    return resolveOsHomeDir(config);
  }
  if (explicit === "~" || explicit.startsWith("~/") || explicit.startsWith("~\\")) {
    return path.resolve(explicit.replace(/^~(?=$|[\\/])/, resolveOsHomeDir(config)));
  }
  return path.resolve(explicit);
}

function resolveUserPath(value: string, config: SherpaConfig): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("~")) {
    return path.resolve(trimmed.replace(/^~(?=$|[\\/])/, resolveHomeDir(config)));
  }
  return path.resolve(trimmed);
}

function resolveStateDir(config: SherpaConfig): string {
  const override = resolveConfigEnv(config, "OPENCLAW_STATE_DIR");
  if (override) {
    return resolveUserPath(override, config);
  }
  const configPath = resolveConfigEnv(config, "OPENCLAW_CONFIG_PATH");
  if (configPath) {
    return path.dirname(resolveUserPath(configPath, config));
  }
  return path.join(resolveHomeDir(config), ".openclaw");
}

function resolveRuntimeDir(config: SherpaConfig): string {
  return (
    config.runtimeDir ??
    (resolveConfigEnv(config, "SHERPA_ONNX_RUNTIME_DIR") ||
      path.join(resolveStateDir(config), "tools", "sherpa-onnx-tts", "runtime"))
  );
}

function resolveModelDir(config: SherpaConfig): string {
  return (
    config.modelDir ??
    (resolveConfigEnv(config, "SHERPA_ONNX_MODEL_DIR") ||
      path.join(
        resolveStateDir(config),
        "tools",
        "sherpa-onnx-tts",
        "models",
        "vits-piper-en_US-lessac-high",
      ))
  );
}

function resolveBinaryPath(runtimeDir: string): string {
  const binaryName =
    process.platform === "win32" ? "sherpa-onnx-offline-tts.exe" : "sherpa-onnx-offline-tts";
  return path.join(runtimeDir, "bin", binaryName);
}

function hasModelFiles(modelDir: string, config: SherpaConfig): boolean {
  const modelFile = config.modelFile ?? resolveConfigEnv(config, "SHERPA_ONNX_MODEL_FILE");
  const tokensFile = config.tokensFile ?? resolveConfigEnv(config, "SHERPA_ONNX_TOKENS_FILE");
  const dataDir = config.dataDir ?? resolveConfigEnv(config, "SHERPA_ONNX_DATA_DIR");
  const implicitModelFiles = safeReadDir(modelDir).filter((entry) => entry.endsWith(".onnx"));
  const hasModel = modelFile ? existsSync(modelFile) : implicitModelFiles.length === 1;
  const hasTokens = tokensFile
    ? existsSync(tokensFile)
    : existsSync(path.join(modelDir, "tokens.txt"));
  const hasData = dataDir ? existsSync(dataDir) : existsSync(path.join(modelDir, "espeak-ng-data"));
  return hasModel && hasTokens && hasData;
}

function safeReadDir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function stripEmojis(text: string): string {
  return text
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function fileExtensionFor(format: OutputFormat): string {
  return format === "opus" ? ".opus" : `.${format}`;
}

async function runSherpaWrapper(params: {
  config: SherpaConfig;
  text: string;
  outputPath: string;
  timeoutMs: number;
}): Promise<void> {
  const text = stripEmojis(params.text);
  if (!text) {
    throw new Error("Sherpa ONNX TTS: text is empty after removing emojis");
  }

  const args = [WRAPPER_PATH, "--output", params.outputPath];
  const config = params.config;
  for (const [flag, value] of [
    ["--runtime-dir", config.runtimeDir],
    ["--model-dir", config.modelDir],
    ["--model-file", config.modelFile],
    ["--tokens-file", config.tokensFile],
    ["--data-dir", config.dataDir],
  ] as const) {
    if (value) {
      args.push(flag, value);
    }
  }
  args.push(text);

  await new Promise<void>((resolve, reject) => {
    const env = config.env ? { ...process.env, ...config.env } : process.env;
    const proc = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    const stderrChunks: Buffer[] = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill();
      setTimeout(() => proc.kill("SIGKILL"), 5000).unref();
    }, params.timeoutMs);

    proc.stderr.on("data", (chunk) => stderrChunks.push(chunk));
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`Sherpa ONNX TTS failed: ${err.message}`));
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`Sherpa ONNX TTS timed out after ${params.timeoutMs}ms`));
        return;
      }
      if (code !== 0) {
        const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
        reject(new Error(`Sherpa ONNX TTS exit ${code}: ${stderr}`));
        return;
      }
      resolve();
    });
  });
}

async function convertAudio(
  inputPath: string,
  outputDir: string,
  target: OutputFormat,
): Promise<Buffer> {
  const outputFileName = `converted${fileExtensionFor(target)}`;
  const outputPath = path.join(outputDir, outputFileName);
  const args = ["-y", "-i", inputPath];
  if (target === "opus") {
    args.push("-c:a", "libopus", "-b:a", "64k", "-f", "opus");
  } else if (target === "mp3") {
    args.push("-c:a", "libmp3lame", "-b:a", "128k", "-f", "mp3");
  } else {
    args.push("-c:a", "pcm_s16le", "-f", "wav");
  }
  await writeExternalFileWithinRoot({
    rootDir: outputDir,
    path: outputFileName,
    write: async (tempPath) => {
      await runFfmpeg([...args, tempPath]);
    },
  });
  return readFileSync(outputPath);
}

async function convertToRawPcm(inputPath: string, outputDir: string): Promise<Buffer> {
  const outputFileName = "telephony.pcm";
  const outputPath = path.join(outputDir, outputFileName);
  await writeExternalFileWithinRoot({
    rootDir: outputDir,
    path: outputFileName,
    write: async (tempPath) => {
      await runFfmpeg([
        "-y",
        "-i",
        inputPath,
        "-c:a",
        "pcm_s16le",
        "-ar",
        "16000",
        "-ac",
        "1",
        "-f",
        "s16le",
        tempPath,
      ]);
    },
  });
  return readFileSync(outputPath);
}

export function buildSherpaOnnxSpeechProvider(): SpeechProviderPlugin {
  return {
    id: "sherpa-onnx-tts",
    aliases: ["sherpa"],
    label: "Sherpa ONNX TTS",
    autoSelectOrder: 950,

    resolveConfig(ctx): SpeechProviderConfig {
      return resolveProviderConfig(ctx.rawConfig);
    },

    isConfigured(ctx): boolean {
      const config = readProviderConfig(ctx.providerConfig);
      return (
        existsSync(WRAPPER_PATH) &&
        existsSync(resolveBinaryPath(resolveRuntimeDir(config))) &&
        hasModelFiles(resolveModelDir(config), config)
      );
    },

    async synthesize(req: SpeechSynthesisRequest) {
      const config = readProviderConfig(req.providerConfig);
      log.debug(`synthesize: textLength=${req.text.length}`);
      const temp = await tempWorkspace({
        rootDir: resolvePreferredOpenClawTmpDir(),
        prefix: "openclaw-sherpa-tts-",
      });
      const tempDir = temp.dir;
      const wavPath = path.join(tempDir, "speech.wav");
      try {
        await runSherpaWrapper({
          config,
          text: req.text,
          outputPath: wavPath,
          timeoutMs: config.timeoutMs ?? req.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        });

        if (req.target === "voice-note") {
          const buffer = await convertAudio(wavPath, tempDir, "opus");
          return {
            audioBuffer: buffer,
            outputFormat: "opus",
            fileExtension: ".ogg",
            voiceCompatible: true,
          };
        }

        const desired = config.outputFormat ?? "wav";
        const buffer =
          desired === "wav" ? readFileSync(wavPath) : await convertAudio(wavPath, tempDir, desired);
        return {
          audioBuffer: buffer,
          outputFormat: desired,
          fileExtension: fileExtensionFor(desired),
          voiceCompatible: false,
        };
      } finally {
        await temp.cleanup();
      }
    },

    async synthesizeTelephony(req: SpeechTelephonySynthesisRequest) {
      const config = readProviderConfig(req.providerConfig);
      log.debug(`synthesizeTelephony: textLength=${req.text.length}`);
      const temp = await tempWorkspace({
        rootDir: resolvePreferredOpenClawTmpDir(),
        prefix: "openclaw-sherpa-tts-",
      });
      const tempDir = temp.dir;
      const wavPath = path.join(tempDir, "telephony.wav");
      try {
        await runSherpaWrapper({
          config,
          text: req.text,
          outputPath: wavPath,
          timeoutMs: config.timeoutMs ?? req.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        });
        return {
          audioBuffer: await convertToRawPcm(wavPath, tempDir),
          outputFormat: "pcm",
          sampleRate: 16000,
        };
      } finally {
        await temp.cleanup();
      }
    },
  };
}
