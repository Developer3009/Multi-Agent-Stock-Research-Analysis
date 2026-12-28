import { NextRequest, NextResponse } from "next/server";
import { countResearchSnapshots, listAppliedMigrations, pingDatabase } from "@/lib/db";
import { getProviderHealthSnapshot } from "@/lib/market-data/contracts";
import { isCircuitOpen } from "@/lib/market-data/provider";
import { pingRedis } from "@/lib/redis";
import { MODEL_ROUTING_TABLE } from "@/lib/agents/model-router";

export async function GET(request: NextRequest) {
  void request;
  const [dbPing, redisStatus, snapshotCount, migrations] = await Promise.all([
    pingDatabase(),
    pingRedis(),
    countResearchSnapshots().catch(() => 0),
    listAppliedMigrations().catch(() => []),
  ]);

  const providers = getProviderHealthSnapshot().map((p) => ({
    ...p,
    circuitBreakerOpen: isCircuitOpen(p.provider),
  }));

  return NextResponse.json({
    updatedAt: new Date().toISOString(),
    database: dbPing,
    redis: redisStatus,
    snapshotCount,
    migrationsApplied: migrations.length,
    migrations,
    providers,
    modelRouting: Object.values(MODEL_ROUTING_TABLE),
  });
}
