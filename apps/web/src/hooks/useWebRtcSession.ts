"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionMode } from "@cloud-skydive/shared";

export interface VoiceState {
  connected: boolean;
  connecting: boolean;
  micActive: boolean;
  testing: boolean;
  heardAudio: boolean;
  activity: string;
  lines: string[];
  lastWarning: string | null;
}
export type TaskReply = {ok: boolean; message: string};
const idle: VoiceState = {connected:false, connecting:false, micActive:false,
  testing:false, activity:"", heardAudio:false, lines:[], lastWarning:null};


type Session = {
  context: AudioContext;
  output: AudioContext;
  socket?: WebSocket;
  stream?: MediaStream;
  capture?: AudioWorkletNode;
  timeout?: ReturnType<typeof setTimeout>;
  abort: AbortController;
  nextAudio: number;
  playing: Set<AudioBufferSourceNode>;
  sending: boolean;
};

function sendAudio(s:Session, samples:ArrayBuffer) {
  const socket=s.socket;
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > 256000) { socket.close(); return; }
  socket.send(JSON.stringify({event_type:"input.audio.append",
    data:btoa(String.fromCharCode(...new Uint8Array(samples)))}));
}

function silence(s:Session) {
  s.playing.forEach(p => p.stop());
  s.playing.clear();
  s.nextAudio=0;
}

function playReply(s:Session, data:string) {
  const bytes=Uint8Array.from(atob(data), c=>c.charCodeAt(0));
  const pcm=new Int16Array(bytes.buffer);
  if (!pcm.length) return false;
  const audio=s.output.createBuffer(1,pcm.length,24000);
  audio.copyToChannel(Float32Array.from(pcm,x=>x/32768),0);
  const player=s.output.createBufferSource();
  player.buffer=audio;
  player.connect(s.output.destination);
  s.playing.add(player);
  player.onended=()=>s.playing.delete(player);
  const start=Math.max(s.nextAudio,s.output.currentTime+0.025);
  player.start(start);
  s.nextAudio=start+audio.duration;
  return pcm.some(sample=>Math.abs(sample)>10);
}

