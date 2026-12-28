"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useStockMind } from "@/context/StockMindContext";
import { buildEvidenceClaims } from "@/lib/evidence-explorer";
import type { CorporateEventRecord } from "@/lib/filings-events";
import type { StockDetailPayload } from "@/types/stock";

interface PersistedClaimRow {
  id: string;
  verificationStatus: string;
  semanticAuditScore: number;
  auditNote: string | null;
}

export function EvidenceExplorer({
  jobId,
  data,
}: {
  jobId: string | null;
  data: StockDetailPayload;
}) {
  const { providerMode } = useStockMind();
  const baseClaims = useMemo(
    () => buildEvidenceClaims(jobId ?? `live_${data.quote.symbol}`, data),
    [jobId, data]
  );
  const [persistedBySuffix, setPersistedBySuffix] = useState<
    Record<string, PersistedClaimRow>
  >({});
  const [expandedId, setExpandedId] = useState<string | null>(
    baseClaims[0]?.id ?? null
  );
  const [events, setEvents] = useState<CorporateEventRecord[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setEventsLoading(true);
    setEventsError(null);
    try {
      const res = await fetch(
        `/api/v1/events?symbol=${encodeURIComponent(data.quote.symbol)}&mode=${providerMode}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        setEventsError(`Could not refresh filings (HTTP ${res.status}).`);
        return;
      }
      const json = (await res.json()) as { events?: CorporateEventRecord[] };
      if (Array.isArray(json.events)) setEvents(json.events);
    } catch {
      setEventsError("Network error while loading corporate events.");
    } finally {
      setEventsLoading(false);
    }
  }, [data.quote.symbol, providerMode]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    if (!jobId) {
      setPersistedBySuffix({});
      return;
    }
    fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { claims?: PersistedClaimRow[] } | null) => {
        if (!json || !Array.isArray(json.claims)) return;
        const next: Record<string, PersistedClaimRow> = {};
        for (const c of json.claims) {
          const idx = c.id.indexOf("_CLM-");
          const suffix = idx >= 0 ? c.id.slice(idx + 1) : c.id;
          next[suffix] = c;
        }
        setPersistedBySuffix(next);
      })
      .catch(() => setPersistedBySuffix({}));
  }, [jobId]);

  const claims = useMemo(
    () =>
      baseClaims.map((c) => {
        const persisted = persistedBySuffix[c.id];
        if (!persisted) return c;
        return {
          ...c,
          semanticAuditScore: persisted.semanticAuditScore,
          auditNote: persisted.auditNote ?? c.auditNote,
          persistedInDb: true,
        };
      }),
    [baseClaims, persistedBySuffix]
  );

  const persistedCount = Object.keys(persistedBySuffix).length;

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
            {claims.length} claims{persistedCount > 0 ? ` · ${persistedCount} DB-verified` : ""}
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
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-[#94A3B8]">
              {events.length} events
            </span>
            <button
              type="button"
              disabled={eventsLoading}
              onClick={loadEvents}
              aria-label="Refresh corporate events"
              className="cursor-pointer p-1.5 rounded-full bg-[#171F2B] border border-[#273244] text-[#94A3B8] hover:text-[#F1F5F9] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${eventsLoading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {eventsError && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-xl bg-[#450A0A] border border-[#F87171]/30 text-[12.5px] text-[#FCA5A5] flex items-center justify-between gap-2"
          >
            <span>{eventsError}</span>
            <button
              type="button"
              onClick={loadEvents}
              className="cursor-pointer font-bold underline"
            >
              Retry
            </button>
          </div>
        )}

        {eventsLoading && events.length === 0 ? (
          <p className="text-[13px] text-[#94A3B8] inline-flex items-center gap-2">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#22D3EE]" />
            Loading SEC EDGAR filings &amp; corporate events for {data.quote.symbol}…
          </p>
        ) : events.length === 0 ? (
          <p className="text-[13px] text-[#94A3B8]">
            No recent filings or categorized events found for {data.quote.symbol}.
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
