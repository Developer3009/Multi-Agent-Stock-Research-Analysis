import React from "react";
import { requireServerSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function CompareLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireServerSession("/login?next=%2Fcompare");
  return <>{children}</>;
}
