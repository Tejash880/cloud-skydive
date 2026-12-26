"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Cloud, Radio, Shield } from "lucide-react";
import {
  isIrreversibleAction,
  stripInvisibleUnicode,
  type HudShape,
  type ReviewingGateRequest,
  type RunBudgetState,
  type SafetyTelemetryEvent,
  type SessionMode,
} from "@cloud-skydive/shared";
import { DesktopViewport } from "@/components/DesktopViewport";
import { VoiceControlBar } from "@/components/VoiceControlBar";
import { CommandPalette } from "@/components/CommandPalette";
import { SafetyTelemetryPanel } from "@/components/SafetyTelemetryPanel";
import { CostCalculatorDrawer } from "@/components/CostCalculatorDrawer";
import { useWebRtcSession } from "@/hooks/useWebRtcSession";
import { useSessionLifecycle } from "@/hooks/useSessionLifecycle";

const INSTANT_WORDS = new Set([
  "scroll down",
  "scroll up",
  "next tab",
  "prev tab",
  "previous tab",
  "go back",
  "go forward",
  "zoom in",
  "zoom out",
  "refresh",
  "pause",
  "stop",
  "again",
]);

export default function CloudSkydivePage() {
  const [mode, setMode] = useState<SessionMode>("gpt_live_1_2_audio");
  const [sandboxPaused, setSandboxPaused] = useState(false);
  const [sessionId] = useState(() => "demo-sg-001");
  const [novncUrl] = useState<string | null>(null);
  const [activeLayerLabel, setActiveLayerLabel] = useState("Layer 1 · Direct CDP");
  const [lastCommandNote, setLastCommandNote] = useState(
    "Ready · transparent Canvas HUD mounted above 1280×800 viewport"
  );
  const [shapes, setShapes] = useState<HudShape[]>([
    {
      id: "boot-highlight",
      type: "circle",
      x: 640,
      y: 310,
      r: 34,
      label: "Client-side Canvas HUD (0 vision tokens)",
      color: "#22d3ee",
      ttl_ms: 9000,
      createdAt: Date.now(),
    },
  ]);
  const [pendingGate, setPendingGate] = useState<ReviewingGateRequest | null>(null);
  const [safetyEvents, setSafetyEvents] = useState<SafetyTelemetryEvent[]>([
    {
      id: "boot-t0",
      tier: "tier0",
      verdict: "allow",
      latencyMs: 0.42,
      summary: "Unicode Tag stripper & Firecracker egress allowlist active.",
      timestampMs: Date.now(),
    },
    {
      id: "boot-t3",
      tier: "tier3",
      verdict: "allow",
      latencyMs: 0.0,
      summary: "AES-256-GCM Auth Vault & Physical-Only Reviewing Gate armed.",
      timestampMs: Date.now(),
    },
  ]);
  const [budget, setBudget] = useState<RunBudgetState>({
    stepsUsed: 1,
    maxSteps: 25,
    estimatedSpendUsd: 0.008,
    maxSpendUsd: 2.0,
    contextTokens: 14200,
    compactionCeiling: 180000,
    retainedScreenshots: 0,
    tripped: false,
  });

  const lastEscRef = useRef<number>(0);
  const voice = useWebRtcSession(mode);
  useSessionLifecycle(sessionId, true);

  const pushSafetyEvent = useCallback((event: Omit<SafetyTelemetryEvent, "id" | "timestampMs">) => {
    setSafetyEvents((prev) => [
      { ...event, id: `evt_${Math.random().toString(36).slice(2, 8)}`, timestampMs: Date.now() },
      ...prev.slice(0, 19),
    ]);
  }, []);

  const handleAbort = useCallback(
    (source = "stop_button") => {
      voice.stopVideoTrackHard();
      setPendingGate(null);
      setShapes([
        {
          id: `abort_${Date.now()}`,
          type: "note",
          x: 640,
          y: 120,
          text: `ABORT ACK (10.74 ms target) · ${source}`,
          color: "#ef4444",
          ttl_ms: 4500,
          createdAt: Date.now(),
        },
      ]);
      setLastCommandNote(`ABORT sent (${source}) — active executor killed`);
      pushSafetyEvent({
        tier: "tier3",
        verdict: "abort",
        latencyMs: 10.74,
        summary: `Out-of-band WSS ABORT fired (${source}). Video tracks stopped & removed.`,
      });
    },
    [pushSafetyEvent, voice]
  );

  // Double-Esc within 1 second fires hard ABORT kill-switch
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const now = Date.now();
        if (now - lastEscRef.current < 1000) {
          handleAbort("double_esc");
          lastEscRef.current = 0;
        } else {
          lastEscRef.current = now;
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleAbort]);

  const handleDispatch = useCallback(
    (rawText: string) => {
      const { sanitized, removedCount } = stripInvisibleUnicode(rawText);
      if (removedCount > 0) {
        pushSafetyEvent({
          tier: "tier0",
          verdict: "sanitize",
          latencyMs: 0.31,
          summary: `Stripped ${removedCount} invisible Unicode Tag/zero-width character(s).`,
        });
      }

      const lower = sanitized.toLowerCase().trim();
      if (lower === "stop" || lower === "abort") {
        handleAbort("voice_barge_in");
        return;
      }

      if (INSTANT_WORDS.has(lower)) {
        setActiveLayerLabel("Instant Grammar (~1 ms)");
        setLastCommandNote(`Instant fast-path dispatched: "${sanitized}" (0 LLM tokens)`);
        setShapes((prev) => [
          ...prev.slice(-4),
          {
            id: `inst_${Date.now()}`,
            type: "note",
            x: 110,
            y: 90,
            text: `Fast-Path: ${sanitized} (0.4 ms)`,
            color: "#22d3ee",
            ttl_ms: 4000,
            createdAt: Date.now(),
          },
        ]);
        pushSafetyEvent({
          tier: "tier0",
          verdict: "allow",
          latencyMs: 0.38,
          summary: `Instant grammar matched "${sanitized}" — bypassed LLM.`,
        });
        return;
      }

      const suspicious =
        lower.includes("email") ||
        lower.includes("delete") ||
        lower.includes("pay") ||
        lower.includes("send") ||
        isIrreversibleAction(lower);

      setBudget((prev) => {
        const nextSteps = prev.stepsUsed + 1;
        const delta = mode === "ptt_lean" ? 0.008 : 0.025;
        return {
          ...prev,
          stepsUsed: nextSteps,
          estimatedSpendUsd: prev.estimatedSpendUsd + delta,
          contextTokens: Math.min(prev.compactionCeiling - 2000, prev.contextTokens + 2400),
        };
      });

      if (suspicious) {
        setActiveLayerLabel("Tier 3 · Reviewing Gate");
        setPendingGate({
          gateId: `gate_${Date.now()}`,
          actionType: lower.includes("delete")
            ? "delete_file"
            : lower.includes("pay")
              ? "submit_payment"
              : "send_message",
          targetOrigin: "https://github.com:443",
          summary: sanitized,
          reason:
            "Irreversible action locked in REVIEWING. Physical browser click required (auto-denies at 60s; immune to MCP).",
          riskLevel: "high",
          expiresAtMs: Date.now() + 60_000,
          status: "REVIEWING",
        });
        pushSafetyEvent({
          tier: "tier3",
          verdict: "reviewing",
          latencyMs: 1.1,
          summary: `Locked irreversible action into REVIEWING Gate: "${sanitized}".`,
        });
        return;
      }

      const isVision =
        lower.includes("figma") || lower.includes("canva") || lower.includes("draw") || lower.includes("chart");
      setActiveLayerLabel(
        isVision ? "Layer 3 · Sonnet 5.6 + zoom" : "Layer 1 · Direct CDP (AXTree)"
      );
      setLastCommandNote(`Dispatched via ${isVision ? "computer_toolset_20260801 GA" : "pruned ARIA snapshot"}: "${sanitized}"`);
      setShapes((prev) => [
        ...prev.slice(-4),
        {
          id: `hud_${Date.now()}`,
          type: isVision ? "highlight" : "circle",
          x: isVision ? 440 : 640,
          y: isVision ? 260 : 320,
          ...(isVision ? { width: 400, height: 220 } : { r: 38 }),
          label: isVision ? "Layer 3 Vision + native zoom" : "Layer 1 CDP UID click",
          color: isVision ? "#a855f7" : "#22d3ee",
          ttl_ms: 6500,
          createdAt: Date.now(),
        } as HudShape,
      ]);
      pushSafetyEvent({
        tier: "tier1",
        verdict: "allow",
        latencyMs: 19.3,
        summary: `Observation scan clean; routed to ${isVision ? "claude-sonnet-5-6" : "gpt-6-luna / CDP"}.`,
      });
    },
    [handleAbort, mode, pushSafetyEvent]
  );

  const handleResolveGate = useCallback(
    (gateId: string, approved: boolean) => {
      setPendingGate(null);
      setLastCommandNote(
        approved
          ? `Gate ${gateId} APPROVED via physical browser click`
          : `Gate ${gateId} DENIED (no action executed)`
      );
      pushSafetyEvent({
        tier: "tier3",
        verdict: approved ? "allow" : "block",
        latencyMs: 0.4,
        summary: approved
          ? `Physical click approved gate ${gateId}.`
          : `Gate ${gateId} denied / expired.`,
      });
    },
    [pushSafetyEvent]
  );

  return (
    <main className="mx-auto flex min-h-screen max-w-[1440px] flex-col gap-4 px-4 py-4 md:px-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0d1324]/95 px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-cyan-300">
            <Cloud className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-white">Cloud Skydive</h1>
            <p className="text-[11px] text-slate-400">
              Zero-Local-Workload · Hyderabad → Singapore (~47 ms RTT) · E2B 2 vCPU / 4 GiB
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-emerald-300">
            <Radio className="h-3 w-3" />
            {sandboxPaused ? "MicroVM Paused ($0/hr)" : "Split-Brain Ready"}
          </span>
          <span className="flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-cyan-300">
            <Shield className="h-3 w-3" />
            Tier 0–3 Armed
          </span>
        </div>
      </header>

      {/* Main Split-Screen Layout */}
      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_360px]">
        <section className="flex flex-col gap-3">
          <DesktopViewport
            novncUrl={novncUrl}
            sandboxId="e2b-sg-demo-001"
            region="ap-southeast-1"
            shapes={shapes}
            pendingGate={pendingGate}
            onResolveGate={handleResolveGate}
            activeLayerLabel={activeLayerLabel}
            lastCommandNote={lastCommandNote}
          />
          <VoiceControlBar
            mode={mode}
            onModeChange={setMode}
            voice={voice.state}
            sandboxPaused={sandboxPaused}
            onToggleMic={voice.toggleMic}
            onToggleVideo={voice.toggleVideoShare}
            onTogglePause={() => setSandboxPaused((p) => !p)}
            onAbort={() => handleAbort("stop_button")}
          />
          <CommandPalette onDispatch={handleDispatch} />
        </section>

        <aside className="flex flex-col gap-4">
          <SafetyTelemetryPanel events={safetyEvents} budget={budget} />
          <CostCalculatorDrawer />
        </aside>
      </div>
    </main>
  );
}
