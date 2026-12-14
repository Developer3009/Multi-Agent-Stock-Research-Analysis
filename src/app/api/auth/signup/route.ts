import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  hashPassword,
  toPublicAuthUser,
} from "@/lib/auth";
import { createEmailUser, findUserByEmail } from "@/lib/db";

export async function POST(request: NextRequest) {
  let body: { name?: string; email?: string; password?: string };
  try {
    body = (await request.json()) as {
      name?: string;
      email?: string;
      password?: string;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const rawName = body.name?.trim() || "";
  const email = body.email?.trim().toLowerCase() || "";
  const password = body.password || "";

  if (rawName.length > 0 && (rawName.length < 2 || rawName.length > 60)) {
    return NextResponse.json(
      { error: "Display name must be between 2 and 60 characters." },
      { status: 400 }
    );
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { error: "Please enter a valid email address." },
      { status: 400 }
    );
  }
  if (password.length < 8) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters." },
      { status: 400 }
    );
  }

  if (await findUserByEmail(email)) {
    return NextResponse.json(
      { error: "An account with this email already exists. Please sign in." },
      { status: 409 }
    );
  }

  const initialName = rawName || email.split("@")[0] || "Researcher";
  const user = await createEmailUser({
    name: initialName,
    email,
    passwordHash: hashPassword(password),
    customNameSet: rawName.length >= 2,
  });

  const response = NextResponse.json(
    { user: toPublicAuthUser(user) },
    { status: 201 }
  );
  await attachSessionCookie(response, user.id, request);
  return response;
}
