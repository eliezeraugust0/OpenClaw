// Sherpa ONNX TTS is delivered through its plugin-owned skill.
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";

export default definePluginEntry({
  id: "sherpa-onnx-tts",
  name: "Sherpa ONNX TTS",
  description: "Offline local text-to-speech using sherpa-onnx.",
  register() {},
});
