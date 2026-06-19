// Real behavior proof for #76729: assistant reply preservation after compaction rotation.
// Run: node scripts/run-vitest.mjs src/agents/embedded-agent-runner/prove-76729.e2e.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SessionManager } from "openclaw/plugin-sdk/agent-sessions";
import { describe, expect, it } from "vitest";
import {
  rotateTranscriptAfterCompaction,
} from "./compaction-successor-transcript.js";

describe("prove-76729 — real behavior proof", () => {
  it("preserves assistant reply before compaction boundary", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "prove-76729-"));
    const manager = SessionManager.create(tmpDir, tmpDir);

    // Simulate: user+assistant pair, then the assistant's reply should be
    // preserved as the immediate context for the next surviving user turn.
    manager.appendMessage({ role: "user", content: "What's the weather today?", timestamp: 1_000 });
    manager.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: "It's sunny and 72 degrees in San Francisco." }],
      timestamp: 2_000,
    });
    const firstKeptId = manager.appendMessage(
      { role: "user", content: "What about tomorrow?", timestamp: 3_000 },
    );
    manager.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: "Tomorrow will be cloudy with a chance of rain." }],
      timestamp: 4_000,
    });
    manager.appendCompaction(
      "User asked about weather, assistant provided today's forecast.",
      firstKeptId,
      5_000,
    );
    manager.appendMessage(
      { role: "user", content: "Should I bring an umbrella?", timestamp: 5_000 },
    );

    const sessionFile = manager.getSessionFile()!;

    const result = await rotateTranscriptAfterCompaction({
      sessionManager: manager,
      sessionFile,
      now: () => new Date("2026-06-19T12:00:00.000Z"),
    });

    expect(result.rotated).toBe(true);
    const successor = SessionManager.open(result.sessionFile!);

    // Build proof output
    const proof: string[] = [];
    proof.push("");
    proof.push("=== Real behavior proof for #76729 ===");
    proof.push("");

    // Branch before rotation
    proof.push("Session branch entries:");
    for (const entry of manager.getBranch()) {
      if (entry.type === "message") {
        const txt = typeof entry.message.content === "string"
          ? entry.message.content
          : entry.message.content?.[0]?.text ?? "";
        proof.push(`  ${entry.message.role}[t=${entry.message.timestamp}]: ${txt}`);
      } else if (entry.type === "compaction") {
        proof.push(`  compaction(firstKept=${entry.firstKeptEntryId?.slice(0, 8)}): ${entry.summary}`);
      } else {
        proof.push(`  ${entry.type}`);
      }
    }

    // Successor context
    proof.push("");
    proof.push("Successor transcript buildSessionContext().messages:");
    for (const msg of successor.buildSessionContext().messages) {
      if (msg.role === "compactionSummary") {
        proof.push(`  [compactionSummary] summary="${msg.summary}" tokensBefore=${msg.tokensBefore}`);
      } else if ("content" in msg) {
        const text = Array.isArray(msg.content)
          ? msg.content.map((b: any) => b.text ?? "").join(" ")
          : String(msg.content);
        proof.push(`  [${msg.role}] "${text}"`);
      }
    }

    // Compact JSON for PR
    proof.push("");
    proof.push("Context messages JSON:");
    const json = successor.buildSessionContext().messages.map((msg: any) => {
      if (msg.role === "compactionSummary") {
        return { role: "compactionSummary", summary: msg.summary, tokensBefore: msg.tokensBefore };
      }
      if ("content" in msg) {
        return { role: msg.role, content: Array.isArray(msg.content) ? msg.content : msg.content, timestamp: msg.timestamp };
      }
      return msg;
    });
    proof.push(JSON.stringify(json, null, 2));

    // Assertions
    const ctx = successor.buildSessionContext().messages;
    const hasAssistantBefore = ctx.some(
      (m) => m.role === "assistant" && typeof m.content === "object" &&
        Array.isArray(m.content) &&
        m.content.some((b: any) => (b.text ?? "").includes("sunny")),
    );
    const hasUserSurviving = ctx.some(
      (m) => m.role === "user" && "content" in m &&
        typeof m.content === "string" && m.content.includes("tomorrow"),
    );
    const summarizedRemoved = !ctx.some(
      (m) => m.role === "user" && "content" in m &&
        typeof m.content === "string" && m.content.includes("weather today"),
    );

    proof.push("");
    proof.push(`hasAssistantPreserved (sunny): ${hasAssistantBefore}`);
    proof.push(`hasUserSurviving (tomorrow): ${hasUserSurviving}`);
    proof.push(`summarizedRemoved (weather today): ${summarizedRemoved}`);
    proof.push("");

    // Write proof to temp file for CI artifact
    const proofFile = path.join(os.tmpdir(), "prove-76729-output.txt");
    fs.writeFileSync(proofFile, proof.join("\n"));
    console.log("Proof written to: " + proofFile);

    // Also store as process env for CI
    process.env.PROVE_76729_OUTPUT = proof.join("\n");

    expect(hasAssistantBefore).toBe(true);
    expect(hasUserSurviving).toBe(true);
    expect(summarizedRemoved).toBe(true);

    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3 });
  });
});
