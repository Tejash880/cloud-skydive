import { NextRequest, NextResponse } from "next/server";
import { estimateMonthlyCost, STACK_SPECS, type StackId } from "@cloud-skydive/shared";

export async function GET(req: NextRequest) {
  const stackParam = (req.nextUrl.searchParams.get("stack") ?? "blended") as StackId;
  const hours = Number(req.nextUrl.searchParams.get("hours") ?? "40");
  const pttShare = Number(req.nextUrl.searchParams.get("pttShare") ?? "0.8");

  return NextResponse.json({
    estimate: estimateMonthlyCost(stackParam, Number.isFinite(hours) ? hours : 40, Number.isFinite(pttShare) ? pttShare : 0.8),
    stacks: STACK_SPECS,
  });
}
