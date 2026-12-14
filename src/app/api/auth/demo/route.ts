import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  getAdminEmail,
  toPublicAuthUser,
} from "@/lib/auth";
import { upsertOAuthUser } from "@/lib/db";

export async function POST(request: NextRequest) {
  const adminEmail = getAdminEmail();
  const user = await upsertOAuthUser({
    email: adminEmail,
    name: "Divyesh (Lucid Trade AI)",
    provider: "demo",
  });

  const response = NextResponse.json({ user: toPublicAuthUser(user) });
  await attachSessionCookie(response, user.id, request);
  return response;
}
