"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Cloud, Radio, Shield } from "lucide-react";
import {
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

import { useWebRtcSession, type LiveVoiceSession } from "@/hooks/useWebRtcSession";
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
  voice?: LiveVoiceSession;
  sandbox?: {
    sandboxId?: string;
    region?: string;
    state?: string;
    novncUrl?: string | null;
  };
}

export default function CloudSkydivePage() {
  const [mode, setMode] = useState<SessionMode>("ptt_lean");
  const [sandboxPaused, setSandboxPaused] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [accessToken, setAccessToken] = useState("");
  const [voiceSession, setVoiceSession] = useState<LiveVoiceSession | null>(null);
  const [sandboxId, setSandboxId] = useState<string>("not started");
  const [sandboxRegion, setSandboxRegion] = useState<string>("us-east-1");
  const [novncUrl, setNovncUrl] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [activeLayerLabel, setActiveLayerLabel] = useState("Layer 1 · Direct CDP");
  const [lastCommandNote, setLastCommandNote] = useState(
    "Enter the personal token from Render to start your desktop."
  );
  const [shapes, setShapes] = useState<HudShape[]>([]);
  const [pendingGate, setPendingGate] = useState<ReviewingGateRequest | null>(null);
  const [safetyEvents, setSafetyEvents] = useState<SafetyTelemetryEvent[]>([]);
  const [budget, setBudget] = useState<RunBudgetState>({
    stepsUsed: 0,
    maxSteps: 25,
    estimatedSpendUsd: 0.0,
    maxSpendUsd: 2.0,
    contextTokens: 0,
    compactionCeiling: 180000,
    retainedScreenshots: 0,
    tripped: false,
  });

  const lastEscRef = useRef<number>(0);
  const sessionIdRef = useRef<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const voiceCommandRef = useRef<(text: string) => void>(() => undefined);
  const voice = useWebRtcSession(mode, voiceSession, (text) => voiceCommandRef.current(text));
  const handleHidden = useCallback(() => {
    voice.stopMic();
    setSandboxPaused(true);
    setLastCommandNote("Pause requested. Resume to reconnect.");
  }, [voice.stopMic]);
  useSessionLifecycle(sessionId, Boolean(sessionId) && !sandboxPaused, accessToken, handleHidden);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  const pushSafetyEvent = useCallback((event: Omit<SafetyTelemetryEvent, "id" | "timestampMs">) => {
    setSafetyEvents((prev) => [
      { ...event, id: `evt_${Math.random().toString(36).slice(2, 8)}`, timestampMs: Date.now() },
      ...prev.slice(0, 19),
    ]);
  }, []);

  // A session starts only after an explicit user action. Page views never provision E2B.
  const startOrResumeSession = useCallback(
    async (targetMode: SessionMode, existingSessionId?: string | null, signal?: AbortSignal) => {
      if (starting) return;
      setStarting(true);
      setLastCommandNote("Connecting to the cloud desktop…");
      try {
        const res = await fetch("/api/session/start", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({
            mode: targetMode,
            ...(existingSessionId ? { sessionId: existingSessionId } : {}),
          }),
          cache: "no-store",
          signal,
        });
        if (!res.ok) {
          const error = (await res.json().catch(() => ({}))) as { detail?: string; error?: string };
          setLastCommandNote(error.detail ?? error.error ?? `Session start failed (${res.status})`);
          return;
        }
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
        setVoiceSession(data.voice ?? null);
        setSandboxPaused(data.sandbox?.state === "paused");
        setLastCommandNote(data.sandbox?.novncUrl
          ? `Live E2B desktop connected (${data.sandbox.sandboxId})`
          : `No live desktop available (${data.sandbox?.state ?? "unknown"}).`);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setSandboxId("offline");
        setLastCommandNote("Backend unreachable. No session was started.");
      } finally {
        setStarting(false);
      }
    },
    [accessToken, starting]
  );

  // Connect live WebSocket with 30s ping heartbeat
  useEffect(() => {
    const wsUrl = process.env.NEXT_PUBLIC_ORCHESTRATOR_WS_URL;
    if (!wsUrl || !sessionId || sandboxPaused) {
      setWsConnected(false);
      return;
    }

    let closedByUnmount = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (closedByUnmount) return;
      try {
        const ws = new WebSocket(wsUrl, ["skydive", ...(accessToken ? [`token.${accessToken}`] : [])]);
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
            if (frame.sandboxState === "paused") handleHidden();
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
          if (wsRef.current === ws) wsRef.current = null;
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
  }, [pushSafetyEvent, accessToken, sessionId, sandboxPaused, handleHidden]);

  const handleAbort = useCallback(
    (source: "double_esc" | "stop_button" | "voice_barge_in" = "stop_button") => {
      voice.stopMic();
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "abort", reason: source }));
        return;
      }

      setLastCommandNote("Orchestrator disconnected; no ABORT acknowledgement received.");
      return;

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

      setLastCommandNote("Orchestrator disconnected; no command was sent.");
      return;

    },
    [handleAbort, mode, pushSafetyEvent]
  );
  voiceCommandRef.current = handleDispatch;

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

      setLastCommandNote("Orchestrator disconnected; gate resolution was not sent.");
    },
    [pushSafetyEvent]
  );

  const handleTogglePause = useCallback(async () => {
    if (sandboxPaused) {
      await startOrResumeSession(mode, sessionIdRef.current);
      return;
    }

    const activeId = sessionIdRef.current;
    if (!activeId) return;
    voice.stopMic();
    try {
      const res = await fetch("/api/session/pause", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ sessionId: activeId }),
        cache: "no-store",
      });
      if (!res.ok || (await res.json()).state !== "paused") throw new Error(`Pause failed (${res.status})`);
    } catch {
      setLastCommandNote("Pause could not be confirmed. The desktop will auto-pause at its timeout.");
      return;
    }
    setSandboxPaused(true);
    setLastCommandNote(`MicroVM paused ($0/hr compute) · ${activeId ?? "demo"}`);
  }, [mode, sandboxPaused, startOrResumeSession, accessToken, voice]);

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
              Personal cloud desktop · Singapore orchestrator · E2B {sandboxRegion}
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
            {wsConnected ? "Live Orchestrator Connected" : "Orchestrator Disconnected"}
          </span>
          <span className="flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-cyan-300">
            <Shield className="h-3 w-3" />
            {sandboxPaused ? "Paused ($0/hr)" : sessionId ? "Session Started" : "Session Stopped"}
          </span>
        </div>
      </header>

      <section className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-[#0d1324] px-5 py-3">
        <label htmlFor="personal-access-token" className="text-sm text-slate-200">Personal access token</label>
        <input
          id="personal-access-token"
          type="password"
          autoComplete="off"
          readOnly={Boolean(sessionId) || starting}
          value={accessToken}
          onChange={(event) => setAccessToken(event.target.value)}
          placeholder="Enter the token configured on Render"
          className="min-w-[260px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
        />
        <button
          type="button"
          disabled={!accessToken || starting}
          onClick={() => void startOrResumeSession(mode, sessionIdRef.current)}
          className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50"
        >
          {starting ? "Connecting…" : sessionId ? "Reconnect session" : "Start session"}
        </button>
      </section>

      {/* Main Split-Screen Layout */}
      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_360px]">
        <section className="flex flex-col gap-3">
          <DesktopViewport
            novncUrl={sandboxPaused ? null : novncUrl}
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
            onTogglePause={() => void handleTogglePause()}
            onAbort={() => handleAbort("stop_button")}
          />
          {novncUrl && !sandboxPaused && <p role="status" className="text-sm text-slate-300">{lastCommandNote}</p>}
          <CommandPalette disabled={!wsConnected || !novncUrl || sandboxPaused} onDispatch={handleDispatch} />
        </section>

        <aside className="flex flex-col gap-4">
          <SafetyTelemetryPanel events={safetyEvents} budget={budget} />
          <section className="rounded-xl border border-slate-800 p-4 text-sm text-slate-300">
            <h2 className="mb-2 font-semibold text-white">Personal session</h2>
            <p>Desktop time uses E2B credit. Sessions pause after 15 minutes or when this tab is hidden.</p>
            <p className="mt-2">AI commands send the current desktop screenshot to Gemini. Use the desktop directly for private information.</p>
          </section>
        </aside>
      </div>
    </main>
  );
}

