import { NextResponse } from "next/server";
import { getProviderStatus } from "@/lib/market-data/provider";

export async function GET() {
  return NextResponse.json(await getProviderStatus());
}
