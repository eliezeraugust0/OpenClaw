import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { buildSherpaOnnxSpeechProvider } from "./speech-provider.js";

export default definePluginEntry({
  id: "sherpa-onnx-tts",
  name: "Sherpa ONNX TTS",
  description: "Offline local text-to-speech using sherpa-onnx.",
  register(api) {
    api.registerSpeechProvider(buildSherpaOnnxSpeechProvider());
  },
});
