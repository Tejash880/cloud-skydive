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
  type ServerControlFrame,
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

interface SessionStartResponse {
  sessionId?: string;
  sandbox?: {
    sandboxId?: string;
    region?: string;
    state?: string;
    novncUrl?: string | null;
  };
}

export default function CloudSkydivePage() {
  const [mode, setMode] = useState<SessionMode>("gemini_live_1");
  const [sandboxPaused, setSandboxPaused] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sandboxId, setSandboxId] = useState<string>("initializing...");
  const [sandboxRegion, setSandboxRegion] = useState<string>("ap-southeast-1");
  const [novncUrl, setNovncUrl] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [activeLayerLabel, setActiveLayerLabel] = useState("Layer 1 · Direct CDP");
  const [lastCommandNote, setLastCommandNote] = useState(
    "Connecting to Cloud Skydive Singapore orchestrator..."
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
    stepsUsed: 0,
    maxSteps: 25,
    estimatedSpendUsd: 0.0,
    maxSpendUsd: 2.0,
    contextTokens: 14200,
    compactionCeiling: 180000,
    retainedScreenshots: 0,
    tripped: false,
  });

  const lastEscRef = useRef<number>(0);
  const sessionIdRef = useRef<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const voice = useWebRtcSession(mode);
  useSessionLifecycle(sessionId, Boolean(sessionId));

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  const pushSafetyEvent = useCallback((event: Omit<SafetyTelemetryEvent, "id" | "timestampMs">) => {
    setSafetyEvents((prev) => [
      { ...event, id: `evt_${Math.random().toString(36).slice(2, 8)}`, timestampMs: Date.now() },
      ...prev.slice(0, 19),
    ]);
  }, []);

  // Start/resume real backend session on mount and mode change
  const startOrResumeSession = useCallback(
    async (targetMode: SessionMode, existingSessionId?: string | null, signal?: AbortSignal) => {
      try {
        const res = await fetch("/api/session/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: targetMode,
            ...(existingSessionId ? { sessionId: existingSessionId } : {}),
          }),
          cache: "no-store",
          signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as SessionStartResponse;
        if (data.sessionId) {
          setSessionId(data.sessionId);
          sessionIdRef.current = data.sessionId;
        }
        if (data.sandbox?.sandboxId) {
          setSandboxId(data.sandbox.sandboxId);
        }
        if (data.sandbox?.region) {
          setSandboxRegion(data.sandbox.region);
        }
        setNovncUrl(data.sandbox?.novncUrl ?? null);
        setSandboxPaused(data.sandbox?.state === "paused");
        setLastCommandNote(
          data.sandbox?.novncUrl
            ? `Live E2B desktop connected (${data.sandbox.sandboxId})`
            : `Session ready (${data.sandbox?.sandboxId ?? data.sessionId ?? "demo"}) · ${targetMode}`
        );
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setSandboxId("offline-demo");
        setLastCommandNote("Backend unreachable — running in local Demo Mode");
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    void startOrResumeSession(mode, sessionIdRef.current, controller.signal);
    return () => controller.abort();
  }, [mode, startOrResumeSession]);

  // Connect live WebSocket with 30s ping heartbeat
  useEffect(() => {
    const wsUrl = process.env.NEXT_PUBLIC_ORCHESTRATOR_WS_URL;
    if (!wsUrl) {
      setWsConnected(false);
      return;
    }

    let closedByUnmount = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (closedByUnmount) return;
      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          setWsConnected(true);
          ws.send(
            JSON.stringify({
              type: "ping",
              ts: Date.now(),
              sessionId: sessionIdRef.current,
            })
          );
          if (pingTimer) clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: "ping",
                  ts: Date.now(),
                  sessionId: sessionIdRef.current,
                })
              );
            }
          }, 30_000);
        };

        ws.onmessage = (evt) => {
          let frame: ServerControlFrame & { abortedGates?: number };
          try {
            frame = JSON.parse(String(evt.data)) as ServerControlFrame & { abortedGates?: number };
          } catch {
            return;
          }

          if (frame.type === "pong") {
            return;
          }
          if (frame.type === "status") {
            setSandboxPaused(frame.sandboxState === "paused");
            setActiveLayerLabel(
              frame.activeLayer === "layer1_cdp"
                ? "Layer 1 · Direct CDP"
                : frame.activeLayer === "layer2_atspi"
                  ? "Layer 2 · AT-SPI2"
                  : frame.activeLayer === "layer3_vision"
                    ? "Layer 3 · Vision"
                    : "Instant Grammar (~1 ms)"
            );
            setLastCommandNote(frame.message);
            return;
          }
          if (frame.type === "hud_event") {
            const hud = { ...frame.event, createdAt: Date.now() };
            if (hud.type === "clear") {
              setShapes([]);
            } else {
              setShapes((prev) => [...prev.slice(-4), hud]);
              if (hud.type === "note") {
                setLastCommandNote(hud.text);
              } else if ("label" in hud && hud.label) {
                setLastCommandNote(hud.label);
              }
            }
            return;
          }
          if (frame.type === "reviewing_gate") {
            const req = frame.request;
            if (req.status === "REVIEWING") {
              setActiveLayerLabel("Tier 3 · Reviewing Gate");
              setPendingGate(req);
              pushSafetyEvent({
                tier: "tier3",
                verdict: "reviewing",
                latencyMs: 1.0,
                summary: `Locked irreversible action into REVIEWING Gate: "${req.summary}".`,
              });
            } else {
              setPendingGate(null);
              setLastCommandNote(`Gate ${req.gateId} ${req.status}`);
              pushSafetyEvent({
                tier: "tier3",
                verdict: req.status === "APPROVED" ? "allow" : "block",
                latencyMs: 0.4,
                summary: `Gate ${req.gateId} resolved as ${req.status}.`,
              });
            }
            return;
          }
          if (frame.type === "safety_event") {
            setSafetyEvents((prev) => [frame.event, ...prev.slice(0, 19)]);
            return;
          }
          if (frame.type === "budget_update") {
            setBudget(frame.budget);
            return;
          }
          if (frame.type === "abort_ack") {
            setPendingGate(null);
            setShapes([
              {
                id: `abort_${Date.now()}`,
                type: "note",
                x: 640,
                y: 120,
                text: `ABORT ACK (${frame.latencyMs.toFixed(2)} ms) · ${frame.reason}`,
                color: "#ef4444",
                ttl_ms: 4500,
                createdAt: Date.now(),
              },
            ]);
            setLastCommandNote(`ABORT acknowledged in ${frame.latencyMs.toFixed(2)} ms (${frame.reason})`);
            pushSafetyEvent({
              tier: "tier3",
              verdict: "abort",
              latencyMs: frame.latencyMs,
              summary: `Orchestrator ABORT ACK (${frame.reason}). Aborted gates: ${frame.abortedGates ?? 0}.`,
            });
          }
        };

        ws.onerror = () => {
          setWsConnected(false);
        };

        ws.onclose = () => {
          setWsConnected(false);
          wsRef.current = null;
          if (pingTimer) {
            clearInterval(pingTimer);
            pingTimer = null;
          }
          if (!closedByUnmount) {
            reconnectTimer = setTimeout(connect, 5000);
          }
        };
      } catch {
        setWsConnected(false);
        if (!closedByUnmount) {
          reconnectTimer = setTimeout(connect, 5000);
        }
      }
    };

    connect();
    return () => {
      closedByUnmount = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [pushSafetyEvent]);

  const handleAbort = useCallback(
    (source: "double_esc" | "stop_button" | "voice_barge_in" = "stop_button") => {
      voice.stopVideoTrackHard();
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "abort", reason: source }));
        return;
      }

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

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: INSTANT_WORDS.has(lower) ? "instant_command" : "task",
            text: sanitized,
            mode,
            sessionId: sessionIdRef.current,
          })
        );
        setLastCommandNote(`Sent to SG orchestrator: "${sanitized}"`);
        return;
      }

      // Fallback local demo simulation when backend WS is disconnected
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
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: "approval_response",
            gateId,
            approved,
            physicalClick: true,
          })
        );
        setPendingGate(null);
        return;
      }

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

  const handleTogglePause = useCallback(async () => {
    if (sandboxPaused) {
      await startOrResumeSession(mode, sessionIdRef.current);
      setSandboxPaused(false);
      return;
    }

    const activeId = sessionIdRef.current;
    try {
      await fetch("/api/session/pause", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: activeId }),
        cache: "no-store",
      });
    } catch {
      // Keep UI responsive even in offline demo mode
    }
    setSandboxPaused(true);
    setLastCommandNote(`MicroVM paused ($0/hr compute) · ${activeId ?? "demo"}`);
  }, [mode, sandboxPaused, startOrResumeSession]);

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
          <span
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 ${
              wsConnected
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-amber-500/40 bg-amber-500/10 text-amber-300"
            }`}
          >
            <Radio className="h-3 w-3" />
            {wsConnected ? "Live Orchestrator Connected" : "Demo Mode (No Backend WS)"}
          </span>
          <span className="flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-cyan-300">
            <Shield className="h-3 w-3" />
            {sandboxPaused ? "Paused ($0/hr)" : "Tier 0–3 Armed"}
          </span>
        </div>
      </header>

      {/* Main Split-Screen Layout */}
      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_360px]">
        <section className="flex flex-col gap-3">
          <DesktopViewport
            novncUrl={novncUrl}
            sandboxId={sandboxId}
            region={sandboxRegion}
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
            onTogglePause={() => void handleTogglePause()}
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
