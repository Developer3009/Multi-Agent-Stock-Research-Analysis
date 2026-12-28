"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Activity, Calculator, HeartPulse, ShieldAlert } from "lucide-react";
import { LiteracyTooltip } from "@/components/LiteracyTooltip";
import { formatCurrency } from "@/lib/format";
import {
  detectAnomalies,
  runScenarioSimulation,
  type ScenarioSimulationResult,
} from "@/lib/intelligence";
import {
  computeDcfSensitivity,
  computeDcfValuation,
  computeFinancialHealth,
  deriveDcfInputsFromPayload,
  deriveDefaultDcfAssumptions,
} from "@/lib/valuation";
import type { StockDetailPayload } from "@/types/stock";

export function DcfLabSection({ data }: { data: StockDetailPayload }) {
  const curr = data.quote.currency || "USD";
  const dcfInputs = useMemo(() => deriveDcfInputsFromPayload(data), [data]);
  const dcfDefaults = useMemo(() => deriveDefaultDcfAssumptions(data), [data]);
  const [growthPct, setGrowthPct] = useState<number>(
    dcfDefaults.revenueOrFcfGrowthPct
  );
  const [waccPct, setWaccPct] = useState<number>(dcfDefaults.waccPct);
  const [terminalGrowthPct, setTerminalGrowthPct] = useState<number>(
    dcfDefaults.terminalGrowthPct
  );

  useEffect(() => {
    setGrowthPct(dcfDefaults.revenueOrFcfGrowthPct);
    setWaccPct(dcfDefaults.waccPct);
    setTerminalGrowthPct(dcfDefaults.terminalGrowthPct);
  }, [
    data.quote.symbol,
    dcfDefaults.revenueOrFcfGrowthPct,
    dcfDefaults.waccPct,
    dcfDefaults.terminalGrowthPct,
  ]);

  const dcfCalc = useMemo(() => {
    if (!dcfInputs) {
      return {
        result: null,
        grid: null,
        error: "Insufficient cash-flow or market-cap data to compute a DCF.",
      };
    }
    try {
      const assumptions = {
        currency: dcfInputs.currency,
        forecastYears: 5,
        revenueOrFcfGrowthPct: growthPct,
        fadeToTerminal: true,
        waccPct,
        terminalGrowthPct,
      };
      return {
        result: computeDcfValuation(dcfInputs, assumptions),
        grid: computeDcfSensitivity(
          dcfInputs,
          assumptions,
          [-1.5, -0.75, 0, 0.75, 1.5],
          [-1.0, -0.5, 0, 0.5, 1.0]
        ),
        error: null,
      };
    } catch (err) {
      return {
        result: null,
        grid: null,
        error: err instanceof Error ? err.message : "Invalid DCF assumptions.",
      };
    }
  }, [dcfInputs, growthPct, waccPct, terminalGrowthPct]);

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-title text-[19px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
            <Calculator className="w-4.5 h-4.5 text-[#F59E0B]" />
            <span>Interactive DCF &amp; Sensitivity Matrix</span>
            <LiteracyTooltip topicId="dcf" align="left" />
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
            Adjust growth, discount rate, and terminal growth to test intrinsic value ranges.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setGrowthPct(dcfDefaults.revenueOrFcfGrowthPct);
            setWaccPct(dcfDefaults.waccPct);
            setTerminalGrowthPct(dcfDefaults.terminalGrowthPct);
          }}
          className="cursor-pointer px-3 py-1.5 rounded-full bg-[#171F2B] border border-[#273244] font-mono text-[11px] font-bold text-[#94A3B8] hover:text-[#F1F5F9] transition-colors"
        >
          Reset defaults
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <label className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]/70 flex flex-col gap-2">
          <div className="flex justify-between items-center font-mono text-[11.5px]">
            <span className="text-[#94A3B8] inline-flex items-center gap-1">
              5Y FCF Growth
              <LiteracyTooltip topicId="free_cash_flow" align="left" />
            </span>
            <span className="text-[#F59E0B] font-bold tabular-nums">
              {growthPct.toFixed(1)}%
            </span>
          </div>
          <input
            type="range"
            min={-10}
            max={30}
            step={0.5}
            value={growthPct}
            onChange={(e) => setGrowthPct(Number(e.target.value))}
            className="accent-[#D97706] cursor-pointer"
          />
        </label>

        <label className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]/70 flex flex-col gap-2">
          <div className="flex justify-between items-center font-mono text-[11.5px]">
            <span className="text-[#94A3B8] inline-flex items-center gap-1">
              WACC (Discount)
              <LiteracyTooltip topicId="wacc" />
            </span>
            <span className="text-[#22D3EE] font-bold tabular-nums">
              {waccPct.toFixed(2)}%
            </span>
          </div>
          <input
            type="range"
            min={5}
            max={20}
            step={0.25}
            value={waccPct}
            onChange={(e) => setWaccPct(Number(e.target.value))}
            className="accent-[#22D3EE] cursor-pointer"
          />
        </label>

        <label className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]/70 flex flex-col gap-2">
          <div className="flex justify-between items-center font-mono text-[11.5px]">
            <span className="text-[#94A3B8] inline-flex items-center gap-1">
              Terminal Growth
              <LiteracyTooltip topicId="terminal_growth" align="right" />
            </span>
            <span className="text-[#34D399] font-bold tabular-nums">
              {terminalGrowthPct.toFixed(2)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={8}
            step={0.25}
            value={terminalGrowthPct}
            onChange={(e) => setTerminalGrowthPct(Number(e.target.value))}
            className="accent-[#34D399] cursor-pointer"
          />
        </label>
      </div>

      {dcfCalc.error ? (
        <div className="p-3.5 rounded-xl bg-[#450A0A] border border-[#F87171]/30 text-[13px] text-[#FCA5A5]">
          {dcfCalc.error}
        </div>
      ) : dcfCalc.result && dcfCalc.grid ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
              <div className="font-label text-[11px] font-bold uppercase tracking-[0.4px] text-[#94A3B8]">
                Implied Value
              </div>
              <div className="font-mono text-[22px] font-bold text-[#F1F5F9] tabular-nums mt-1">
                {formatCurrency(dcfCalc.result.impliedPricePerShare, curr)}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
              <div className="font-label text-[11px] font-bold uppercase tracking-[0.4px] text-[#94A3B8]">
                vs Current Price
              </div>
              <div
                className={`font-mono text-[22px] font-bold tabular-nums mt-1 ${
                  dcfCalc.result.impliedUpsidePct >= 0
                    ? "text-[#34D399]"
                    : "text-[#F87171]"
                }`}
              >
                {dcfCalc.result.impliedUpsidePct >= 0 ? "+" : ""}
                {dcfCalc.result.impliedUpsidePct.toFixed(1)}%
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
              <div className="font-label text-[11px] font-bold uppercase tracking-[0.4px] text-[#94A3B8]">
                Terminal % of EV
              </div>
              <div className="font-mono text-[22px] font-bold text-[#F59E0B] tabular-nums mt-1">
                {dcfCalc.result.terminalShareOfEvPct.toFixed(1)}%
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
              <div className="font-label text-[11px] font-bold uppercase tracking-[0.4px] text-[#94A3B8]">
                PV Forecast FCF
              </div>
              <div className="font-mono text-[20px] font-bold text-[#22D3EE] tabular-nums mt-1">
                {curr === "INR" ? "₹" : "$"}
                {(dcfCalc.result.sumPvForecastFcf / 1e9).toFixed(2)}B
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#273244]/70">
            <table className="w-full text-left font-mono text-[12px] border-collapse">
              <thead className="bg-[#171F2B]">
                <tr className="text-[#94A3B8] border-b border-[#273244]">
                  <th className="py-2.5 px-3">WACC \ g</th>
                  {dcfCalc.grid.terminalGrowthValuesPct.map((g) => (
                    <th key={g} className="py-2.5 px-3 text-right">
                      {g.toFixed(2)}%
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dcfCalc.grid.cells.map((row, ri) => (
                  <tr
                    key={ri}
                    className="border-b border-[#273244]/50 last:border-b-0"
                  >
                    <td className="py-2.5 px-3 font-bold text-[#22D3EE] bg-[#171F2B]/50">
                      {dcfCalc.grid!.waccValuesPct[ri].toFixed(2)}%
                    </td>
                    {row.map((cell, ci) => {
                      const isCenter = ri === 2 && ci === 2;
                      const colorClass =
                        cell.upsidePct === null
                          ? "text-[#64748B]"
                          : cell.upsidePct >= 10
                            ? "text-[#34D399]"
                            : cell.upsidePct <= -10
                              ? "text-[#F87171]"
                              : "text-[#F1F5F9]";
                      return (
                        <td
                          key={ci}
                          className={`py-2.5 px-3 text-right tabular-nums ${colorClass} ${
                            isCenter ? "bg-[#B45309]/25 font-bold" : ""
                          }`}
                        >
                          {cell.impliedPrice === null
                            ? "N/A"
                            : formatCurrency(cell.impliedPrice, curr)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="font-body text-[12px] text-[#94A3B8]">
            {dcfCalc.result.disclaimer}
          </p>
        </>
      ) : null}
    </section>
  );
}

export function FinancialHealthSection({ data }: { data: StockDetailPayload }) {
  const health = useMemo(
    () =>
      data.financialHealth ??
      computeFinancialHealth(
        data.fundamentals,
        data.riskMetrics?.annualizedVolatilityPct ?? null,
        data.riskMetrics?.maxDrawdownPct ?? null
      ),
    [data]
  );

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-title text-[19px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
            <HeartPulse className="w-4.5 h-4.5 text-[#34D399]" />
            <span>5-Dimension Financial Health</span>
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
            Weighted across profitability, cash generation, solvency, efficiency, and return stability.
          </p>
        </div>
        <div className="text-right">
          <div className="font-mono text-[26px] font-bold text-[#F1F5F9] tabular-nums leading-none">
            {health.overallScore}
            <span className="text-[14px] text-[#94A3B8] font-normal">/100</span>
          </div>
          <span className="font-mono text-[11px] font-bold text-[#34D399]">
            {health.tier.toUpperCase()}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
        {health.dimensions.map((d) => (
          <div
            key={d.key}
            className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-bold text-[#F1F5F9] truncate">{d.label}</span>
              <span className="font-mono text-[10.5px] text-[#94A3B8]">
                {d.weightPct}%
              </span>
            </div>
            <div className="font-mono text-[20px] font-bold text-[#22D3EE] tabular-nums leading-none">
              {d.score}
            </div>
            <div className="w-full h-1.5 rounded-full bg-[#0B0F14] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  d.score >= 75
                    ? "bg-[#34D399]"
                    : d.score >= 55
                      ? "bg-[#F59E0B]"
                      : "bg-[#F87171]"
                }`}
                style={{ width: `${d.score}%` }}
              />
            </div>
            <span className="font-body text-[11.5px] text-[#94A3B8] leading-snug">
              {d.detail}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function AnomaliesSection({ data }: { data: StockDetailPayload }) {
  const anomalies = useMemo(
    () => data.anomalies ?? detectAnomalies(data.bars, data.news),
    [data]
  );

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-title text-[19px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
            <Activity className="w-4.5 h-4.5 text-[#F59E0B]" />
            <span>Rolling Z-Score Anomalies</span>
            <LiteracyTooltip topicId="z_score" align="left" />
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
            Sessions exceeding |Z| ≥ 2.5 across daily returns, volume, or 20D volatility.
          </p>
        </div>
        <span className="font-mono text-[11.5px] px-2.5 py-1 rounded-full bg-[#171F2B] border border-[#273244] text-[#94A3B8]">
          {anomalies.length} detected
        </span>
      </div>

      {anomalies.length === 0 ? (
        <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60 text-[13px] text-[#94A3B8]">
          No statistically unusual sessions (|Z| ≥ 2.5) were detected in the recent 90-session window.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {anomalies.map((a, idx) => (
            <div
              key={idx}
              className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60 flex flex-col gap-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[12px] font-bold text-[#F1F5F9]">
                  {a.date} · {a.metric.replace("_", " ").toUpperCase()}
                </span>
                <span
                  className={`font-mono text-[10.5px] font-bold px-2 py-0.5 rounded-full ${
                    a.severity === "high"
                      ? "bg-[#450A0A] text-[#FCA5A5]"
                      : "bg-[#451A03] text-[#FDE68A]"
                  }`}
                >
                  Z = {a.zScore}
                </span>
              </div>
              <p className="font-body text-[13px] text-[#CBD5E1]">{a.summary}</p>
              {a.nearbyHeadlines.length > 0 && (
                <p className="font-body text-[11.5px] text-[#94A3B8] line-clamp-2">
                  Nearby: {a.nearbyHeadlines.join(" · ")}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function ScenarioStressSection({ data }: { data: StockDetailPayload }) {
  const curr = data.quote.currency || "USD";
  const [revDelta, setRevDelta] = useState(-10);
  const [costDelta, setCostDelta] = useState(5);
  const [rateBps, setRateBps] = useState(100);
  const [debtDelta, setDebtDelta] = useState(10);
  const [mktDrop, setMktDrop] = useState(-15);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const scenario: ScenarioSimulationResult = useMemo(
    () =>
      runScenarioSimulation({
        symbol: data.quote.symbol,
        currentPrice: data.quote.price,
        peRatio: data.fundamentals.peRatio,
        profitMarginPct: data.fundamentals.profitMarginPct,
        debtToEquity: data.fundamentals.debtToEquity,
        beta: data.fundamentals.beta,
        revenueDeltaPct: revDelta,
        operatingCostDeltaPct: costDelta,
        interestRateDeltaBps: rateBps,
        debtDeltaPct: debtDelta,
        marketDrawdownPct: mktDrop,
      }),
    [data, revDelta, costDelta, rateBps, debtDelta, mktDrop]
  );

  const persistScenario = async () => {
    setSavedNotice(null);
    const res = await fetch("/api/v1/intelligence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "simulate_scenario",
        symbol: data.quote.symbol,
        revenueDeltaPct: revDelta,
        operatingCostDeltaPct: costDelta,
        interestRateDeltaBps: rateBps,
        debtDeltaPct: debtDelta,
        marketDrawdownPct: mktDrop,
      }),
    }).catch(() => null);
    if (res && res.ok) {
      setSavedNotice("Saved to archive");
      setTimeout(() => setSavedNotice(null), 2500);
    } else {
      setSavedNotice("Sign in to save");
    }
  };

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-title text-[19px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
            <ShieldAlert className="w-4.5 h-4.5 text-[#F87171]" />
            <span>What-If Stress Simulator</span>
            <LiteracyTooltip topicId="beta" align="left" />
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
            Stress-test macro, rate, margin, and leverage shocks in isolation from your baseline report.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {savedNotice && (
            <span className="font-mono text-[11px] text-[#34D399]">
              {savedNotice}
            </span>
          )}
          <button
            type="button"
            onClick={persistScenario}
            className="cursor-pointer px-4 py-1.5 rounded-full bg-[#B45309] text-white text-[12px] font-bold hover:bg-[#92400E] transition-colors"
          >
            Save scenario
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          ["Rev Delta %", revDelta, setRevDelta, -40, 40],
          ["Cost Delta %", costDelta, setCostDelta, -20, 40],
          ["Rate bps", rateBps, setRateBps, -200, 400],
          ["Debt Delta %", debtDelta, setDebtDelta, -30, 60],
          ["Market Drop %", mktDrop, setMktDrop, -40, 20],
        ].map(([label, val, setter, min, max]) => (
          <label
            key={label as string}
            className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]/70 flex flex-col gap-1.5"
          >
            <div className="flex justify-between font-mono text-[11px]">
              <span className="text-[#94A3B8]">{label as string}</span>
              <strong className="text-[#F1F5F9] tabular-nums">
                {val as number}
              </strong>
            </div>
            <input
              type="range"
              min={min as number}
              max={max as number}
              value={val as number}
              onChange={(e) =>
                (setter as (n: number) => void)(Number(e.target.value))
              }
              className="accent-[#D97706] cursor-pointer"
            />
          </label>
        ))}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
          <div className="font-label text-[11px] font-bold uppercase tracking-[0.4px] text-[#94A3B8]">
            Combined Impact
          </div>
          <div
            className={`font-mono text-[22px] font-bold tabular-nums mt-1 ${
              scenario.combinedIllustrativeImpactPct >= 0
                ? "text-[#34D399]"
                : "text-[#F87171]"
            }`}
          >
            {scenario.combinedIllustrativeImpactPct >= 0 ? "+" : ""}
            {scenario.combinedIllustrativeImpactPct}%
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
          <div className="font-label text-[11px] font-bold uppercase tracking-[0.4px] text-[#94A3B8]">
            Illustrative Price
          </div>
          <div className="font-mono text-[22px] font-bold text-[#F1F5F9] tabular-nums mt-1">
            {formatCurrency(scenario.illustrativeStressedPrice, curr)}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
          <div className="font-label text-[11px] font-bold uppercase tracking-[0.4px] text-[#94A3B8]">
            Stressed Margin
          </div>
          <div className="font-mono text-[22px] font-bold text-[#22D3EE] tabular-nums mt-1">
            {scenario.stressedMarginPct?.toFixed(1) ?? "N/A"}%
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
          <div className="font-label text-[11px] font-bold uppercase tracking-[0.4px] text-[#94A3B8]">
            Stress Tier
          </div>
          <div className="font-mono text-[16px] font-bold text-[#F59E0B] mt-2">
            {scenario.riskTag}
          </div>
        </div>
      </div>

      <p className="font-body text-[12px] text-[#94A3B8]">
        {scenario.disclaimer}
      </p>
    </section>
  );
}

/**
 * Legacy combined panel preserved for standalone usage.
 */
export function IntelligenceValuationPanel({
  data,
}: {
  data: StockDetailPayload;
}) {
  return (
    <div className="flex flex-col gap-6">
      <DcfLabSection data={data} />
      <FinancialHealthSection data={data} />
      <AnomaliesSection data={data} />
      <ScenarioStressSection data={data} />
    </div>
  );
}
