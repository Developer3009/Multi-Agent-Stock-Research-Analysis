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
import { LiteracyTooltip } from "@/components/LiteracyTooltip";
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

export function MacroContextStrip() {
  const [macro, setMacro] = useState<MacroSnapshot | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    fetch("/api/v1/macro")
      .then((r) => (r.ok ? r.json() : null))
      .then((json: MacroSnapshot | null) => {
        if (json) setMacro(json);
      })
      .catch(() => undefined);
  }, []);

  if (!macro) {
    return null;
  }

  const keyItems = macro.items.slice(0, 5);
  const visibleItems = expanded ? macro.items : keyItems;

  return (
    <section className="px-5 py-4 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap items-center gap-2 font-body text-[13.5px] font-medium text-[#F1F5F9]">
          <Globe2 className="w-4 h-4 text-[#22D3EE]" />
          <span>Market Backdrop:</span>
          <span
            className={`font-mono text-[11px] font-medium px-2.5 py-0.5 rounded-full ${
              macro.regime === "Risk-On"
                ? "bg-[#064E3B] text-[#34D399]"
                : macro.regime === "Risk-Off"
                  ? "bg-[#450A0A] text-[#FCA5A5]"
                  : "bg-[#451A03] text-[#FDE68A]"
            }`}
          >
            {macro.regime}
          </span>
          <span className="hidden sm:inline text-[12.5px] text-[#94A3B8]">
            {macro.regimeNote}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="cursor-pointer font-mono text-[11px] text-[#94A3B8] hover:text-[#F1F5F9] transition-colors"
        >
          {expanded ? "Show fewer" : `All ${macro.items.length} indices`}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 border-t border-[#273244]/50">
        {visibleItems.map((item) => (
          <div key={item.id} className="inline-flex items-baseline gap-2">
            <span className="font-mono text-[11px] text-[#94A3B8]">
              {item.label}
            </span>
            <span className="font-mono text-[12.5px] font-medium text-[#F1F5F9] tabular-nums">
              {item.unit === "%"
                ? `${item.price.toFixed(2)}%`
                : `${item.unit}${item.price.toLocaleString("en-IN", {
                    maximumFractionDigits: 2,
                  })}`}
            </span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                item.changePct >= 0 ? "text-[#34D399]" : "text-[#F87171]"
              }`}
            >
              {item.changePct >= 0 ? "+" : ""}
              {item.changePct.toFixed(2)}%
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ThreeScenarioPlaybookSection({
  data,
}: {
  data: StockDetailPayload;
}) {
  const adv = useMemo(() => computeAdvancedIndicators(data), [data]);
  const playbook = useMemo(
    () => buildThreeScenarioPlaybook(data, adv),
    [data, adv]
  );

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-title text-[19px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
            <Layers className="w-4.5 h-4.5 text-[#22D3EE]" />
            <span>3-Scenario Confirmation Playbook</span>
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
            Explicit triggers for bullish continuation, range-bound consolidation, or thesis invalidation.
          </p>
        </div>
        <span className="font-mono text-[11px] px-2.5 py-1 rounded-full bg-[#171F2B] border border-[#273244] text-[#94A3B8]">
          {playbook.regimeLabel}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-[#064E3B]/25 border border-[#34D399]/30 flex flex-col gap-2.5">
          <div className="inline-flex items-center gap-1.5 font-label text-[12px] font-bold text-[#34D399]">
            <TrendingUp className="w-4 h-4" />
            <span>{playbook.bullish.title}</span>
          </div>
          <ul className="flex flex-col gap-1.5 font-body text-[12.5px] leading-5 text-[#CBD5E1] list-disc pl-4">
            {playbook.bullish.triggers.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>

        <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/70 flex flex-col gap-2.5">
          <div className="font-label text-[12px] font-bold text-[#FDE68A]">
            {playbook.sideways.title}
          </div>
          <ul className="flex flex-col gap-1.5 font-body text-[12.5px] leading-5 text-[#CBD5E1] list-disc pl-4">
            {playbook.sideways.triggers.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>

        <div className="p-4 rounded-xl bg-[#450A0A]/30 border border-[#F87171]/30 flex flex-col gap-2.5">
          <div className="inline-flex items-center gap-1.5 font-label text-[12px] font-bold text-[#F87171]">
            <TrendingDown className="w-4 h-4" />
            <span>{playbook.bearish.title}</span>
          </div>
          <ul className="flex flex-col gap-1.5 font-body text-[12.5px] leading-5 text-[#CBD5E1] list-disc pl-4">
            {playbook.bearish.triggers.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      </div>

      <p className="font-body text-[11.5px] text-[#94A3B8]">
        {playbook.disclaimer}
      </p>
    </section>
  );
}

export function ReverseDcfCard({ data }: { data: StockDetailPayload }) {
  const reverseDcf = useMemo(() => computeReverseDcf(data), [data]);

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
      <div className="inline-flex items-center gap-2 font-title text-[19px] font-bold text-[#F1F5F9]">
        <Compass className="w-4.5 h-4.5 text-[#22D3EE]" />
        <span>Reverse-DCF Reality Check</span>
        <LiteracyTooltip topicId="reverse_dcf" align="left" />
      </div>

      {reverseDcf ? (
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="flex flex-col gap-1">
            <span className="font-label text-[11px] font-bold uppercase tracking-[0.4px] text-[#94A3B8]">
              Market-Implied 5Y FCF Growth
            </span>
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-[28px] font-bold text-[#F1F5F9] tabular-nums">
                {reverseDcf.implied5yGrowthPct !== null
                  ? `${reverseDcf.implied5yGrowthPct}%`
                  : "N/A"}
                <span className="text-[14px] text-[#94A3B8] font-normal">
                  {" "}
                  / yr
                </span>
              </span>
              <span className="font-mono text-[12px] text-[#94A3B8]">
                vs {reverseDcf.historicalGrowthPct ?? "N/A"}% actual rev growth
              </span>
            </div>
          </div>

          <div className="flex-1 min-w-[260px] p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60 flex flex-col gap-1">
            <p className="font-body text-[13.5px] text-[#CBD5E1] leading-5">
              {reverseDcf.interpretation}
            </p>
            <span className="font-mono text-[11px] text-[#94A3B8]">
              Using WACC {reverseDcf.waccPct}% · Terminal g{" "}
              {reverseDcf.terminalGrowthPct}%
            </span>
          </div>
        </div>
      ) : (
        <p className="font-body text-[13px] text-[#94A3B8]">
          Insufficient market-cap or cash-flow data for Reverse-DCF.
        </p>
      )}
    </section>
  );
}

export function TraderPersonaCard({ data }: { data: StockDetailPayload }) {
  const [persona, setPersona] = useState<TraderPersona>("swing");
  const personaResult = useMemo(
    () => computePersonaConsensus(data, persona),
    [data, persona]
  );

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-title text-[19px] font-bold text-[#F1F5F9]">
            Trader Style Weighting
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
            Re-weight specialist agents by your holding horizon ({personaResult.holdingPeriod}).
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-[#171F2B] border border-[#273244]">
          {PERSONAS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPersona(p.key)}
              className={`cursor-pointer px-3.5 py-1.5 rounded-full font-mono text-[11px] font-bold transition-colors ${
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

      <div className="flex flex-wrap items-center justify-between gap-5 p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
        <div className="flex flex-col gap-2 flex-1 min-w-[240px]">
          <p className="font-body text-[13px] text-[#CBD5E1]">
            {personaResult.focusNote}
          </p>
          <div className="flex flex-wrap gap-2 font-mono text-[11px]">
            {Object.entries(personaResult.weights).map(([k, v]) => (
              <span
                key={k}
                className="px-2.5 py-1 rounded-full bg-[#121821] border border-[#273244] text-[#CBD5E1]"
              >
                {k.toUpperCase()} {v}%
              </span>
            ))}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-mono text-[28px] font-bold text-[#F1F5F9] tabular-nums leading-none">
            {personaResult.weightedScore}
            <span className="text-[14px] text-[#94A3B8] font-normal">/100</span>
          </div>
          <div className="font-mono text-[11.5px] font-bold text-[#22D3EE] mt-1">
            {personaResult.posture}
          </div>
        </div>
      </div>
    </section>
  );
}

export function AdvancedIndicatorsSection({
  data,
}: {
  data: StockDetailPayload;
}) {
  const curr = data.quote.currency || "USD";
  const adv = useMemo(() => computeAdvancedIndicators(data), [data]);
  const maxBinShare = Math.max(
    1,
    ...adv.volumeProfile.bins.map((b) => b.sharePct)
  );

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
      <div>
        <h2 className="font-title text-[19px] font-bold text-[#F1F5F9]">
          Trend Strength, Momentum &amp; Volume Profile
        </h2>
        <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
          Institutional confirmation metrics complementing RSI, MACD, and moving averages.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60 flex flex-col gap-1">
            <span className="font-mono text-[10.5px] text-[#94A3B8] inline-flex items-center gap-1">
              ADX-14
              <LiteracyTooltip topicId="adx" align="left" />
            </span>
            <span className="font-mono text-[22px] font-bold text-[#F1F5F9] tabular-nums">
              {adv.adx14 ?? "N/A"}
            </span>
            <span className="font-mono text-[11px] text-[#22D3EE]">
              {adv.trendRegime}
            </span>
            <span className="font-mono text-[10.5px] text-[#94A3B8]">
              +DI {adv.plusDi?.toFixed(1) ?? "—"} / -DI{" "}
              {adv.minusDi?.toFixed(1) ?? "—"}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60 flex flex-col gap-1">
            <span className="font-mono text-[10.5px] text-[#94A3B8] inline-flex items-center gap-1">
              Stoch (14,3)
              <LiteracyTooltip topicId="stochastic" />
            </span>
            <span className="font-mono text-[22px] font-bold text-[#F1F5F9] tabular-nums">
              {adv.stochasticK ?? "N/A"}
            </span>
            <span
              className={`font-mono text-[11px] ${
                adv.stochasticSignal === "Overbought"
                  ? "text-[#F87171]"
                  : adv.stochasticSignal === "Oversold"
                    ? "text-[#34D399]"
                    : "text-[#94A3B8]"
              }`}
            >
              {adv.stochasticSignal}
            </span>
            <span className="font-mono text-[10.5px] text-[#94A3B8]">
              %D {adv.stochasticD ?? "—"}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60 flex flex-col gap-1">
            <span className="font-mono text-[10.5px] text-[#94A3B8] inline-flex items-center gap-1">
              OBV (20D)
              <LiteracyTooltip topicId="obv" align="right" />
            </span>
            <span
              className={`font-mono text-[16px] font-bold mt-1 ${
                adv.obvDirection === "Accumulation"
                  ? "text-[#34D399]"
                  : adv.obvDirection === "Distribution"
                    ? "text-[#F87171]"
                    : "text-[#94A3B8]"
              }`}
            >
              {adv.obvDirection}
            </span>
            <span className="font-mono text-[12px] text-[#F1F5F9] tabular-nums">
              {adv.obvChange20dPct !== null
                ? `${adv.obvChange20dPct >= 0 ? "+" : ""}${adv.obvChange20dPct}%`
                : "N/A"}
            </span>
            <span className="font-mono text-[10.5px] text-[#94A3B8]">
              Volume-confirmed
            </span>
          </div>
        </div>

        <div className="lg:col-span-6 p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60 flex flex-col gap-2.5">
          <div className="flex items-center justify-between text-[12px]">
            <span className="inline-flex items-center gap-1.5 font-mono font-bold text-[#F1F5F9]">
              <BarChart3 className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>Volume Profile (120-bar)</span>
              <LiteracyTooltip topicId="poc" align="right" />
            </span>
            <span className="font-mono text-[#F59E0B] font-bold">
              POC{" "}
              {adv.volumeProfile.pocPrice !== null
                ? formatCurrency(adv.volumeProfile.pocPrice, curr)
                : "N/A"}
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            {[...adv.volumeProfile.bins]
              .reverse()
              .slice(0, 8)
              .map((bin, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 font-mono text-[10.5px]"
                >
                  <span className="w-16 text-right text-[#94A3B8] tabular-nums">
                    {bin.priceMid.toFixed(1)}
                  </span>
                  <div className="flex-1 h-2.5 rounded bg-[#0B0F14] overflow-hidden">
                    <div
                      className={`h-full rounded ${
                        bin.isPoc ? "bg-[#F59E0B]" : "bg-[#22D3EE]/65"
                      }`}
                      style={{
                        width: `${Math.max(4, (bin.sharePct / maxBinShare) * 100)}%`,
                      }}
                    />
                  </div>
                  <span className="w-11 text-right text-[#94A3B8] tabular-nums">
                    {bin.sharePct}%
                  </span>
                </div>
              ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Legacy combined panel preserved for standalone usage.
 */
export function SixPillarTraderPanel({ data }: { data: StockDetailPayload }) {
  return (
    <div className="flex flex-col gap-6">
      <MacroContextStrip />
      <TraderPersonaCard data={data} />
      <ReverseDcfCard data={data} />
      <AdvancedIndicatorsSection data={data} />
      <ThreeScenarioPlaybookSection data={data} />
    </div>
  );
}
