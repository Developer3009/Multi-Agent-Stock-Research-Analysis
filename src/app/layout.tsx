import type { Metadata } from "next";
import { headers } from "next/headers";
import { StockMindProvider } from "@/context/StockMindContext";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lucid Trade AI — Multi-Agent Stock Researcher",
  description:
    "Lucid Trade AI: Multi-agent stock research grounded in history—SEC filings, technical indicators, sentiment analysis, peer comparison, and saved dossiers without trading clutter.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Read middleware-injected x-nonce dynamically so Next.js attaches per-request CSP nonces to hydration scripts
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" data-csp-nonce={nonce ? "active" : undefined}>
      <body className="min-h-screen bg-[#0B0F14] text-[#F1F5F9] font-body antialiased">
        <StockMindProvider>{children}</StockMindProvider>
      </body>
    </html>
  );
}
