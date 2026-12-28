# My Computer for Windows

This Python companion operates one selected window on your Windows PC. It runs locally while open. It does not provision an E2B desktop, start at login, or listen for inbound connections.

## Start on this PC

1. Double-click **Start My Computer.cmd** in the prepared folder. The window opens idle.
2. Copy PERSONAL_ACCESS_TOKEN from [Render Environment](https://dashboard.render.com/web/srv-dcob76ivcj2c73fvfd20/env). Paste it in the personal token field. Never paste either provider key.
3. Try **Start voice** in Conversation only mode. For tasks, stop voice, open a regular app, choose Refresh and select its window. Use **Run task** for text or **Start voice** for conversation and spoken goals.
4. Try “Read the first heading, scroll down one page, and tell me the next heading.” Keep that window focused. The first connection can take a minute while Render wakes.
5. Inspect proposed clicks and typing before choosing **Allow once**. Use **STOP** or press Esc to halt further steps. Close the companion to clear the token from its UI.

Only supported visible windows appear, including Notepad, Paint, Chrome, Edge, Firefox and common Office apps. Minimized windows, privileged dialogs, terminal automation, passwords, arbitrary keystrokes and automatic form submission are outside this mode. Windows may refuse focus changes or capture. Voice tasks ask for a local confirmation. An individual task lasts up to 16 steps or three minutes. Voice ends after ten minutes. A step already sent cannot be undone by STOP.

## Privacy and cost

Tasks send a PNG of the selected window and your goal to the Render planner and Google Gemini on each step. Use non-sensitive material. Switching apps stops subsequent actions. Changing tabs inside the same window can change what is shared. Voice audio goes directly to Google while the microphone is active. Use headphones. The assistant can misread the screen or speech.

Leave Google AI Studio on Free tier and Render on Free. Quotas and interruptions apply. The browser [connection check](https://cloud-skydive.vercel.app/my-computer) uses synthetic data. The actual desktop controls run in the Windows app.

## Other Windows installations

Use 64-bit Python 3.14 with Tcl/Tk. From this folder run `python -m pip install --target lib -r requirements.txt`, then `python "My Computer.pyw"`. Run the offline checks with `python -m unittest -v test_companion test_voice`.
