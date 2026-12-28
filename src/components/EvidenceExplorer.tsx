"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, ExternalLink, FileSpreadsheet, ShieldCheck } from "lucide-react";
import { buildEvidenceClaims } from "@/lib/evidence-explorer";
import type { CorporateEventRecord } from "@/lib/filings-events";
import type { StockDetailPayload } from "@/types/stock";

export function EvidenceExplorer({
  jobId,
  data,
}: {
  jobId: string | null;
  data: StockDetailPayload;
}) {
  const claims = useMemo(
    () => buildEvidenceClaims(jobId ?? `live_${data.quote.symbol}`, data),
    [jobId, data]
  );
  const [expandedId, setExpandedId] = useState<string | null>(claims[0]?.id ?? null);
  const [events, setEvents] = useState<CorporateEventRecord[]>([]);

  useEffect(() => {
    fetch(`/api/v1/events?symbol=${encodeURIComponent(data.quote.symbol)}`)
      .then((r) => (r.ok ? r.json() : { events: [] }))
      .then((json: { events?: CorporateEventRecord[] }) => {
        if (Array.isArray(json.events)) setEvents(json.events);
      })
      .catch(() => undefined);
  }, [data.quote.symbol]);

  return (
    <div className="flex flex-col gap-7">
      {/* Claim-Level Evidence Explorer */}
      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-[19px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
              <ShieldCheck className="w-4.5 h-4.5 text-[#34D399]" />
              <span>Evidence Explorer &amp; Semantic Claim Audit</span>
            </h2>
            <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
              Click any statement to inspect its supporting figure, formula, reporting period, source URL, and contradictions.
            </p>
          </div>
          <span className="font-mono text-[11px] text-[#22D3EE]">
            {claims.length} audited claims
          </span>
        </div>

        <div className="flex flex-col gap-2.5">
          {claims.map((c) => {
            const isOpen = expandedId === c.id;
            return (
              <div
                key={c.id}
                className="rounded-xl bg-[#171F2B] border border-[#273244]/70 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : c.id)}
                  className="w-full cursor-pointer px-4 py-3.5 flex items-start justify-between gap-3 text-left hover:bg-[#1F2937]/40 transition-colors"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0 mt-0.5" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0 mt-0.5" />
                    )}
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-[#22D3EE]">
                          {c.id}
                        </span>
                        <span className="font-mono text-[10.5px] text-[#94A3B8]">
                          {c.agentName}
                        </span>
                        <span
                          className={`font-mono text-[10px] px-2 py-0.5 rounded-full ${
                            c.verificationStatus === "verified_source"
                              ? "bg-[#064E3B] text-[#34D399]"
                              : c.verificationStatus === "unverified"
                                ? "bg-[#450A0A] text-[#FCA5A5]"
                                : "bg-[#451A03] text-[#FDE68A]"
                          }`}
                        >
                          {c.verificationStatus.replace("_", " ")}
                        </span>
                      </div>
                      <p className="font-body text-[13.5px] text-[#F1F5F9] leading-5">
                        {c.statement}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-[11.5px] text-[#34D399] shrink-0 tabular-nums">
                    {Math.round(c.semanticAuditScore * 100)}%
                  </span>
                </button>

                {isOpen && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#273244]/50 grid grid-cols-1 md:grid-cols-2 gap-3 text-[12.5px]">
                    <div className="flex flex-col gap-1">
                      <span className="font-mono text-[10.5px] uppercase text-[#94A3B8]">
                        Supporting Value &amp; Period
                      </span>
                      <span className="text-[#CBD5E1]">
                        {c.supportingValue ?? "N/A"} · As of {c.reportingPeriod ?? "N/A"}
                      </span>
                      <span className="font-mono text-[10.5px] uppercase text-[#94A3B8] mt-1.5">
                        Calculation / Basis
                      </span>
                      <span className="font-mono text-[11.5px] text-[#CBD5E1]">
                        {c.calculationFormula ?? "Qualitative synthesis"}
                      </span>
                      <span className="text-[11.5px] text-[#94A3B8] mt-1 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" />
                        {c.auditNote}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-[10.5px] uppercase text-[#94A3B8]">
                        Linked Evidence Sources ({c.sources.length})
                      </span>
                      {c.sources.length === 0 ? (
                        <span className="text-[#94A3B8]">No external source linked.</span>
                      ) : (
                        c.sources.map((src) => (
                          <a
                            key={src.id}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#22D3EE] hover:underline truncate"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              [{src.provider}] {src.title}
                            </span>
                          </a>
                        ))
                      )}
                      {c.contradictingSourceIds.length > 0 && (
                        <span className="font-mono text-[11px] text-[#F59E0B] mt-1">
                          Contradicting signal cross-refs: {c.contradictingSourceIds.join(", ")}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Corporate Filings & Event Intelligence Timeline */}
      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-[19px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
              <FileSpreadsheet className="w-4.5 h-4.5 text-[#F59E0B]" />
              <span>Corporate Filings &amp; Event Intelligence</span>
            </h2>
            <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
              SEC EDGAR submissions and categorized corporate announcements linked to affected financial metrics.
            </p>
          </div>
          <span className="font-mono text-[11px] text-[#94A3B8]">
            {events.length} events
          </span>
        </div>

        {events.length === 0 ? (
          <p className="text-[13px] text-[#94A3B8]">
            Sign in to load live SEC EDGAR filings and corporate event intelligence for {data.quote.symbol}.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {events.map((ev) => (
              <a
                key={ev.id}
                href={ev.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/70 hover:bg-[#1F2937] transition-colors flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-[#121821] border border-[#273244] text-[#F59E0B]">
                    {ev.category}
                  </span>
                  <span className="font-mono text-[10.5px] text-[#94A3B8]">
                    {ev.eventDate.slice(0, 10)} · {ev.sourceProvider}
                  </span>
                </div>
                <div className="font-body text-[13px] text-[#F1F5F9] leading-snug">
                  {ev.title}
                </div>
                <div className="font-mono text-[11px] text-[#22D3EE]">
                  Impacts: {ev.impactedMetric}
                </div>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
