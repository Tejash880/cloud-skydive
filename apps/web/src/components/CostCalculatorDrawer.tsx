"use client";

import { useMemo, useState } from "react";
import { Calculator, AlertTriangle } from "lucide-react";
import {
  STACK_SPECS,
  compute272kTrapdoor,
  estimateMonthlyCost,
  type StackId,
} from "@cloud-skydive/shared";

export function CostCalculatorDrawer() {
  const [selectedStack, setSelectedStack] = useState<StackId>("blended");
  const [hours, setHours] = useState(40);
  const [pttShare, setPttShare] = useState(0.8);

  const estimate = useMemo(
    () => estimateMonthlyCost(selectedStack, hours, pttShare),
    [selectedStack, hours, pttShare]
  );
  const trapdoor = useMemo(() => compute272kTrapdoor(100), []);

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-[#0d1324] p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
          <Calculator className="h-4 w-4 text-cyan-400" />
          Monthly TCO Estimator (₹92.86/USD)
        </h2>
        <span className="font-mono text-[10px] text-emerald-300">
          {estimate.savingsVsSkydive40hPct >= 0
            ? `${estimate.savingsVsSkydive40hPct}% cheaper vs Pro`
            : `${Math.abs(estimate.savingsVsSkydive40hPct)}% costlier vs Pro`}
        </span>
      </div>

      <div className="space-y-2.5">
        <select
          aria-label="Architecture stack"
          value={selectedStack}
          onChange={(e) => setSelectedStack(e.target.value as StackId)}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
        >
          {STACK_SPECS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.shortLabel} (${s.variablePerHourUsd}/hr)
            </option>
          ))}
        </select>

        <div className="grid grid-cols-2 gap-2.5 text-[11px]">
          <label className="block">
            <span className="text-slate-400">Active hrs/mo: {hours}h</span>
            <input
              type="range"
              min={5}
              max={120}
              step={5}
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              className="mt-1 w-full accent-cyan-400"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">PTT share: {Math.round(pttShare * 100)}%</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(pttShare * 100)}
              onChange={(e) => setPttShare(Number(e.target.value) / 100)}
              disabled={selectedStack !== "blended"}
              className="mt-1 w-full accent-emerald-400 disabled:opacity-40"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">Post Free Credits</p>
            <p className="mt-0.5 font-mono text-base font-bold text-slate-100">
              ${estimate.postCreditUsd.toFixed(2)}/mo
            </p>
            <p className="font-mono text-[11px] text-cyan-300">
              ₹{estimate.postCreditInr.toLocaleString("en-IN")}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5">
            <p className="text-[10px] uppercase tracking-wider text-emerald-400">W/ E2B $100 Credit</p>
            <p className="mt-0.5 font-mono text-base font-bold text-emerald-300">
              ${estimate.withE2bCreditUsd.toFixed(2)}/mo
            </p>
            <p className="font-mono text-[11px] text-emerald-200/80">
              {estimate.e2bCreditRunwayMonths
                ? `${estimate.e2bCreditRunwayMonths} mo runway`
                : `₹${estimate.withE2bCreditInr.toLocaleString("en-IN")}`}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 p-2.5 text-[10px] text-amber-200/90">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            272K trapdoor: ${trapdoor.at270kUsd} → ${trapdoor.at275kUsd} (+{trapdoor.penaltyPct}%).
            Muted video trap: ${estimate.mutedVideoTrapMonthlyUsd.toLocaleString()}/mo if using{" "}
            <code className="font-mono">track.enabled=false</code>.
          </span>
        </div>
      </div>
    </div>
  );
}
