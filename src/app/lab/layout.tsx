import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Simulate Lab · Lucid Trade AI",
  description:
    "Historical strategy backtesting, multi-portfolio risk analytics with correlation and VaR/CVaR stress testing, and SIP/Lump-Sum Investment Explorer.",
};

export default function LabLayout({ children }: { children: React.ReactNode }) {
  return children;
}
