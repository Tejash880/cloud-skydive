import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { mode?: string; sessionId?: string };
  const mode = body.mode ?? "ptt_lean";
  const orchestrator = process.env.ORCHESTRATOR_INTERNAL_URL;
  if (!orchestrator) {
    return NextResponse.json({ error: "Orchestrator URL is not configured" }, { status: 503 });
  }

  try {
    // A cold free instance may return an HTML 502 page. Retry only health
    // reads, never a POST that could already have created a desktop.
    let awake = false;
    const until = Date.now() + 49000;
    while (Date.now() < until && !req.signal.aborted) {
      try {
        const health = await fetch(`${orchestrator}/health`, {
          cache:"no-store", signal:AbortSignal.timeout(6500),
        });
        if (health.ok && (await health.json()).ok === true) { awake = true; break; }
      } catch { /* still waking */ }
      await new Promise(resolve => setTimeout(resolve, 2300));
    }
    if (!awake || req.signal.aborted)
      return NextResponse.json({detail:"The free service is waking up. Try Start session again in a moment."}, {status:503});
    const upstream = await fetch(`${orchestrator}/api/session/start`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(req.headers.get("authorization") ? { Authorization: req.headers.get("authorization")! } : {}),
      },
      body: JSON.stringify({ mode, session_id: body.sessionId }),
      cache: "no-store",
    });
    const data = await upstream.json().catch(() => null);
    if (!data) return NextResponse.json({detail:"Could not confirm desktop startup. Check the session before retrying."}, {status:502});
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

