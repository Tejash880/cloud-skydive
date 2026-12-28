"""Exercise the full native voice loop without an audio device or a provider connection."""
import asyncio
import base64
import json
import sys
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import assistant_core as core


class FakeLive:
    def __init__(self):
        self.incoming=asyncio.Queue()
        self.outgoing=[]
    async def __aenter__(self):
        return self
    async def __aexit__(self,*args):
        return False
    async def send(self,s):
        self.outgoing.append(json.loads(s))
    async def recv(self):
        return await self.incoming.get()
    def push(self,kind,**event):
        self.incoming.put_nowait(json.dumps(dict(event_type=kind,**event)))


class TestVoice(unittest.IsolatedAsyncioTestCase):
    async def test_spoken_command_and_conversation(self):
        class Stream:
            def __init__(self,callback,**kwargs):
                self.callback=callback
                self.closed=False
            def __enter__(self):
                streams.append(self)
                return self
            def __exit__(self,*args):
                self.closed=True

        streams=[]
        ws=FakeLive()
        ws.push("interaction.connected")
        mic=SimpleNamespace(RawInputStream=Stream,RawOutputStream=Stream)
        cancel=threading.Event()
        calls=[]
        def desktop(goal):
            calls.append(goal)
            return True,"Heading visible"
        log=[]
        auth={"token":"test","interactionId":"sandbox"}
        with patch.dict(sys.modules,sounddevice=mic), patch("websockets.asyncio.client.connect",return_value=ws), \
             patch.object(core,"wake"), patch.object(core,"request",return_value=auth):
            task=asyncio.create_task(core.conversation("test",cancel,log.append,desktop))
            async with asyncio.timeout(5):
                while len(streams)<2:
                    if task.done():task.result()
                    await asyncio.sleep(.01)
                streams[1].callback(bytes([1,2])*1600,1600,None,None)
                ws.push("output.transcript.start",transcript_id="id",source="user")
                ws.push("output.transcript.delta",transcript_id="id",text="Good morning")
                ws.push("output.transcript.stop",transcript_id="id")
                ws.push("output.audio.append",data=base64.b64encode(bytes([1,2])*64).decode())
                for _ in range(2):
                    ws.push("function_call",call_id="a",name="desktop_task",arguments={"goal":"Read the heading"})
                while len(ws.outgoing)<3:
                    if task.done():task.result()
                    await asyncio.sleep(.01)
                out=bytearray(256)
                streams[0].callback(out,128,None,None)
                self.assertEqual(out,bytes([1,2])*64+bytes(128))
                self.assertEqual(calls,["Read the heading"])
                self.assertIn("You   Good morning",log)
                self.assertEqual({e["event_type"] for e in ws.outgoing},
                                 {"interaction.connect","input.audio.append","function_result"})
                cancel.set()
                await task
                self.assertTrue(all(s.closed for s in streams))


if __name__=="__main__":
    unittest.main()
