import React from "react";
import { requireServerSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireServerSession("/login?next=%2Fsettings");
  return <>{children}</>;
}
