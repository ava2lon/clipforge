import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import {
  MARKETPLACE_EVENTS, MIN_REVIEWS_FOR_RATING, canonicalStringify, compareSemver,
  isCompatible, marketplaceCapabilities, ratingDisplay, splitRevenue, validateResourcePayload,
} from "../src/lib/marketplace/policy";
import { applyMarketplacePayloadToDraft } from "../src/lib/marketplace/apply";
import type { ClipEditDraft } from "../src/features/editor/types";

function baseDraft(): ClipEditDraft {
  return {
    trimStart: 0, trimEnd: 0, captions: [], aspectRatio: "9:16", captionStyle: "karaoke",
    captionPosition: "bottom", transition: "fade", transitionDuration: 0.5,
    brandTemplate: "classic", brandPrimaryColor: "#080b12", brandAccentColor: "#FDE047", brandFontFamily: "Arial",
  } as ClipEditDraft;
}

test.describe("Phase 14 marketplace primitives", () => {
  test("semver compare and compatibility", () => {
    expect(compareSemver("1.2.3", "1.2.3")).toBe(0);
    expect(compareSemver("2.0.0", "1.9.9")).toBe(1);
    expect(compareSemver("bad", "1.0.0")).toBe(-1);
    expect(isCompatible("1.14.0", "1.0.0")).toBe(true);
    expect(isCompatible("1.0.0", "2.0.0")).toBe(false);
    expect(isCompatible("1.14.0", null)).toBe(true);
    expect(isCompatible("1.14.0", "nope")).toBe(false);
  });

  test("canonical stringify + sha256 match server hash (key-order independent)", () => {
    const payload = { b: 1, a: { d: [1, 2], c: true } };
    const reordered = { a: { c: true, d: [1, 2] }, b: 1 };
    expect(canonicalStringify(payload)).toBe(canonicalStringify(reordered));
    const serverHash = createHash("sha256").update(canonicalStringify(payload), "utf8").digest("hex");
    expect(serverHash).toHaveLength(64);
    expect(serverHash).toBe(createHash("sha256").update(canonicalStringify(reordered), "utf8").digest("hex"));
  });

  test("revenue split is integer floor bps with clamping", () => {
    expect(splitRevenue(10000, 2000)).toEqual({ creatorMinor: 8000, platformMinor: 2000 });
    expect(splitRevenue(999, 3333).platformMinor).toBe(Math.floor((999 * 3333) / 10000));
    expect(splitRevenue(100, 99999)).toEqual({ creatorMinor: 0, platformMinor: 100 });
    expect(() => splitRevenue(-1, 0)).toThrow();
    expect(() => splitRevenue(1.5, 0)).toThrow();
  });

  test("rating average only displayed at >=3 real reviews", () => {
    expect(MIN_REVIEWS_FOR_RATING).toBe(3);
    expect(ratingDisplay(2, 5)).toEqual({ average: null, count: 2, sufficient: false });
    expect(ratingDisplay(3, 4.5)).toEqual({ average: 4.5, count: 3, sufficient: true });
    expect(ratingDisplay(0, null).average).toBeNull();
  });

  test("payload validators: allowlist, approval policy, licensing, colors, size", () => {
    expect(validateResourcePayload("editing_preset", { presetId: "podcast", captionStyle: "bold" }).ok).toBe(true);
    expect(validateResourcePayload("editing_preset", { shellCommand: "rm -rf" }).ok).toBe(false);
    expect(validateResourcePayload("agent_workflow", { approval_policy: "auto" }).ok).toBe(false);
    expect(validateResourcePayload("agent_workflow", { approval_policy: "manual", target_count: 3 }).ok).toBe(true);
    expect(validateResourcePayload("agent_workflow", { approval_policy: "pre_publish" }).ok).toBe(true);
    expect(validateResourcePayload("broll_package", { assets: [{ title: "x", source_url: "http://insecure.example/a.mp4" }] }).ok).toBe(false);
    expect(validateResourcePayload("broll_package", { assets: [{ title: "x", license: "CC0", source_url: "https://example.com/a.mp4" }] }).ok).toBe(true);
    expect(validateResourcePayload("caption_style", { captionTextColor: "red" }).ok).toBe(false);
    expect(validateResourcePayload("caption_style", { captionTextColor: "#FF0000", captionStyle: "minimal" }).ok).toBe(true);
    const huge: Record<string, unknown> = {}; for (let i = 0; i < 2000; i++) huge[`k${i}`] = "x".repeat(20);
    expect(validateResourcePayload("editing_preset", huge).ok).toBe(false);
  });

  test("apply to draft: known preset, unknown preset clears id, caption/brand/export mappings", () => {
    const d1 = applyMarketplacePayloadToDraft(baseDraft(), "editing_preset", { presetId: "podcast", captionStyle: "bold", zoomIntensity: 0.4 });
    expect(d1.editingPreset).toBe("podcast"); expect(d1.captionStyle).toBe("bold"); expect(d1.zoomIntensity).toBe(0.4);
    const d2 = applyMarketplacePayloadToDraft({ ...baseDraft(), editingPreset: "podcast" }, "editing_preset", { presetId: "custom-unknown", captionStyle: "minimal" });
    expect(d2.editingPreset).toBeUndefined(); expect(d2.captionStyle).toBe("minimal");
    const d3 = applyMarketplacePayloadToDraft(baseDraft(), "brand_kit", { brandTemplate: "neon", brandPrimaryColor: "#111111", brandIntroText: "Hi" });
    expect(d3.brandTemplate).toBe("neon"); expect(d3.brandPrimaryColor).toBe("#111111"); expect(d3.brandIntroText).toBe("Hi");
    const d4 = applyMarketplacePayloadToDraft(baseDraft(), "editing_preset", { captionStyle: "bold" });
    expect(d4.captions).toEqual([]);
  });

  test("capabilities: no executable code, no payout claim, events complete", () => {
    const caps = marketplaceCapabilities();
    expect(caps.executable_code).toBe(false);
    expect(caps.payouts).toContain("not implemented");
    for (const e of ["marketplace.resource.published", "marketplace.purchase.completed", "marketplace.review.created"]) {
      expect(MARKETPLACE_EVENTS).toContain(e); expect(caps.events).toContain(e);
    }
    expect(caps.studio_appliable).toContain("editing_preset");
  });
});
