import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  estimateMonthlyCost,
  compute272kTrapdoor,
  getGemini38FlashPricing,
  canonicalOrigin,
  originsMatchExactly,
  stripInvisibleUnicode,
  scaleSandboxCoords,
} from "./index.js";

describe("TCO model (Dec 2026 verified rates)", () => {
  it("matches blueprint 40h post-credit costs", () => {
    assert.equal(estimateMonthlyCost("stack_a", 40).postCreditUsd, 26.92);
    assert.equal(estimateMonthlyCost("stack_d", 40).postCreditUsd, 120.82);
    assert.equal(estimateMonthlyCost("blended", 40, 0.8).postCreditUsd, 45.8);
    assert.equal(estimateMonthlyCost("blended", 40, 0.8).withE2bCreditUsd, 39.18);
    assert.equal(estimateMonthlyCost("stack_g", 40).postCreditUsd, 299.09);
  });

  it("models E2B $100 credit runway and 272K trapdoor", () => {
    const d = estimateMonthlyCost("stack_d", 40);
    assert.equal(d.e2bComputeUsd, 6.62);
    assert.ok(d.e2bCreditRunwayMonths !== null && d.e2bCreditRunwayMonths > 15);
    const trap = compute272kTrapdoor(100);
    assert.equal(trap.at270kUsd, 2.35);
    assert.equal(trap.at275kUsd, 4.25);
    assert.ok(trap.penaltyPct > 80);
  });

  it("handles Jan 1 2027 Gemini 3.8 Flash step-up", () => {
    assert.equal(getGemini38FlashPricing("2026-12-26").inputPerMillionUsd, 0.75);
    assert.equal(getGemini38FlashPricing("2027-01-01").inputPerMillionUsd, 1.5);
    assert.equal(getGemini38FlashPricing("2027-01-01").postJan2027StepUp, true);
  });
});

describe("Safety & HUD helpers", () => {
  it("enforces exact origin matching for Auth Vault fills", () => {
    assert.equal(canonicalOrigin("https://github.com/login"), "https://github.com:443");
    assert.equal(originsMatchExactly("https://github.com/login", "https://github.com/settings"), true);
    assert.equal(originsMatchExactly("https://github.com/login", "https://github.com.evil.test/login"), false);
    assert.equal(originsMatchExactly("https://github.com/login", "http://github.com/login"), false);
    assert.equal(originsMatchExactly("https://example.com:8443", "https://example.com"), false);
  });

  it("strips Unicode Tags (U+E0000-U+E007F) and zero-width characters", () => {
    const payload = "Normal\u{E0041}\u{E0042}\u200Btext\uFEFF!";
    const res = stripInvisibleUnicode(payload);
    assert.equal(res.sanitized, "Normaltext!");
    assert.equal(res.removedCount, 4);
  });

  it("scales 1280x800 sandbox coords to laptop HiDPI viewport", () => {
    const pt = scaleSandboxCoords(640, 400, 1920, 1200);
    assert.deepEqual(pt, { x: 960, y: 600 });
  });
});
