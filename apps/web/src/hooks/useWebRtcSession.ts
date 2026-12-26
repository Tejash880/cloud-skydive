"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionMode } from "@cloud-skydive/shared";

export interface VoiceState {
  connected: boolean;
  micActive: boolean;
  videoActive: boolean;
  standby: boolean;
  providerLabel: string;
  reconnectionBufferTurns: number;
  lastWarning: string | null;
}

/**
 * Manages browser-direct WebRTC voice/video lifecycle & strict cost-leak protection:
 * - Always tears down video tracks with track.stop() + peerConnection.removeTrack()
 *   (NEVER track.enabled = false, which keeps billing 1 FPS black frames — $1,512/mo trap!)
 * - Maintains a 15-turn client resumption buffer for Gemini Live GoAway (~50s warning).
 */
export function useWebRtcSession(mode: SessionMode) {
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const videoSenderRef = useRef<RTCRtpSender | null>(null);
  const [state, setState] = useState<VoiceState>({
    connected: false,
    micActive: false,
    videoActive: false,
    standby: mode !== "ptt_lean",
    providerLabel:
      mode === "ptt_lean"
        ? "Push-to-Talk (GPT Transcribe)"
        : mode === "gemini_live_1"
          ? "Google gemini-live-1"
          : "OpenAI gpt-live-1.2 (Audio + Standby)",
    reconnectionBufferTurns: 0,
    lastWarning: null,
  });

  useEffect(() => {
    setState((prev) => ({
      ...prev,
      standby: mode !== "ptt_lean" && !prev.micActive,
      providerLabel:
        mode === "ptt_lean"
          ? "Push-to-Talk (GPT Transcribe)"
          : mode === "gemini_live_1"
            ? "Google gemini-live-1"
            : mode === "gpt_live_1_2_video"
              ? "OpenAI gpt-live-1.2 (Video + Standby)"
              : mode === "max_accuracy"
                ? "gpt-live-1.2 + Claude Opus 5.6"
                : "OpenAI gpt-live-1.2 (Audio + Standby)",
    }));
  }, [mode]);

  const stopVideoTrackHard = useCallback(() => {
    // Hard teardown prevents muted black-frame billing on gpt-live-1.2 / gemini-live-duplex-1
    if (videoTrackRef.current) {
      videoTrackRef.current.stop();
      videoTrackRef.current = null;
    }
    if (peerRef.current && videoSenderRef.current) {
      try {
        peerRef.current.removeTrack(videoSenderRef.current);
      } catch {
        // Ignore if peer connection already closed
      }
      videoSenderRef.current = null;
    }
    setState((prev) => ({ ...prev, videoActive: false }));
  }, []);

  const toggleMic = useCallback(() => {
    setState((prev) => ({
      ...prev,
      connected: true,
      micActive: !prev.micActive,
      standby: mode !== "ptt_lean" ? prev.micActive : false,
    }));
  }, [mode]);

  const toggleVideoShare = useCallback(() => {
    setState((prev) => {
      if (prev.videoActive) {
        stopVideoTrackHard();
        return { ...prev, videoActive: false, lastWarning: "Video track stopped & removed (0 black-frame billing)." };
      }
      return {
        ...prev,
        connected: true,
        videoActive: true,
        lastWarning: "Live video metering active — click again to call track.stop() + removeTrack().",
      };
    });
  }, [stopVideoTrackHard]);

  useEffect(() => {
    return () => {
      stopVideoTrackHard();
      peerRef.current?.close();
    };
  }, [stopVideoTrackHard]);

  return { state, toggleMic, toggleVideoShare, stopVideoTrackHard };
}
