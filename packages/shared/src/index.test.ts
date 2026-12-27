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
  isIrreversibleAction,
  STACK_SPECS,
  round2,
  usdToInr,
  SANDBOX_WIDTH,
  SANDBOX_HEIGHT,
} from "./index.js";

describe("TCO model (Dec 2026 verified rates)", () => {
  it("matches blueprint 40h post-credit costs", () => {
    assert.equal(estimateMonthlyCost("stack_a", 40).postCreditUsd, 26.92);
    assert.equal(estimateMonthlyCost("stack_b", 40).postCreditUsd, 73.35);
    assert.equal(estimateMonthlyCost("stack_c", 40).postCreditUsd, 95.72);
    assert.equal(estimateMonthlyCost("stack_d", 40).postCreditUsd, 120.82);
    assert.equal(estimateMonthlyCost("stack_e", 40).postCreditUsd, 140.62);
    assert.equal(estimateMonthlyCost("stack_f", 40).postCreditUsd, 138.82);
    assert.equal(estimateMonthlyCost("stack_h", 40).postCreditUsd, 145.99);
    assert.equal(estimateMonthlyCost("stack_g", 40).postCreditUsd, 299.09);
    assert.equal(estimateMonthlyCost("blended", 40, 0.8).postCreditUsd, 45.8);
    assert.equal(estimateMonthlyCost("blended", 40, 0.8).withE2bCreditUsd, 39.18);
  });

  it("covers Light/Heavy tiers, custom hours, baseline, and clamping edge cases", () => {
    assert.equal(estimateMonthlyCost("baseline_skydive", 15).postCreditUsd, 100);
    assert.equal(estimateMonthlyCost("baseline_skydive", 40).postCreditUsd, 200);
    assert.equal(estimateMonthlyCost("baseline_skydive", 100).postCreditUsd, 500);
    assert.equal(estimateMonthlyCost("stack_a", 15).postCreditUsd, 13.22);
    assert.equal(estimateMonthlyCost("stack_a", 100).postCreditUsd, 59.81);
    // Custom hour interpolation
    assert.equal(estimateMonthlyCost("stack_a", 50).postCreditUsd, round2(50 * 0.55 + 5));
    // Boundary clamping & NaN resilience
    assert.equal(estimateMonthlyCost("stack_a", -10).monthlyHours, 1);
    assert.equal(estimateMonthlyCost("stack_a", 999).monthlyHours, 300);
    assert.equal(estimateMonthlyCost("stack_a", Number.NaN).monthlyHours, 40);
    assert.equal(estimateMonthlyCost("blended", 40, Number.NaN).pttShare, 0.8);
    assert.equal(usdToInr(100), 9286);
    assert.equal(STACK_SPECS.length, 10);
  });

  it("models E2B $100 credit runway and 272K trapdoor", () => {
    const d = estimateMonthlyCost("stack_d", 40);
    assert.equal(d.e2bComputeUsd, 6.62);
    assert.ok(d.e2bCreditRunwayMonths !== null && d.e2bCreditRunwayMonths > 15);
    const c = estimateMonthlyCost("stack_c", 40);
    assert.equal(c.e2bCreditRunwayMonths, null);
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
  it("classifies irreversible actions strictly", () => {
    for (const a of ["send_message", "submit_payment", "delete_file", "shell_write", "file_upload", "auth_login"]) {
      assert.equal(isIrreversibleAction(a), true);
    }
    assert.equal(isIrreversibleAction("scroll_down"), false);
    assert.equal(isIrreversibleAction("read_dom"), false);
  });

  it("enforces exact origin matching for Auth Vault fills", () => {
    assert.equal(canonicalOrigin("https://github.com/login"), "https://github.com:443");
    assert.equal(canonicalOrigin("http://example.com/a"), "http://example.com:80");
    assert.equal(canonicalOrigin("javascript:alert(1)"), null);
    assert.equal(canonicalOrigin("not-a-url"), null);
    assert.equal(originsMatchExactly("https://github.com/login", "https://github.com/settings"), true);
    assert.equal(originsMatchExactly("https://github.com/login", "https://github.com.evil.test/login"), false);
    assert.equal(originsMatchExactly("https://github.com/login", "http://github.com/login"), false);
    assert.equal(originsMatchExactly("https://example.com:8443", "https://example.com"), false);
  });

  it("strips Unicode Tags (U+E0000-U+E007F), bidi overrides, and zero-width characters", () => {
    const payload = "Normal\u{E0041}\u{E0042}\u200B\u202Etext\uFEFF!";
    const res = stripInvisibleUnicode(payload);
    assert.equal(res.sanitized, "Normaltext!");
    assert.equal(res.removedCount, 5);
  });

  it("scales 1280x800 sandbox coords to laptop HiDPI viewport", () => {
    assert.equal(SANDBOX_WIDTH, 1280);
    assert.equal(SANDBOX_HEIGHT, 800);
    assert.deepEqual(scaleSandboxCoords(640, 400, 1920, 1200), { x: 960, y: 600 });
    assert.deepEqual(scaleSandboxCoords(0, 0, 1440, 900), { x: 0, y: 0 });
    assert.deepEqual(scaleSandboxCoords(1280, 800, 1440, 900), { x: 1440, y: 900 });
  });
});
