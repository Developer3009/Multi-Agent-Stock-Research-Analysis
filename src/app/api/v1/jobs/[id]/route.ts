import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  getQueuedJobForUser,
  getResearchSnapshotById,
  listEvidenceClaimsForJob,
  updateQueuedJobState,
} from "@/lib/db";
import { executeQueuedResearchJob } from "@/lib/job-queue";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validate";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const { id } = await context.params;
  const job = await getQueuedJobForUser(user.id, id);
  if (!job) {
    return createApiErrorResponse({
      status: 404,
      code: "not_found",
      message: "Job not found.",
    });
  }

  const [snapshot, claims] = await Promise.all([
    job.snapshot_id ? getResearchSnapshotById(job.snapshot_id) : Promise.resolve(null),
    listEvidenceClaimsForJob(user.id, id),
  ]);

  return NextResponse.json({
    job: {
      jobId: job.job_id,
      symbol: job.symbol,
      timeframe: job.timeframe,
      status: job.status,
      snapshotId: job.snapshot_id,
      snapshotHash: snapshot?.snapshot_hash ?? null,
      fallbackUsed: snapshot ? snapshot.fallback_used === 1 : null,
      completedStages: JSON.parse(job.completed_stages_json || "[]"),
      attempts: job.attempts,
      maxAttempts: job.max_attempts,
      recoveryAttempts: job.recovery_attempts,
      lastError: job.last_error,
      createdAt: job.created_at,
      completedAt: job.completed_at,
    },
    claims: claims.map((c) => ({
      id: c.id,
      agentName: c.agent_name,
      statement: c.statement,
      supportingValue: c.supporting_value,
      calculationFormula: c.calculation_formula,
      reportingPeriod: c.reporting_period,
      verificationStatus: c.verification_status,
      supportingSourceIds: JSON.parse(c.supporting_source_ids_json || "[]"),
      contradictingSourceIds: JSON.parse(c.contradicting_source_ids_json || "[]"),
      semanticAuditScore: c.semantic_audit_score,
      auditNote: c.audit_note,
    })),
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const { id } = await context.params;
  const parsed = await parseJsonBody<{ action?: "retry" | "archive" }>(request);
  if (!parsed.ok) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: parsed.error,
    });
  }

  const job = await getQueuedJobForUser(user.id, id);
  if (!job) {
    return createApiErrorResponse({
      status: 404,
      code: "not_found",
      message: "Job not found.",
    });
  }

  if (parsed.data.action === "archive") {
    await updateQueuedJobState({ jobId: id, userId: user.id, status: "ARCHIVED" });
    return NextResponse.json({ jobId: id, status: "ARCHIVED" });
  }

  if (job.status === "ARCHIVED") {
    return createApiErrorResponse({
      status: 409,
      code: "conflict",
      message: "Archived jobs cannot be retried.",
    });
  }

  if (job.status === "RUNNING") {
    return NextResponse.json(
      {
        jobId: id,
        status: job.status,
        recoveryAttempts: job.recovery_attempts,
        alreadyRunning: true,
      },
      { status: 202 }
    );
  }

  // Run recovery asynchronously so retries never time out waiting for upstream LLMs
  void executeQueuedResearchJob({
    userId: user.id,
    jobId: id,
    isRecovery: true,
  }).catch(() => undefined);

  return NextResponse.json(
    {
      jobId: id,
      status: "RETRYING",
      recoveryAttempts: job.recovery_attempts + 1,
    },
    { status: 202 }
  );
}
