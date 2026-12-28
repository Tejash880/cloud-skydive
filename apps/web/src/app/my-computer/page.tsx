"use client";
import {useState,useEffect} from "react";
import {useLiveVoice} from "@/hooks/useWebRtcSession";

export default function WindowsPage(){
  const [token,setToken]=useState("");
  const [result,setResult]=useState("");
  const [busy,setBusy]=useState(false);
  const voice=useLiveVoice("gemini_live_1",token,"windows-test",
    async()=>({ok:false,message:"This page is for voice tests. Start the Windows companion for desktop control."}),
    ()=>setResult("Stopped."));
  useEffect(()=>{
    const hide=()=>{if(document.hidden)voice.stopMic();};
    document.addEventListener("visibilitychange",hide);
    return ()=>document.removeEventListener("visibilitychange",hide);
  },[voice.stopMic]);
  async function test(){
    setBusy(true);
    setResult("Reading a generated image…");
    const canvas=document.createElement("canvas");
    canvas.width=1280; canvas.height=800;
    const c=canvas.getContext("2d")!;
    c.fillStyle="white"; c.fillRect(0,0,1280,800);
    c.fillStyle="#123456";c.font="64px sans-serif";
    const word="Orchid "+Math.floor(Math.random()*900+100);
    c.fillText(word,120,320);
    try{
      const res=await fetch("/api/windows/plan",{method:"POST",
        headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
        body:JSON.stringify({goal:"Read the only visible line exactly and answer with done. Do not interact.",
          history:[],screen:canvas.toDataURL().split(",")[1]})});
      const r=await res.json();
      setResult(!res.ok?r.detail||"Service unavailable":r.action==="done"&&r.reason.includes(word)?
        "Passed · Gemini read “"+word+"” from the generated window.":"Could not verify the generated window.");
    }catch{setResult("Check your connection and try again.");}
    finally{setBusy(false);}
  }
  const active=voice.state.connected||voice.state.connecting;
  const button="rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-40";
  return <main className="mx-auto max-w-3xl space-y-5 px-6 py-10 text-slate-200">
    <a className="text-sm text-cyan-300" href="/">← Cloud desktop</a>
    <h1 className="text-3xl font-semibold tracking-tight text-white">My Computer</h1>
    <p>Run the Windows companion to work with one app on this PC. It uses Gemini’s free quota and does not start an E2B desktop.</p>
    <section className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-5">
      <h2 className="text-lg font-semibold">On Windows</h2>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Open <strong>My Computer.pyw</strong> in the companion folder.</li>
        <li>Enter your personal token, choose a window, and select Run task or Start voice.</li>
        <li>Review clicks and typing. Press Esc to stop. Keep other windows and private information out of the selected app.</li>
      </ol>
      <a className="inline-block text-cyan-300 underline" href="https://github.com/Tejash880/cloud-skydive/tree/main/apps/windows">Windows source and setup</a>
    </section>
    <section className="space-y-4 rounded-2xl border border-slate-700 p-5">
      <h2 className="text-lg font-semibold">Check the connection</h2>
      <p className="text-sm text-slate-400">These tests use a generated image or synthetic speech. They cannot see or operate your PC. The free backend may take a minute to wake up.</p>
      <input className="w-full rounded-lg border border-slate-600 bg-slate-900 p-3" type="password" autoComplete="off" aria-label="Personal access token"
        placeholder="Personal access token" readOnly={active||busy} value={token} onChange={e=>setToken(e.target.value)}/>
      <div className="flex flex-wrap gap-3">
        <button className={button} disabled={!token||busy||active} onClick={test}>Test window reading</button>
        <button className={button} disabled={!token||busy} onClick={()=>active?voice.stopMic():void voice.connect(true)}>{active?"End voice":"Test voice"}</button>
      </div>
      <p role="status">{result}</p>
      {voice.state.connecting&&<p>Connecting to Gemini…</p>}
      {voice.state.lastWarning&&<p role="alert">{voice.state.lastWarning}</p>}
      {voice.state.connected&&<>
        <p>Microphone off · {voice.state.activity} {voice.state.heardAudio?"· Reply audio received":""}</p>
        <div className="flex flex-wrap gap-2">
          <button className={button} onClick={()=>void voice.playSample("conversation")}>1 · Remember mango and add 3 + 4</button>
          <button className={button} onClick={()=>void voice.playSample("followup")}>2 · Recall the word</button>
        </div>
      </>}
      <div aria-live="polite">{voice.state.lines.map((l,i)=><p key={i}>{l}</p>)}</div>
    </section>
  </main>
}
