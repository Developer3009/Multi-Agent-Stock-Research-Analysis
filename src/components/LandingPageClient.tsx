"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BadgeCheck,
  FileCheck2,
  FileText,
  History,
  Landmark,
  MessageSquareText,
  Scale,
  Search,
  Shield,
  TrendingUp,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useStockMind } from "@/context/StockMindContext";
import { formatCurrency } from "@/lib/format";
import type { StockDetailPayload } from "@/types/stock";

interface LandingPageClientProps {
  sampleDossiers: Record<string, StockDetailPayload>;
}

type AgentTab = "history" | "fundamentals" | "sentiment" | "synthesis";

const PIPELINE_STEPS = [
  {
    tag: "STEP 01 · HISTORY",
    title: "10-Year Context",
    shortDesc: "Maps revenue cycles, drawdowns, and past multiples.",
    detailTitle: "10-Year Context Agent",
    detailBody:
      "Before any current-quarter headline is weighed, the History Agent reconstructs a decade of annual reports, margin regimes, and recession drawdowns so you see how the business actually behaves over full cycles.",
  },
  {
    tag: "STEP 02 · FILINGS",
    title: "Fundamental Audit",
    shortDesc: "Reads 10-K footnotes, debt schedules, and cash flow.",
    detailTitle: "Fundamental Audit Agent",
    detailBody:
      "Parses balance sheet leverage, free cash flow conversion, share count dilution, and footnote disclosures directly from SEC EDGAR 10-K and 10-Q filings.",
  },
  {
    tag: "STEP 03 · TRANSCRIPTS",
    title: "Sentiment Check",
    shortDesc: "Tracks management tone shifts across quarterly calls.",
    detailTitle: "Sentiment & Transcript Agent",
    detailBody:
      "Compares language across 20+ quarterly earnings calls and official IR releases to detect subtle shifts in management guidance, capital allocation priorities, and analyst scrutiny.",
  },
  {
    tag: "STEP 04 · SYNTHESIS",
    title: "Balanced Thesis",
    shortDesc: "Weighs bull and bear evidence with inline citations.",
    detailTitle: "Bull vs. Bear Synthesis Agent",
    detailBody:
      "Cross-examines findings from the three specialist agents to write a balanced, citation-backed research memo—highlighting both upside drivers and historical risks.",
  },
];

