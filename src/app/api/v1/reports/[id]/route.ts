import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  deleteUserResearchJob,
  getUserResearchJobWithReport,
} from "@/lib/db";
import { buildReportMarkdown } from "@/lib/markdown-report";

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
  if (format === "markdown") {
    const md =
      result.markdown ??
      (result.report ? buildReportMarkdown(result.report) : "");
    return new NextResponse(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.job.symbol.toLowerCase()}-research-report.md"`,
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
