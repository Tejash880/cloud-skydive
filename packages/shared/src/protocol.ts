/**
 * Shared Cloud Skydive protocol contracts between apps/web and apps/orchestrator.
 * Canonical framebuffer dimensions are pinned to 1280x800 to comply with
 * Anthropic computer_toolset_20260801 GA image limits (<=2576px, <=4784 tokens).
 */

export const SANDBOX_WIDTH = 1280;
export const SANDBOX_HEIGHT = 800;

export type SessionMode =
  | "ptt_lean"
  | "gemini_live_1"
  | "gpt_live_1_2_audio"
  | "gpt_live_1_2_video"
  | "max_accuracy";

export type ControlLayer = "instant_grammar" | "layer1_cdp" | "layer2_atspi" | "layer3_vision";

export type IrreversibleActionType =
  | "send_message"
  | "submit_payment"
  | "delete_file"
  | "shell_write"
  | "file_upload"
  | "auth_login";

export type HudShape =
  | {
      type: "circle";
      id: string;
      x: number;
      y: number;
      r: number;
      label?: string;
      color?: string;
      ttl_ms: number;
      createdAt?: number;
    }
  | {
      type: "arrow";
      id: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      label?: string;
      color?: string;
      ttl_ms: number;
      createdAt?: number;
    }
  | {
      type: "highlight";
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
      label?: string;
      color?: string;
      ttl_ms: number;
      createdAt?: number;
    }
  | {
      type: "note";
      id: string;
      x: number;
      y: number;
      text: string;
      color?: string;
      ttl_ms: number;
      createdAt?: number;
    }
  | {
      type: "clear";
      id: string;
      ttl_ms: number;
      createdAt?: number;
    };

export interface ReviewingGateRequest {
  gateId: string;
  actionType: IrreversibleActionType;
  targetOrigin?: string;
  summary: string;
  reason: string;
  riskLevel: "high" | "critical";
  expiresAtMs: number;
  status: "REVIEWING" | "APPROVED" | "DENIED" | "EXPIRED" | "ABORTED";
  hudX?: number;
  hudY?: number;
}

export interface SafetyTelemetryEvent {
  id: string;
  tier: "tier0" | "tier1" | "tier2" | "tier3";
  verdict: "allow" | "sanitize" | "flag" | "block" | "reviewing" | "abort";
  latencyMs: number;
  summary: string;
  timestampMs: number;
}

export interface RunBudgetState {
  stepsUsed: number;
  maxSteps: number;
  estimatedSpendUsd: number;
  maxSpendUsd: number;
  contextTokens: number;
  compactionCeiling: number;
  retainedScreenshots: number;
  tripped: boolean;
  tripReason?: string;
}

export interface InstantCommandMatch {
  matched: boolean;
  command?:
    | "scroll_down"
    | "scroll_up"
    | "next_tab"
    | "prev_tab"
    | "go_back"
    | "go_forward"
    | "zoom_in"
    | "zoom_out"
    | "refresh"
    | "pause"
    | "stop"
    | "repeat_last";
  decisionLatencyMs: number;
}

export type ClientControlFrame =
  | { type: "run"; runId: string; text: string; sessionId: string }
  | { type: "ping"; ts: number }
  | { type: "task"; text: string; mode: SessionMode }
  | { type: "instant_command"; text: string }
  | { type: "approval_response"; gateId: string; approved: boolean; physicalClick: true; nonce: string }
  | { type: "abort"; reason: "double_esc" | "stop_button" | "voice_barge_in" };

export type RunFrame = {
  type: "run"; runId: string; step?: number; message: string; action?: string;
  state: "observing" | "acting" | "step" | "done" | "blocked" | "stopped";
};

export type ServerControlFrame =
  | RunFrame
  | { type: "pong"; ts: number }
  | { type: "status"; sandboxState: "running" | "paused" | "rolling_over" | "demo"; activeLayer: ControlLayer; message: string; rttMs?: number }
  | { type: "hud_event"; event: HudShape }
  | { type: "reviewing_gate"; request: ReviewingGateRequest }
  | { type: "safety_event"; event: SafetyTelemetryEvent }
  | { type: "budget_update"; budget: RunBudgetState }
  | { type: "abort_ack"; latencyMs: number; reason: string };

export function scaleSandboxCoords(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number
): { x: number; y: number } {
  return {
    x: (x / SANDBOX_WIDTH) * viewportWidth,
    y: (y / SANDBOX_HEIGHT) * viewportHeight,
  };
}

