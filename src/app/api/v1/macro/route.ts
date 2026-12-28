import { NextRequest, NextResponse } from "next/server";
import { getMacroSnapshot } from "@/lib/market-data/macro";

export async function GET(request: NextRequest) {
  const mode = request.nextUrl.searchParams.get("mode");
  const start = performance.now();
  const snapshot = await getMacroSnapshot(mode === "simulated");
  const durMs = Math.round(performance.now() - start);
  const res = NextResponse.json(snapshot);
  res.headers.set("Server-Timing", `macro;dur=${durMs}`);
  res.headers.set("X-Response-Time-Ms", String(durMs));
  return res;
}
