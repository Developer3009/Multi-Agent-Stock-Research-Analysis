import React from "react";
import { requireServerSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireServerSession("/login?next=%2Fdashboard");
  return <>{children}</>;
}
