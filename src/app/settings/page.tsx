"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { WorkspaceShell } from "@/components/AppShell";
import { useStockMind } from "@/context/StockMindContext";
import type { ProviderStatus } from "@/types/stock";

export default function SettingsDataControlsPage() {
  const {
    user,
    updateDisplayName,
    providerMode,
    setProviderMode,
    dailyQuotaUsed,
    dailyQuotaLimit,
    lastClearedAt,
    clearCachedMarketData,
  } = useStockMind();

  const [displayNameDraft, setDisplayNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [nameSavedNotice, setNameSavedNotice] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.name) {
      setDisplayNameDraft(user.name);
    }
  }, [user?.name]);

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingName(true);
    setNameError(null);
    setNameSavedNotice(null);
    const res = await updateDisplayName(displayNameDraft);
    setSavingName(false);
    if (!res.ok) {
      setNameError(res.error || "Could not update display name.");
      return;
    }
    setNameSavedNotice("Display name saved");
    setTimeout(() => setNameSavedNotice(null), 3000);
  };

  const [status, setStatus] = useState<ProviderStatus>({
    yahooFinance: true,
    alphaVantageConfigured: false,
    finnhubConfigured: false,
    geminiConfigured: false,
    openaiConfigured: false,
  });
  const [clearNotice, setClearNotice] = useState(false);

  useEffect(() => {
    fetch("/api/config/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((json: ProviderStatus | null) => {
        if (json) setStatus(json);
      })
      .catch(() => {
        // ignore status check errors
      });
  }, []);

  const llmActive = Boolean(
    status.hermesCliConfigured ||
      status.nvidiaNimConfigured ||
      status.geminiConfigured ||
      status.openaiConfigured
  );

  const handleClearCache = () => {
    clearCachedMarketData();
    setClearNotice(true);
    setTimeout(() => setClearNotice(false), 3000);
  };

  return (
    <WorkspaceShell>
      <div className="flex flex-col gap-1">
        <h1 className="font-headline text-[28px] md:text-[34px] leading-[42px] text-[#F1F5F9]">
          Settings &amp; Data Controls
        </h1>
        <p className="font-body text-[16px] leading-6 text-[#94A3B8]">
          Inspect backend runtime modes, free-tier provider budgets, and cached
          market data.
        </p>
      </div>

      {/* Profile & Display Name */}
      {user && (
        <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
              Profile &amp; Display Name
            </h2>
            <span className="font-mono text-[12px] px-2.5 py-0.5 rounded bg-[#171F2B] border border-[#273244] text-[#94A3B8]">
              {user.provider.toUpperCase()} · {user.email}
            </span>
          </div>

          <form
            onSubmit={handleSaveDisplayName}
            className="flex flex-wrap items-end gap-3"
          >
            <label className="flex flex-col gap-1.5 flex-1 min-w-[220px]">
              <span className="font-label text-[12px] font-bold text-[#94A3B8]">
                Your Display Name
              </span>
              <input
                type="text"
                value={displayNameDraft}
                onChange={(e) => setDisplayNameDraft(e.target.value)}
                minLength={2}
                maxLength={60}
                required
                placeholder="Enter your preferred name"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0F14] border border-[#273244] font-body text-[15px] text-[#F1F5F9] focus:outline-none focus:border-[#D97706] focus:ring-1 focus:ring-[#D97706]"
              />
            </label>
            <button
              type="submit"
              disabled={savingName}
              className="cursor-pointer px-5 py-2.5 rounded-full bg-[#B45309] text-white font-body text-[14px] font-bold hover:bg-[#92400E] disabled:opacity-60"
            >
              {savingName ? "Saving..." : "Save display name"}
            </button>
          </form>

          {nameSavedNotice && (
            <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#34D399]">
              <CheckCircle2 className="w-4 h-4" /> {nameSavedNotice}
            </span>
          )}
          {nameError && (
            <span role="alert" className="text-[13px] font-medium text-[#F87171]">
              {nameError}
            </span>
          )}
        </section>
      )}

      {/* Runtime Mode Status */}
      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
            Backend Runtime Configuration
          </h2>
          <button
            type="button"
            onClick={() =>
              setProviderMode(providerMode === "auto" ? "simulated" : "auto")
            }
            className="cursor-pointer px-4 py-1.5 rounded-full bg-[#1F2937] border border-[#273244] font-body text-[13px] font-bold text-[#F1F5F9] hover:bg-[#263244]"
          >
            Switch to {providerMode === "auto" ? "Simulated Mode" : "Live + Fallback"}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
            <span className="font-label text-[12px] font-bold text-[#94A3B8]">
              MARKET_DATA_MODE
            </span>
            <span
              className={`font-mono text-[14px] ${
                providerMode === "auto" ? "text-[#34D399]" : "text-[#F59E0B]"
              }`}
            >
              {providerMode === "auto"
                ? "live + cached fallback"
                : "simulated offline"}
            </span>
          </div>
          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
            <span className="font-label text-[12px] font-bold text-[#94A3B8]">
              LLM_ENABLED
            </span>
            <span className="font-mono text-[14px] text-[#F1F5F9]">
              {llmActive ? "true (key configured)" : "false (deterministic)"}
            </span>
          </div>
          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
            <span className="font-label text-[12px] font-bold text-[#94A3B8]">
              Market Scope
            </span>
            <span className="font-mono text-[14px] text-[#F1F5F9]">
              US (NYSE / NASDAQ)
            </span>
          </div>
        </div>
        <p className="font-body text-[14px] text-[#94A3B8]">
          API keys (Alpha Vantage, Finnhub, Gemini, OpenAI) are stored strictly
          in server-side environment variables (<code>.env.local</code>) and
          never exposed to the browser.
        </p>
      </section>

      {/* Provider Status & Free-Tier Budget */}
      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
        <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
          Provider Status &amp; Daily Quota
        </h2>
        <div className="flex flex-col gap-3">
          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex items-center justify-between gap-4">
            <div className="flex flex-col">
              <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                Daily Research Report Budget
              </span>
              <span className="font-body text-[14px] text-[#94A3B8]">
                Workspace run counter across your active session
              </span>
            </div>
            <span className="font-mono text-[14px] text-[#F1F5F9] tabular-nums">
              {dailyQuotaUsed} / {dailyQuotaLimit} used
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex items-center justify-between gap-4">
            <div className="flex flex-col">
              <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                Yahoo Finance &amp; Alpha Vantage (EOD Prices)
              </span>
              <span className="font-body text-[14px] text-[#94A3B8]">
                Free public feed + optional Alpha Vantage / Finnhub key ·{" "}
                <span className="font-mono text-[12px]">
                  {status.alphaVantageCallsToday ?? 0} /{" "}
                  {status.alphaVantageDailyLimit ?? 20} AV calls today
                </span>
              </span>
            </div>
            <span className="font-mono text-[14px] text-[#34D399]">
              {status.alphaVantageConfigured ? "AV KEYED" : "AUTO FEED"}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex items-center justify-between gap-4">
            <div className="flex flex-col">
              <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                SEC EDGAR XBRL &amp; Filings
              </span>
              <span className="font-body text-[14px] text-[#94A3B8]">
                Backend-only archival citations (&le; 10 req/s fair-access cap)
              </span>
            </div>
            <span className="font-mono text-[14px] text-[#34D399]">HEALTHY</span>
          </div>

          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex items-center justify-between gap-4">
            <div className="flex flex-col">
              <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                Google OAuth 2.0,{" "}
                {status.databaseKind === "postgres" ? "PostgreSQL" : "SQLite"}{" "}
                &amp; Redis
              </span>
              <span className="font-body text-[14px] text-[#94A3B8]">
                HTTP-only sessions · Redis:{" "}
                <span className="font-mono text-[12px]">
                  {(status.redisStatus ?? "disabled").toUpperCase()}
                </span>{" "}
                · Contact:{" "}
                <span className="font-mono text-[12px]">
                  {status.secUserAgentEmail ?? "divyeshlaptopa15@gmail.com"}
                </span>
              </span>
            </div>
            <span
              className={`font-mono text-[14px] ${
                status.googleOAuthConfigured
                  ? "text-[#34D399]"
                  : "text-[#F59E0B]"
              }`}
            >
              {status.googleOAuthConfigured ? "GOOGLE ACTIVE" : "LOCAL AUTH"}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex items-center justify-between gap-4">
            <div className="flex flex-col">
              <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                Multi-Agent AI Engine (Hermes CLI / NVIDIA NIM)
              </span>
              <span className="font-body text-[14px] text-[#94A3B8]">
                Model:{" "}
                <span className="font-mono text-[12px]">
                  {status.llmModel ?? "nvidia/nemotron-3.5-lightning-30b-a3b"}
                </span>{" "}
                · Safe zero-tool fallback to deterministic quant synthesis
              </span>
            </div>
            <span
              className={`font-mono text-[14px] ${
                llmActive ? "text-[#34D399]" : "text-[#94A3B8]"
              }`}
            >
              {status.hermesCliConfigured && status.nvidiaNimConfigured
                ? "HERMES + NIM"
                : status.hermesCliConfigured
                  ? "HERMES CLI"
                  : status.nvidiaNimConfigured
                    ? "NVIDIA NIM"
                    : status.geminiConfigured
                      ? "GEMINI ACTIVE"
                      : status.openaiConfigured
                        ? "OPENAI ACTIVE"
                        : "QUANT FALLBACK"}
            </span>
          </div>
        </div>
      </section>

      {/* Cache & Data Controls */}
      <section className="p-6 rounded-2xl bg-[#171F2B] border border-[#273244] flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1 max-w-lg">
          <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
            Cached Market Data
          </h2>
          <p className="font-body text-[14px] text-[#94A3B8]">
            Clear cached market responses and reset your session report counter.
            Your personal saved reports and watchlist remain intact.
          </p>
          {lastClearedAt && (
            <span className="font-mono text-[12px] text-[#22D3EE]">
              Last cleared: {lastClearedAt.slice(0, 19).replace("T", " ")} UTC
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {clearNotice && (
            <span className="inline-flex items-center gap-1 text-[13px] font-bold text-[#34D399]">
              <CheckCircle2 className="w-4 h-4" /> Cache cleared
            </span>
          )}
          <button
            type="button"
            onClick={handleClearCache}
            className="cursor-pointer inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[14px] font-bold hover:bg-[#1F2937]"
          >
            Clear cached market data
          </button>
        </div>
      </section>
    </WorkspaceShell>
  );
}
