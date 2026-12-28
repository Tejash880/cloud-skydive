"""Outbound-only requests. Authentication lives in memory for the current session."""
import asyncio
import base64
import json
import queue
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent/"lib"))
import window_control as windows
from window_control import Halt

BASE="https://cloud-skydive-orchestrator.onrender.com"
LIVE="wss://generativelanguage.googleapis.com/v1beta/interactions/live"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None


def request(path,token,body=None):
    if path not in ("/health","/api/windows/plan","/api/windows/voice"):
        raise Halt("Unsupported endpoint.")
    headers={"Content-Type":"application/json"}
    if body is not None:
        headers["Authorization"]="Bearer "+token
    req=urllib.request.Request(BASE+path,data=None if body is None else json.dumps(body).encode(),headers=headers)
    try:
        with urllib.request.build_opener(NoRedirect).open(req,timeout=25) as r:
            return json.load(r)
    except urllib.error.HTTPError as exc:
        if exc.code in (401,403):
            raise Halt("Check your Render personal token.") from None
        if exc.code==429:
            raise Halt("Free quota reached. Try later.") from None
        raise Halt("Free service unavailable (HTTP %s). Retry later."%exc.code) from None
    except Exception:
        raise Halt("Free service unreachable. Check the connection.") from None


def wake(cancel):
    for _ in range(4):
        if cancel.is_set():
            raise Halt("Stopped.")
        try:
            if request("/health","").get("windows")=="window-v1":
                return
        except Halt:
            pass
        if cancel.wait(3):
            break
    raise Halt("Service still waking up. Please try again.")


def task(target,goal,token,cancel,log,confirm,focus,*,adapter=windows,plan=request,delay=1.1):
    started=time.monotonic()
    history=[]
    previous=None
    repeats=0
    def stopped():
        return cancel.is_set() or time.monotonic()-started>=180
    def guard():
        if stopped():
            raise Halt("Task stopped or time limit reached.")
    guard()
    focus(target)
    for number in range(1,17):
        guard()
        shot,rect,size,preview=adapter.capture(target)
        guard()
        log(f"{number:02d}   Checking the selected window…")
        reply=plan("/api/windows/plan",token,{"goal":goal,"screen":shot,"history":list(history)})
        guard()
        if adapter.geometry(target)!=rect:
            raise Halt("The window moved. Start a new task.")
        reason=str(reply.get("reason",""))[:240]
        op=reply.get("action")
        if op=="done" and reason:
            return reason
        if op=="blocked":
            raise Halt(reason or "Manual control needed.")
        if op=="wait":
            step=("wait",None,"")
        else:
            step=adapter.translate(reply,size)
        repeats=repeats+1 if step==previous else 1
        previous=step
        if repeats>(3 if op in {"wait","scroll"} else 1):
            raise Halt("Stopped a repeated step.")
        approved=False
        if op in ("click","type"):
            if not confirm(target,step,preview,reason):
                raise Halt("Step declined.")
            guard()
            focus(target)
            guard()
            # Re-read after the user has inspected the target and prevent stale input.
            new_shot,new_rect,new_size,_=adapter.capture(target)
            if (new_rect,new_size)!=(rect,size) or new_shot!=shot:
                raise Halt("The window changed during review. Retry on a stable screen.")
            approved=True
        if op!="wait":
            guard()
            adapter.perform(target,rect,size,step,approved,stopped)
        history.append(f"{op} {step[2] if op=='scroll' else ''} {reason}"[:180])
        log(history[-1])
        if cancel.wait(delay):
            raise Halt("Stopped.")
    raise Halt("Reached 16 steps. Check the window before continuing.")


async def conversation(token,cancel,log,desktop):
    import sounddevice as sd
    from websockets.asyncio.client import connect
    await asyncio.to_thread(wake,cancel)
    auth=await asyncio.to_thread(request,"/api/windows/voice",token,{})
    if cancel.is_set():
        return
    url=LIVE+"?auth_token="+urllib.parse.quote(auth["token"],safe="")
    async with connect(url,open_timeout=15,close_timeout=2,max_size=2000000) as ws:
        async def send(event):
            await ws.send(json.dumps(event))
        await send({"event_type":"interaction.connect","id":auth["interactionId"]})
        connected=await asyncio.wait_for(ws.recv(),timeout=15)
        if json.loads(connected).get("event_type")!="interaction.connected":
            raise Halt("Gemini Live could not connect.")
        if cancel.is_set():
            return
        captured=queue.Queue(maxsize=10)
        playback=bytearray()
        import threading
        lock=threading.Lock()
        def record(data,frames,timing,status):
            if not cancel.is_set() and not captured.full():
                captured.put_nowait(bytes(data) if not playback else bytes(len(data)))
        def play(out,frames,timing,status):
            with lock:
                length=min(len(playback),len(out))
                out[:]=bytes(playback[:length])+bytes(len(out)-length)
                del playback[:length]
        async def transmit():
            while not cancel.is_set():
                if captured.empty():
                    await asyncio.sleep(.02)
                    continue
                chunk=captured.get_nowait()
                await send({"event_type":"input.audio.append","data":base64.b64encode(chunk).decode()})
        pending=set()
        seen=set()
        async def tool(event):
            args=event.get("arguments") or {}
            goal=args.get("goal","") if isinstance(args,dict) else ""
            result="Desktop control unavailable."
            ok=False
            if event.get("name")=="desktop_task" and isinstance(goal,str) and 0<len(goal)<=1500:
                ok,result=await asyncio.to_thread(desktop,goal)
            if not cancel.is_set():
                await send({"event_type":"function_result","name":event.get("name"),
                            "call_id":event["call_id"],"is_error":not ok,"result":{"message":result}})
        turns={}
        started=time.monotonic()
        with sd.RawOutputStream(channels=1,dtype="int16",samplerate=24000,callback=play), \
             sd.RawInputStream(channels=1,dtype="int16",samplerate=16000,blocksize=1600,callback=record):
            log("MIC ON   Speaking with Gemini Live. Stop ends voice and tasks.")
            sender=asyncio.create_task(transmit())
            try:
                while not cancel.is_set() and time.monotonic()-started<600:
                    if sender.done():
                        sender.result()
                    try:
                        e=json.loads(await asyncio.wait_for(ws.recv(),timeout=.25))
                    except asyncio.TimeoutError:
                        continue
                    kind=e.get("event_type")
                    if kind=="output.audio.append":
                        with lock:
                            playback.extend(base64.b64decode(e["data"]))
                    elif kind=="function_call" and e.get("call_id") not in seen:
                        seen.add(e["call_id"])
                        item=asyncio.create_task(tool(e))
                        pending.add(item)
                        item.add_done_callback(pending.discard)
                    elif kind=="output.transcript.start":
                        turns[e["transcript_id"]]=[e.get("source","model"),""]
                    elif kind=="output.transcript.delta" and e.get("transcription_type")!="interim":
                        turns.setdefault(e["transcript_id"],[e.get("source","model"),""])[1]+=e.get("text","")
                    elif kind=="output.transcript.stop":
                        source,text=turns.pop(e["transcript_id"],["",""])
                        if text:
                            log(("You   " if source=="user" else "Gemini   ")+text[:800])
                            if source=="user" and text.lower().strip(" .!") in ("stop","abort","cancel"):
                                cancel.set()
                    elif kind in ("interaction.requires_reconnection","error","interaction.failed"):
                        raise Halt("Voice ended. Reconnect to continue.")
            finally:
                cancel.set()
                sender.cancel()
                for item in list(pending):
                    item.cancel()
                await asyncio.gather(sender,*pending,return_exceptions=True)
