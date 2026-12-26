import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { mode?: string; sessionId?: string };
  const mode = body.mode ?? "ptt_lean";
  const orchestrator = process.env.ORCHESTRATOR_INTERNAL_URL;

  if (orchestrator) {
    try {
      const upstream = await fetch(`${orchestrator}/api/session/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, session_id: body.sessionId }),
        cache: "no-store",
      });
      if (upstream.ok) {
        const data = await upstream.json();
        return NextResponse.json(data, {
          headers: { "Cache-Control": "no-store, no-cache, must-revalidate, private" },
        });
      }
    } catch {
      // Fall through gracefully to interactive demo state
    }
  }

  const sessionId = body.sessionId ?? `demo_${crypto.randomUUID().slice(0, 8)}`;
  return NextResponse.json(
    {
      sessionId,
      sandbox: {
        sandboxId: `e2b-sg-${sessionId}`,
        region: "ap-southeast-1",
        template: "personal-skydive-2vcpu-4gb",
        state: "demo",
        novncUrl: null,
        rolloverMinute: 55,
      },
      voice: {
        provider:
          mode === "gemini_live_1"
            ? "google_gemini_live_1"
            : mode === "ptt_lean"
              ? "ptt_local"
              : "openai_gpt_live_1_2",
        model:
          mode === "gemini_live_1"
            ? "gemini-live-1"
            : mode === "ptt_lean"
              ? "gpt-transcribe"
              : "gpt-live-1.2",
        token: null,
        interactionId: null,
        standbyIdleSeconds: mode === "ptt_lean" ? 0 : 20,
        videoEnabled: mode === "gpt_live_1_2_video" || mode === "gemini_live_1",
        demoMode: true,
        warning: "Running in zero-cost interactive demo mode. Configure ORCHESTRATOR_INTERNAL_URL and API keys for live E2B/WebRTC.",
      },
    },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate, private" } }
  );
}
