# Sherpa ONNX TTS

Official OpenClaw plugin for private, offline local text-to-speech using
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx).

Install it from ClawHub:

```bash
openclaw plugins install clawhub:@openclaw/sherpa-onnx-tts
```

The plugin registers the `sherpa-onnx-tts` speech provider and ships the
matching `sherpa-onnx-tts` skill plus cross-platform wrapper. On macOS, the
skill provides separate gateway-backed download actions for the native runtime
and Piper voice model. Linux and Windows use manually installed sherpa-onnx
assets. After the runtime and model are present, configure
`messages.tts.provider: "sherpa-onnx-tts"`.
