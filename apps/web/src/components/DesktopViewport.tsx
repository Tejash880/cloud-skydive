"use client";

import type { HudShape, ReviewingGateRequest } from "@cloud-skydive/shared";
import { AnnotationHudCanvas } from "./AnnotationHudCanvas";
import { ReviewingGateModal } from "./ReviewingGateModal";
import { Terminal, Globe, Cpu, Lock } from "lucide-react";

interface DesktopViewportProps {
  novncUrl: string | null;
  sandboxId: string;
  region: string;
  shapes: readonly HudShape[];
  pendingGate: ReviewingGateRequest | null;
  onResolveGate: (gateId: string, approved: boolean) => void;
  activeLayerLabel: string;
  lastCommandNote: string;
}

export function DesktopViewport({
  novncUrl,
  sandboxId,
  region,
  shapes,
  pendingGate,
  onResolveGate,
  activeLayerLabel,
  lastCommandNote,
}: DesktopViewportProps) {
  return (
    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0b1020] shadow-2xl">
      {novncUrl ? (
        <iframe
          src={novncUrl}
          title="Cloud Skydive E2B Desktop (AP-Southeast-1)"
          className="h-full w-full border-0"
          allow="clipboard-read; clipboard-write"
        />
      ) : (
        /* Interactive zero-cost simulation preview matching the 1280x800 Ubuntu XFCE desktop */
        <div className="flex h-full w-full flex-col justify-between bg-[radial-gradient(circle_at_25%_20%,rgba(34,211,238,0.09),transparent_45%),radial-gradient(circle_at_80%_80%,rgba(99,102,241,0.12),transparent_45%),#090e1c]">
          {/* Simulated XFCE Top Bar */}
          <div className="flex items-center justify-between border-b border-slate-800/80 bg-slate-950/75 px-4 py-1.5 text-[11px] text-slate-300">
            <div className="flex items-center gap-3">
              <span className="font-semibold text-cyan-400">Ubuntu 22.04 · XFCE</span>
              <span className="text-slate-500">1280×800 @ 96 DPI</span>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                AT-SPI2 ON
              </span>
              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-300">
                CDP :9222
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-[10px] text-slate-400">
              <Lock className="h-3 w-3 text-emerald-400" />
              <span>{sandboxId}</span>
              <span>· {region}</span>
            </div>
          </div>

          {/* Simulated Browser Window inside the microVM */}
          <div className="mx-auto my-auto w-[84%] rounded-xl border border-slate-700/70 bg-slate-900/85 p-4 shadow-2xl backdrop-blur">
            <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-red-400/80" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                <span className="ml-2 flex items-center gap-1.5 rounded-md bg-slate-950/80 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
                  <Globe className="h-3 w-3 text-cyan-400" />
                  https://github.com/Tejash880/cloud-skydive
                </span>
              </div>
              <span className="rounded-full bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
                {activeLayerLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <p className="text-[10px] uppercase tracking-wider text-slate-500">Hyderabad → SG RTT</p>
                <p className="mt-1 font-mono text-lg font-semibold text-cyan-300">~47 ms</p>
                <p className="text-[11px] text-slate-400">~2 ms SG E2B hop</p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <p className="text-[10px] uppercase tracking-wider text-slate-500">Compute Profile</p>
                <p className="mt-1 font-mono text-lg font-semibold text-emerald-300">2 vCPU / 4 GB</p>
                <p className="text-[11px] text-slate-400">$0.1656/hr · Firecracker</p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <p className="text-[10px] uppercase tracking-wider text-slate-500">Local Laptop Load</p>
                <p className="mt-1 font-mono text-lg font-semibold text-indigo-300">0%</p>
                <p className="text-[11px] text-slate-400">Galaxy Book3 Pro 360</p>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/80 px-3 py-2 font-mono text-[11px] text-slate-300">
              <span className="flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                {lastCommandNote}
              </span>
              <span className="flex items-center gap-1 text-[10px] text-slate-500">
                <Cpu className="h-3 w-3" />
                DEMO STREAM (set E2B_API_KEY for live noVNC)
              </span>
            </div>
          </div>

          {/* Simulated Status Footer */}
          <div className="flex items-center justify-between border-t border-slate-800/70 bg-slate-950/60 px-4 py-1 text-[10px] text-slate-500">
            <span>Direct Media Bypass · $0.00/mo PaaS egress</span>
            <span>Auto-pause @ 5m idle · Rollover @ min 55 · 15m orphan sweeper</span>
          </div>
        </div>
      )}

      {/* Client-side transparent HTML5 Canvas overlay (never sent to vision models) */}
      <AnnotationHudCanvas shapes={shapes} />

      {/* Physical-only Reviewing Gate modal (pointer-events: auto) */}
      <ReviewingGateModal gate={pendingGate} onResolve={onResolveGate} />
    </div>
  );
}
