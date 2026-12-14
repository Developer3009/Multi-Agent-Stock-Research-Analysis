import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import { getUserResearchJobWithReport } from "@/lib/db";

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
      message: "Research job not found.",
    });
  }

  return NextResponse.json(result);
}
