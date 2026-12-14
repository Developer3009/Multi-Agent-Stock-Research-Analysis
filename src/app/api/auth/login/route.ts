import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  toPublicAuthUser,
  verifyPassword,
} from "@/lib/auth";
import { findUserByEmail, touchUserLastLogin } from "@/lib/db";

export async function POST(request: NextRequest) {
  let body: { email?: string; password?: string };
  try {
    body = (await request.json()) as { email?: string; password?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const email = body.email?.trim().toLowerCase() || "";
  const password = body.password || "";

  if (!email || !password) {
    return NextResponse.json(
      { error: "Email and password are required." },
      { status: 400 }
    );
  }

  const user = await findUserByEmail(email);
  if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
    return NextResponse.json(
      {
        error:
          user && user.provider === "google" && !user.password_hash
            ? "This account uses Google Sign-In. Please click Continue with Google."
            : "Invalid email or password.",
      },
      { status: 401 }
    );
  }

  await touchUserLastLogin(user.id);

  const response = NextResponse.json({ user: toPublicAuthUser(user) });
  await attachSessionCookie(response, user.id, request);
  return response;
}
