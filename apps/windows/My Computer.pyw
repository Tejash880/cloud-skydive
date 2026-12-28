"""Cloud Skydive for Windows. Start manually, choose a visible app, stop at any time."""
import os
import asyncio
import queue
import subprocess
import threading
import tkinter as tk
from tkinter import ttk, messagebox, scrolledtext
from pathlib import Path

import assistant_core as core
import window_control as win
from PIL import ImageTk,ImageDraw

BG="#0a1323"
PANEL="#15243b"
TEXT="#e6eef9"
MUTED="#aac0d7"
ACCENT="#61e2dc"


class App:
    def __init__(self,root):
        self.root=root
        root.title("Cloud Skydive   ·   My Computer")
        root.geometry("640x690")
        root.minsize(545,580)
        root.configure(bg=BG)
        root.option_add("*Font","{Segoe UI} 10")
        self.bus=queue.Queue()
        self.cancel=threading.Event()
        self.active=False
        self.review=None
        self.lock=threading.Lock()
        self.targets=[]
        self.selected=None
        page=tk.Frame(root,bg=BG)
        page.pack(fill="both",expand=True,padx=24,pady=16)

        def label(text,fg=MUTED,font=("Segoe UI",10)):
            obj=tk.Label(page,text=text,fg=fg,bg=BG,font=font,anchor="w",justify="left",wraplength=550)
            obj.pack(fill="x",pady=(5,3))
            return obj
        def row():
            f=tk.Frame(page,bg=BG)
            f.pack(fill="x",pady=4)
            return f
        def button(parent,text,action,color=PANEL,fg=TEXT):
            b=tk.Button(parent,text=text,bg=color,fg=fg,activebackground=ACCENT,
                        relief="flat",command=action,padx=10,pady=6,cursor="hand2")
            b.pack(side="left",padx=(0,7))
            return b

        label("CLOUD SKYDIVE    /    WINDOWS",ACCENT,("Segoe UI",9,"bold"))
        label("My Computer",TEXT,("Segoe UI",21,"bold"))
        label("Personal token from Render   ·   Kept only in memory")
        self.token=tk.Entry(page,show="●",bg=PANEL,fg=TEXT,insertbackground=TEXT,relief="flat")
        self.token.pack(fill="x",ipady=6)
        label("Choose one visible window. Restore minimized apps before refreshing.")
        r=row()
        self.picker=ttk.Combobox(r,state="readonly",width=40)
        self.picker.pack(side="left",fill="x",expand=True,ipady=4,padx=(0,8))
        self.refreshBtn=button(r,"Refresh",self.refresh)
        r=row()
        self.openers=[button(r,"Open "+name,lambda f=exe:self.launch(f)) for name,exe in
                      [("Notepad","notepad.exe"),("Calculator","calc.exe"),("Paint","mspaint.exe")]]
        label("Task   ·   Try “Read the heading, scroll down and summarize the next section.”")
        self.goal=tk.Text(page,height=3,wrap="word",bg=PANEL,fg=TEXT,insertbackground=TEXT,
                          relief="flat",padx=8,pady=6)
        self.goal.pack(fill="x")
        label("Run shares images of the selected window with Render and Google. Voice sends audio to Google. Avoid sensitive content. Clicks and typing require review.",MUTED,("Segoe UI",9))
        r=row()
        self.runBtn=button(r,"Run task",lambda:self.start(False),ACCENT,BG)
        self.talkBtn=button(r,"Start voice",lambda:self.start(True),"#3157a0")
        button(r,"STOP   ·   Esc",self.stop,"#a72f47")
        self.status=label("Idle   ·   No microphone or window capture",ACCENT,("Segoe UI",10,"bold"))
        self.logbox=scrolledtext.ScrolledText(page,height=5,bg=PANEL,fg=TEXT,relief="flat",wrap="word",
                                              state="disabled",padx=10,pady=8)
        self.logbox.pack(fill="both",expand=True,pady=4)
        self.refresh()
        self.log("Voice can start without a window. Select an app first for spoken desktop tasks.")
        root.bind("<Escape>",lambda e:self.stop())
        root.protocol("WM_DELETE_WINDOW",self.close)
        root.after(60,self.tick)

    def launch(self,exe):
        if exe not in {"notepad.exe","calc.exe","mspaint.exe"} or self.active:
            return
        try:
            subprocess.Popen([str(Path(os.environ["SystemRoot"])/"System32"/exe)])
            self.root.after(1400,self.refresh)
        except OSError:
            self.log("Open the app from Start and select Refresh.")

    def refresh(self):
        if self.active:
            return
        self.targets=win.choices()
        self.picker["values"]=["Conversation only"]+[f"{t.app}   ·   {t.title[:75]}" for t in self.targets]
        self.picker.current(0)

    def log(self,msg):
        self.logbox.configure(state="normal")
        self.logbox.insert("end",msg+"\n")
        self.logbox.see("end")
        self.logbox.configure(state="disabled")

    def tick(self):
        if self.active and win.key_state(27)&0x8000 and not self.cancel.is_set():
            self.stop()
        while not self.bus.empty():
            self.bus.get_nowait()()
        self.root.after(60,self.tick)

    def ui(self,fn):
        done=threading.Event()
        value=[]
        def call():
            try:
                if not self.cancel.is_set():
                    value.append(fn())
            finally:
                done.set()
        self.bus.put(call)
        while not done.wait(.1):
            if self.cancel.is_set():
                raise win.Halt("Stopped.")
        if not value:
            raise win.Halt("Stopped.")
        return value[0]

    def note(self,text):
        def show():
            self.log(text)
            if text.startswith("MIC ON"):
                self.status.config(text="Microphone live   ·   Esc stops everything")
        self.bus.put(show)

    def focus(self,target):
        if not self.ui(lambda:win.foreground()==target.hwnd or win.activate(target.hwnd)):
            self.note("Select your chosen window now. Waiting up to five seconds.")
        for _ in range(50):
            if self.cancel.wait(.1):
                raise win.Halt("Stopped.")
            if win.foreground()==target.hwnd:
                return
        raise win.Halt("Could not focus the selected app.")

    def ask(self,target,step,preview,reason):
        def dialog():
            box=tk.Toplevel(self.root)
            self.review=box
            box.title("Review one action")
            box.attributes("-topmost",True)
            box.configure(bg=BG)
            op,point,text=step
            answer=[False]
            image=preview.copy()
            if point:
                x,y=point
                ImageDraw.Draw(image).ellipse((x-18,y-18,x+18,y+18),outline="#ff3059",width=6)
            image.thumbnail((690,430))
            picture=ImageTk.PhotoImage(image)
            tk.Label(box,image=picture,bg=BG).pack(padx=12,pady=10)
            prompt=("Click the red circle" if op=="click" else "Type "+repr(text))
            tk.Label(box,text=f"{target.app}   ·   {prompt}\n{reason}",fg=TEXT,bg=BG,
                     wraplength=640,justify="left").pack(padx=12,pady=8)
            def approve():
                answer[0]=True
                box.destroy()
            tk.Button(box,text="Decline",command=box.destroy,padx=12).pack(side="left",padx=12,pady=12)
            tk.Button(box,text="Allow once",command=approve,bg=ACCENT,padx=12).pack(side="right",padx=12,pady=12)
            box.bind("<Escape>",lambda e:box.destroy())
            box.after(45000,box.destroy)
            box.grab_set()
            self.root.wait_window(box)
            self.review=None
            return answer[0]
        return self.ui(dialog)

    def start(self,voice):
        if self.active:
            return
        token=self.token.get().strip()
        goal=self.goal.get("1.0","end").strip()
        index=self.picker.current()-1
        target=self.targets[index] if index>=0 else None
        if not token or (not voice and (not target or not goal or len(goal)>1500)):
            self.log("Enter the personal token. For a task, choose a window and enter 1–1500 characters.")
            return
        self.cancel=threading.Event()
        self.active=True
        self.status.config(text="Connecting   ·   Esc stops everything")
        self.picker.configure(state="disabled")
        for b in [self.runBtn,self.talkBtn,self.refreshBtn,*self.openers,self.token]:
            b.configure(state="disabled")
        self.log("Starting voice…" if voice else "Waking the free service…")
        def perform(text):
            if not target or self.cancel.is_set() or not self.lock.acquire(False):
                return False,"Select a window before starting voice and run only one task at a time."
            try:
                if voice and not self.ui(lambda:messagebox.askyesno("Review spoken task",
                        f"Share images of {target.title[:80]} to work on this request?\n\n{text}",default="no")):
                    return False,"User declined."
                if win.describe(target.hwnd)!=target:
                    return False,"Window changed. Refresh and select it again."
                reply=core.task(target,text,token,self.cancel,self.note,self.ask,self.focus)
                self.note(reply)
                return True,reply
            except win.Halt as e:
                self.note(str(e))
                return False,str(e)
            except Exception:
                self.note("Could not safely operate the app. Please check the window.")
                return False,"Desktop action failed."
            finally:
                self.lock.release()

        def worker():
            try:
                if voice:
                    asyncio.run(core.conversation(token,self.cancel,self.note,perform))
                else:
                    core.wake(self.cancel)
                    ok,msg=perform(goal)
                    if not ok and msg.startswith("Window changed"):
                        self.note(msg)
            except win.Halt as e:
                self.note(str(e))
            except Exception as e:
                self.note(f"Stopped ({type(e).__name__}). Check your connection, audio devices and microphone permissions.")
            finally:
                self.bus.put(self.finish)
        threading.Thread(target=worker,daemon=True).start()

    def finish(self):
        self.active=False
        self.status.config(text="Idle   ·   No microphone or window capture")
        self.picker.configure(state="readonly")
        for b in [self.runBtn,self.talkBtn,self.refreshBtn,*self.openers,self.token]:
            b.configure(state="normal")

    def stop(self):
        self.cancel.set()
        if self.review is not None:
            self.review.destroy()
        if self.active:
            self.status.config(text="Stopping   ·   No further actions")

    def close(self):
        self.stop()
        self.root.destroy()


if __name__=="__main__":
    root=tk.Tk()
    App(root)
    root.mainloop()
