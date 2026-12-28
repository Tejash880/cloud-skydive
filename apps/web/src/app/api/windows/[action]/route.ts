import { NextRequest, NextResponse } from "next/server";

export async function POST(req:NextRequest, context:{params:Promise<{action:string}>}) {
  const {action}=await context.params;
  const base=process.env.ORCHESTRATOR_INTERNAL_URL;
  const auth=req.headers.get("authorization");
  if (!base || !auth || !["voice","plan"].includes(action))
    return NextResponse.json({detail:"Personal access required."},{status:401});
  try {
    const response=await fetch(`${base}/api/windows/${action}`,{
      method:"POST",cache:"no-store",headers:{"Content-Type":"application/json",Authorization:auth},
      body:action==="plan"?await req.text():"{}"
    });
    return NextResponse.json(await response.json(),{status:response.status,headers:{"Cache-Control":"no-store, private"}});
  } catch {
    return NextResponse.json({detail:"The free service may be waking up. Retry in a minute."},{status:503});
  }
}
