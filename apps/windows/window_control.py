"""Local window operations. No network listener, clipboard, arbitrary keys or shell."""
import base64
import ctypes as C
import io
import os
import re
from ctypes import wintypes as W
from dataclasses import dataclass

from PIL import Image, ImageGrab

user = C.WinDLL("user32", use_last_error=True)
kernel = C.WinDLL("kernel32", use_last_error=True)
try:
    user.SetProcessDpiAwarenessContext(C.c_void_p(-4))
except AttributeError:
    user.SetProcessDPIAware()

# Limit input to normal, visible applications. Never automate a terminal or a
# password manager. Only the selected window is eligible for image capture.
APPS = {"notepad.exe", "calculatorapp.exe", "mspaint.exe", "chrome.exe",
        "firefox.exe", "msedge.exe", "winword.exe", "excel.exe", "powerpnt.exe",
        "wordpad.exe", "acrord32.exe", "soffice.bin", "brave.exe"}
PRIVATE = re.compile(r"password|passkey|sign in|payment|billing|banking|security|"
                     r"api keys?|cloud skydive|credentials|remote desktop|private key|"
                     r"incognito|inprivate|private browsing|card number", re.I)


class Halt(Exception):
    pass


def api(dll, name, result, *types):
    f = getattr(dll, name)
    f.restype, f.argtypes = result, types
    return f


foreground = api(user, "GetForegroundWindow", W.HWND)
activate = api(user, "SetForegroundWindow", W.BOOL, W.HWND)
visible = api(user, "IsWindowVisible", W.BOOL, W.HWND)
minimized = api(user, "IsIconic", W.BOOL, W.HWND)
get_pid = api(user,"GetWindowThreadProcessId",W.DWORD,W.HWND,C.POINTER(W.DWORD))
get_title = api(user,"GetWindowTextW",C.c_int,W.HWND,W.LPWSTR,C.c_int)
get_rect = api(user,"GetWindowRect",W.BOOL,W.HWND,C.POINTER(W.RECT))
open_process = api(kernel,"OpenProcess", W.HANDLE, W.DWORD, W.BOOL, W.DWORD)
image_name = api(kernel,"QueryFullProcessImageNameW",W.BOOL,W.HANDLE,W.DWORD,W.LPWSTR,C.POINTER(W.DWORD))
close_process = api(kernel,"CloseHandle",W.BOOL,W.HANDLE)
window_at = api(user,"WindowFromPoint",W.HWND,W.POINT)
root_window = api(user,"GetAncestor",W.HWND,W.HWND,W.UINT)
move_mouse = api(user,"SetCursorPos",W.BOOL,C.c_int,C.c_int)
key_state = api(user,"GetAsyncKeyState",C.c_short,C.c_int)


@dataclass(frozen=True)
class Target:
    hwnd: int
    pid: int
    app: str
    title: str


def describe(hwnd):
    if not hwnd or not visible(hwnd) or minimized(hwnd):
        return None
    pid = W.DWORD()
    get_pid(hwnd, C.byref(pid))
    if pid.value == os.getpid():
        return None
    proc = open_process(0x1000, False, pid.value)
    if not proc:
        return None
    name, size = C.create_unicode_buffer(4096), W.DWORD(4096)
    try:
        if not image_name(proc, 0, name, C.byref(size)):
            return None
    finally:
        close_process(proc)
    exe = os.path.basename(name.value).lower()
    if exe not in APPS:
        return None
    title = C.create_unicode_buffer(512)
    get_title(hwnd, title, 512)
    if not title.value or PRIVATE.search(title.value):
        return None
    return Target(hwnd, pid.value, exe, title.value)


def choices():
    targets = []
    @C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)
    def each(hwnd, _):
        t = describe(hwnd)
        if t:
            targets.append(t)
        return True
    user.EnumWindows(each, 0)
    return targets


def geometry(t):
    current = describe(t.hwnd)
    if not current or (current.pid,current.app)!=(t.pid,t.app) or foreground()!=t.hwnd:
        raise Halt("The selected app lost focus or became unavailable.")
    rect = W.RECT()
    if not get_rect(t.hwnd, C.byref(rect)):
        raise Halt("Window position unavailable.")
    return rect.left,rect.top,rect.right-rect.left,rect.bottom-rect.top


