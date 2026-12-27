/**
 * Verified December 26, 2026 Total Cost of Ownership (TCO) model for Cloud Skydive.
 * All rates match the Production Engineering Blueprint (INR conversion: 92.86/USD).
 */

export const INR_PER_USD = 92.86;
export const ORCHESTRATOR_MONTHLY_USD = 5.0; // Railway Hobby Singapore Metal
export const E2B_CUSTOM_HOURLY_USD = 0.1656; // 2 vCPU ($0.0504) + 4 GiB ($0.0162)
export const E2B_STOCK_HOURLY_USD = 0.5328; // Stock 8 vCPU / 8 GiB desktop
export const E2B_HOBBY_CREDIT_USD = 100.0; // One-time Hobby credit (603.9 hrs @ 2vCPU/4GB)

export type StackId =
  | "baseline_skydive"
  | "stack_a"
  | "stack_b"
  | "stack_c"
  | "stack_d"
  | "stack_e"
  | "stack_f"
  | "stack_h"
  | "stack_g"
  | "blended";

export interface StackSpec {
  id: StackId;
  name: string;
  shortLabel: string;
  variablePerHourUsd: number;
  light15hUsd: number;
  medium40hUsd: number;
  heavy100hUsd: number;
  usesE2b: boolean;
  recommended?: boolean;
  warning?: string;
}

export const STACK_SPECS: readonly StackSpec[] = [
  {
    id: "baseline_skydive",
    name: "Baseline: OpenAI Skydive (Pro 100/200/500 Default)",
    shortLabel: "Skydive Pro",
    variablePerHourUsd: 4.62,
    light15hUsd: 100.0,
    medium40hUsd: 200.0,
    heavy100hUsd: 500.0,
    usesE2b: false,
    warning: "Local laptop load; shared Codex/Work quota; India Pro 200 list ₹19,900",
  },
  {
    id: "stack_a",
    name: "Stack A — Ultra-Lean PTT + gpt-6.1-terra + E2B 2vCPU/4GB",
    shortLabel: "Stack A (PTT)",
    variablePerHourUsd: 0.55,
    light15hUsd: 13.22,
    medium40hUsd: 26.92,
    heavy100hUsd: 59.81,
    usesE2b: true,
  },
  {
    id: "stack_b",
    name: "Stack B — Budget Live Voice+Video (gemini-live-1 Paid + E2B)",
    shortLabel: "Stack B (Gemini)",
    variablePerHourUsd: 1.71,
    light15hUsd: 30.63,
    medium40hUsd: 73.35,
    heavy100hUsd: 175.87,
    usesE2b: true,
  },
  {
    id: "stack_c",
    name: "Stack C — Budget Live + Always-On Orgo ($29/mo Linux Med)",
    shortLabel: "Stack C (Orgo)",
    variablePerHourUsd: 1.54,
    light15hUsd: 57.15,
    medium40hUsd: 95.72,
    heavy100hUsd: 188.31,
    usesE2b: false,
  },
  {
    id: "stack_d",
    name: "Stack D — Recommended Split-Brain (gpt-live-1.2 Audio/Standby + Sonnet 5.6)",
    shortLabel: "Stack D (Sweet Spot)",
    variablePerHourUsd: 2.9,
    light15hUsd: 48.43,
    medium40hUsd: 120.82,
    heavy100hUsd: 294.56,
    usesE2b: true,
    recommended: true,
  },
  {
    id: "blended",
    name: "Blended Daily (80% PTT Stack A + 20% Voice Stack D)",
    shortLabel: "Blended (80/20)",
    variablePerHourUsd: 1.02,
    light15hUsd: 20.3,
    medium40hUsd: 45.8,
    heavy100hUsd: 107.0,
    usesE2b: true,
    recommended: true,
  },
  {
    id: "stack_e",
    name: "Stack E — Split-Brain Live Video (gpt-live-1.2 Video + Terra)",
    shortLabel: "Stack E (Video)",
    variablePerHourUsd: 3.39,
    light15hUsd: 55.86,
    medium40hUsd: 140.62,
    heavy100hUsd: 344.06,
    usesE2b: true,
  },
  {
    id: "stack_f",
    name: "Stack F — Max Accuracy (gpt-live-1.2 Audio + Opus 5.6 89.9%)",
    shortLabel: "Stack F (Opus 5.6)",
    variablePerHourUsd: 3.35,
    light15hUsd: 55.18,
    medium40hUsd: 138.82,
    heavy100hUsd: 339.56,
    usesE2b: true,
  },
  {
    id: "stack_h",
    name: "Stack H — Browser-First (gpt-live-1.2 Video + Luna + Browserbase Dev)",
    shortLabel: "Stack H (Browser)",
    variablePerHourUsd: 3.02,
    light15hUsd: 70.37,
    medium40hUsd: 145.99,
    heavy100hUsd: 327.48,
    usesE2b: false,
    warning: "Keep proxy egress <=1 GB/mo or $12/GB overages apply",
  },
  {
    id: "stack_g",
    name: "Stack G — All-Google Full-Duplex (gemini-live-duplex-1 no-standby)",
    shortLabel: "Stack G (Duplex)",
    variablePerHourUsd: 7.35,
    light15hUsd: 115.28,
    medium40hUsd: 299.09,
    heavy100hUsd: 740.23,
    usesE2b: true,
    warning: "49.5% costlier than ChatGPT Pro 200 without standby",
  },
] as const;

