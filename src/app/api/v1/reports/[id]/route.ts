import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  deleteUserResearchJob,
  getUserResearchJobWithReport,
} from "@/lib/db";
import { buildReportMarkdown } from "@/lib/markdown-report";
import { buildReportPdfBuffer } from "@/lib/pdf-report";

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
  const result = await getUserResearchJobWithReport(user.id, id);
  if (!result) {
    return createApiErrorResponse({
      status: 404,
      code: "not_found",
      message: "Report not found.",
    });
  }

  const format = request.nextUrl.searchParams.get("format");
  const safeBase = result.job.symbol.toLowerCase().replace(/[^a-z0-9._-]/g, "_");
  if (format === "markdown" || format === "md") {
    const md =
      result.markdown ??
      (result.report ? buildReportMarkdown(result.report) : "");
    return new NextResponse(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeBase}-research-report.md"`,
      },
    });
  }

  if (format === "pdf" && result.report) {
    const pdfBuffer = buildReportPdfBuffer(result.report, result.stageRuns);
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeBase}-research-report.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (format === "json") {
    return new NextResponse(JSON.stringify(result, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeBase}-research-report.json"`,
      },
    });
  }

  return NextResponse.json(result);
}

export async function DELETE(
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
  const deleted = await deleteUserResearchJob(user.id, id);
  if (!deleted) {
    return createApiErrorResponse({
      status: 404,
      code: "not_found",
      message: "Report not found.",
    });
  }

  return NextResponse.json({ deleted: true, id });
}