def encode_image(image):
    width,height=image.size
    if min(width,height)<80 or max(width,height)>8500:
        raise Halt("Resize the app window and try again.")
    scale=min(1280/width,800/height)
    size=round(width*scale),round(height*scale)
    framed=Image.new("RGB",(1280,800),"#141922")
    framed.paste(image.resize(size, Image.Resampling.LANCZOS))
    buffer=io.BytesIO()
    framed.save(buffer,format="PNG")
    data=base64.b64encode(buffer.getvalue()).decode("ascii")
    if len(data)>3900000:
        raise Halt("The capture is too large. Use a smaller window.")
    return data,size,framed


def capture(t):
    rect=geometry(t)
    image=ImageGrab.grab(window=t.hwnd)
    if geometry(t)!=rect or max(abs(image.width-rect[2]),abs(image.height-rect[3]))>20:
        raise Halt("Window geometry changed. Please retry.")
    if max(hi-lo for lo,hi in image.getextrema()) < 5:
        raise Halt("The app could not be captured safely.")
    data,size,preview=encode_image(image)
    return data,rect,size,preview


class Mouse(C.Structure):
    _fields_=[("x",W.LONG),("y",W.LONG),("data",W.DWORD),("flags",W.DWORD),
              ("time",W.DWORD),("extra",C.c_size_t)]


class Key(C.Structure):
    _fields_=[("key",W.WORD),("scan",W.WORD),("flags",W.DWORD),
              ("time",W.DWORD),("extra",C.c_size_t)]


class Body(C.Union):
    _fields_=[("mouse",Mouse),("key",Key)]


class Input(C.Structure):
    _fields_=[("kind",W.DWORD),("body",Body)]


send_input=api(user,"SendInput", W.UINT, W.UINT,C.POINTER(Input),C.c_int)


def translate(plan,size):
    op=plan.get("action")
    if op=="scroll" and plan.get("direction") in ("up","down"):
        return op,(size[0]//2, 2*size[1]//3),plan["direction"]
    if op=="click":
        x,y=plan.get("x"),plan.get("y")
        if type(x) is int and type(y) is int and 3<=x<size[0]-3 and 35<=y<size[1]-3:
            return op,(x,y),""
    if op=="type":
        text=plan.get("text")
        if isinstance(text,str) and text.isprintable() and 0<len(text)<=300 and not re.search(r"[:/\\@]",text):
            return op,None,text
    raise Halt("This step needs manual control.")


def perform(t,rect,size,step,authorized,stopped):
    op,point,value=step
    if op not in {"scroll","click","type"} or (op!="scroll" and not authorized):
        raise Halt("Manual approval required.")
    def check():
        if stopped() or geometry(t)!=rect:
            raise Halt("Stopped before input.")
        if any(key_state(k)&0x8000 for k in (1,2,16,17,18,91,92,27)):
            raise Halt("Release the mouse and modifier keys, then retry.")
    check()
    left,top,width,height=rect
    if point:
        x=left+round(point[0]*width/size[0])
        y=top+round(point[1]*height/size[1])
        def verify_hit():
            if root_window(window_at(W.POINT(x,y)),2)!=t.hwnd:
                raise Halt("Something is covering the target.")
        verify_hit()
        if not move_mouse(x,y):
            raise Halt("Windows declined pointer movement.")
        check()
        verify_hit()
    if op=="click":
        events=[Input(0,Body(mouse=Mouse(0,0,0,f))) for f in (2,4)]
    elif op=="scroll":
        events=[Input(0,Body(mouse=Mouse(0,0,360 if value=="up" else -360,0x800)))]
    else:
        # Unicode characters only. No general-purpose keystroke interpreter.
        raw=value.encode("utf-16-le")
        events=[Input(1,Body(key=Key(0,int.from_bytes(raw[i:i+2],"little"),flag)))
                for i in range(0,len(raw),2) for flag in (4,6)]
    check()
    arr=(Input*len(events))(*events)
    if send_input(len(arr),arr,C.sizeof(Input))!=len(arr):
        raise Halt("Windows declined input. Check the selected window.")
