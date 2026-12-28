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

export interface LiveVoiceSession {
  token: string | null;
  interactionId: string | null;
  provider: string;
}

interface TranscriptEvent {
  event_type?: string;
  transcript_id?: string;
  source?: string;
  transcription_type?: string;
  text?: string;
}

/** Browser-direct Gemini Live WebRTC. No microphone or video starts on page load. */
export function useWebRtcSession(
  mode: SessionMode,
  voiceSession: LiveVoiceSession | null,
  onUserTranscript?: (text: string) => void,
) {
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const videoSenderRef = useRef<RTCRtpSender | null>(null);
  const transcriptRef = useRef(new Map<string, { source: string; parts: string[] }>());
  const onTranscriptRef = useRef(onUserTranscript);
  onTranscriptRef.current = onUserTranscript;

  const [state, setState] = useState<VoiceState>({
    connected: false,
    micActive: false,
    videoActive: false,
    standby: false,
    providerLabel: "Gemini Live (connect on demand)",
    reconnectionBufferTurns: 0,
    lastWarning: null,
  });

  const stopVideoTrackHard = useCallback(() => {
    videoTrackRef.current?.stop();
    videoTrackRef.current = null;
    if (peerRef.current && videoSenderRef.current) {
      try { peerRef.current.removeTrack(videoSenderRef.current); } catch { /* already closed */ }
    }
    videoSenderRef.current = null;
    setState((prev) => ({ ...prev, videoActive: false }));
  }, []);

  const stopMic = useCallback(() => {
    stopVideoTrackHard();
    if (channelRef.current?.readyState === "open") {
      channelRef.current.send(JSON.stringify({ event_type: "interaction.complete" }));
    }
    channelRef.current?.close();
    channelRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    remoteAudioRef.current = null;
    transcriptRef.current.clear();
    setState((prev) => ({ ...prev, connected: false, micActive: false, standby: false }));
  }, [stopVideoTrackHard]);

  const toggleMic = useCallback(async () => {
    if (peerRef.current) {
      stopMic();
      return;
    }
    if (mode !== "gemini_live_1" || !voiceSession?.token || !voiceSession.interactionId) {
      setState((prev) => ({ ...prev, lastWarning: "Start a Gemini Live session before using the microphone." }));
      return;
    }

    try {
      const localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      localStreamRef.current = localStream;
      const peer = new RTCPeerConnection();
      peerRef.current = peer;
      localStream.getAudioTracks().forEach((track) => peer.addTrack(track, localStream));
      const channel = peer.createDataChannel("events");
      channelRef.current = channel;
      channel.onmessage = (message) => {
        let event: TranscriptEvent;
        try { event = JSON.parse(String(message.data)) as TranscriptEvent; } catch { return; }
        const id = event.transcript_id;
        if (!id) return;
        if (event.event_type === "output.transcript.start") {
          transcriptRef.current.set(id, { source: event.source ?? "model", parts: [] });
        } else if (event.event_type === "output.transcript.delta" && event.text && event.transcription_type !== "interim") {
          transcriptRef.current.get(id)?.parts.push(event.text);
        } else if (event.event_type === "output.transcript.stop") {
          const entry = transcriptRef.current.get(id);
          transcriptRef.current.delete(id);
          const text = entry?.parts.join("").trim();
          if (text && entry?.source === "user") onTranscriptRef.current?.(text);
        }
      };
      const remoteAudio = new Audio();
      remoteAudio.autoplay = true;
      remoteAudioRef.current = remoteAudio;
      peer.ontrack = (event) => {
        remoteAudio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void remoteAudio.play().catch(() => undefined);
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (peer.iceGatheringState !== "complete") {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 5000);
          const onChange = () => {
            if (peer.iceGatheringState === "complete") {
              clearTimeout(timer);
              peer.removeEventListener("icegatheringstatechange", onChange);
              resolve();
            }
          };
          peer.addEventListener("icegatheringstatechange", onChange);
        });
      }
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(voiceSession.interactionId)}:webrtc?auth_token=${encodeURIComponent(voiceSession.token)}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offer_sdp: peer.localDescription?.sdp }) },
      );
      if (!response.ok) throw new Error(`Gemini WebRTC negotiation failed (${response.status})`);
      const answer = (await response.json()) as { answer_sdp?: string };
      if (!answer.answer_sdp) throw new Error("Gemini did not return an SDP answer");
      await peer.setRemoteDescription({ type: "answer", sdp: answer.answer_sdp });
      setState((prev) => ({ ...prev, connected: true, micActive: true, standby: false, lastWarning: null }));
    } catch (error) {
      stopMic();
      setState((prev) => ({ ...prev, lastWarning: error instanceof Error ? error.message : "Microphone connection failed" }));
    }
  }, [mode, voiceSession, stopMic]);

  const toggleVideoShare = useCallback(() => {
    setState((prev) => ({ ...prev, lastWarning: "Video sharing is unavailable until the live WebRTC path is verified." }));
  }, []);

  useEffect(() => {
    if (mode !== "gemini_live_1" && peerRef.current) stopMic();
  }, [mode, stopMic]);

  useEffect(() => () => stopMic(), [stopMic]);

  return { state, toggleMic, toggleVideoShare, stopVideoTrackHard, stopMic };
}
