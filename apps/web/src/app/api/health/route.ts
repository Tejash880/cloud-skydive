import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      service: "cloud-skydive-web",
      region: process.env.CLOUD_SKYDIVE_REGION ?? "ap-southeast-1",
      orchestratorConfigured: Boolean(process.env.ORCHESTRATOR_INTERNAL_URL),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
