import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    gateId?: string;
    approved?: boolean;
    physicalClick?: boolean;
    nonce?: string;
  };

  if (body.physicalClick !== true) {
    return NextResponse.json(
      { error: "Rejected: MCP calls and automated scripts cannot clear a Reviewing Gate." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const orchestrator = process.env.ORCHESTRATOR_INTERNAL_URL;
  if (orchestrator && body.gateId) {
    const upstream = await fetch(`${orchestrator}/api/gate/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gate_id: body.gateId,
        approved: Boolean(body.approved),
        physical_click: true,
        source: "physical_browser_click",
        nonce: body.nonce ?? "",
      }),
      cache: "no-store",
    });
    if (upstream.ok) {
      return NextResponse.json(await upstream.json(), {
        headers: { "Cache-Control": "no-store" },
      });
    }
  }

  return NextResponse.json(
    {
      ok: true,
      gateId: body.gateId,
      status: body.approved ? "APPROVED" : "DENIED",
      clearanceSource: "physical_browser_click",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
