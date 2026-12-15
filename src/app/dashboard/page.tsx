"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Search,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { WorkspaceShell } from "@/components/AppShell";
import { useStockMind } from "@/context/StockMindContext";
import { extractApiErrorMessage } from "@/lib/format";
import type {
  ProviderMode,
  ResearchJobRecord,
  SearchResultItem,
  StockDetailPayload,
  Timeframe,
} from "@/types/stock";

type WindowChoice = {
  label: "3M" | "1Y" | "5Y";
  days: number;
  timeframe: Timeframe;
};

const WINDOWS: WindowChoice[] = [
  { label: "3M", days: 90, timeframe: "3M" },
  { label: "1Y", days: 365, timeframe: "1Y" },
  { label: "5Y", days: 1825, timeframe: "ALL" },
];

type StageState = "PENDING" | "RUNNING" | "DONE" | "SAVED" | "ERROR";

interface PipelineStage {
  label: string;
  detail: string;
  state: StageState;
}

function isExchangeQualifiedTicker(raw: string): boolean {
  return /^[A-Z0-9][A-Z0-9&-]{0,14}\.(NS|BO|NSE|BSE|L|TO|AX|HK|DE|PA|SW|KS|KQ)$/.test(
    raw
  );
}

function isExactNonSyntheticMatch(
  item: SearchResultItem,
  rawQueryUpper: string
): boolean {
  if (item.symbol.toUpperCase() !== rawQueryUpper) return false;
  return item.name !== `${item.symbol} Equity Lookup`;
}

function DashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    user,
    refreshWorkspace,
    updateDisplayName,
    watchlist,
    history,
    addResearchJob,
    dailyQuotaUsed,
    dailyQuotaLimit,
    setDailyQuotaUsed,
    providerMode,
    selectedTicker,
    setSelectedTicker,
  } = useStockMind();

  const initialTicker =
    searchParams.get("ticker")?.trim().toUpperCase() || selectedTicker || "MSFT";

  const [query, setQuery] = useState(initialTicker);
  const [resolvedSymbol, setResolvedSymbol] = useState<string | null>(initialTicker);
  const [resolvedCompany, setResolvedCompany] = useState(
    initialTicker === "MSFT" ? "Microsoft Corporation" : `${initialTicker} Equity`
  );
  const [resolvedCik, setResolvedCik] = useState("CIK 0000789019");
  const [searchState, setSearchState] = useState<{
    key: string;
    results: SearchResultItem[];
  }>({ key: "", results: [] });
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [selectedWindow, setSelectedWindow] = useState<WindowChoice>(WINDOWS[1]);
  const [includeFilings, setIncludeFilings] = useState(true);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [latestJobId, setLatestJobId] = useState("job_9f24a1c8");
  const [nameDraft, setNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [nameFeedback, setNameFeedback] = useState<string | null>(null);
  const [dismissedNamePrompt, setDismissedNamePrompt] = useState(false);

  const wantsNameSetup =
    Boolean(user) &&
    !dismissedNamePrompt &&
    (searchParams.get("setName") === "1" || user?.customNameSet === false);

  useEffect(() => {
    if (user?.name) {
      setNameDraft(user.name);
    }
  }, [user?.name]);

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingName(true);
    setNameFeedback(null);
    const res = await updateDisplayName(nameDraft);
    setSavingName(false);
    if (!res.ok) {
      setNameFeedback(res.error || "Please enter a valid display name.");
      return;
    }
    setDismissedNamePrompt(true);
    if (searchParams.get("setName") === "1") {
      router.replace("/dashboard");
    }
  };

  const handleDismissNamePrompt = () => {
    setDismissedNamePrompt(true);
    if (searchParams.get("setName") === "1") {
      router.replace("/dashboard");
    }
  };

  const [stages, setStages] = useState<PipelineStage[]>([
    { label: "1. Resolving ticker", detail: "CIK 0000789019", state: "DONE" },
    { label: "2. Market data", detail: "260 EOD bars", state: "DONE" },
    { label: "3. SEC filings", detail: "10-K + 3× 10-Q", state: "DONE" },
    { label: "4. 5-Agent run", detail: "5/5 completed", state: "DONE" },
    { label: "5. Citations", detail: "14 source IDs", state: "DONE" },
    { label: "6. Persisted", detail: "Ready", state: "SAVED" },
  ]);

  useEffect(() => {
    const paramSym = searchParams.get("ticker")?.trim().toUpperCase();
    if (paramSym) {
      setResolvedSymbol(paramSym);
      setQuery(paramSym);
      setSelectedTicker(paramSym);
    }
  }, [searchParams, setSelectedTicker]);

  // Resolve initial metadata for resolvedSymbol
  useEffect(() => {
    if (!resolvedSymbol) return;
    let cancelled = false;
    fetch(
      `/api/stocks/${encodeURIComponent(resolvedSymbol)}?timeframe=${selectedWindow.timeframe}&mode=${providerMode}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: StockDetailPayload | null) => {
        if (!payload || cancelled) return;
        setResolvedCompany(payload.quote.name);
        setResolvedCik(
          payload.fundamentals.cik
            ? `CIK ${payload.fundamentals.cik}`
            : `${payload.quote.exchange} · No SEC CIK`
        );
      })
      .catch(() => {
        // ignore initial preview lookup errors
      });
    return () => {
      cancelled = true;
    };
  }, [resolvedSymbol, selectedWindow.timeframe, providerMode]);

  const currentSearchKey = `${providerMode}:${query.trim()}`;
  const searchResults =
    searchState.key === currentSearchKey ? searchState.results : [];

  // Debounced ticker search
  useEffect(() => {
    const trimmed = query.trim();
    const requestKey = `${providerMode}:${trimmed}`;
    if (!trimmed) {
      setSearchState({ key: requestKey, results: [] });
      return;
    }

    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/v1/search?q=${encodeURIComponent(trimmed)}&mode=${providerMode}`,
          { signal: controller.signal }
        );
        if (!res.ok || !active) return;
        const json = (await res.json()) as { results: SearchResultItem[] };
        if (!active) return;
        const results = json.results ?? [];
        setSearchState({ key: requestKey, results });
        const rawSym = trimmed.split("—")[0].trim().toUpperCase();
        const exactMatch = results.find((item) =>
          isExactNonSyntheticMatch(item, rawSym)
        );
        if (exactMatch) {
          setResolvedSymbol(exactMatch.symbol);
          setResolvedCompany(exactMatch.name);
        }
      } catch {
        // ignore aborted or failed search errors
      }
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, providerMode]);

  const handleSelectCandidate = (item: SearchResultItem) => {
    setResolvedSymbol(item.symbol);
    setResolvedCompany(item.name);
    setQuery(`${item.symbol} — ${item.name}`);
    setSelectedTicker(item.symbol);
    setErrorMsg(null);
    setDropdownOpen(false);
  };

  const handleActivateDemo = async () => {
    const res = await fetch("/api/auth/demo", { method: "POST" });
    if (res.ok) {
      await refreshWorkspace();
      setErrorMsg(null);
    }
  };

  const handleRunResearch = async () => {
    const rawSym = query.split("—")[0].trim().toUpperCase();
    let targetSymbol = resolvedSymbol;

    if (!targetSymbol) {
      if (isExchangeQualifiedTicker(rawSym)) {
        targetSymbol = rawSym;
        setResolvedSymbol(rawSym);
      } else if (rawSym) {
        let candidates = searchResults;
        if (searchState.key !== currentSearchKey) {
          try {
            const res = await fetch(
              `/api/v1/search?q=${encodeURIComponent(query.trim())}&mode=${providerMode}`
            );
            if (res.ok) {
              const json = (await res.json()) as { results?: SearchResultItem[] };
              candidates = json.results ?? [];
              setSearchState({ key: currentSearchKey, results: candidates });
            }
          } catch {
            candidates = [];
          }
        }
        const exactMatch = candidates.find((item) =>
          isExactNonSyntheticMatch(item, rawSym)
        );
        if (exactMatch) {
          targetSymbol = exactMatch.symbol;
          setResolvedSymbol(exactMatch.symbol);
          setResolvedCompany(exactMatch.name);
        }
      }
    }

    if (!targetSymbol) {
      setErrorMsg(
        "Select a matching stock from the search dropdown or enter an exact ticker symbol (e.g., MSFT, RELIANCE.NS, M&M.NS)."
      );
      setDropdownOpen(true);
      return;
    }

    if (!user) {
      setErrorMsg(
        "Sign in with Google or activate a local workspace session to save research runs."
      );
      return;
    }

    setRunning(true);
    setErrorMsg(null);

    const updateStage = (idx: number, patch: Partial<PipelineStage>) => {
      setStages((prev) =>
        prev.map((st, i) => (i === idx ? { ...st, ...patch } : st))
      );
    };

    setStages([
      { label: "1. Resolving ticker", detail: targetSymbol, state: "RUNNING" },
      { label: "2. Market data", detail: "Fetching bars", state: "RUNNING" },
      { label: "3. SEC filings", detail: "Checking CIK", state: "PENDING" },
      { label: "4. 5-Agent run", detail: "Queued", state: "PENDING" },
      { label: "5. Citations", detail: "Pending", state: "PENDING" },
      { label: "6. Persisted", detail: "Pending", state: "PENDING" },
    ]);

    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${targetSymbol}-${Date.now()}`;
      const res = await fetch("/api/v1/research?stream=1", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          ticker: targetSymbol,
          periodDays: selectedWindow.days,
          timeframe: selectedWindow.timeframe,
          includeFilings,
          mode: providerMode as ProviderMode,
        }),
      });

      type ResearchResponseShape = {
        error?: unknown;
        job?: ResearchJobRecord;
        report?: StockDetailPayload;
        dailyQuotaUsed?: number;
      };

      let json: ResearchResponseShape = {};

      if (res.headers.get("content-type")?.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            const eventLine = frame
              .split("\n")
              .find((l) => l.startsWith("event:"));
            const dataLine = frame
              .split("\n")
              .find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            const eventName = eventLine?.slice(6).trim() || "message";
            const parsedData = JSON.parse(dataLine.slice(5).trim());

            if (eventName === "progress") {
              const ev = parsedData as {
                agent?: string;
                status?: string;
                detail?: string;
              };
              if (ev.agent === "MARKET_DATA") {
                updateStage(1, {
                  detail: ev.detail || "Fetched market data",
                  state: ev.status === "DONE" ? "DONE" : "RUNNING",
                });
                if (ev.status === "DONE") {
                  updateStage(2, {
                    detail: includeFilings ? "SEC EDGAR synced" : "Skipped",
                    state: "DONE",
                  });
                }
              } else if (ev.agent && ev.agent !== "CITATION_GATE") {
                updateStage(3, {
                  detail: `${ev.agent}: ${ev.detail || ev.status}`,
                  state: "RUNNING",
                });
              } else if (ev.agent === "CITATION_GATE") {
                updateStage(4, {
                  detail: ev.detail || "Citations validated",
                  state: "DONE",
                });
              }
            } else if (eventName === "complete") {
              json = parsedData as ResearchResponseShape;
            } else if (eventName === "error") {
              throw new Error(
                extractApiErrorMessage(parsedData, "Pipeline failed.")
              );
            }
          }
        }
      } else {
        json = (await res.json()) as ResearchResponseShape;
      }

      if (!res.ok || !json.job || !json.report) {
        throw new Error(
          extractApiErrorMessage(json, `Pipeline failed (HTTP ${res.status}).`)
        );
      }

      const { job, report } = json;
      setResolvedSymbol(report.quote.symbol);
      setResolvedCompany(report.quote.name);
      setResolvedCik(
        report.fundamentals.cik
          ? `CIK ${report.fundamentals.cik}`
          : `${report.quote.exchange} · No SEC CIK`
      );

      updateStage(0, {
        detail: report.fundamentals.cik
          ? `CIK ${report.fundamentals.cik}`
          : report.quote.exchange,
        state: "DONE",
      });
      updateStage(1, {
        detail: `${report.bars.length} ${report.source} bars`,
        state: "DONE",
      });
      updateStage(2, {
        detail: !includeFilings
          ? "Skipped by user"
          : report.dataQuality?.secFactsAvailable
            ? "SEC XBRL + Filings"
            : "Fallback / Partial",
        state: "DONE",
      });
      updateStage(3, {
        detail: `5/5 via ${report.analysis.engine}`,
        state: "DONE",
      });
      updateStage(4, {
        detail: `${job.citationsCount} verified IDs`,
        state: "DONE",
      });
      updateStage(5, {
        detail: `${job.wallTimeSec}s wall time`,
        state: "SAVED",
      });

      addResearchJob(job);
      setLatestJobId(job.id);
      if (typeof json.dailyQuotaUsed === "number") {
        setDailyQuotaUsed(json.dailyQuotaUsed);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Pipeline execution failed."
      );
      setStages((prev) =>
        prev.map((st) =>
          st.state === "RUNNING" ? { ...st, state: "ERROR" } : st
        )
      );
    } finally {
      setRunning(false);
    }
  };

  const remainingQuota = Math.max(0, dailyQuotaLimit - dailyQuotaUsed);

  return (
    <WorkspaceShell>
      {wantsNameSetup && user && (
        <form
          onSubmit={handleSaveDisplayName}
          className="p-4 sm:p-5 rounded-xl bg-[#121821] border border-[#D97706]/40 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-full bg-[#2A1E12] text-[#F59E0B] inline-flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                Set your Lucid Trade AI display name
              </span>
              <span className="font-body text-[13px] text-[#94A3B8]">
                Signed in as{" "}
                <span className="font-mono text-[12px]">{user.email}</span>.
                Choose the name shown across your workspace.
              </span>
              {nameFeedback && (
                <span className="font-body text-[12px] text-[#F87171]">
                  {nameFeedback}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              minLength={2}
              maxLength={60}
              required
              placeholder="Enter your name"
              aria-label="Display name"
              className="flex-1 sm:w-52 px-3.5 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-body text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#D97706] focus:ring-1 focus:ring-[#D97706]"
            />
            <button
              type="submit"
              disabled={savingName}
              className="cursor-pointer px-4 py-2 rounded-full bg-[#B45309] text-white font-body text-[13px] font-bold hover:bg-[#92400E] disabled:opacity-60"
            >
              {savingName ? "Saving..." : "Save name"}
            </button>
            <button
              type="button"
              onClick={handleDismissNamePrompt}
              className="cursor-pointer px-3.5 py-2 rounded-full bg-[#171F2B] text-[#94A3B8] border border-[#273244] font-body text-[13px] font-bold hover:bg-[#1F2937]"
            >
              Keep current
            </button>
          </div>
        </form>
      )}

      {!user && (
        <div className="p-4 rounded-xl bg-[#2A1E12] border border-[#273244] flex flex-wrap items-center justify-between gap-3">
          <p className="font-body text-[14px] text-[#F1F5F9]">
            Sign in with Google or start a local session to persist your
            research history, watchlist, and daily quota in SQLite.
          </p>
          <div className="flex items-center gap-2">
            <a
              href="/api/auth/google"
              className="px-4 py-1.5 rounded-full bg-[#B45309] text-white font-body text-[13px] font-bold hover:bg-[#92400E]"
            >
              Sign in with Google
            </a>
            <button
              type="button"
              onClick={handleActivateDemo}
              className="cursor-pointer px-4 py-1.5 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[13px] font-bold hover:bg-[#1F2937]"
            >
              Start local session
            </button>
          </div>
        </div>
      )}

      {/* Workspace Header + Quota & Market Status */}
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] px-2.5 py-0.5 rounded bg-[#1F2937] text-[#F1F5F9] border border-[#273244]">
              US / EOD DATA
            </span>
            <span className="font-mono text-[12px] px-2.5 py-0.5 rounded bg-[#2A1E12] text-[#94A3B8]">
              MODE:{" "}
              {providerMode === "auto"
                ? "LIVE + DETERMINISTIC"
                : "SIMULATED OFFLINE"}
            </span>
          </div>
          <h1 className="font-headline text-[28px] md:text-[34px] leading-[42px] text-[#F1F5F9]">
            Research Dashboard
          </h1>
          <p className="font-body text-[16px] leading-6 text-[#94A3B8]">
            Resolve a US-listed ticker and run the four-agent Lucid Trade AI
            research pipeline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 p-4 rounded-xl bg-[#171F2B] border border-[#273244]">
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-[12px] font-bold text-[#94A3B8]">
              Daily Research Quota
            </span>
            <span className="font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
              {remainingQuota} / {dailyQuotaLimit} reports remaining
            </span>
          </div>
          <span className="h-8 w-px bg-[#273244]" />
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-[12px] font-bold text-[#94A3B8]">
              Last Market Sync
            </span>
            <span className="font-mono text-[14px] font-medium text-[#22D3EE] tabular-nums">
              {history[0]?.dataAsOf ?? "2026-12-11 EOD"}
            </span>
          </div>
        </div>
      </div>

      {/* Ticker Search & Launch Panel */}
      <section className="p-6 sm:p-8 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
          {/* Ticker Search Input */}
          <div className="lg:col-span-6 flex flex-col gap-1.5 relative">
            <label
              htmlFor="dashboard-ticker-search"
              className="font-body text-[12px] font-bold tracking-[0.4px] text-[#F1F5F9]"
            >
              Ticker or Company (NSE / BSE India ₹ · NYSE / NASDAQ)
            </label>
            <div className="relative flex items-center">
              <Search
                className="w-4 h-4 text-[#94A3B8] absolute left-3.5 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="dashboard-ticker-search"
                type="search"
                value={query}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setQuery(nextVal);
                  setDropdownOpen(true);
                  const rawSym = nextVal.split("—")[0].trim().toUpperCase();
                  if (isExchangeQualifiedTicker(rawSym)) {
                    setResolvedSymbol(rawSym);
                  } else {
                    setResolvedSymbol(null);
                    setResolvedCompany(
                      rawSym
                        ? `Confirm "${rawSym}" from search results`
                        : "Select a stock ticker"
                    );
                  }
                }}
                placeholder="Search symbol or company (e.g., RELIANCE.NS, TCS.NS, MSFT, AAPL)"
                className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#121821] border border-[#273244] font-body text-[16px] text-[#F1F5F9] focus:outline-none focus:border-[#D97706] focus:ring-1 focus:ring-[#D97706]"
              />
            </div>

            {dropdownOpen && searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-[72px] z-30 max-h-64 overflow-y-auto rounded-xl border border-[#273244] bg-[#121821] p-1.5 shadow-md">
                {searchResults.map((item) => (
                  <button
                    key={item.symbol}
                    type="button"
                    onClick={() => handleSelectCandidate(item)}
                    className="w-full cursor-pointer flex items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-[#171F2B]"
                  >
                    <div>
                      <span className="font-mono text-[13px] font-bold text-[#F59E0B] mr-2">
                        {item.symbol}
                      </span>
                      <span className="text-[13px] text-[#F1F5F9]">
                        {item.name}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[#94A3B8]">
                      {item.exchange}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <span className="font-body text-[13px] text-[#94A3B8]">
              Resolved via cached exchange/SEC mapping ({resolvedCik} · No API
              quota spent).
            </span>
          </div>

          {/* Range Selector */}
          <div className="lg:col-span-3 flex flex-col gap-1.5">
            <span className="font-body text-[12px] font-bold tracking-[0.4px] text-[#F1F5F9]">
              Historical Window
            </span>
            <div
              role="group"
              aria-label="Analysis period"
              className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#1F2937] border border-[#273244]"
            >
              {WINDOWS.map((win) => {
                const active = selectedWindow.label === win.label;
                return (
                  <button
                    key={win.label}
                    type="button"
                    onClick={() => setSelectedWindow(win)}
                    className={`cursor-pointer px-3 py-2 rounded font-mono text-[12px] transition-colors ${
                      active
                        ? "bg-[#B45309] text-white"
                        : "text-[#94A3B8] hover:text-[#F1F5F9]"
                    }`}
                  >
                    {win.label}
                  </button>
                );
              })}
            </div>
            <span className="font-body text-[13px] text-[#94A3B8]">
              EOD historical bars only.
            </span>
          </div>

          {/* Primary Run Action */}
          <div className="lg:col-span-3 flex flex-col gap-1.5">
            <button
              type="button"
              disabled={running}
              onClick={handleRunResearch}
              className="w-full cursor-pointer inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[#B45309] text-white font-body text-[14px] font-bold transition-colors hover:bg-[#92400E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {running ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{running ? "Running agents..." : "Research this stock"}</span>
            </button>
            <span className="font-body text-[13px] text-[#94A3B8] text-center">
              Target runtime &lt; 60s
            </span>
          </div>
        </div>

        {/* Resolved Ticker Confirmation Strip */}
        <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="font-mono text-[14px] font-medium px-2.5 py-1 rounded bg-[#121821] border border-[#273244] text-[#F1F5F9]">
              {resolvedSymbol ?? "UNCONFIRMED"}
            </span>
            <div className="flex flex-col">
              <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                {resolvedCompany}
              </span>
              <span className="font-body text-[13px] text-[#94A3B8]">
                Providers: Yahoo / Alpha Vantage EOD · SEC EDGAR XBRL · Official
                IR RSS
              </span>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeFilings}
              onChange={(e) => setIncludeFilings(e.target.checked)}
              className="rounded border-[#475569] text-[#F59E0B] focus:ring-[#D97706]"
            />
            <span className="font-body text-[14px] text-[#F1F5F9]">
              Include SEC &amp; official IR announcements
            </span>
          </label>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-center gap-2 p-3.5 rounded-lg bg-[#450A0A] border border-[#F87171]/30 text-[14px] text-[#FCA5A5]"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Pipeline Stage Tracker */}
      <section className="p-6 sm:p-8 rounded-2xl bg-[#171F2B] border border-[#273244] flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-headline text-[24px] leading-8 text-[#F1F5F9]">
              Latest Pipeline Execution — {resolvedSymbol ?? selectedTicker}
            </h2>
            <p className="font-body text-[14px] text-[#94A3B8]">
              Job ID: <span className="font-mono text-[12px]">{latestJobId}</span>{" "}
              · Persisted across Lucid Trade AI supervisor stages
            </p>
          </div>
          <Link
            href={`/report?ticker=${encodeURIComponent(resolvedSymbol ?? selectedTicker)}`}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#B45309] text-white font-body text-[14px] font-bold transition-colors hover:bg-[#92400E]"
          >
            Open completed report
          </Link>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          {stages.map((stage) => (
            <div
              key={stage.label}
              className="p-4 rounded-xl bg-[#121821] border border-[#273244] flex flex-col gap-2"
            >
              <div className="flex items-center justify-between">
                <span
                  className={`font-mono text-[12px] ${
                    stage.state === "ERROR"
                      ? "text-[#F87171]"
                      : stage.state === "RUNNING"
                        ? "text-[#F59E0B]"
                        : stage.state === "PENDING"
                          ? "text-[#94A3B8]"
                          : "text-[#34D399]"
                  }`}
                >
                  {stage.state}
                </span>
                {stage.state === "RUNNING" ? (
                  <Loader2 className="w-4 h-4 text-[#F59E0B] animate-spin" />
                ) : stage.state === "ERROR" ? (
                  <AlertCircle className="w-4 h-4 text-[#F87171]" />
                ) : (
                  <CheckCircle2
                    className={`w-4 h-4 ${
                      stage.state === "PENDING"
                        ? "text-[#273244]"
                        : "text-[#34D399]"
                    }`}
                  />
                )}
              </div>
              <span className="font-label text-[12px] font-bold text-[#F1F5F9]">
                {stage.label}
              </span>
              <span className="font-body text-[13px] text-[#94A3B8]">
                {stage.detail}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Groww-Style Watchlist & Quick Stock Explorer */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-[24px] leading-8 text-[#F1F5F9]">
            Your Watchlist &amp; Quick Explorer ({watchlist.length})
          </h2>
          <Link
            href="/history"
            className="font-body text-[14px] font-bold text-[#F59E0B] hover:underline"
          >
            Manage watchlist
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {watchlist.slice(0, 8).map((entry) => (
            <div
              key={entry.symbol}
              className="p-4 rounded-xl bg-[#121821] border border-[#273244] hover:border-[#475569] transition-colors flex flex-col justify-between gap-3"
            >
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[14px] font-bold text-[#F59E0B]">
                    {entry.symbol}
                  </span>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#171F2B] text-[#94A3B8]">
                    {entry.exchange}
                  </span>
                </div>
                <span className="font-title text-[15px] font-bold text-[#F1F5F9] truncate">
                  {entry.name}
                </span>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-[#273244]">
                <Link
                  href={`/report?ticker=${encodeURIComponent(entry.symbol)}`}
                  className="flex-1 text-center px-3 py-1.5 rounded-full bg-[#171F2B] text-[#F1F5F9] border border-[#273244] font-body text-[12px] font-bold hover:bg-[#1F2937]"
                >
                  Open Dossier
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setResolvedSymbol(entry.symbol);
                    setResolvedCompany(entry.name);
                    setQuery(`${entry.symbol} — ${entry.name}`);
                    setSelectedTicker(entry.symbol);
                    setDropdownOpen(false);
                  }}
                  className="cursor-pointer px-3 py-1.5 rounded-full bg-[#B45309] text-white font-body text-[12px] font-bold hover:bg-[#92400E]"
                >
                  Select
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recent Dossiers Strip */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-[24px] leading-8 text-[#F1F5F9]">
            Recent Research Dossiers ({history.length})
          </h2>
          <Link
            href="/history"
            className="font-body text-[14px] font-bold text-[#F59E0B] hover:underline"
          >
            View all history
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {history.length === 0 ? (
            <div className="md:col-span-3 p-6 rounded-xl bg-[#121821] border border-[#273244] text-[14px] text-[#94A3B8]">
              No saved dossiers yet. Click <strong>Research this stock</strong>{" "}
              above to generate and save your first PostgreSQL-backed
              multi-agent dossier.
            </div>
          ) : (
            history.slice(0, 3).map((item) => (
              <Link
                key={item.id}
                href={`/report?ticker=${encodeURIComponent(item.symbol)}&jobId=${encodeURIComponent(item.id)}`}
                className="p-5 rounded-xl bg-[#121821] border border-[#273244] hover:border-[#475569] transition-colors flex flex-col gap-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[14px] font-medium text-[#F1F5F9]">
                    {item.symbol}
                  </span>
                  <span
                    className={`font-mono text-[12px] ${
                      item.status === "COMPLETED"
                        ? "text-[#34D399]"
                        : item.status === "PARTIAL"
                          ? "text-[#F59E0B]"
                          : "text-[#F87171]"
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                  {item.companyName}
                </span>
                <span className="font-body text-[14px] text-[#94A3B8]">
                  {item.timeframe} EOD · As of {item.dataAsOf} ·{" "}
                  {item.citationsCount} citations
                </span>
              </Link>
            ))
          )}
        </div>
      </section>
    </WorkspaceShell>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <WorkspaceShell>
          <div className="p-8 rounded-xl bg-[#121821] border border-[#273244] text-[#94A3B8]">
            Loading Research Dashboard...
          </div>
        </WorkspaceShell>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
