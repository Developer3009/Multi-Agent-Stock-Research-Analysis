"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  Calculator,
  HeartPulse,
  ShieldAlert,
} from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { detectAnomalies, runScenarioSimulation, type ScenarioSimulationResult } from "@/lib/intelligence";
import {
  computeDcfSensitivity,
  computeDcfValuation,
  computeFinancialHealth,
  deriveDcfInputsFromPayload,
  deriveDefaultDcfAssumptions,
} from "@/lib/valuation";
import type { StockDetailPayload } from "@/types/stock";

type PanelTab = "dcf" | "health" | "anomalies" | "scenario";

export function IntelligenceValuationPanel({
  data,
}: {
  data: StockDetailPayload;
}) {
  const [tab, setTab] = useState<PanelTab>("dcf");
  const curr = data.quote.currency || "USD";

  // DCF inputs & interactive sliders
  const dcfInputs = useMemo(() => deriveDcfInputsFromPayload(data), [data]);
  const dcfDefaults = useMemo(() => deriveDefaultDcfAssumptions(data), [data]);
  const [growthPct, setGrowthPct] = useState<number>(dcfDefaults.revenueOrFcfGrowthPct);
  const [waccPct, setWaccPct] = useState<number>(dcfDefaults.waccPct);
  const [terminalGrowthPct, setTerminalGrowthPct] = useState<number>(dcfDefaults.terminalGrowthPct);

  // Sync defaults when ticker changes
  React.useEffect(() => {
    setGrowthPct(dcfDefaults.revenueOrFcfGrowthPct);
    setWaccPct(dcfDefaults.waccPct);
    setTerminalGrowthPct(dcfDefaults.terminalGrowthPct);
  }, [data.quote.symbol, dcfDefaults.revenueOrFcfGrowthPct, dcfDefaults.waccPct, dcfDefaults.terminalGrowthPct]);

  const dcfCalc = useMemo(() => {
    if (!dcfInputs) return { result: null, grid: null, error: "Insufficient cash-flow/market-cap data." };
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
        grid: computeDcfSensitivity(dcfInputs, assumptions, [-1.5, -0.75, 0, 0.75, 1.5], [-1.0, -0.5, 0, 0.5, 1.0]),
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

  const anomalies = useMemo(
    () => data.anomalies ?? detectAnomalies(data.bars, data.news),
    [data]
  );

  // What-If Scenario Simulator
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
      setSavedNotice("Scenario saved to archive");
      setTimeout(() => setSavedNotice(null), 2500);
    } else {
      setSavedNotice("Sign in to persist scenarios");
    }
  };

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
            Valuation &amp; Intelligence Lab
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8]">
            Deterministic DCF sensitivity, 5D financial health, rolling Z-score anomalies, and what-if stress testing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-full bg-[#0B0F14] border border-[#273244]">
          {(
            [
              ["dcf", "DCF & Matrix", Calculator],
              ["health", "5D Health", HeartPulse],
              ["anomalies", `Anomalies (${anomalies.length})`, Activity],
              ["scenario", "What-If Stress", ShieldAlert],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-mono text-[11px] font-bold transition-colors ${
                tab === key
                  ? "bg-[#B45309] text-white"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {tab === "dcf" && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1.5">
              <div className="flex justify-between font-mono text-[11.5px]">
                <span className="text-[#94A3B8]">5Y FCF Growth</span>
                <span className="text-[#F59E0B] font-bold">{growthPct.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={-10}
                max={30}
                step={0.5}
                value={growthPct}
                onChange={(e) => setGrowthPct(Number(e.target.value))}
                className="accent-[#D97706]"
              />
            </label>
            <label className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1.5">
              <div className="flex justify-between font-mono text-[11.5px]">
                <span className="text-[#94A3B8]">WACC (Discount)</span>
                <span className="text-[#22D3EE] font-bold">{waccPct.toFixed(2)}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={20}
                step={0.25}
                value={waccPct}
                onChange={(e) => setWaccPct(Number(e.target.value))}
                className="accent-[#22D3EE]"
              />
            </label>
            <label className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1.5">
              <div className="flex justify-between font-mono text-[11.5px]">
                <span className="text-[#94A3B8]">Terminal Growth</span>
                <span className="text-[#34D399] font-bold">{terminalGrowthPct.toFixed(2)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={8}
                step={0.25}
                value={terminalGrowthPct}
                onChange={(e) => setTerminalGrowthPct(Number(e.target.value))}
                className="accent-[#34D399]"
              />
            </label>
          </div>

          {dcfCalc.error ? (
            <div className="p-3 rounded-xl bg-[#450A0A] border border-[#F87171]/30 text-[13px] text-[#FCA5A5]">
              {dcfCalc.error}
            </div>
          ) : dcfCalc.result && dcfCalc.grid ? (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
                  <div className="font-label text-[11px] text-[#94A3B8]">Implied DCF Value</div>
                  <div className="font-mono text-[18px] font-bold text-[#F1F5F9]">
                    {formatCurrency(dcfCalc.result.impliedPricePerShare, curr)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
                  <div className="font-label text-[11px] text-[#94A3B8]">vs Current Price</div>
                  <div
                    className={`font-mono text-[18px] font-bold ${
                      dcfCalc.result.impliedUpsidePct >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                    }`}
                  >
                    {dcfCalc.result.impliedUpsidePct >= 0 ? "+" : ""}
                    {dcfCalc.result.impliedUpsidePct.toFixed(1)}%
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
                  <div className="font-label text-[11px] text-[#94A3B8]">Terminal % of EV</div>
                  <div className="font-mono text-[18px] font-bold text-[#F59E0B]">
                    {dcfCalc.result.terminalShareOfEvPct.toFixed(1)}%
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
                  <div className="font-label text-[11px] text-[#94A3B8]">PV Forecast FCF</div>
                  <div className="font-mono text-[14px] font-bold text-[#22D3EE]">
                    {curr === "INR" ? "₹" : "$"}
                    {(dcfCalc.result.sumPvForecastFcf / 1e9).toFixed(2)}B
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-[11.5px] border-collapse">
                  <thead>
                    <tr className="text-[#94A3B8] border-b border-[#273244]">
                      <th className="py-2 pr-3">WACC \ g</th>
                      {dcfCalc.grid.terminalGrowthValuesPct.map((g) => (
                        <th key={g} className="py-2 px-2 text-right">
                          {g.toFixed(2)}%
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dcfCalc.grid.cells.map((row, ri) => (
                      <tr key={ri} className="border-b border-[#273244]/50">
                        <td className="py-2 pr-3 font-bold text-[#22D3EE]">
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
                              className={`py-2 px-2 text-right tabular-nums ${colorClass} ${
                                isCenter ? "bg-[#B45309]/25 font-bold rounded" : ""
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
              <p className="font-body text-[12px] text-[#64748B]">
                {dcfCalc.result.disclaimer}
              </p>
            </>
          ) : null}
        </div>
      )}

      {tab === "health" && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between p-4 rounded-xl bg-[#171F2B] border border-[#273244]">
            <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
              Overall Financial Health Tier: <span className="text-[#34D399]">{health.tier}</span>
            </span>
            <span className="font-mono text-[22px] font-bold text-[#F59E0B]">
              {health.overallScore}/100
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {health.dimensions.map((d) => (
              <div key={d.key} className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-bold text-[#F1F5F9]">
                    {d.label} <span className="font-mono text-[11px] text-[#64748B]">({d.weightPct}%)</span>
                  </span>
                  <span className="font-mono font-bold text-[#22D3EE]">{d.score}/100</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#0B0F14] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      d.score >= 75 ? "bg-[#34D399]" : d.score >= 55 ? "bg-[#F59E0B]" : "bg-[#F87171]"
                    }`}
                    style={{ width: `${d.score}%` }}
                  />
                </div>
                <span className="font-body text-[12px] text-[#94A3B8]">{d.detail}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "anomalies" && (
        <div className="flex flex-col gap-2.5">
          {anomalies.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] text-[13px] text-[#94A3B8]">
              No rolling 60-session Z-score anomalies (|Z| ≥ 2.5) detected in the recent window.
            </div>
          ) : (
            anomalies.map((a, idx) => (
              <div key={idx} className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-bold text-[#F1F5F9]">
                    {a.date} · {a.metric.replace("_", " ").toUpperCase()}
                  </span>
                  <span
                    className={`font-mono text-[11px] px-2 py-0.5 rounded ${
                      a.severity === "high"
                        ? "bg-[#450A0A] text-[#FCA5A5]"
                        : "bg-[#451A03] text-[#FDE68A]"
                    }`}
                  >
                    Z = {a.zScore} ({a.severity.toUpperCase()})
                  </span>
                </div>
                <p className="font-body text-[13px] text-[#CBD5E1]">{a.summary}</p>
                {a.nearbyHeadlines.length > 0 && (
                  <p className="font-body text-[11.5px] text-[#94A3B8]">
                    Nearby headline: {a.nearbyHeadlines.join(" | ")}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === "scenario" && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              ["Rev Delta %", revDelta, setRevDelta, -40, 40],
              ["Cost Delta %", costDelta, setCostDelta, -20, 40],
              ["Rate bps", rateBps, setRateBps, -200, 400],
              ["Debt Delta %", debtDelta, setDebtDelta, -30, 60],
              ["Market Drop %", mktDrop, setMktDrop, -40, 20],
            ].map(([label, val, setter, min, max]) => (
              <label key={label as string} className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
                <span className="font-mono text-[10.5px] text-[#94A3B8]">
                  {label as string}: <strong className="text-[#F1F5F9]">{val as number}</strong>
                </span>
                <input
                  type="range"
                  min={min as number}
                  max={max as number}
                  value={val as number}
                  onChange={(e) => (setter as (n: number) => void)(Number(e.target.value))}
                  className="accent-[#D97706]"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
              <div className="text-[11px] text-[#94A3B8]">Combined Impact</div>
              <div
                className={`font-mono text-[18px] font-bold ${
                  scenario.combinedIllustrativeImpactPct >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                }`}
              >
                {scenario.combinedIllustrativeImpactPct >= 0 ? "+" : ""}
                {scenario.combinedIllustrativeImpactPct}%
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
              <div className="text-[11px] text-[#94A3B8]">Illustrative Price</div>
              <div className="font-mono text-[18px] font-bold text-[#F1F5F9]">
                {formatCurrency(scenario.illustrativeStressedPrice, curr)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
              <div className="text-[11px] text-[#94A3B8]">Stressed Margin</div>
              <div className="font-mono text-[18px] font-bold text-[#22D3EE]">
                {scenario.stressedMarginPct?.toFixed(1) ?? "N/A"}%
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col justify-between">
              <div className="text-[11px] text-[#94A3B8]">Stress Tier</div>
              <div className="font-mono text-[14px] font-bold text-[#F59E0B]">{scenario.riskTag}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-body text-[12px] text-[#64748B]">{scenario.disclaimer}</p>
            <div className="flex items-center gap-2">
              {savedNotice && <span className="font-mono text-[11px] text-[#34D399]">{savedNotice}</span>}
              <button
                type="button"
                onClick={persistScenario}
                className="cursor-pointer px-4 py-1.5 rounded-full bg-[#B45309] text-white text-[12px] font-bold hover:bg-[#92400E]"
              >
                Save scenario
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
