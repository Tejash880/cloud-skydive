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
    try {
      const upstream = await fetch(`${orchestrator}/api/gate/resolve`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(req.headers.get("authorization") ? { Authorization: req.headers.get("authorization")! } : {}),
        },
        body: JSON.stringify({
          gate_id: body.gateId,
          approved: Boolean(body.approved),
          physical_click: true,
          source: "physical_browser_click",
          nonce: body.nonce ?? "",
        }),
        cache: "no-store",
      });
      const payload = await upstream.json().catch(() => ({ error: "Invalid orchestrator response" }));
      return NextResponse.json(payload, {
        status: upstream.status,
        headers: { "Cache-Control": "no-store" },
      });
    } catch {
      return NextResponse.json(
        { error: "Orchestrator unreachable; gate clearance failed closed." },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  return NextResponse.json(
    { error: "Orchestrator is not configured; gate clearance failed closed." },
    { status: 503, headers: { "Cache-Control": "no-store" } }
  );
}

