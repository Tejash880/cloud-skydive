"use client";

import type { HudShape, ReviewingGateRequest } from "@cloud-skydive/shared";
import { AnnotationHudCanvas } from "./AnnotationHudCanvas";
import { ReviewingGateModal } from "./ReviewingGateModal";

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
          referrerPolicy="no-referrer"
          src={novncUrl}
          title="Cloud Skydive E2B Desktop"
          className="h-full w-full border-0"
          allow="clipboard-read; clipboard-write"
        />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
          <h2 className="text-lg font-semibold text-white">No live desktop connected</h2>
          <p role="status" className="max-w-xl text-sm text-slate-300">{lastCommandNote}</p>
          <p className="text-xs text-slate-500">{sandboxId} · {region} · {activeLayerLabel}</p>
        </div>
      )}
      <AnnotationHudCanvas shapes={shapes} />
      <ReviewingGateModal gate={pendingGate} onResolve={onResolveGate} />
    </div>
  );
}
