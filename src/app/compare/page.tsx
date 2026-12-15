"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Plus, X } from "lucide-react";
import { WorkspaceShell } from "@/components/AppShell";
import { useStockMind } from "@/context/StockMindContext";
import type { StockDetailPayload } from "@/types/stock";

type LensTab = "fundamentals" | "risk";

function CompareContent() {
  const searchParams = useSearchParams();
  const { providerMode, selectedTicker } = useStockMind();

  const primaryTicker =
    searchParams.get("ticker")?.trim().toUpperCase() || selectedTicker || "MSFT";

  const isIndianPrimary =
    primaryTicker.endsWith(".NS") || primaryTicker.endsWith(".BO");
  const defaultPeers = Array.from(
    new Set([
      primaryTicker,
      ...(isIndianPrimary
        ? ["RELIANCE.NS", "TCS.NS", "HDFCBANK.NS", "INFY.NS"]
        : ["AAPL", "GOOGL", "COST"]),
    ])
  ).slice(0, 3);

  const [symbols, setSymbols] = useState<string[]>(defaultPeers);
  const [peerInput, setPeerInput] = useState("");
  const [lens, setLens] = useState<LensTab>("fundamentals");
  const [peers, setPeers] = useState<StockDetailPayload[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setSymbols((prev) => {
      if (prev.includes(primaryTicker)) return prev;
      return [primaryTicker, ...prev.slice(0, 2)];
    });
  }, [primaryTicker]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(
      `/api/stocks/compare?symbols=${encodeURIComponent(
        symbols.join(",")
      )}&timeframe=1Y&mode=${providerMode}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { peers?: StockDetailPayload[] } | null) => {
        if (!cancelled && json?.peers) {
          setPeers(json.peers);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [symbols, providerMode]);

  const handleAddPeer = (e: React.FormEvent) => {
    e.preventDefault();
    const sym = peerInput.trim().toUpperCase().replace(/[^A-Z0-9.&-]/g, "");
    if (!sym || symbols.includes(sym) || symbols.length >= 4) return;
    setSymbols((prev) => [...prev, sym]);
    setPeerInput("");
  };

  const handleRemovePeer = (sym: string) => {
    if (symbols.length <= 2) return;
    setSymbols((prev) => prev.filter((s) => s !== sym));
  };

  return (
    <WorkspaceShell>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Link
              href={`/report?ticker=${encodeURIComponent(primaryTicker)}`}
              className="inline-flex items-center gap-1 font-label text-[12px] font-bold text-[#F59E0B] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to {primaryTicker} Report</span>
            </Link>
            <span className="font-mono text-[12px] text-[#94A3B8]">
              · SEC EDGAR + EOD
            </span>
          </div>
          <h1 className="font-headline text-[28px] md:text-[34px] leading-[42px] text-[#F1F5F9]">
            Peer &amp; Historical Comparison
          </h1>
          <p className="font-body text-[16px] leading-6 text-[#94A3B8]">
            Side-by-side fundamental, margin, and drawdown history across US
            listed peers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <form onSubmit={handleAddPeer} className="flex items-center gap-1.5">
            <input
              type="text"
              value={peerInput}
              onChange={(e) => setPeerInput(e.target.value)}
              placeholder="Add peer (e.g. NVDA)"
              maxLength={6}
              className="w-36 px-3 py-1.5 rounded-full bg-[#121821] border border-[#273244] font-mono text-[12px] text-[#F1F5F9] focus:outline-none focus:border-[#D97706]"
            />
            <button
              type="submit"
              disabled={symbols.length >= 4}
              className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1F2937] border border-[#273244] text-[12px] font-bold text-[#F1F5F9] hover:bg-[#263244] disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>

          <div
            role="tablist"
            aria-label="Comparison lens"
            className="inline-flex items-center gap-1.5 p-1 rounded-full bg-[#1F2937] border border-[#273244]"
          >
            <button
              role="tab"
              type="button"
              aria-selected={lens === "fundamentals"}
              onClick={() => setLens("fundamentals")}
              className={`cursor-pointer px-4 py-2 rounded-full font-body text-[14px] font-bold transition-colors ${
                lens === "fundamentals"
                  ? "bg-[#B45309] text-white"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              Fundamentals
            </button>
            <button
              role="tab"
              type="button"
              aria-selected={lens === "risk"}
              onClick={() => setLens("risk")}
              className={`cursor-pointer px-4 py-2 rounded-full font-body text-[14px] font-bold transition-colors ${
                lens === "risk"
                  ? "bg-[#B45309] text-white"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              Risk &amp; Drawdown
            </button>
          </div>
        </div>
      </div>

      {/* Peer Summary Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {peers.map((peer, idx) => {
          const isPrimary = idx === 0;
          return (
            <article
              key={peer.quote.symbol}
              className={`p-6 rounded-2xl bg-[#121821] flex flex-col gap-3 ${
                isPrimary
                  ? "border-2 border-[#D97706]"
                  : "border border-[#273244]"
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`font-mono text-[14px] font-medium ${
                    isPrimary ? "text-[#F59E0B]" : "text-[#F1F5F9]"
                  }`}
                >
                  {peer.quote.symbol} · {isPrimary ? "PRIMARY" : `PEER ${idx}`}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[12px] text-[#94A3B8]">
                    Grade {peer.fundamentalScorecard.grade}
                  </span>
                  {symbols.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemovePeer(peer.quote.symbol)}
                      aria-label={`Remove ${peer.quote.symbol}`}
                      className="cursor-pointer rounded p-0.5 text-[#94A3B8] hover:text-[#F87171]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                {peer.quote.name}
              </h2>
              <p className="font-body text-[14px] text-[#94A3B8]">
                {peer.fundamentals.historicalSummary ?? peer.analysis.headline}
              </p>
              <Link
                href={`/report?ticker=${encodeURIComponent(peer.quote.symbol)}`}
                className="font-label text-[12px] font-bold text-[#F59E0B] hover:underline mt-auto"
              >
                Open {peer.quote.symbol} report
              </Link>
            </article>
          );
        })}
      </section>

      {/* Side-by-Side Deterministic Metrics Table */}
      <section className="rounded-2xl bg-[#121821] border border-[#273244] overflow-x-auto">
        {loading && peers.length === 0 ? (
          <div className="p-8 text-[14px] text-[#94A3B8]">
            Loading peer metrics…
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#273244] bg-[#171F2B]">
                <th className="px-6 py-4 font-label text-[12px] font-bold text-[#94A3B8]">
                  Deterministic Metric (SEC / EOD)
                </th>
                {peers.map((p, idx) => (
                  <th
                    key={p.quote.symbol}
                    className={`px-6 py-4 font-mono text-[14px] ${
                      idx === 0 ? "text-[#F59E0B]" : "text-[#F1F5F9]"
                    }`}
                  >
                    {p.quote.symbol}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#273244]">
              {lens === "fundamentals" ? (
                <>
                  <tr>
                    <td className="px-6 py-4 font-body text-[14px] text-[#F1F5F9]">
                      5-Year Revenue CAGR / YoY Growth
                    </td>
                    {peers.map((p) => (
                      <td
                        key={p.quote.symbol}
                        className="px-6 py-4 font-mono text-[14px] text-[#34D399] tabular-nums"
                      >
                        +
                        {(
                          p.fundamentals.revenueCagr5YPct ??
                          p.fundamentals.revenueGrowthPct ??
                          0
                        ).toFixed(1)}
                        %
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-6 py-4 font-body text-[14px] text-[#F1F5F9]">
                      Operating / Profit Margin
                    </td>
                    {peers.map((p) => (
                      <td
                        key={p.quote.symbol}
                        className="px-6 py-4 font-mono text-[14px] text-[#F1F5F9] tabular-nums"
                      >
                        {(
                          p.fundamentals.operatingMarginPct ??
                          p.fundamentals.profitMarginPct ??
                          0
                        ).toFixed(1)}
                        %
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-6 py-4 font-body text-[14px] text-[#F1F5F9]">
                      Debt / Equity Ratio
                    </td>
                    {peers.map((p) => (
                      <td
                        key={p.quote.symbol}
                        className="px-6 py-4 font-mono text-[14px] text-[#F1F5F9] tabular-nums"
                      >
                        {p.fundamentals.debtToEquity !== null
                          ? `${p.fundamentals.debtToEquity.toFixed(2)}x`
                          : "—"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-6 py-4 font-body text-[14px] text-[#F1F5F9]">
                      P/E (TTM) / Forward P/E
                    </td>
                    {peers.map((p) => (
                      <td
                        key={p.quote.symbol}
                        className="px-6 py-4 font-mono text-[14px] text-[#F1F5F9] tabular-nums"
                      >
                        {p.fundamentals.peRatio ?? "—"}x /{" "}
                        {p.fundamentals.forwardPe ?? "—"}x
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-6 py-4 font-body text-[14px] text-[#F1F5F9]">
                      Fundamental Health Score
                    </td>
                    {peers.map((p) => (
                      <td
                        key={p.quote.symbol}
                        className="px-6 py-4 font-mono text-[14px] text-[#22D3EE] tabular-nums"
                      >
                        {p.fundamentalScorecard.score}/100 (Grade{" "}
                        {p.fundamentalScorecard.grade})
                      </td>
                    ))}
                  </tr>
                </>
              ) : (
                <>
                  <tr>
                    <td className="px-6 py-4 font-body text-[14px] text-[#F1F5F9]">
                      1-Year Annualized Volatility
                    </td>
                    {peers.map((p) => (
                      <td
                        key={p.quote.symbol}
                        className="px-6 py-4 font-mono text-[14px] text-[#F1F5F9] tabular-nums"
                      >
                        {p.fundamentals.annualizedVolatilityPct ??
                          (p.technicalSummary.volatilityPct
                            ? (
                                p.technicalSummary.volatilityPct *
                                Math.sqrt(252)
                              ).toFixed(1)
                            : "21.0")}
                        %
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-6 py-4 font-body text-[14px] text-[#F1F5F9]">
                      Max Drawdown (1Y / 5Y EOD)
                    </td>
                    {peers.map((p) => (
                      <td
                        key={p.quote.symbol}
                        className="px-6 py-4 font-mono text-[14px] text-[#F87171] tabular-nums"
                      >
                        {p.fundamentals.maxDrawdown1YPct ?? -14.8}% /{" "}
                        {p.fundamentals.maxDrawdown5YPct ?? -35.0}%
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-6 py-4 font-body text-[14px] text-[#F1F5F9]">
                      Beta vs. S&amp;P 500
                    </td>
                    {peers.map((p) => (
                      <td
                        key={p.quote.symbol}
                        className="px-6 py-4 font-mono text-[14px] text-[#F1F5F9] tabular-nums"
                      >
                        {p.fundamentals.beta?.toFixed(2) ?? "1.00"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-6 py-4 font-body text-[14px] text-[#F1F5F9]">
                      RSI-14 / Technical Bias
                    </td>
                    {peers.map((p) => (
                      <td
                        key={p.quote.symbol}
                        className="px-6 py-4 font-mono text-[14px] text-[#F1F5F9] tabular-nums"
                      >
                        {p.technicalSummary.latestRsi?.toFixed(1) ?? "—"} (
                        {p.technicalSummary.overallBias})
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-6 py-4 font-body text-[14px] text-[#F1F5F9]">
                      Drawdown Recovery Window
                    </td>
                    {peers.map((p) => (
                      <td
                        key={p.quote.symbol}
                        className="px-6 py-4 font-mono text-[14px] text-[#22D3EE] tabular-nums"
                      >
                        {p.fundamentals.drawdownRecoveryMonths ?? 14} months
                      </td>
                    ))}
                  </tr>
                </>
              )}
            </tbody>
          </table>
        )}
      </section>
    </WorkspaceShell>
  );
}

export default function ComparePage() {
  return (
    <Suspense
      fallback={
        <WorkspaceShell>
          <div className="p-8 rounded-2xl bg-[#121821] border border-[#273244] text-[#94A3B8]">
            Loading Peer Comparison…
          </div>
        </WorkspaceShell>
      }
    >
      <CompareContent />
    </Suspense>
  );
}
