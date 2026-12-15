export async function register(): Promise<void> {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { getJwtAuthSecret } = await import("@/lib/jwt");
    const { resolveSessionTtlDays } = await import("@/lib/auth");
    getJwtAuthSecret();
    resolveSessionTtlDays();

    if (!process.env.DATABASE_URL?.trim() && !process.env.STOCKMIND_DB_PATH?.trim()) {
      throw new Error(
        "DATABASE_URL is required in production (local SQLite fallback is disabled on ephemeral filesystems)."
      );
    }
    if (!process.env.REDIS_URL?.trim()) {
      console.warn(
        "[startup] REDIS_URL is not configured in production; rate limiting will use per-instance memory."
      );
    }
  }
}
