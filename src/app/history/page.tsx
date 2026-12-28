"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { WorkspaceShell } from "@/components/AppShell";
import { HistoryOperationsPanel } from "@/components/HistoryOperationsPanel";
import { useStockMind } from "@/context/StockMindContext";

export default function HistoryWatchlistPage() {
  const { watchlist, removeFromWatchlist, history, deleteResearchJob } =
    useStockMind();

  const [tickerFilter, setTickerFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const filteredHistory = useMemo(() => {
    const q = tickerFilter.trim().toLowerCase();
    return history.filter((row) => {
      const matchesTicker =
        !q ||
        row.symbol.toLowerCase().includes(q) ||
        row.companyName.toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === "ALL" || row.status === statusFilter;
      return matchesTicker && matchesStatus;
    });
  }, [history, tickerFilter, statusFilter]);

  return (
    <WorkspaceShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-[28px] md:text-[34px] leading-[42px] text-[#F1F5F9]">
            History &amp; Watchlist
          </h1>
          <p className="font-body text-[16px] leading-6 text-[#94A3B8]">
            Re-open saved reports without spending provider quota. Private to
            your workspace.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#B45309] text-white font-body text-[14px] font-bold hover:bg-[#92400E] transition-colors"
        >
          New stock research
        </Link>
      </div>

      {/* Saved Watchlist */}
      <section className="flex flex-col gap-4">
        <h2 className="font-headline text-[24px] leading-8 text-[#F1F5F9]">
          Saved Watchlist ({watchlist.length})
        </h2>

        {watchlist.length === 0 ? (
          <div className="p-6 rounded-xl bg-[#121821] border border-[#273244] text-[14px] text-[#94A3B8]">
            Your watchlist is empty. Open any{" "}
            <Link href="/report" className="text-[#F59E0B] font-bold hover:underline">
              research report
            </Link>{" "}
            and click <strong>Save ticker</strong> to pin it here.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {watchlist.map((item) => (
              <div
                key={item.symbol}
                className="p-5 rounded-xl bg-[#121821] border border-[#273244] flex flex-col justify-between gap-4"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[14px] font-medium text-[#F1F5F9]">
                      {item.symbol}
                    </span>
                    <span className="font-mono text-[12px] text-[#22D3EE]">
                      {item.exchange}
                    </span>
                  </div>
                  <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                    {item.name}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#273244]">
                  <div className="flex items-center gap-3">
                    <Link
                      href={`/report?ticker=${encodeURIComponent(item.symbol)}`}
                      className="font-label text-[12px] font-bold text-[#F59E0B] hover:underline"
                    >
                      Open report
                    </Link>
                    <Link
                      href={`/compare?ticker=${encodeURIComponent(item.symbol)}`}
                      className="font-label text-[12px] font-bold text-[#22D3EE] hover:underline"
                    >
                      Compare
                    </Link>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFromWatchlist(item.symbol)}
                    className="cursor-pointer font-body text-[13px] text-[#94A3B8] hover:text-[#F87171]"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Research History Table */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-headline text-[24px] leading-8 text-[#F1F5F9]">
            Research History ({filteredHistory.length})
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="history-filter" className="sr-only">
              Filter by ticker
            </label>
            <input
              id="history-filter"
              type="search"
              value={tickerFilter}
              onChange={(e) => setTickerFilter(e.target.value)}
              placeholder="Filter by ticker…"
              className="px-3.5 py-2 rounded-lg bg-[#121821] border border-[#273244] font-body text-[14px] text-[#F1F5F9] placeholder:text-[#94A3B8]/70 focus:outline-none focus:border-[#D97706] focus:ring-1 focus:ring-[#D97706]"
            />
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3.5 py-2 rounded-lg bg-[#121821] border border-[#273244] font-body text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#D97706] focus:ring-1 focus:ring-[#D97706]"
            >
              <option value="ALL">All statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="PARTIAL">Partial</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>
        </div>

        <div className="rounded-2xl bg-[#121821] border border-[#273244] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#273244] bg-[#171F2B]">
                <th className="px-5 py-3.5 font-label text-[12px] font-bold text-[#94A3B8]">
                  Ticker
                </th>
                <th className="px-5 py-3.5 font-label text-[12px] font-bold text-[#94A3B8]">
                  Period
                </th>
                <th className="px-5 py-3.5 font-label text-[12px] font-bold text-[#94A3B8]">
                  Status
                </th>
                <th className="px-5 py-3.5 font-label text-[12px] font-bold text-[#94A3B8]">
                  Data As Of
                </th>
                <th className="px-5 py-3.5 font-label text-[12px] font-bold text-[#94A3B8] text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#273244]">
              {filteredHistory.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-5 py-8 text-center font-body text-[14px] text-[#94A3B8]"
                  >
                    No matching research reports found.
                  </td>
                </tr>
              ) : (
                filteredHistory.map((row) => (
                  <tr key={row.id}>
                    <td className="px-5 py-4 font-mono text-[14px] text-[#F1F5F9]">
                      {row.symbol} · {row.companyName}
                    </td>
                    <td className="px-5 py-4 font-mono text-[12px] text-[#94A3B8] tabular-nums">
                      {row.periodDays} days
                    </td>
                    <td
                      className={`px-5 py-4 font-mono text-[12px] ${
                        row.status === "COMPLETED"
                          ? "text-[#34D399]"
                          : row.status === "PARTIAL"
                            ? "text-[#F59E0B]"
                            : "text-[#F87171]"
                      }`}
                    >
                      {row.status}
                    </td>
                    <td className="px-5 py-4 font-mono text-[12px] text-[#94A3B8] tabular-nums">
                      {row.dataAsOf}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link
                        href={`/report?ticker=${encodeURIComponent(row.symbol)}&jobId=${encodeURIComponent(row.id)}`}
                        className="font-label text-[12px] font-bold text-[#F59E0B] hover:underline mr-4"
                      >
                        Open
                      </Link>
                      <button
                        type="button"
                        onClick={() => deleteResearchJob(row.id)}
                        className="cursor-pointer font-body text-[13px] text-[#94A3B8] hover:text-[#F87171]"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <HistoryOperationsPanel history={history} />
    </WorkspaceShell>
  );
}
