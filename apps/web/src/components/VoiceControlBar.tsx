"use client";

import { Mic, MicOff, OctagonX, Pause, Play } from "lucide-react";
import type { SessionMode } from "@cloud-skydive/shared";
import type { VoiceState } from "@/hooks/useWebRtcSession";

interface VoiceControlBarProps {
  mode: SessionMode;
  onModeChange: (mode: SessionMode) => void;
  voice: VoiceState;
  sandboxPaused: boolean;
  onToggleMic: () => void;
  onTogglePause: () => void;
  onAbort: () => void;
}

const MODE_OPTIONS: { id: SessionMode; label: string; rate: string }[] = [
  { id: "ptt_lean", label: "Text control", rate: "E2B credit" },
  { id: "gemini_live_1", label: "Gemini Live 1", rate: "Free quota + E2B credit" },
];

export function VoiceControlBar({
  mode,
  onModeChange,
  voice,
  sandboxPaused,
  onToggleMic,
  onTogglePause,
  onAbort,
}: VoiceControlBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0d1324] px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Session mode"
          value={mode}
          onChange={(e) => onModeChange(e.target.value as SessionMode)}
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-100 outline-none focus:border-cyan-500"
        >
          {MODE_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label} · {opt.rate}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={onToggleMic}
          disabled={mode !== "gemini_live_1"}
          className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
            voice.micActive
              ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              : "border border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/60"
          }`}
        >
          {voice.micActive ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
          {voice.micActive ? "Mic Live" : "Start microphone"}
        </button>
        {voice.lastWarning && <span role="status" className="max-w-sm text-xs text-amber-300">{voice.lastWarning}</span>}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onTogglePause}
          className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500"
        >
          {sandboxPaused ? <Play className="h-3.5 w-3.5 text-emerald-400" /> : <Pause className="h-3.5 w-3.5 text-amber-400" />}
          {sandboxPaused ? "Resume (~1s)" : "Pause ($0/hr)"}
        </button>

        <button
          type="button"
          onClick={onAbort}
          className="flex items-center gap-1.5 rounded-xl border border-red-500/70 bg-red-600/90 px-3.5 py-2 text-xs font-bold tracking-wide text-white shadow-[0_0_20px_rgba(220,38,38,0.3)] transition hover:bg-red-500"
          title="Shortcut: double-press Esc within 1 second"
        >
          <OctagonX className="h-3.5 w-3.5" />
          STOP (2×Esc)
        </button>
      </div>
    </div>
  );
}

