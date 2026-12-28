"use client";

import { Mic, MicOff, OctagonX, Pause, Play } from "lucide-react";
import type { SessionMode } from "@cloud-skydive/shared";
import type { VoiceState } from "@/hooks/useWebRtcSession";

interface VoiceControlBarProps {
  mode: SessionMode;
  onModeChange: (mode: SessionMode) => void;
  voice: VoiceState;
  sandboxPaused: boolean;
  ready: boolean;
  onConnect: (test:boolean) => void;
  onSample: (file: File | string) => void;
  onStopVoice: () => void;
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
  ready, onConnect, onSample, onStopVoice,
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

        {mode === "gemini_live_1" && <>
          <button type="button" disabled={!ready && !voice.connected && !voice.connecting}
            onClick={() => voice.connected || voice.connecting ? onStopVoice() : onConnect(false)}
            className="flex items-center gap-1.5 rounded-xl bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40">
            {voice.micActive ? <Mic className="h-4 w-4"/> : <MicOff className="h-4 w-4"/>}
            {voice.connecting ? "Cancel connection" : voice.connected ? "End voice" : "Start microphone"}
          </button>
          {!voice.connected && !voice.connecting && <button type="button" disabled={!ready}
            onClick={() => onConnect(true)} className="text-xs text-cyan-300 disabled:opacity-40">
            Test voice
          </button>}
        </>}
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
      {mode === "gemini_live_1" && <div className="w-full min-w-0 space-y-1 text-xs text-slate-300">
        <p role="status">{voice.connecting ? "Connecting to Gemini Live…" : voice.connected ?
          (voice.testing ? "Voice test · Microphone off · " : "Listening · Say stop to end a task · ") +
          voice.activity + (voice.heardAudio ? " · Reply audio received" : "") :
          "Start a desktop first. Speak to Gemini or ask it to operate the desktop."}</p>
        <p className="text-slate-400">Audio goes to Google. Desktop requests may trigger multiple actions. Keep private information off screen.</p>
        {voice.testing && voice.connected && <div className="space-y-2 pt-2">
          <p>Send a synthetic voice sample to Gemini. Wait for the reply before the next sample.</p>
          <div className="flex flex-wrap gap-2">
            {([
              ["conversation","1 · Remember mango and add 3 + 4"],
              ["followup","2 · Recall the word"],
              ["command","3 · Open GitHub, scroll and read a heading"],
            ] as const).map(([sample,label])=><button type="button" key={sample} onClick={()=>onSample(sample)}
              className="rounded-md border border-slate-600 px-2 py-1.5 hover:border-cyan-400">{label}</button>)}
          </div>
          <label className="block">Or send an audio file to Gemini
          <input className="block w-full" type="file" accept="audio/*" onChange={e=>{
            const file=e.currentTarget.files?.[0]; if(file) onSample(file); e.currentTarget.value="";
          }}/>
        </label></div>}
        {voice.lastWarning && <p role="alert" className="text-amber-300">{voice.lastWarning}</p>}
        <div aria-live="polite" className="space-y-1 break-words">
          {voice.lines.map((line,i)=><p key={i}>{line}</p>)}
        </div>
      </div>}
    </div>
  );
}

