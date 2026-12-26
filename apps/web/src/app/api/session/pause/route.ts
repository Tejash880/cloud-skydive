import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { sessionId?: string };
  const orchestrator = process.env.ORCHESTRATOR_INTERNAL_URL;

  if (orchestrator && body.sessionId) {
    await fetch(`${orchestrator}/api/session/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: body.sessionId }),
      cache: "no-store",
    }).catch(() => undefined);
  }

  return NextResponse.json(
    { ok: true, state: "paused", sessionId: body.sessionId ?? null },
    { headers: { "Cache-Control": "no-store" } }
  );
}