export function LandingPageClient({ sampleDossiers }: LandingPageClientProps) {
  const router = useRouter();
  const { setSelectedTicker } = useStockMind();

  const [searchInput, setSearchInput] = useState<string>("");
  const [activeTab, setActiveTab] = useState<AgentTab>("history");
  const [activePipelineStep, setActivePipelineStep] = useState<number>(0);

  const currentDossier = sampleDossiers.AAPL ?? Object.values(sampleDossiers)[0];

  const chartPath = useMemo(() => {
    const bars = currentDossier?.bars ?? [];
    if (bars.length < 2) {
      return "M10 95 L66 88 L122 76 L178 79 L234 65 L290 42 L346 38 L402 41 L458 29 L510 18";
    }
    const closes = bars.map((b) => b.close);
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const span = Math.max(0.01, max - min);
    return bars
      .map((b, i) => {
        const x = 10 + (i / (bars.length - 1)) * 500;
        const y = 102 - ((b.close - min) / span) * 84;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");
  }, [currentDossier]);

  const lastPoint = useMemo(() => {
    const bars = currentDossier?.bars ?? [];
    if (bars.length < 2) return { x: 510, y: 18 };
    const closes = bars.map((b) => b.close);
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const span = Math.max(0.01, max - min);
    const last = bars[bars.length - 1].close;
    return {
      x: 510,
      y: Number((102 - ((last - min) / span) * 84).toFixed(1)),
    };
  }, [currentDossier]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim().toUpperCase();
    if (cleaned) {
      setSelectedTicker(cleaned);
    }
    router.push(
      cleaned ? `/login?ticker=${encodeURIComponent(cleaned)}` : "/login"
    );
  };

  const openFullReport = () => {
    const sym = currentDossier?.quote.symbol ?? "AAPL";
    setSelectedTicker(sym);
    router.push(`/login?ticker=${encodeURIComponent(sym)}`);
  };

  const q = currentDossier.quote;
  const f = currentDossier.fundamentals;
  const a = currentDossier.analysis;
  const tickerItems = useMemo(
    () =>
      Object.values(sampleDossiers)
        .filter((item): item is StockDetailPayload => Boolean(item?.quote?.symbol))
        .map((item) => item.quote),
    [sampleDossiers]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0F14] text-[#F1F5F9]">
      {/* Top Site Navigation */}
      <header className="sticky top-0 z-30 bg-[#0B0F14] border-b border-[#273244]">
        <div className="w-full px-4 sm:px-8 lg:px-10 py-4 flex items-center justify-between gap-4">
          <Link
            href="#top"
            aria-label="Lucid Trade AI home"
            className="inline-flex items-center text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] rounded"
          >
            <BrandLogo size="md" />
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7"
          >
            <a
              href="#workspace"
              className="font-body text-[14px] text-[#94A3B8] hover:text-[#F1F5F9] transition-colors"
            >
              Agent Workspace
            </a>
            <a
              href="#pipeline"
              className="font-body text-[14px] text-[#94A3B8] hover:text-[#F1F5F9] transition-colors"
            >
              Methodology
            </a>
            <a
              href="#pillars"
              className="font-body text-[14px] text-[#94A3B8] hover:text-[#F1F5F9] transition-colors"
            >
              Historical Coverage
            </a>
          </nav>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <ThemeToggle />
            <Link
              href="/login"
              className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[14px] font-bold transition-colors hover:bg-[#1F2937] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              className="inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-2.5 rounded-full bg-[#B45309] text-white font-body text-[14px] font-bold transition-colors hover:bg-[#92400E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
            >
              Sign up
            </Link>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Centered Editorial Hero + Ticker Search */}
        <section className="w-full px-4 sm:px-8 lg:px-10 pt-10 sm:pt-14 pb-12 text-center flex flex-col items-center gap-8">
          {tickerItems.length > 0 && (
            <div
              aria-label="Live market ticker strip"
              className="relative w-full max-w-6xl overflow-hidden rounded-full bg-[#121821]/85 border border-[#273244] py-2.5"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 z-10 w-12 bg-gradient-to-r from-[#0B0F14] to-transparent"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-[#0B0F14] to-transparent"
              />
              <div className="animate-stockmind-marquee items-center">
                {[0, 1].map((loopIndex) => (
                  <div
                    key={loopIndex}
                    aria-hidden={loopIndex === 1}
                    className="flex shrink-0 items-center"
                  >
                    {tickerItems.map((item) => {
                      const isPositive = item.changePercent >= 0;
                      const formattedPrice = formatCurrency(
                        item.price,
                        item.currency
                      );
                      const pctText = `${Math.abs(item.changePercent).toFixed(2)}%`;

                      return (
                        <Link
                          key={`${loopIndex}-${item.symbol}`}
                          href={`/login?ticker=${encodeURIComponent(item.symbol)}`}
                          tabIndex={loopIndex === 1 ? -1 : undefined}
                          className="group inline-flex items-center gap-2.5 px-5 border-r border-[#273244]/80 whitespace-nowrap transition-colors hover:bg-[#171F2B]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
                        >
                          <span className="font-label text-[12px] font-bold tracking-[0.5px] text-[#E2E8F0] group-hover:text-white">
                            {item.symbol}
                          </span>
                          <span className="font-mono-num text-[12px] font-medium text-[#94A3B8]">
                            {formattedPrice}
                          </span>
                          <span
                            className={`font-mono-num text-[12px] font-bold ${
                              isPositive ? "text-[#34D399]" : "text-[#F87171]"
                            }`}
                          >
                            {isPositive ? "↑" : "↓"} {pctText}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="max-w-3xl flex flex-col items-center gap-5">
            <h1 className="font-display text-[34px] leading-[40px] md:text-[56px] md:leading-[64px] tracking-[-0.5px] text-[#F1F5F9] text-balance">
              Multi-agent stock research, grounded in history.
            </h1>
            <p className="font-body text-[17px] md:text-[18px] leading-[28px] text-[#94A3B8] max-w-2xl text-pretty">
              Four specialized agents examine ten years of 10-K filings, earnings
              transcripts, and valuation cycles—giving individual investors
              clear, cited answers without trading clutter.
            </p>
          </div>

          {/* Ticker Lookup Bar */}
          <div className="w-full max-w-xl flex flex-col items-center gap-4">
            <form
              onSubmit={handleSearchSubmit}
              className="w-full flex items-center gap-2 p-2 rounded-full bg-[#121821] border border-[#273244] focus-within:border-[#D97706] focus-within:ring-1 focus-within:ring-[#D97706]"
            >
              <Search
                className="w-4 h-4 text-[#94A3B8] ml-3 shrink-0"
                aria-hidden="true"
              />
              <label htmlFor="ticker-input" className="sr-only">
                Search stock ticker
              </label>
              <input
                id="ticker-input"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Try a ticker: AAPL, COST, MSFT, NVDA"
                className="flex-1 bg-transparent border-none font-body text-[16px] text-[#F1F5F9] placeholder:text-[#94A3B8]/75 focus:outline-none py-2 px-1"
              />
              <button
                type="submit"
                className="inline-flex cursor-pointer items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#B45309] text-white font-body text-[14px] font-bold transition-colors hover:bg-[#92400E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
              >
                Inspect dossier
              </button>
            </form>
          </div>
        </section>

        {/* Tabbed Agent Workspace Preview (Single Example) */}
        <section
          id="workspace"
          className="scroll-mt-24 w-full px-4 sm:px-8 lg:px-10 pb-20"
        >
          <div className="rounded-2xl bg-[#121821] border border-[#273244] p-6 sm:p-8 flex flex-col gap-6">
            {/* Dossier Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#273244]">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[14px] font-medium px-2.5 py-1 rounded bg-[#1F2937] text-[#F1F5F9] tabular-nums">
                    {q.symbol}
                  </span>
                  <h2 className="font-headline text-[24px] leading-8 text-[#F1F5F9]">
                    {q.name}
                  </h2>
                </div>
                <p className="font-body text-[14px] text-[#94A3B8]">
                  {q.exchange} · {q.industry} · Coverage:{" "}
                  {f.historicalPeriod ?? "FY2016–FY2025"}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#171F2B] border border-[#273244]">
                  <BadgeCheck
                    className="w-4 h-4 text-[#22D3EE]"
                    aria-hidden="true"
                  />
                  <span className="font-label text-[12px] font-bold text-[#F1F5F9]">
                    4 Agents Verified
                  </span>
                </span>
                <button
                  type="button"
                  onClick={openFullReport}
                  className="inline-flex cursor-pointer items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#B45309] text-white font-body text-[13px] font-bold hover:bg-[#92400E] transition-colors"
                >
                  Open full report
                </button>
              </div>
            </div>

            {/* Agent Tabs */}
            <div className="flex flex-col gap-6">
              <div
                role="tablist"
                aria-label="Research agents"
                className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-full bg-[#1F2937] border border-[#273244] self-start"
              >
                {[
                  {
                    id: "history" as AgentTab,
                    label: "History Agent",
                    icon: <History className="w-4 h-4" aria-hidden="true" />,
                  },
                  {
                    id: "fundamentals" as AgentTab,
                    label: "Fundamentals",
                    icon: <Landmark className="w-4 h-4" aria-hidden="true" />,
                  },
                  {
                    id: "sentiment" as AgentTab,
                    label: "Sentiment",
                    icon: (
                      <MessageSquareText
                        className="w-4 h-4"
                        aria-hidden="true"
                      />
                    ),
                  },
                  {
                    id: "synthesis" as AgentTab,
                    label: "Synthesis",
                    icon: <Scale className="w-4 h-4" aria-hidden="true" />,
                  },
                ].map((tab) => {
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={selected}
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex cursor-pointer items-center gap-2 px-4 py-2 rounded-full font-body text-[14px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
                        selected
                          ? "bg-[#B45309] text-white"
                          : "text-[#94A3B8] hover:bg-[#263244] hover:text-[#F1F5F9]"
                      }`}
                    >
                      {tab.icon}
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {activeTab === "history" && (
                <div
                  role="tabpanel"
                  className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
                >
                  <div className="lg:col-span-7 flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                        10-Year Operating &amp; Margin Trajectory
                      </h3>
                      <span className="font-mono text-[12px] text-[#22D3EE] tabular-nums">
                        {f.historicalPeriod ?? "FY2016 – FY2025"}
                      </span>
                    </div>
                    <p className="font-body text-[16px] leading-6 text-[#94A3B8] text-pretty">
                      {f.historicalSummary ?? a.summary}
                    </p>

                    <div className="p-4 rounded-lg bg-[#171F2B] border border-[#273244] flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <span className="font-label text-[12px] font-bold text-[#94A3B8]">
                          Historical Trend ({q.symbol})
                        </span>
                        <span className="font-mono text-[12px] text-[#F1F5F9] tabular-nums">
                          ${q.price.toFixed(2)} latest close
                        </span>
                      </div>
                      <svg
                        viewBox="0 0 520 120"
                        className="w-full h-28"
                        role="img"
                        aria-label={`${q.symbol} historical price trajectory`}
                      >
                        <line
                          x1="0"
                          y1="30"
                          x2="520"
                          y2="30"
                          stroke="#273244"
                          strokeDasharray="4 4"
                          strokeWidth="1"
                        />
                        <line
                          x1="0"
                          y1="70"
                          x2="520"
                          y2="70"
                          stroke="#273244"
                          strokeDasharray="4 4"
                          strokeWidth="1"
                        />
                        <line
                          x1="0"
                          y1="105"
                          x2="520"
                          y2="105"
                          stroke="#273244"
                          strokeWidth="1"
                        />
                        <path
                          d={chartPath}
                          fill="none"
                          stroke="#F59E0B"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <circle
                          cx={lastPoint.x}
                          cy={lastPoint.y}
                          r="4"
                          fill="#F59E0B"
                        />
                      </svg>
                      <div className="flex justify-between font-mono text-[12px] text-[#94A3B8] tabular-nums">
                        <span>2016</span>
                        <span>2019</span>
                        <span>2022</span>
                        <span>2025</span>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-5 grid grid-cols-1 gap-4">
                    <div className="p-4 rounded-lg bg-[#171F2B] border border-[#273244] flex items-center justify-between">
                      <span className="font-body text-[14px] text-[#94A3B8]">
                        5-Yr Revenue CAGR
                      </span>
                      <span className="font-mono text-[14px] font-medium text-[#34D399] tabular-nums">
                        +{f.revenueCagr5YPct ?? f.revenueGrowthPct ?? 8.5}%
                      </span>
                    </div>
                    <div className="p-4 rounded-lg bg-[#171F2B] border border-[#273244] flex items-center justify-between">
                      <span className="font-body text-[14px] text-[#94A3B8]">
                        Gross / Op Margin Shift
                      </span>
                      <span className="font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
                        {f.marginShift ?? `${f.profitMarginPct ?? 18}%`}
                      </span>
                    </div>
                    <div className="p-4 rounded-lg bg-[#171F2B] border border-[#273244] flex items-center justify-between">
                      <span className="font-body text-[14px] text-[#94A3B8]">
                        Max Drawdown Recovery
                      </span>
                      <span className="font-mono text-[14px] font-medium text-[#22D3EE] tabular-nums">
                        {f.drawdownRecoveryMonths ?? 14} months
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "fundamentals" && (
                <div
                  role="tabpanel"
                  className="grid grid-cols-1 md:grid-cols-2 gap-6"
                >
                  <div className="p-5 rounded-lg bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
                        Balance Sheet &amp; Cash Conversion
                      </h3>
                      <span className="font-mono text-[12px] text-[#22D3EE]">
                        10-K FY2025
                      </span>
                    </div>
                    <p className="font-body text-[15px] leading-6 text-[#94A3B8] text-pretty">
                      {f.balanceSheetNote ??
                        `Free cash flow of $${f.freeCashFlowB ?? 12.0}B and Debt/Equity of ${
                          f.debtToEquity ?? 0.45
                        }x anchor balance sheet resilience.`}
                    </p>
                  </div>
                  <div className="p-5 rounded-lg bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
                        Valuation vs. Own History
                      </h3>
                      <span className="font-mono text-[12px] text-[#22D3EE]">
                        SEC EDGAR
                      </span>
                    </div>
                    <p className="font-body text-[15px] leading-6 text-[#94A3B8] text-pretty">
                      {f.valuationHistoryNote ??
                        `Current P/E of ${f.peRatio ?? "N/A"}x (Forward ${
                          f.forwardPe ?? "N/A"
                        }x) reflects ${currentDossier.fundamentalScorecard.valuationLabel.toLowerCase()} relative to multi-year earnings power.`}
                    </p>
                  </div>
                </div>
              )}

              {activeTab === "sentiment" && (
                <div
                  role="tabpanel"
                  className="grid grid-cols-1 md:grid-cols-2 gap-6"
                >
                  <div className="p-5 rounded-lg bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
                        Earnings Call &amp; Release Tone
                      </h3>
                      <span className="font-mono text-[12px] text-[#22D3EE]">
                        OFFICIAL RELEASES
                      </span>
                    </div>
                    <p className="font-body text-[15px] leading-6 text-[#94A3B8] text-pretty">
                      {f.earningsToneNote ??
                        `Official announcements skew ${currentDossier.sentimentSummary.label.toLowerCase()} across ${currentDossier.news.length} tracked releases.`}
                    </p>
                  </div>
                  <div className="p-5 rounded-lg bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
                        Analyst Scrutiny &amp; Catalysts
                      </h3>
                      <span className="font-mono text-[12px] text-[#22D3EE]">
                        IR ARCHIVE
                      </span>
                    </div>
                    <p className="font-body text-[15px] leading-6 text-[#94A3B8] text-pretty">
                      {f.analystFocusNote ?? a.catalysts[0]}
                    </p>
                  </div>
                </div>
              )}

              {activeTab === "synthesis" && (
                <div
                  role="tabpanel"
                  className="grid grid-cols-1 md:grid-cols-2 gap-6"
                >
                  <div className="p-5 rounded-lg bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
                    <h3 className="font-title text-[16px] font-bold text-[#34D399]">
                      Historical Bull Case
                    </h3>
                    <p className="font-body text-[15px] leading-6 text-[#94A3B8] text-pretty">
                      {a.bullCase.join(" ")}
                    </p>
                  </div>
                  <div className="p-5 rounded-lg bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
                    <h3 className="font-title text-[16px] font-bold text-[#F87171]">
                      Historical Bear Case
                    </h3>
                    <p className="font-body text-[15px] leading-6 text-[#94A3B8] text-pretty">
                      {a.bearCase.join(" ")}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Step-by-Step Pipeline Scrubber */}
        <section
          id="pipeline"
          className="scroll-mt-24 bg-[#171F2B] border-y border-[#273244] py-16"
        >
          <div className="w-full px-4 sm:px-8 lg:px-10 flex flex-col gap-10">
            <div className="max-w-2xl flex flex-col gap-3">
              <h2 className="font-headline text-[26px] md:text-[34px] leading-[42px] text-[#F1F5F9] text-balance">
                How four agents build one stock dossier
              </h2>
              <p className="font-body text-[16px] leading-6 text-[#94A3B8] text-pretty">
                Select any stage to see how Lucid Trade AI turns raw filings and
                market history into a verified brief.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {PIPELINE_STEPS.map((step, idx) => {
                const active = activePipelineStep === idx;
                return (
                  <button
                    key={step.tag}
                    type="button"
                    onClick={() => setActivePipelineStep(idx)}
                    className={`cursor-pointer text-left p-5 rounded-xl bg-[#121821] flex flex-col gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
                      active
                        ? "border-2 border-[#D97706]"
                        : "border border-[#273244] hover:border-[#475569]"
                    }`}
                  >
                    <span
                      className={`font-mono text-[12px] tabular-nums ${
                        active ? "text-[#F59E0B]" : "text-[#94A3B8]"
                      }`}
                    >
                      {step.tag}
                    </span>
                    <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                      {step.title}
                    </span>
                    <span className="font-body text-[14px] text-[#94A3B8]">
                      {step.shortDesc}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="p-6 rounded-xl bg-[#121821] border border-[#273244] flex items-start gap-4">
              <FileCheck2
                className="w-6 h-6 text-[#F59E0B] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="flex flex-col gap-1">
                <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
                  {PIPELINE_STEPS[activePipelineStep].detailTitle}
                </h3>
                <p className="font-body text-[16px] leading-6 text-[#94A3B8] text-pretty">
                  {PIPELINE_STEPS[activePipelineStep].detailBody}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 3-Pillar Research Breakdown */}
        <section
          id="pillars"
          className="scroll-mt-24 w-full px-4 sm:px-8 lg:px-10 py-16 sm:py-20 flex flex-col gap-12"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <article className="flex flex-col gap-3">
              <TrendingUp
                className="w-6 h-6 text-[#22D3EE]"
                aria-hidden="true"
              />
              <h3 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                Decade-deep stock memory
              </h3>
              <p className="font-body text-[16px] leading-6 text-[#94A3B8] text-pretty">
                Inspect 10 years of revenue, return on capital, and valuation
                bands in one calm view.
              </p>
            </article>

            <article className="flex flex-col gap-3">
              <FileText
                className="w-6 h-6 text-[#22D3EE]"
                aria-hidden="true"
              />
              <h3 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                Every claim cited to filings
              </h3>
              <p className="font-body text-[16px] leading-6 text-[#94A3B8] text-pretty">
                Jump straight from any agent summary to the exact 10-K page or
                earnings release citation.
              </p>
            </article>

            <article className="flex flex-col gap-3">
              <Shield className="w-6 h-6 text-[#22D3EE]" aria-hidden="true" />
              <h3 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                Zero trading pressure
              </h3>
              <p className="font-body text-[16px] leading-6 text-[#94A3B8] text-pretty">
                Built purely for individual research. No brokerage links, no
                order tickets, and no hype alerts.
              </p>
            </article>
          </div>

          {/* Closing CTA Band */}
          <div className="p-8 sm:p-10 rounded-2xl bg-[#1F2937] border border-[#273244] flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="flex flex-col gap-2 max-w-xl">
              <h2 className="font-headline text-[26px] md:text-[34px] leading-[42px] text-[#F1F5F9]">
                Start your first stock dossier
              </h2>
              <p className="font-body text-[16px] leading-6 text-[#94A3B8]">
                Create a free individual research account to save tickers,
                compare historical cycles, and read full agent memos.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/signup"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[#B45309] text-white font-body text-[14px] font-bold transition-colors hover:bg-[#92400E]"
              >
                Create research account
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[14px] font-bold transition-colors hover:bg-[#171F2B]"
              >
                Open research dashboard
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#273244] bg-[#171F2B]">
        <div className="w-full px-4 sm:px-8 lg:px-10 py-8 flex flex-wrap items-center justify-between gap-4">
          <p className="font-body text-[14px] text-[#94A3B8]">
            © 2026 Lucid Trade AI. Educational research &amp; market analytics only
            — not financial or investment advice. No real-money trading.
          </p>
          <div className="flex flex-wrap items-center gap-6">
            <Link
              href="/login"
              className="font-body text-[14px] text-[#94A3B8] hover:text-[#F1F5F9]"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              className="font-body text-[14px] text-[#94A3B8] hover:text-[#F1F5F9]"
            >
              Sign up
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
