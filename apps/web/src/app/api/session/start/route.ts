import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { mode?: string; sessionId?: string };
  const mode = body.mode ?? "ptt_lean";
  const orchestrator = process.env.ORCHESTRATOR_INTERNAL_URL;
  if (!orchestrator) {
    return NextResponse.json({ error: "Orchestrator URL is not configured" }, { status: 503 });
  }

  try {
    const upstream = await fetch(`${orchestrator}/api/session/start`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(req.headers.get("authorization") ? { Authorization: req.headers.get("authorization")! } : {}),
      },
      body: JSON.stringify({ mode, session_id: body.sessionId }),
      cache: "no-store",
    });
    const data = await upstream.json().catch(() => ({ error: "Invalid orchestrator response" }));
    return NextResponse.json(data, {
      status: upstream.status,
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate, private" },
    });
  } catch {
    return NextResponse.json(
      { error: "Orchestrator unreachable. Retry after the free service wakes up." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}

