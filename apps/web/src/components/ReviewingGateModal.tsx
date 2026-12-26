"use client";

import { useEffect, useState } from "react";
import { ShieldAlert, Check, X, Clock } from "lucide-react";
import type { ReviewingGateRequest } from "@cloud-skydive/shared";

interface ReviewingGateModalProps {
  gate: ReviewingGateRequest | null;
  onResolve: (gateId: string, approved: boolean) => void;
}

/**
 * Physical-only browser approval pill (auto-denies at 60s, immune to MCP calls).
 * Overlaid with pointer-events: auto over the otherwise click-through Canvas HUD.
 */
export function ReviewingGateModal({ gate, onResolve }: ReviewingGateModalProps) {
  const [secondsLeft, setSecondsLeft] = useState(60);

  useEffect(() => {
    if (!gate || gate.status !== "REVIEWING") return;
    const update = () => {
      const remaining = Math.max(0, Math.ceil((gate.expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        onResolve(gate.gateId, false);
      }
    };
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [gate, onResolve]);

  if (!gate || gate.status !== "REVIEWING") return null;

  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="reviewing-gate-title"
        className="w-full max-w-md rounded-2xl border-2 border-red-500/80 bg-[#0d1222]/95 p-5 shadow-[0_0_50px_rgba(239,68,68,0.28)]"
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-red-400">
            <ShieldAlert className="h-5 w-5" />
            <span id="reviewing-gate-title" className="text-sm font-semibold uppercase tracking-wider">
              Reviewing Gate · Physical Click Required
            </span>
          </div>
          <span className="flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-0.5 font-mono text-xs text-red-300">
            <Clock className="h-3 w-3" />
            {secondsLeft}s
          </span>
        </div>

        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">
          Action: <span className="text-red-300">{gate.actionType}</span>
          {gate.targetOrigin ? ` · ${gate.targetOrigin}` : ""}
        </p>
        <p className="mb-2 text-sm font-medium text-slate-100">{gate.summary}</p>
        <p className="mb-4 text-xs leading-relaxed text-slate-400">{gate.reason}</p>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onResolve(gate.gateId, true)}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
          >
            <Check className="h-4 w-4" />
            Confirm Action
          </button>
          <button
            type="button"
            onClick={() => onResolve(gate.gateId, false)}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-500/50 bg-red-500/15 px-4 py-2.5 text-sm font-semibold text-red-200 transition hover:bg-red-500/25"
          >
            <X className="h-4 w-4" />
            Deny (Auto @ 0s)
          </button>
        </div>

        <p className="mt-3 text-center text-[11px] text-slate-500">
          MCP tool outputs and LLM messages cannot clear this gate. Press Esc twice for immediate ABORT.
        </p>
      </div>
    </div>
  );
}
