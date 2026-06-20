# Sherpa ONNX TTS

Official OpenClaw plugin for private, offline local text-to-speech using
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx).

Install it from ClawHub:

```bash
openclaw plugins install clawhub:@openclaw/sherpa-onnx-tts
```

The plugin ships the `sherpa-onnx-tts` skill and its cross-platform wrapper.
On macOS, the skill provides separate gateway-backed download actions for the
native runtime and Piper voice model. Linux and Windows use manually installed
sherpa-onnx assets. The wrapper generates WAV files and can configure the
bundled Local CLI TTS provider.