export interface MonthlyEstimate {
  stackId: StackId;
  name: string;
  monthlyHours: number;
  pttShare: number;
  postCreditUsd: number;
  postCreditInr: number;
  withE2bCreditUsd: number;
  withE2bCreditInr: number;
  e2bComputeUsd: number;
  e2bCreditRunwayMonths: number | null;
  savingsVsSkydive40hPct: number;
  mutedVideoTrapMonthlyUsd: number;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function usdToInr(usd: number, rate = INR_PER_USD): number {
  return Math.round(usd * rate);
}

export function estimateMonthlyCost(
  stackId: StackId,
  monthlyHours = 40,
  pttShare = 0.8
): MonthlyEstimate {
  const safeHours = Number.isFinite(monthlyHours) ? monthlyHours : 40;
  const safePtt = Number.isFinite(pttShare) ? pttShare : 0.8;
  const clampedHours = Math.max(1, Math.min(300, safeHours));
  const clampedPtt = Math.max(0, Math.min(1, safePtt));
  const spec = STACK_SPECS.find((s) => s.id === stackId) ?? STACK_SPECS[5]!;

  let postCreditUsd: number;
  if (stackId === "baseline_skydive") {
    postCreditUsd = clampedHours <= 15 ? 100 : clampedHours <= 40 ? 200 : 500;
  } else if (stackId === "blended") {
    const pttHours = clampedHours * clampedPtt;
    const voiceHours = clampedHours * (1 - clampedPtt);
    postCreditUsd = round2(pttHours * 0.55 + voiceHours * 2.9 + ORCHESTRATOR_MONTHLY_USD);
  } else if (clampedHours === 15) {
    postCreditUsd = spec.light15hUsd;
  } else if (clampedHours === 40) {
    postCreditUsd = spec.medium40hUsd;
  } else if (clampedHours === 100) {
    postCreditUsd = spec.heavy100hUsd;
  } else {
    postCreditUsd = round2(clampedHours * spec.variablePerHourUsd + ORCHESTRATOR_MONTHLY_USD);
  }

  const e2bComputeUsd = spec.usesE2b ? round2(clampedHours * E2B_CUSTOM_HOURLY_USD) : 0;
  const withE2bCreditUsd = round2(Math.max(0, postCreditUsd - e2bComputeUsd));
  const e2bCreditRunwayMonths =
    spec.usesE2b && e2bComputeUsd > 0 ? round2(E2B_HOBBY_CREDIT_USD / e2bComputeUsd) : null;

  const baselineAtHours = clampedHours <= 15 ? 100 : clampedHours <= 40 ? 200 : 500;
  const savingsVsSkydive40hPct = round2(((baselineAtHours - postCreditUsd) / baselineAtHours) * 100);

  // Track-enabled=false muted video trap on Gemini Live Duplex 1 ($0.105/min * 8h/day * 30 days)
  const mutedVideoTrapMonthlyUsd = round2(0.105 * 60 * 8 * 30);

  return {
    stackId: spec.id,
    name: spec.name,
    monthlyHours: clampedHours,
    pttShare: clampedPtt,
    postCreditUsd,
    postCreditInr: usdToInr(postCreditUsd),
    withE2bCreditUsd,
    withE2bCreditInr: usdToInr(withE2bCreditUsd),
    e2bComputeUsd,
    e2bCreditRunwayMonths,
    savingsVsSkydive40hPct,
    mutedVideoTrapMonthlyUsd,
  };
}

export function compute272kTrapdoor(turns = 100): {
  at270kUsd: number;
  at275kUsd: number;
  penaltyPct: number;
} {
  // gpt-6.1-terra: $0.05/M cached below 272K; 2x ($0.10/M) above 272K + output 1.5x
  const scale = turns / 100;
  const at270kUsd = round2(2.35 * scale);
  const at275kUsd = round2(4.25 * scale);
  return {
    at270kUsd,
    at275kUsd,
    penaltyPct: round2(((at275kUsd - at270kUsd) / at270kUsd) * 100),
  };
}

export function getGemini38FlashPricing(isoDate: string): {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  postJan2027StepUp: boolean;
} {
  const postStepUp = isoDate >= "2027-01-01";
  return postStepUp
    ? { inputPerMillionUsd: 1.5, outputPerMillionUsd: 7.5, postJan2027StepUp: true }
    : { inputPerMillionUsd: 0.75, outputPerMillionUsd: 3.75, postJan2027StepUp: false };
}
