"use client";

import React, { useMemo, useState } from "react";
import { BarChart2, Scale } from "lucide-react";
import { buildFinancialStatementsReport } from "@/lib/financial-statements";
import { formatCurrency } from "@/lib/format";
import {
  computeDcfValuation,
  computeMultiMethodValuation,
  deriveDcfInputsFromPayload,
  deriveDefaultDcfAssumptions,
} from "@/lib/valuation";
import type { StockDetailPayload } from "@/types/stock";

export function FinancialStatementsSection({
  data,
}: {
  data: StockDetailPayload;
}) {
  const [periodMode, setPeriodMode] = useState<"annual" | "quarterly">("annual");
  const curr = data.quote.currency || "USD";
  const unitLabel = curr === "INR" ? "₹B" : "$B";

  const report = useMemo(() => buildFinancialStatementsReport(data), [data]);
  const multiMethod = useMemo(() => {
    const inputs = deriveDcfInputsFromPayload(data);
    let dcf = null;
    if (inputs) {
      try {
        dcf = computeDcfValuation(inputs, deriveDefaultDcfAssumptions(data));
      } catch {
        dcf = null;
      }
    }
    return computeMultiMethodValuation({ payload: data, dcf });
  }, [data]);

  return (
    <div className="flex flex-col gap-7">
      {/* Multi-Method Valuation Comparison */}
      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
        <div>
          <h2 className="font-title text-[19px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
            <Scale className="w-4.5 h-4.5 text-[#22D3EE]" />
            <span>Multi-Method Valuation Comparison</span>
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
            Three independent approaches shown side-by-side — never collapsed into one &ldquo;definitive fair value&rdquo;.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {multiMethod.methods.map((m) => (
            <div
              key={m.method}
              className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/70 flex flex-col gap-2"
            >
              <span className="font-label text-[12px] font-bold text-[#F59E0B]">
                {m.method}
              </span>
              <div className="font-mono text-[22px] font-bold text-[#F1F5F9] tabular-nums">
                {m.base !== null ? formatCurrency(m.base, curr) : "N/A"}
              </div>
              <div className="font-mono text-[11.5px] text-[#94A3B8] tabular-nums">
                Range:{" "}
                {m.low !== null && m.high !== null
                  ? `${formatCurrency(m.low, curr)} – ${formatCurrency(m.high, curr)}`
                  : "N/A"}
              </div>
              <p className="font-body text-[11.5px] text-[#CBD5E1] pt-1 border-t border-[#273244]/50">
                {m.keyAssumptions}
              </p>
              <p className="font-body text-[11px] text-[#94A3B8]">
                Limit: {m.limitations}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Complete Annual & Quarterly Financial Statements */}
      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-title text-[19px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
              <BarChart2 className="w-4.5 h-4.5 text-[#34D399]" />
              <span>Financial Statements &amp; Margin History</span>
            </h2>
            <p className="font-body text-[12.5px] text-[#94A3B8] mt-0.5">
              4Y Rev CAGR:{" "}
              <strong className="font-mono text-[#F1F5F9]">
                {report.revenueCagrPct ?? "N/A"}%
              </strong>{" "}
              · 4Y Earnings CAGR:{" "}
              <strong className="font-mono text-[#F1F5F9]">
                {report.earningsCagrPct ?? "N/A"}%
              </strong>
            </p>
          </div>

          <div className="inline-flex p-1 rounded-full bg-[#171F2B] border border-[#273244]">
            {(["annual", "quarterly"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPeriodMode(m)}
                className={`cursor-pointer px-3.5 py-1 rounded-full font-mono text-[11px] font-bold capitalize ${
                  periodMode === m
                    ? "bg-[#B45309] text-white"
                    : "text-[#94A3B8] hover:text-[#F1F5F9]"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {report.growthDivergenceFlag && (
          <div className="px-4 py-2.5 rounded-xl bg-[#451A03]/70 border border-[#273244] text-[12.5px] text-[#FDE68A]">
            {report.growthDivergenceFlag}
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-[#273244]/70">
          {periodMode === "annual" ? (
            <table className="w-full text-left font-mono text-[11.5px] border-collapse">
              <thead className="bg-[#171F2B] text-[#94A3B8]">
                <tr>
                  <th className="py-2.5 px-3">Period</th>
                  <th className="py-2.5 px-3 text-right">Rev ({unitLabel})</th>
                  <th className="py-2.5 px-3 text-right">Op Inc</th>
                  <th className="py-2.5 px-3 text-right">Net Inc</th>
                  <th className="py-2.5 px-3 text-right">FCF</th>
                  <th className="py-2.5 px-3 text-right">Gross %</th>
                  <th className="py-2.5 px-3 text-right">Net %</th>
                  <th className="py-2.5 px-3 text-right">YoY Rev</th>
                </tr>
              </thead>
              <tbody>
                {report.annual.map((row) => (
                  <tr
                    key={row.fiscalPeriod}
                    className="border-t border-[#273244]/50 text-[#CBD5E1]"
                  >
                    <td className="py-2.5 px-3 font-bold text-[#F1F5F9]">
                      {row.fiscalPeriod}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{row.revenue.toFixed(2)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{row.operatingIncome.toFixed(2)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{row.netIncome.toFixed(2)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#22D3EE]">
                      {row.freeCashFlow.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{row.grossMarginPct.toFixed(1)}%</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{row.netMarginPct.toFixed(1)}%</td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums ${
                        (row.yoyRevenueGrowthPct ?? 0) >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                      }`}
                    >
                      {row.yoyRevenueGrowthPct !== null
                        ? `${row.yoyRevenueGrowthPct >= 0 ? "+" : ""}${row.yoyRevenueGrowthPct.toFixed(1)}%`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left font-mono text-[11.5px] border-collapse">
              <thead className="bg-[#171F2B] text-[#94A3B8]">
                <tr>
                  <th className="py-2.5 px-3">Quarter</th>
                  <th className="py-2.5 px-3 text-right">Rev ({unitLabel})</th>
                  <th className="py-2.5 px-3 text-right">Op Inc</th>
                  <th className="py-2.5 px-3 text-right">Net Inc</th>
                  <th className="py-2.5 px-3 text-right">EPS</th>
                  <th className="py-2.5 px-3 text-right">QoQ Rev</th>
                </tr>
              </thead>
              <tbody>
                {report.quarterly.map((row) => (
                  <tr
                    key={row.fiscalPeriod}
                    className="border-t border-[#273244]/50 text-[#CBD5E1]"
                  >
                    <td className="py-2.5 px-3 font-bold text-[#F1F5F9]">
                      {row.fiscalPeriod}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{row.revenue.toFixed(2)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{row.operatingIncome.toFixed(2)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{row.netIncome.toFixed(2)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{row.eps.toFixed(2)}</td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums ${
                        (row.qoqRevenueGrowthPct ?? 0) >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                      }`}
                    >
                      {row.qoqRevenueGrowthPct !== null
                        ? `${row.qoqRevenueGrowthPct >= 0 ? "+" : ""}${row.qoqRevenueGrowthPct.toFixed(1)}%`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Liquidity, Solvency & Efficiency Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            ["Current Ratio", report.balanceAndLiquidity.currentRatio?.toFixed(2) ?? "N/A"],
            ["Quick Ratio", report.balanceAndLiquidity.quickRatio?.toFixed(2) ?? "N/A"],
            ["Debt / Equity", report.balanceAndLiquidity.debtToEquity !== null ? `${report.balanceAndLiquidity.debtToEquity}x` : "N/A"],
            ["Interest Cov.", report.balanceAndLiquidity.interestCoverage !== null ? `${report.balanceAndLiquidity.interestCoverage}x` : "N/A"],
            ["Net Debt", report.balanceAndLiquidity.netDebtB !== null ? `${report.balanceAndLiquidity.netDebtB} ${unitLabel}` : "N/A"],
            ["Asset Turnover", report.balanceAndLiquidity.assetTurnover !== null ? `${report.balanceAndLiquidity.assetTurnover}x` : "N/A"],
          ].map(([label, val]) => (
            <div
              key={label}
              className="p-3 rounded-xl bg-[#171F2B] border border-[#273244]/60"
            >
              <div className="font-mono text-[10px] text-[#94A3B8]">{label}</div>
              <div className="font-mono text-[15px] font-bold text-[#F1F5F9] tabular-nums mt-0.5">
                {val}
              </div>
            </div>
          ))}
        </div>
        <p className="font-body text-[11.5px] text-[#94A3B8]">
          {report.provenanceNote}
        </p>
      </section>
    </div>
  );
}
