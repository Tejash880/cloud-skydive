"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionMode } from "@cloud-skydive/shared";

export interface VoiceState {
  connected: boolean;
  connecting: boolean;
  micActive: boolean;
  testing: boolean;
  heardAudio: boolean;
  lines: string[];
  lastWarning: string | null;
}
export type TaskReply = {ok: boolean; message: string};
const idle: VoiceState = {connected:false, connecting:false, micActive:false,
  testing:false, heardAudio:false, lines:[], lastWarning:null};

type Session = {
  peer: RTCPeerConnection;
  channel: RTCDataChannel;
  context: AudioContext;
  stream?: MediaStream;
  fixture?: MediaStreamAudioDestinationNode;
  timeout?: ReturnType<typeof setTimeout>;
  stats?: ReturnType<typeof setInterval>;
  remote: HTMLAudioElement;
  abort: AbortController;
};

export function useWebRtcSession(
  mode: SessionMode, accessToken: string, sessionId: string | null,
  onTask: (goal: string) => Promise<TaskReply>, onStop: () => void,
) {
  const current = useRef<Session | null>(null);
  const handlers = useRef({onTask, onStop});
  handlers.current = {onTask, onStop};
  const [state, setState] = useState<VoiceState>(idle);
  const patch = useCallback((s: Partial<VoiceState>) => setState(prev => ({...prev,...s})), []);
  const append = useCallback((line: string) => setState(prev => ({
    ...prev, lines:[...prev.lines.slice(-9),line.slice(0,800)]
  })), []);

  const stopMic = useCallback((warning: string | null = null) => {
    const s = current.current;
    current.current = null;
    if (s) {
      clearTimeout(s.timeout);
      clearInterval(s.stats);
      s.abort.abort();
      s.stream?.getTracks().forEach(t => t.stop());
      if (s.channel.readyState === "open") {
        try { s.channel.send(JSON.stringify({event_type:"interaction.complete"})); } catch {}
      }
      s.channel.close();
      s.peer.close();
      s.remote.srcObject = null;
      void s.context.close();
    }
    patch({connected:false, connecting:false, micActive:false, testing:false, lastWarning:warning});
  }, [patch]);

  const playSample = useCallback(async (file: File | string) => {
    const s = current.current;
    if (!s?.fixture || s.channel.readyState !== "open") return;
    try {
      await s.context.resume();
      let bytes: ArrayBuffer;
      if (typeof file === "string") {
        if (!["conversation","followup","command"].includes(file)) throw Error();
        const res = await fetch("/voice-test/" + file + ".txt", {signal:s.abort.signal});
        if (!res.ok) throw Error();
        const data = atob((await res.text()).trim());
        bytes = Uint8Array.from(data, c=>c.charCodeAt(0)).buffer;
      } else {
        if (file.size > 2_000_000) throw Error();
        bytes = await file.arrayBuffer();
      }
      const audio = await s.context.decodeAudioData(bytes);
      if (audio.duration > 30) throw Error();
      if (s !== current.current) return;
      const source = s.context.createBufferSource();
      source.buffer = audio;
      source.connect(s.fixture);
      source.start(s.context.currentTime + 0.35);
      patch({lastWarning:null});
    } catch {
      if (current.current === s) patch({lastWarning:"Use a short audio sample up to 30 seconds and 2 MB."});
    }
  }, [patch]);

  const connect = useCallback(async (test: boolean) => {
    if (current.current || !sessionId || mode !== "gemini_live_1") return;
    setState({...idle, connecting:true, testing:test});
    try {
      const peer = new RTCPeerConnection();
      const channel = peer.createDataChannel("events");
      const context = new AudioContext();
      const s: Session = {peer, channel, context, remote:new Audio(), abort:new AbortController()};
      current.current = s;
      const active = () => current.current === s;
      const fail = (message:string) => { if (active()) stopMic(message); };
      const seen = new Set<string>();
      const turns = new Map<string,{source:string; parts:string[]}>();
      s.timeout = setTimeout(() => fail("Voice connection timed out. Try again."), 45000);
      try {
        await context.resume();
        if (!active()) return;
        if (test) s.fixture = context.createMediaStreamDestination();
        const stream = s.fixture?.stream ?? await navigator.mediaDevices.getUserMedia({
          audio:{echoCancellation:true, noiseSuppression:true, autoGainControl:true}
        });
        if (!active()) { stream.getTracks().forEach(t => t.stop()); return; }
        s.stream = stream;
        for (const track of stream.getAudioTracks()) {
          peer.addTrack(track, stream);
          track.onended = () => fail("Microphone disconnected.");
        }
        patch({micActive:!test});
        channel.onopen = () => {
          if (!active()) return;
          clearTimeout(s.timeout);
          patch({connected:true, connecting:false});
          s.stats = setInterval(async () => {
            if (!active()) return;
            try {
              const stats = await peer.getStats();
              stats.forEach(r => {
                if (active() && r.type === "inbound-rtp" && r.kind === "audio" && r.totalAudioEnergy > 0) {
                  clearInterval(s.stats);
                  patch({heardAudio:true});
                }
              });
            } catch {}
          }, 1000);
        };
        channel.onclose = () => fail("Voice ended. Start again to reconnect.");
        channel.onerror = () => fail("Voice channel unavailable. Try again.");
        peer.onconnectionstatechange = () => {
          if (["disconnected","failed","closed"].includes(peer.connectionState))
            fail("Voice disconnected. Start again to reconnect.");
        };
        channel.onmessage = async ({data}) => {
          if (!active()) return;
          let event;
          try { event = JSON.parse(String(data)); } catch { return; }
          const kind = event?.event_type;
          if (kind === "error" || kind === "interaction.failed") {
            fail("Gemini Live returned an error. Check free quota or reconnect.");
            return;
          }
          if (kind === "function_call") {
            const id = event.call_id;
            if (typeof id !== "string" || seen.has(id)) return;
            seen.add(id);
            const goal = event.arguments?.goal;
            const valid = event.name === "desktop_task" && typeof goal === "string" && goal.trim();
            if (valid) append("Desktop · " + goal);
            const result = valid ? await handlers.current.onTask(goal) :
              {ok:false, message:"Unsupported tool request."};
            if (active() && channel.readyState === "open") {
              channel.send(JSON.stringify({event_type:"function_result", call_id:id,
                name:event.name, is_error:!result.ok, result:{message:result.message}}));
            }
            return;
          }
          const id = event?.transcript_id;
          if (!id) return;
          if (kind === "output.transcript.start") {
            turns.set(id, {source:event.source, parts:[]});
          } else if (kind === "output.transcript.delta" && event.transcription_type !== "interim") {
            const entry = turns.get(id) ?? {source:event.source, parts:[] as string[]};
            if (typeof event.text === "string") entry.parts.push(event.text);
            turns.set(id,entry);
          } else if (kind === "output.transcript.stop") {
            const entry = turns.get(id);
            turns.delete(id);
            const text = entry?.parts.join("").trim();
            if (!text) return;
            const user = entry?.source === "user";
            append((user ? "You · " : "Gemini · ") + text);
            if (user && /^(?:please )?(?:stop|cancel|abort)(?: now| the task)?[.!]?$/i.test(text))
              handlers.current.onStop();
          }
        };
        peer.ontrack = ({track, streams}) => {
          if (!active()) return;
          const remote = streams[0] ?? new MediaStream([track]);
          s.remote.srcObject = remote;
          s.remote.muted = true;
          void s.remote.play().catch(() => {});
          const audio = context.createMediaStreamSource(remote);
          audio.connect(context.destination);
        };
        const response = await fetch("/api/session/voice", {
          method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer "+accessToken},
          body:JSON.stringify({sessionId}), signal:s.abort.signal, cache:"no-store"
        });
        const auth = await response.json();
        if (!response.ok || !auth.token || !auth.interactionId) {
          fail(auth.detail || "Unable to start voice.");
          return;
        }
        if (!active()) return;
        await peer.setLocalDescription(await peer.createOffer());
        if (peer.iceGatheringState !== "complete") {
          await new Promise<void>(resolve => {
            const timer = setTimeout(resolve, 4500);
            peer.onicegatheringstatechange = () => {
              if (peer.iceGatheringState === "complete") { clearTimeout(timer); resolve(); }
            };
          });
        }
        if (!active()) return;
        const endpoint = "https://generativelanguage.googleapis.com/v1beta/interactions/" +
          encodeURIComponent(auth.interactionId) + ":webrtc?auth_token=" + encodeURIComponent(auth.token);
        const answer = await fetch(endpoint, {
          method:"POST", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({offer_sdp:peer.localDescription?.sdp}), signal:s.abort.signal
        });
        if (!answer.ok) { fail("Gemini WebRTC setup failed ("+answer.status+")."); return; }
        const {answer_sdp} = await answer.json();
        if (active()) await peer.setRemoteDescription({type:"answer", sdp:answer_sdp});
      } catch (error) {
        fail(error instanceof DOMException && error.name === "NotAllowedError"
          ? "Allow microphone access in your browser, then try again." : "Voice connection failed. Check your network or retry.");
      }
    } catch {
      stopMic("This browser could not start WebRTC audio.");
    }
  }, [accessToken, sessionId, mode, stopMic, patch, append]);

  useEffect(() => {
    if (mode !== "gemini_live_1" && current.current) stopMic();
  }, [mode,stopMic]);
  useEffect(() => () => stopMic(), [stopMic]);
  return {state, connect, playSample, stopMic};
}
