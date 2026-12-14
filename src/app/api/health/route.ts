import { NextResponse } from "next/server";
import { getAdminEmail, isGoogleOAuthConfigured } from "@/lib/auth";
import { pingDatabase } from "@/lib/db";
import { pingRedis } from "@/lib/redis";

export async function GET() {
  try {
    const [dbStatus, redisStatus] = await Promise.all([
      pingDatabase(),
      pingRedis(),
    ]);
    if (!dbStatus.ok) {
      return NextResponse.json(
        { status: "degraded", db: dbStatus.kind, redis: redisStatus },
        { status: 503 }
      );
    }
    return NextResponse.json({
      status: "ok",
      version: "0.1.0",
      environment: process.env.NODE_ENV || "development",
      db: dbStatus.kind,
      redis: redisStatus,
      googleOAuthConfigured: isGoogleOAuthConfigured(),
      secContactConfigured: Boolean(getAdminEmail()),
    });
  } catch {
    return NextResponse.json(
      { status: "degraded", db: "unavailable", redis: "unavailable" },
      { status: 503 }
    );
  }
}
