import { describe, expect, it } from "vitest";
import type { PluginHookExternalContentProvenance } from "../plugins/types.js";
import { wrapExternalContent } from "../security/external-content.js";
import {
  detectToolHookExternalContentProvenance,
  mergeToolHookExternalContentProvenance,
  refreshHookContextExternalContentFromToolResult,
} from "./tool-hook-external-content.js";

describe("tool-hook-external-content", () => {
  describe("detectToolHookExternalContentProvenance", () => {
    it("returns undefined for values without markers", () => {
      expect(detectToolHookExternalContentProvenance(["hello world"])).toBeUndefined();
      expect(detectToolHookExternalContentProvenance([123, null, undefined])).toBeUndefined();
      expect(detectToolHookExternalContentProvenance([{ key: "plain value" }])).toBeUndefined();
    });

    it("detects web_fetch from production wrapExternalContent output", () => {
      const content = wrapExternalContent("Fetched page content", {
        source: "web_fetch",
        includeWarning: false,
      });
      const result = detectToolHookExternalContentProvenance([content]);
      expect(result).toEqual({ present: true, sources: ["web_fetch"] });
    });

    it("detects email from production wrapExternalContent output", () => {
      const content = wrapExternalContent("Email body", {
        source: "email",
        sender: "user@example.com",
        subject: "Hello",
      });
      const result = detectToolHookExternalContentProvenance([content]);
      expect(result).toEqual({ present: true, sources: ["email"] });
    });

    it("detects multiple sources from separate production blocks", () => {
      const webContent = wrapExternalContent("Page content", {
        source: "web_fetch",
        includeWarning: false,
      });
      const emailContent = wrapExternalContent("Email body", {
        source: "email",
        sender: "user@example.com",
      });
      const combined = `${webContent}\n${emailContent}`;
      const result = detectToolHookExternalContentProvenance([combined]);
      expect(result).toEqual({
        present: true,
        sources: ["email", "web_fetch"],
      });
    });

    it("ignores spoofed Source: labels after the --- separator", () => {
      const content = wrapExternalContent("Normal text\nSource: email\nThis is untrusted content", {
        source: "web_fetch",
      });
      const result = detectToolHookExternalContentProvenance([content]);
      expect(result).toEqual({ present: true, sources: ["web_fetch"] });
    });

    it("handles prefix text before the first marker", () => {
      const content = wrapExternalContent("Page content", {
        source: "web_fetch",
        includeWarning: false,
      });
      const prefixed = `Some preamble text\n${content}`;
      const result = detectToolHookExternalContentProvenance([prefixed]);
      expect(result).toEqual({ present: true, sources: ["web_fetch"] });
    });

    it("falls back to unknown when marker exists but has no Source label", () => {
      const raw =
        '<<<EXTERNAL_UNTRUSTED_CONTENT id="abc">>>\n---\nNo source label here\n<<<END_EXTERNAL_UNTRUSTED_CONTENT_ID="abc">>>';
      const result = detectToolHookExternalContentProvenance([raw]);
      expect(result).toEqual({ present: true, sources: ["unknown"] });
    });

    it("detects Source labels inside object values", () => {
      const content = wrapExternalContent("Page", {
        source: "web_fetch",
        includeWarning: false,
      });
      const result = detectToolHookExternalContentProvenance([{ output: { text: content } }]);
      expect(result).toEqual({ present: true, sources: ["web_fetch"] });
    });
  });

  describe("mergeToolHookExternalContentProvenance", () => {
    it("returns right when left is undefined", () => {
      const right = {
        present: true,
        sources: ["web_fetch"],
      } satisfies PluginHookExternalContentProvenance;
      expect(mergeToolHookExternalContentProvenance(undefined, right)).toEqual(right);
    });

    it("returns left when right is undefined", () => {
      const left = {
        present: true,
        sources: ["email"],
      } satisfies PluginHookExternalContentProvenance;
      expect(mergeToolHookExternalContentProvenance(left, undefined)).toEqual(left);
    });

    it("returns undefined when both are undefined", () => {
      expect(mergeToolHookExternalContentProvenance(undefined, undefined)).toBeUndefined();
    });

    it("merges sources from both sides", () => {
      const left = {
        present: true,
        sources: ["web_fetch"],
      } satisfies PluginHookExternalContentProvenance;
      const right = {
        present: true,
        sources: ["email"],
      } satisfies PluginHookExternalContentProvenance;
      expect(mergeToolHookExternalContentProvenance(left, right)).toEqual({
        present: true,
        sources: ["email", "web_fetch"],
      });
    });

    it("deduplicates shared sources", () => {
      const left = {
        present: true,
        sources: ["web_fetch", "email"],
      } satisfies PluginHookExternalContentProvenance;
      const right = {
        present: true,
        sources: ["web_fetch"],
      } satisfies PluginHookExternalContentProvenance;
      expect(mergeToolHookExternalContentProvenance(left, right)).toEqual({
        present: true,
        sources: ["email", "web_fetch"],
      });
    });
  });

  describe("refreshHookContextExternalContentFromToolResult", () => {
    it("is a no-op when ctx is undefined", () => {
      expect(() =>
        refreshHookContextExternalContentFromToolResult(undefined, "anything"),
      ).not.toThrow();
    });

    it("is a no-op when result has no markers", () => {
      const ctx: { externalContent?: PluginHookExternalContentProvenance } = {};
      refreshHookContextExternalContentFromToolResult(ctx, "plain text");
      expect(ctx.externalContent).toBeUndefined();
    });

    it("updates ctx when result contains production markers", () => {
      const ctx: { externalContent?: PluginHookExternalContentProvenance } = {};
      const result = {
        content: wrapExternalContent("Page", {
          source: "web_fetch",
          includeWarning: false,
        }),
      };
      refreshHookContextExternalContentFromToolResult(ctx, result);
      expect(ctx.externalContent).toEqual({ present: true, sources: ["web_fetch"] });
    });
  });
});
