"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Compass,
  Globe2,
  Layers,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { formatCurrency } from "@/lib/format";
import type { MacroSnapshot } from "@/lib/market-data/macro";
import {
  buildThreeScenarioPlaybook,
  computeAdvancedIndicators,
  computePersonaConsensus,
  computeReverseDcf,
  type TraderPersona,
} from "@/lib/trader-playbook";
import type { StockDetailPayload } from "@/types/stock";

const PERSONAS: Array<{ key: TraderPersona; label: string }> = [
  { key: "intraday", label: "Intraday" },
  { key: "swing", label: "Swing" },
  { key: "positional", label: "Positional" },
  { key: "long_term", label: "Long-Term" },
];

export function SixPillarTraderPanel({
  data,
}: {
  data: StockDetailPayload;
}) {
  const curr = data.quote.currency || "USD";
  const [persona, setPersona] = useState<TraderPersona>("swing");
  const [macro, setMacro] = useState<MacroSnapshot | null>(null);

  useEffect(() => {
    fetch("/api/v1/macro")
      .then((r) => (r.ok ? r.json() : null))
      .then((json: MacroSnapshot | null) => {
        if (json) setMacro(json);
      })
      .catch(() => undefined);
  }, []);

  const adv = useMemo(() => computeAdvancedIndicators(data), [data]);
  const personaResult = useMemo(
    () => computePersonaConsensus(data, persona),
    [data, persona]
  );
  const playbook = useMemo(
    () => buildThreeScenarioPlaybook(data, adv),
    [data, adv]
  );
  const reverseDcf = useMemo(() => computeReverseDcf(data), [data]);
  const maxBinShare = Math.max(
    1,
    ...adv.volumeProfile.bins.map((b) => b.sharePct)
  );

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-6">
      {/* Header + Trader Persona Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-title text-[20px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#22D3EE]" />
            6-Pillar Trader Playbook &amp; Market Context
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8]">
            Macro regime, ADX/Stochastic/OBV/Volume Profile, Reverse-DCF expectations, and 3-scenario confirmation triggers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-full bg-[#0B0F14] border border-[#273244]">
          {PERSONAS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPersona(p.key)}
              className={`cursor-pointer px-3 py-1.5 rounded-full font-mono text-[11px] font-bold transition-colors ${
                persona === p.key
                  ? "bg-[#B45309] text-white"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Macro Context Strip */}
      <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 font-label text-[12px] font-bold text-[#F1F5F9]">
            <Globe2 className="w-4 h-4 text-[#22D3EE]" />
            <span>Global &amp; India Macro Regime</span>
            {macro && (
              <span
                className={`font-mono text-[10.5px] px-2 py-0.5 rounded ${
                  macro.regime === "Risk-On"
                    ? "bg-[#064E3B] text-[#34D399]"
                    : macro.regime === "Risk-Off"
                      ? "bg-[#450A0A] text-[#FCA5A5]"
                      : "bg-[#451A03] text-[#FDE68A]"
                }`}
              >
                {macro.regime.toUpperCase()} · {macro.mode.toUpperCase()}
              </span>
            )}
          </div>
          {macro && (
            <span className="font-body text-[11.5px] text-[#94A3B8]">
              {macro.regimeNote}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
          {(macro?.items ?? []).map((item) => (
            <div
              key={item.id}
              className="p-2 rounded-lg bg-[#0B0F14] border border-[#273244] flex flex-col gap-0.5"
            >
              <span className="font-mono text-[9.5px] text-[#64748B] truncate">
                {item.label}
              </span>
              <span className="font-mono text-[11.5px] font-bold text-[#F1F5F9] tabular-nums">
                {item.unit === "%"
                  ? `${item.price.toFixed(2)}%`
                  : `${item.unit}${item.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`}
              </span>
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  item.changePct >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                }`}
              >
                {item.changePct >= 0 ? "+" : ""}
                {item.changePct.toFixed(2)}%
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Trader Style Weighted Consensus + Reverse-DCF */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-label text-[12px] font-bold text-[#F59E0B]">
                {personaResult.label} Style Weighting ({personaResult.holdingPeriod})
              </div>
              <p className="font-body text-[12px] text-[#94A3B8]">
                {personaResult.focusNote}
              </p>
            </div>
            <div className="text-right">
              <div className="font-mono text-[22px] font-bold text-[#F1F5F9]">
                {personaResult.weightedScore}/100
              </div>
              <div className="font-mono text-[11px] text-[#22D3EE]">
                {personaResult.posture}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pt-1 font-mono text-[10.5px]">
            {Object.entries(personaResult.weights).map(([k, v]) => (
              <span
                key={k}
                className="px-2 py-0.5 rounded bg-[#0B0F14] border border-[#273244] text-[#CBD5E1]"
              >
                {k.toUpperCase()} {v}%
              </span>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
          <div className="inline-flex items-center gap-1.5 font-label text-[12px] font-bold text-[#22D3EE]">
            <Compass className="w-4 h-4" />
            <span>Reverse-DCF Reality Check</span>
          </div>
          {reverseDcf ? (
            <>
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-[20px] font-bold text-[#F1F5F9]">
                  {reverseDcf.implied5yGrowthPct !== null
                    ? `${reverseDcf.implied5yGrowthPct}% / yr`
                    : "N/A"}
                </span>
                <span className="font-mono text-[11px] text-[#94A3B8]">
                  implied (vs {reverseDcf.historicalGrowthPct ?? "N/A"}% actual)
                </span>
              </div>
              <p className="font-body text-[12px] text-[#CBD5E1]">
                {reverseDcf.interpretation}
              </p>
              <span className="font-mono text-[10px] text-[#64748B]">
                WACC {reverseDcf.waccPct}% · Terminal g {reverseDcf.terminalGrowthPct}%
              </span>
            </>
          ) : (
            <p className="font-body text-[12px] text-[#94A3B8]">
              Insufficient market-cap or cash-flow data for Reverse-DCF.
            </p>
          )}
        </div>
      </div>

      {/* Advanced Indicators: ADX, Stochastic, OBV + Volume Profile POC */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 grid grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
            <span className="font-mono text-[10.5px] text-[#94A3B8]">ADX-14 (Trend)</span>
            <span className="font-mono text-[18px] font-bold text-[#F1F5F9]">
              {adv.adx14 ?? "N/A"}
            </span>
            <span className="font-mono text-[10px] text-[#22D3EE]">
              {adv.trendRegime}
            </span>
            <span className="font-mono text-[10px] text-[#64748B]">
              +DI {adv.plusDi?.toFixed(1) ?? "—"} / -DI {adv.minusDi?.toFixed(1) ?? "—"}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
            <span className="font-mono text-[10.5px] text-[#94A3B8]">Stochastic (14,3)</span>
            <span className="font-mono text-[18px] font-bold text-[#F1F5F9]">
              {adv.stochasticK ?? "N/A"}
            </span>
            <span
              className={`font-mono text-[10px] ${
                adv.stochasticSignal === "Overbought"
                  ? "text-[#F87171]"
                  : adv.stochasticSignal === "Oversold"
                    ? "text-[#34D399]"
                    : "text-[#94A3B8]"
              }`}
            >
              {adv.stochasticSignal}
            </span>
            <span className="font-mono text-[10px] text-[#64748B]">
              %D {adv.stochasticD ?? "—"}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
            <span className="font-mono text-[10.5px] text-[#94A3B8]">OBV Flow (20D)</span>
            <span
              className={`font-mono text-[14px] font-bold ${
                adv.obvDirection === "Accumulation"
                  ? "text-[#34D399]"
                  : adv.obvDirection === "Distribution"
                    ? "text-[#F87171]"
                    : "text-[#94A3B8]"
              }`}
            >
              {adv.obvDirection}
            </span>
            <span className="font-mono text-[11px] text-[#F1F5F9]">
              {adv.obvChange20dPct !== null
                ? `${adv.obvChange20dPct >= 0 ? "+" : ""}${adv.obvChange20dPct}%`
                : "N/A"}
            </span>
            <span className="font-mono text-[10px] text-[#64748B]">
              Volume-confirmed
            </span>
          </div>
        </div>

        {/* Volume Profile Mini-Chart */}
        <div className="lg:col-span-6 p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="inline-flex items-center gap-1.5 font-mono font-bold text-[#F1F5F9]">
              <BarChart3 className="w-3.5 h-3.5 text-[#F59E0B]" />
              Volume Profile (120-bar POC)
            </span>
            <span className="font-mono text-[#F59E0B]">
              POC:{" "}
              {adv.volumeProfile.pocPrice !== null
                ? formatCurrency(adv.volumeProfile.pocPrice, curr)
                : "N/A"}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            {[...adv.volumeProfile.bins].reverse().slice(0, 8).map((bin, idx) => (
              <div key={idx} className="flex items-center gap-2 font-mono text-[10px]">
                <span className="w-16 text-right text-[#94A3B8] tabular-nums">
                  {bin.priceMid.toFixed(1)}
                </span>
                <div className="flex-1 h-2.5 rounded bg-[#0B0F14] overflow-hidden">
                  <div
                    className={`h-full rounded ${
                      bin.isPoc ? "bg-[#F59E0B]" : "bg-[#22D3EE]/60"
                    }`}
                    style={{ width: `${Math.max(4, (bin.sharePct / maxBinShare) * 100)}%` }}
                  />
                </div>
                <span className="w-10 text-right text-[#64748B] tabular-nums">
                  {bin.sharePct}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3-Scenario Playbook */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-[#064E3B]/25 border border-[#34D399]/30 flex flex-col gap-2">
          <div className="inline-flex items-center gap-1.5 font-label text-[12px] font-bold text-[#34D399]">
            <TrendingUp className="w-4 h-4" />
            <span>{playbook.bullish.title}</span>
          </div>
          <ul className="flex flex-col gap-1.5 font-body text-[12px] text-[#CBD5E1] list-disc pl-4">
            {playbook.bullish.triggers.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>

        <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
          <div className="font-label text-[12px] font-bold text-[#FDE68A]">
            {playbook.sideways.title}
          </div>
          <ul className="flex flex-col gap-1.5 font-body text-[12px] text-[#CBD5E1] list-disc pl-4">
            {playbook.sideways.triggers.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>

        <div className="p-4 rounded-xl bg-[#450A0A]/30 border border-[#F87171]/30 flex flex-col gap-2">
          <div className="inline-flex items-center gap-1.5 font-label text-[12px] font-bold text-[#F87171]">
            <TrendingDown className="w-4 h-4" />
            <span>{playbook.bearish.title}</span>
          </div>
          <ul className="flex flex-col gap-1.5 font-body text-[12px] text-[#CBD5E1] list-disc pl-4">
            {playbook.bearish.triggers.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      </div>

      <p className="font-body text-[11.5px] text-[#64748B]">
        {playbook.disclaimer} · Regime: {playbook.regimeLabel}
      </p>
    </section>
  );
}
