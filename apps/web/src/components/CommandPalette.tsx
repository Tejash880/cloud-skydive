"use client";

import { useState } from "react";
import { Send, Zap, ShieldAlert } from "lucide-react";

interface CommandPaletteProps {
  onDispatch: (text: string) => void;
  disabled?: boolean;
}

const QUICK_CHIPS = [
  { label: "scroll down", note: "Shortcut" },
  { label: "next tab", note: "Shortcut" },
  { label: "Open https://github.com", note: "Direct" },
  { label: "refresh", note: "Shortcut" },
  { label: "Open https://github.com then scroll down once and read a heading", note: "Task" },
];

export function CommandPalette({ onDispatch, disabled }: CommandPaletteProps) {
  const [text, setText] = useState("");

  const submit = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    onDispatch(trimmed);
    setText("");
  };

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-[#0d1324] p-3.5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(text);
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={disabled}
          placeholder='Describe a desktop task…'
          className="min-w-0 flex-1 rounded-xl border border-slate-700/80 bg-slate-950/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-cyan-500/70"
        />
        <button
          type="submit"
          disabled={disabled || !text.trim()}
          className="flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
          Dispatch
        </button>
      </form>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-slate-500">
          <Zap className="h-3 w-3 text-cyan-400" />
          Try:
        </span>
        {QUICK_CHIPS.map((chip) => (
          <button
            key={chip.label}
            type="button"
            disabled={disabled}
            onClick={() => submit(chip.label)}
            className="flex items-center gap-1 rounded-full border border-slate-700/70 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-cyan-500/60 hover:text-cyan-200"
          >
            {chip.note === "Gate" && <ShieldAlert className="h-3 w-3 text-red-400" />}
            <span>{chip.label}</span>
            <span className="text-[9px] text-slate-500">{chip.note}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