export function useLiveVoice(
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

      s.abort.abort();
      s.stream?.getTracks().forEach(t=>t.stop());
      s.capture?.disconnect();
      if (s.socket?.readyState === WebSocket.OPEN) {
        try { s.socket.send(JSON.stringify({event_type:"interaction.complete"})); } catch {}
      }
      s.socket?.close();
      silence(s);
      void s.context.close();
      void s.output.close();
    }
    patch({connected:false, connecting:false, micActive:false, testing:false, activity:"", lastWarning:warning});
  }, [patch]);

  const playSample = useCallback(async (file: File | string) => {
    const s=current.current;
    if (!s || s.stream || s.sending || s.socket?.readyState !== WebSocket.OPEN) return;
    s.sending=true;
    try {
      patch({activity:"Preparing audio…",lastWarning:null,heardAudio:false});
      await s.output.resume();
      let bytes:ArrayBuffer;
      if (typeof file === "string") {
        if (!["conversation","followup","command"].includes(file)) throw Error();
        const res=await fetch("/voice-test/"+file+".txt",{signal:s.abort.signal});
        if (!res.ok) throw Error();
        bytes=Uint8Array.from(atob((await res.text()).trim()),c=>c.charCodeAt(0)).buffer;
      } else {
        if (file.size>2000000) throw Error();
        bytes=await file.arrayBuffer();
      }
      const audio=await s.context.decodeAudioData(bytes);
      if (audio.duration>30 || audio.sampleRate!==16000) throw Error();
      if (s!==current.current) return;
      const pcm=audio.getChannelData(0);
      patch({activity:"Sending speech…"});
      for (let i=0;i<pcm.length+32000;i+=1600) {
        if (current.current!==s) return;
        const chunk=new Int16Array(1600);
        chunk.set(Int16Array.from(pcm.subarray(i,i+1600),x=>Math.round(Math.max(-1,Math.min(1,x))*32767)));
        sendAudio(s,chunk.buffer);
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      if(current.current===s) patch({activity:"Sample sent"});
    } catch {
      if (current.current===s) patch({activity:"",lastWarning:"Could not play sample. Use a supported audio file up to 30 seconds and 2 MB."});
    } finally { s.sending=false; }
  },[patch]);

  const connect=useCallback(async (test:boolean)=>{
    if (current.current || !sessionId || mode!=="gemini_live_1") return;
    setState({...idle,connecting:true,testing:test});
    try {
      const context=new AudioContext({sampleRate:16000});
      const s:Session={context,output:new AudioContext(),abort:new AbortController(),
        nextAudio:0,playing:new Set(),sending:false};
      current.current=s;
      const active=()=>current.current===s;
      const fail=(message:string)=>{if(active())stopMic(message);};
      const seen=new Set<string>();
      const turns=new Map<string,{source:string; parts:string[]}>();
      s.timeout=setTimeout(()=>fail("Voice connection timed out. Try again."),45000);
      try {
        await Promise.all([context.resume(),s.output.resume()]);
        if (!active()) return;
        if (!test) {
          await context.audioWorklet.addModule("/mic.js");
          if (!active()) return;
          const stream=await navigator.mediaDevices.getUserMedia({
            audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},
          });
          if (!active()) {stream.getTracks().forEach(t=>t.stop());return;}
          s.stream=stream;
          stream.getAudioTracks().forEach(t=>{t.onended=()=>fail("Microphone disconnected.");});
          patch({micActive:true});
        }
        const res=await fetch(sessionId==="windows-test"?"/api/windows/voice":"/api/session/voice",{
          method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+accessToken},
          body:JSON.stringify({sessionId}),signal:s.abort.signal,cache:"no-store"
        });
        const auth=await res.json();
        if (!res.ok || !auth.token || !auth.interactionId) { fail(auth.detail || "Voice unavailable.");return; }
        if (!active()) return;
        const channel=new WebSocket("wss://generativelanguage.googleapis.com/v1beta/interactions/live?auth_token="+encodeURIComponent(auth.token));
        s.socket=channel;
        channel.binaryType="arraybuffer";
        channel.onopen=()=>{if(active())channel.send(JSON.stringify({event_type:"interaction.connect",id:auth.interactionId}));};
        channel.onclose=()=>fail("Voice ended. Start again to reconnect.");
        channel.onerror=()=>fail("Voice transport unavailable. Check the network.");
        let audible=false;
        channel.onmessage=async ({data})=>{
          if (!active()) return;
          let event;
          try {event=JSON.parse(typeof data==="string"?data:new TextDecoder().decode(data));}catch{return;}
          const kind=event?.event_type;
          if(kind==="interaction.connected"){
            clearTimeout(s.timeout);
            if (s.stream && !s.capture) {
              try {
                const mic=context.createMediaStreamSource(s.stream);
                const node=new AudioWorkletNode(context,"cloud-mic");
                s.capture=node;
                node.port.onmessage=({data})=>{ if(active())sendAudio(s,data); };
                node.onprocessorerror=()=>fail("Microphone audio processing stopped.");
                mic.connect(node);
                node.connect(context.destination);
              } catch {fail("Unable to connect your microphone.");return;}
            }
            patch({connected:true,connecting:false,activity:"Ready"});
            return;
          }
          if (kind==="error" || kind==="interaction.failed" || event.status==="failed") {
            fail("Gemini could not process this turn. Check the free quota and reconnect.");return;
          }
          if (kind==="interaction.requires_reconnection") {fail("Session expired. Start voice again.");return;}
          if (kind==="output.audio.start") audible=false;
          if (kind==="output.audio.append" && event.data) {
            if (playReply(s,event.data) && !audible) {
              audible=true;
              patch({heardAudio:true,activity:"Playing reply"});
            }
            return;
          }
          if (kind==="interaction.status_update" && event.status==="idle") patch({activity:"Ready"});
          if (event.status==="cancelled" || kind==="output.audio.interrupted") silence(s);
          if (kind === "function_call") {
            const id = event.call_id;
            if (typeof id !== "string" || seen.has(id)) return;
            seen.add(id);
            const goal = event.arguments?.goal;
            const valid = event.name === "desktop_task" && typeof goal === "string" && goal.trim();
            if (valid) append("Desktop · " + goal);
            const result = valid ? await handlers.current.onTask(goal) :
              {ok:false, message:"Unsupported tool request."};
            if (active() && channel.readyState === WebSocket.OPEN) {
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

      } catch (error) {
        fail(error instanceof DOMException && error.name === "NotAllowedError"
          ? "Allow microphone access in your browser, then try again." : "Voice connection failed. Check your network or retry.");
      }
    } catch { stopMic("This browser could not start audio."); }
  },[accessToken,sessionId,mode,stopMic,patch,append]);

  useEffect(()=>{if(mode!=="gemini_live_1" && current.current)stopMic();},[mode,stopMic]);
  useEffect(()=>()=>stopMic(),[stopMic]);
  return {state,connect,playSample,stopMic};
}
