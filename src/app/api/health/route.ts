import { NextResponse } from "next/server";
import { getHealthStatus } from "@/lib/env";

export async function GET() {
  const health = getHealthStatus();
  return NextResponse.json(
    {
      status: "ok",
      ...health,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
