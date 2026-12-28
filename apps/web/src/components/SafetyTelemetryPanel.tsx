"use client";

import { ShieldCheck, Activity, Gauge } from "lucide-react";
import type { RunBudgetState, SafetyTelemetryEvent } from "@cloud-skydive/shared";

interface SafetyTelemetryPanelProps {
  events: readonly SafetyTelemetryEvent[];
  budget: RunBudgetState;
}

const VERDICT_STYLE: Record<SafetyTelemetryEvent["verdict"], string> = {
  allow: "text-emerald-300 bg-emerald-500/10 border-emerald-500/30",
  sanitize: "text-cyan-300 bg-cyan-500/10 border-cyan-500/30",
  flag: "text-amber-300 bg-amber-500/10 border-amber-500/30",
  block: "text-red-300 bg-red-500/10 border-red-500/30",
  reviewing: "text-red-200 bg-red-500/20 border-red-500/50",
  abort: "text-white bg-red-600/80 border-red-500",
};

export function SafetyTelemetryPanel({ events, budget }: SafetyTelemetryPanelProps) {
  const stepPct = Math.min(100, (budget.stepsUsed / budget.maxSteps) * 100);
  const spendPct = Math.min(100, (budget.estimatedSpendUsd / budget.maxSpendUsd) * 100);
  const ctxPct = Math.min(100, (budget.contextTokens / budget.compactionCeiling) * 100);

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-slate-800/90 bg-[#0d1324] p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
          <Gauge className="h-4 w-4 text-cyan-400" />
          Circuit Breaker & Compaction
        </h2>
        <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
          &lt;272K Safe
        </span>
      </div>

      <div className="space-y-2.5 text-[11px]">
        <div>
          <div className="mb-1 flex justify-between text-slate-400">
            <span>Steps (MAX_STEPS)</span>
            <span className="font-mono text-slate-200">
              {budget.stepsUsed} / {budget.maxSteps}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-cyan-400 transition-all" style={{ width: `${stepPct}%` }} />
          </div>
        </div>

        <div>
          <div className="mb-1 flex justify-between text-slate-400">
            <span>Estimated run usage</span>
            <span className="font-mono text-slate-200">
              ${budget.estimatedSpendUsd.toFixed(3)} / ${budget.maxSpendUsd.toFixed(2)}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-emerald-400 transition-all" style={{ width: `${spendPct}%` }} />
          </div>
        </div>

        <div>
          <div className="mb-1 flex justify-between text-slate-400">
            <span>Context Ceiling (180K)</span>
            <span className="font-mono text-slate-200">
              {Math.round(budget.contextTokens / 1000)}K / {Math.round(budget.compactionCeiling / 1000)}K
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-indigo-400 transition-all" style={{ width: `${ctxPct}%` }} />
          </div>
        </div>
      </div>

      <div className="mt-1 border-t border-slate-800/80 pt-3">
        <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          4-Tier Safety Cascade
        </h3>
        <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
          {events.map((evt) => (
            <div
              key={evt.id}
              className="rounded-xl border border-slate-800/90 bg-slate-950/70 p-2.5 text-[11px]"
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase text-slate-400">
                  {evt.tier} · {evt.latencyMs.toFixed(2)} ms
                </span>
                <span
                  className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase ${VERDICT_STYLE[evt.verdict]}`}
                >
                  {evt.verdict}
                </span>
              </div>
              <p className="text-slate-300">{evt.summary}</p>
            </div>
          ))}
          {events.length === 0 && (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <Activity className="h-3.5 w-3.5" />
              All actions inspected inline by Tier 0–3.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

