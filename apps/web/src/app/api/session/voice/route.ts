import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const base = process.env.ORCHESTRATOR_INTERNAL_URL;
  const auth = req.headers.get("authorization");
  const body = await req.json().catch(() => null);
  if (!base || !auth || typeof body?.sessionId !== "string")
    return NextResponse.json({detail:"Start a personal session first."}, {status:400});
  try {
    const res = await fetch(`${base}/api/session/voice`, {
      method:"POST", cache:"no-store",
      headers:{"Content-Type":"application/json", Authorization:auth},
      body:JSON.stringify({session_id:body.sessionId}),
    });
    return NextResponse.json(await res.json(), {
      status:res.status, headers:{"Cache-Control":"no-store, private"},
    });
  } catch {
    return NextResponse.json({detail:"Voice service unreachable."}, {status:502});
  }
}
