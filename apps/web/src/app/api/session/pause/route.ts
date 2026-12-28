import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { sessionId?: string };
  const orchestrator = process.env.ORCHESTRATOR_INTERNAL_URL;

  if (!orchestrator || !body.sessionId) {
    return NextResponse.json({ error: "Session or orchestrator is missing" }, { status: 400 });
  }
  try {
    const upstream = await fetch(`${orchestrator}/api/session/pause`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(req.headers.get("authorization") ? { Authorization: req.headers.get("authorization")! } : {}),
      },
      body: JSON.stringify({ session_id: body.sessionId }),
      cache: "no-store",
    });
    return NextResponse.json(await upstream.json(), {
      status: upstream.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Orchestrator unreachable; pause not confirmed" }, {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }
}

