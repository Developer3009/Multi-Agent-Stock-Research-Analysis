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
  }
}
