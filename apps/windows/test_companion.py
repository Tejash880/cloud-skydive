"""Offline tests use in-memory disposable windows and mocked Windows input."""
import base64
import io
import threading
import unittest
from unittest.mock import Mock, patch

import assistant_core as core
import window_control as w
from PIL import Image, ImageDraw


class DisposableWindow:
    translate=staticmethod(w.translate)
    def __init__(self):
        self.page=0
        self.geometry=lambda t:(12,200,900,600)
        self.events=[]
    def capture(self,target):
        image=Image.new("RGB",(900,600),"white")
        ImageDraw.Draw(image).text((100,100),f"Only test window, page {self.page}",fill="black")
        shot,size,preview=w.encode_image(image)
        return shot,self.geometry(target),size,preview
    def perform(self,t,rect,size,step,approved,stopped):
        if not stopped():
            self.events.append((step,approved))
            self.page+=1


class Tests(unittest.TestCase):
    def setUp(self):
        self.window=DisposableWindow()
        self.cancel=threading.Event()
        self.plans=Mock()
        self.confirm=Mock(return_value=True)

    def task(self):
        return core.task("fixture","Read heading","test",self.cancel,lambda t:None,
            self.confirm,lambda t:None,adapter=self.window,plan=self.plans,delay=0)

    def test_steps(self):
        self.plans.side_effect=[dict(action="scroll",direction="down"),dict(action="click",x=201,y=100),
            dict(action="type",text="apple"),dict(action="done",reason="Verified")]
        self.assertEqual(self.task(),"Verified")
        self.assertEqual(len(self.window.events),3)
        self.assertEqual(self.confirm.call_count,2)
        screens=[c.args[2]["screen"] for c in self.plans.call_args_list]
        self.assertEqual(len(set(screens)),4)
        self.assertEqual(Image.open(io.BytesIO(base64.b64decode(screens[0]))).size,(1280,800))

    def test_no_input_after_decline(self):
        self.confirm.return_value=False
        self.plans.return_value=dict(action="click",x=201,y=100)
        with self.assertRaises(w.Halt):self.task()
        self.assertFalse(self.window.events)

    def test_stop_during_planning(self):
        def stop(*a):
            self.cancel.set()
            return dict(action="scroll",direction="up")
        self.plans.side_effect=stop
        with self.assertRaises(w.Halt):self.task()
        self.assertFalse(self.window.events)

    def test_moved_target(self):
        def change(*a):
            self.window.page+=1
            return True
        self.confirm.side_effect=change
        self.plans.return_value=dict(action="click",x=120,y=200)
        with self.assertRaises(w.Halt):self.task()
        self.assertFalse(self.window.events)

    def test_bad_input(self):
        for a in [dict(action="type",text="\n"),dict(action="key",key="Enter"),dict(action="type",text="a:b"),
                  dict(action="click",x=940,y=70),dict(action="click",x=2,y=5),dict(action="scroll",direction="end")]:
            with self.assertRaises(w.Halt):w.translate(a,(900,600))

    def test_focus_and_permission(self):
        t=w.Target(1,2,"notepad.exe","test")
        with patch.object(w,"foreground",return_value=6),patch.object(w,"describe",return_value=t):
            with self.assertRaises(w.Halt):w.geometry(t)
        with self.assertRaises(w.Halt):w.perform(t,(),(),("type",None,"a"),False,lambda:False)

    def test_local_input_translation(self):
        with patch.object(w,"geometry",return_value=(0,0,900,600)),patch.object(w,"key_state",return_value=0), \
             patch.object(w,"send_input",side_effect=lambda count,*args:count) as send:
            w.perform(None,(0,0,900,600),(900,600),("type",None,"hello"),True,lambda:False)
            self.assertEqual(send.call_args.args[0],10)
            with self.assertRaises(w.Halt):
                w.perform(None,(0,0,900,600),(900,600),("type",None,"a"),True,lambda:True)
            self.assertEqual(send.call_count,1)


if __name__=="__main__":
    unittest.main()
