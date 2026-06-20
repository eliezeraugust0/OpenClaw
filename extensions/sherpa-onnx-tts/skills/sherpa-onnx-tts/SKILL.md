---
name: sherpa-onnx-tts
description: "Install and use local text-to-speech via sherpa-onnx (offline, no cloud)"
metadata:
  {
    "openclaw":
      {
        "emoji": "🔉",
        "os": ["darwin", "linux", "win32"],
        "install":
          [
            {
              "id": "download-runtime-macos",
              "kind": "download",
              "os": ["darwin"],
              "url": "https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.2/sherpa-onnx-v1.13.2-osx-universal2-shared.tar.bz2",
              "archive": "tar.bz2",
              "extract": true,
              "stripComponents": 1,
              "targetDir": "runtime",
              "label": "Step 1: Download sherpa-onnx runtime (macOS)",
            },
            {
              "id": "download-model-lessac",
              "kind": "download",
              "os": ["darwin"],
              "url": "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_US-lessac-high.tar.bz2",
              "archive": "tar.bz2",
              "extract": true,
              "targetDir": "models",
              "label": "Step 2: Download Piper en_US lessac (high)",
            },
          ],
      },
  }
---

# sherpa-onnx-tts

Local TTS using the sherpa-onnx offline CLI.

## Install

On macOS, run both gateway-backed skill dependency download actions. The
installer runs one action at a time:

1. Download the universal macOS runtime.
2. Download the Piper `en_US-lessac-high` voice model.

Use `download-runtime-macos`, then `download-model-lessac`:

```bash
openclaw gateway call skills.install --timeout 900000 --params '{"name":"sherpa-onnx-tts","installId":"download-runtime-macos","timeoutMs":900000}'
openclaw gateway call skills.install --timeout 900000 --params '{"name":"sherpa-onnx-tts","installId":"download-model-lessac","timeoutMs":900000}'
```

On Linux and Windows, install a matching shared runtime and voice model from
the [sherpa-onnx releases](https://github.com/k2-fsa/sherpa-onnx/releases),
then set `SHERPA_ONNX_RUNTIME_DIR` and `SHERPA_ONNX_MODEL_DIR`. The runtime
directory must contain `bin/sherpa-onnx-offline-tts` (or the Windows `.exe`);
the model directory must contain one `.onnx` model, `tokens.txt`, and
`espeak-ng-data`.

The wrapper uses the downloaded paths under the active OpenClaw config
directory. OpenClaw resolves that directory from `$OPENCLAW_STATE_DIR`, then
the directory containing `$OPENCLAW_CONFIG_PATH`, then
`$OPENCLAW_HOME/.openclaw` or `~/.openclaw`.

With the default config directory, the downloaded paths are:

- `~/.openclaw/tools/sherpa-onnx-tts/runtime`
- `~/.openclaw/tools/sherpa-onnx-tts/models/vits-piper-en_US-lessac-high`

Set `SHERPA_ONNX_RUNTIME_DIR` or `SHERPA_ONNX_MODEL_DIR` when using custom
paths or a manual Linux/Windows installation.

The wrapper lives in this skill folder. Run it directly, or add the wrapper to PATH:

```bash
export PATH="{baseDir}/bin:$PATH"
```

## Usage

```bash
{baseDir}/bin/sherpa-onnx-tts -o ./tts.wav "Hello from local TTS."
```

## Use as OpenClaw's TTS provider

Resolve `{baseDir}` to this skill's absolute directory, then configure the bundled Local CLI TTS provider:

```json5
{
  messages: {
    tts: {
      provider: "tts-local-cli",
      providers: {
        "tts-local-cli": {
          command: "/absolute/path/to/sherpa-onnx-tts/bin/sherpa-onnx-tts",
          args: ["--output", "{{OutputPath}}", "{{Text}}"],
          outputFormat: "wav",
          timeoutMs: 120000,
        },
      },
    },
  },
}
```

On Windows, set `command` to `node` and make the wrapper's absolute path the first `args` entry.

Notes:

- Pick a different model from the sherpa-onnx `tts-models` release if you want another voice.
- If the model dir has multiple `.onnx` files, set `SHERPA_ONNX_MODEL_FILE` or pass `--model-file`.
- You can also pass `--tokens-file` or `--data-dir` to override the defaults.
- Windows: run `node {baseDir}\\bin\\sherpa-onnx-tts -o tts.wav "Hello from local TTS."`
