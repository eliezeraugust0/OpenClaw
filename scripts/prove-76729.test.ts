#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SessionManager } from "openclaw/plugin-sdk/agent-sessions";
import { rotateTranscriptAfterCompaction } from "../src/agents/embedded-agent-runner/compaction-successor-transcript.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "prove-76729-"));
let cleaned = false;
const cleanup = () => { if (!cleaned) { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3 }); cleaned = true; } };
process.on("exit", cleanup);
process.on("SIGINT", () => { cleanup(); process.exit(1); });

const manager = SessionManager.create(tmpDir, tmpDir);
manager.appendMessage({ role: "user", content: "How do I reset my password?", timestamp: 1_000 });
manager.appendMessage({ role: "assistant", content: [{ type: "text", text: "Go to Settings > Account > Security > Reset Password." }], timestamp: 2_000 });
manager.appendMessage({ role: "user", content: "I can not find that option", timestamp: 3_000 });
manager.appendMessage({ role: "assistant", content: [{ type: "text", text: "Try searching for password reset in the help center." }], timestamp: 4_000 });
const firstKeptId = manager.appendMessage({ role: "user", content: "I already tried that", timestamp: 5_000 });
manager.appendMessage({ role: "assistant", content: [{ type: "text", text: "Let me check your account type." }], timestamp: 6_000 });
manager.appendCompaction("User asked about password reset, assistant provided instructions.", firstKeptId, 5_000);
manager.appendMessage({ role: "user", content: "Enterprise, we have SSO enabled", timestamp: 7_000 });

const sessionFile = manager.getSessionFile();
if (!sessionFile) { console.error("No session file"); process.exit(1); }

console.log("=== Session before rotation ===");
for (const entry of manager.getBranch()) {
  if (entry.type === "message") {
    const txt = typeof entry.message.content === "string" ? entry.message.content : entry.message.content?.[0]?.text ?? "";
    console.log("  " + entry.id.slice(0, 8) + " " + entry.message.role + ": " + txt);
  } else if (entry.type === "compaction") {
    console.log("  " + entry.id.slice(0, 8) + " compaction(firstKept=" + entry.firstKeptEntryId?.slice(0, 8) + ")");
  } else {
    console.log("  " + entry.id.slice(0, 8) + " " + entry.type);
  }
}

const result = await rotateTranscriptAfterCompaction({ sessionManager: manager, sessionFile, now: () => new Date("2026-06-19T12:00:00.000Z") });
console.log("");
console.log("=== Rotation: " + result.rotated + " ===");

const successor = SessionManager.open(result.sessionFile);
console.log("");
console.log("=== Successor transcript context ===");
for (const msg of successor.buildSessionContext().messages) {
  if (msg.role === "compactionSummary") {
    console.log("  [compaction summary] " + msg.summary);
  } else if ("content" in msg) {
    const text = Array.isArray(msg.content) ? msg.content.map(b => b.text ?? "").join(" ") : String(msg.content);
    console.log("  " + msg.role + ": " + text);
  }
}

const ctx = successor.buildSessionContext().messages;
const hasAssistant = ctx.some(m => m.role === "assistant" && typeof m.content === "object" && Array.isArray(m.content) && m.content.some(b => (b.text || "").includes("Settings")));
const hasUser = ctx.some(m => m.role === "user" && "content" in m && typeof m.content === "string" && m.content.includes("not find"));
const summarizedGone = !ctx.some(m => m.role === "user" && "content" in m && typeof m.content === "string" && m.content.includes("reset my password"));

console.log("");
console.log("=== Verification ===");
console.log("  Last assistant preserved: " + (hasAssistant ? "PASS" : "FAIL"));
console.log("  User message present:     " + (hasUser ? "PASS" : "FAIL"));
console.log("  Summarized user removed:  " + (summarizedGone ? "PASS" : "FAIL"));
const allPass = hasAssistant && hasUser && summarizedGone;
console.log("");
console.log("  Overall: " + (allPass ? "ALL PASS" : "FAILED"));
cleanup();
process.exit(allPass ? 0 : 1);