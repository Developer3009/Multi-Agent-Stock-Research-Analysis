"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  LogOut,
  RefreshCw,
  Shield,
} from "lucide-react";
import { AdminGovernancePanel } from "@/components/AdminGovernancePanel";
import { WorkspaceShell } from "@/components/AppShell";
import { DataQualityCentre } from "@/components/DataQualityCentre";
import { useStockMind } from "@/context/StockMindContext";
import { extractApiErrorMessage } from "@/lib/format";
import type { ProviderStatus } from "@/types/stock";

interface JwtSummary {
  alg: string;
  sid: string;
  jti: string;
  iss: string;
  aud: string;
  role?: string;
  issuedAt: string;
  expiresAt: string;
  provider: string;
}

interface SessionItem {
  id: string;
  userAgent: string;
  ipAddress: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

interface AuditLogItem {
  id: string;
  action: string;
  status: string;
  ipAddress: string;
  requestId?: string | null;
  createdAt: string;
}

interface SessionsResponseBody {
  error?: unknown;
  jwt?: JwtSummary;
  sessions?: SessionItem[];
  auditLogs?: AuditLogItem[];
  revokedCount?: number;
  signedOut?: boolean;
  revokedCurrent?: boolean;
}

async function readJsonSafely(
  res: Response
): Promise<SessionsResponseBody | null> {
  try {
    return (await res.json()) as SessionsResponseBody;
  } catch {
    return null;
  }
}

export default function SettingsDataControlsPage() {
  const {
    user,
    signOut,
    updateDisplayName,
    providerMode,
    setProviderMode,
    dailyQuotaUsed,
    dailyQuotaLimit,
    lastClearedAt,
    clearCachedMarketData,
  } = useStockMind();
  const router = useRouter();

  const [jwtSummary, setJwtSummary] = useState<JwtSummary | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const sessionRequestGenRef = useRef(0);

  const loadSessions = useCallback(async () => {
    const reqGen = ++sessionRequestGenRef.current;
    setSessionError(null);
    try {
      const res = await fetch("/api/auth/sessions", { cache: "no-store" });
      const json = await readJsonSafely(res);
      if (reqGen !== sessionRequestGenRef.current) return;
      if (!res.ok || !json) {
        setSessionError(
          extractApiErrorMessage(
            json,
            `Unable to load active sessions (HTTP ${res.status}).`
          )
        );
        return;
      }
      if (json.jwt) setJwtSummary(json.jwt);
      if (Array.isArray(json.sessions)) setSessions(json.sessions);
      if (Array.isArray(json.auditLogs)) setAuditLogs(json.auditLogs);
    } catch {
      if (reqGen !== sessionRequestGenRef.current) return;
      setSessionError("Network error while loading active sessions.");
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadSessions();
    }
  }, [user, loadSessions]);

  const handleSessionAction = async (
    action: "refresh" | "revoke_others" | "revoke_all"
  ) => {
    const reqGen = ++sessionRequestGenRef.current;
    setSessionBusy(true);
    setSessionNotice(null);
    setSessionError(null);
    try {
      const res = await fetch("/api/auth/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await readJsonSafely(res);
      if (reqGen !== sessionRequestGenRef.current) return;
      if (!res.ok || !json) {
        setSessionError(
          extractApiErrorMessage(
            json,
            `Session action failed (HTTP ${res.status}).`
          )
        );
        return;
      }
      if (json.signedOut) {
        await signOut();
        router.push("/login");
        return;
      }
      if (json.jwt) setJwtSummary(json.jwt);
      if (Array.isArray(json.sessions)) setSessions(json.sessions);
      setSessionNotice(
        action === "refresh"
          ? "JWT rotated and session extended."
          : `Signed out ${json.revokedCount ?? 0} other session(s).`
      );
      setTimeout(() => setSessionNotice(null), 3500);
    } catch {
      if (reqGen !== sessionRequestGenRef.current) return;
      setSessionError("Network error while updating session.");
    } finally {
      setSessionBusy(false);
    }
  };

  const handleRevokeSession = async (id: string) => {
    const reqGen = ++sessionRequestGenRef.current;
    setSessionBusy(true);
    setSessionNotice(null);
    setSessionError(null);
    try {
      const res = await fetch(
        `/api/auth/sessions?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      const json = await readJsonSafely(res);
      if (reqGen !== sessionRequestGenRef.current) return;
      if (!res.ok || !json) {
        setSessionError(
          extractApiErrorMessage(
            json,
            `Could not revoke session (HTTP ${res.status}).`
          )
        );
        return;
      }
      if (json.revokedCurrent) {
        await signOut();
        router.push("/login");
        return;
      }
      if (Array.isArray(json.sessions)) setSessions(json.sessions);
      setSessionNotice("Session revoked.");
      setTimeout(() => setSessionNotice(null), 3000);
    } catch {
      if (reqGen !== sessionRequestGenRef.current) return;
      setSessionError("Network error while revoking session.");
    } finally {
      setSessionBusy(false);
    }
  };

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
    status.llmConfigured ||
      status.hermesCliConfigured ||
      status.nvidiaNimConfigured ||
      status.geminiConfigured ||
      status.groqConfigured ||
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

      {/* JWT & Active Session Control */}
      {user && (
        <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5 text-[#22D3EE]" aria-hidden="true" />
              <div>
                <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                  JWT &amp; Session Control
                </h2>
                <p className="font-body text-[13px] text-[#94A3B8]">
                  Signed HS256 JWT tokens backed by PostgreSQL + Redis
                  revocation tracking.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={sessionBusy}
                onClick={() => handleSessionAction("refresh")}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#171F2B] border border-[#273244] font-body text-[13px] font-bold text-[#F1F5F9] hover:bg-[#1F2937] disabled:opacity-60"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#22D3EE]" />
                Rotate JWT
              </button>
              <button
                type="button"
                disabled={sessionBusy || sessions.length <= 1}
                onClick={() => handleSessionAction("revoke_others")}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#171F2B] border border-[#273244] font-body text-[13px] font-bold text-[#F1F5F9] hover:bg-[#1F2937] disabled:opacity-50"
              >
                Sign out other devices
              </button>
              <button
                type="button"
                disabled={sessionBusy}
                onClick={() => handleSessionAction("revoke_all")}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#450A0A] border border-[#F87171]/30 font-body text-[13px] font-bold text-[#FCA5A5] hover:bg-[#7F1D1D]/60 disabled:opacity-60"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out everywhere
              </button>
            </div>
          </div>

          {jwtSummary && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
                <span className="font-label text-[11px] font-bold text-[#94A3B8] inline-flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#F59E0B]" />
                  JWT Algorithm &amp; Issuer
                </span>
                <span className="font-mono text-[13px] text-[#34D399]">
                  {jwtSummary.alg} · {jwtSummary.iss}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
                <span className="font-label text-[11px] font-bold text-[#94A3B8]">
                  Current Token ID (jti)
                </span>
                <span className="font-mono text-[13px] text-[#F1F5F9] truncate">
                  {jwtSummary.jti}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
                <span className="font-label text-[11px] font-bold text-[#94A3B8]">
                  JWT Expiration
                </span>
                <span className="font-mono text-[13px] text-[#F1F5F9]">
                  {jwtSummary.expiresAt.slice(0, 19).replace("T", " ")} UTC
                </span>
              </div>
            </div>
          )}

          {sessionNotice && (
            <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#34D399]">
              <CheckCircle2 className="w-4 h-4" /> {sessionNotice}
            </span>
          )}
          {sessionError && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-lg bg-[#450A0A] border border-[#F87171]/30 text-[13px] text-[#FCA5A5]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{sessionError}</span>
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-body text-[14px] font-bold text-[#F1F5F9] truncate max-w-md">
                      {s.userAgent}
                    </span>
                    {s.isCurrent && (
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#064E3B] text-[#34D399]">
                        CURRENT SESSION
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[12px] text-[#94A3B8]">
                    IP: {s.ipAddress} · Last active:{" "}
                    {s.lastSeenAt.slice(0, 19).replace("T", " ")} UTC · SID:{" "}
                    {s.id.slice(0, 8)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={sessionBusy}
                  onClick={() => handleRevokeSession(s.id)}
                  className="cursor-pointer px-3.5 py-1.5 rounded-full bg-[#121821] border border-[#273244] font-body text-[12px] font-bold text-[#FCA5A5] hover:bg-[#450A0A] disabled:opacity-50"
                >
                  {s.isCurrent ? "Sign out" : "Revoke"}
                </button>
              </div>
            ))}
          </div>

          {auditLogs.length > 0 && (
            <div className="pt-3 border-t border-[#273244] flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-label text-[12px] font-bold text-[#94A3B8] uppercase tracking-[0.5px]">
                  Recent Security Audit Trail
                </span>
                <span className="font-mono text-[11px] text-[#22D3EE]">
                  ROLE: {(user.role ?? "user").toUpperCase()}
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                {auditLogs.slice(0, 6).map((log) => (
                  <div
                    key={log.id}
                    className="px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244]/80 flex flex-wrap items-center justify-between gap-2 text-[12px] font-mono"
                  >
                    <span className="text-[#F1F5F9]">
                      {log.action}{" "}
                      <span
                        className={
                          log.status === "SUCCESS"
                            ? "text-[#34D399]"
                            : "text-[#F87171]"
                        }
                      >
                        [{log.status}]
                      </span>
                    </span>
                    <span className="text-[#94A3B8]">
                      {log.ipAddress} ·{" "}
                      {log.createdAt.slice(0, 19).replace("T", " ")} UTC
                    </span>
                  </div>
                ))}
              </div>
            </div>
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
              US (NYSE / NASDAQ) + India (NSE / BSE ₹)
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
                  {status.secUserAgentEmail ?? "Configured via APP_ADMIN_EMAIL"}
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
                        : status.llmConfigured
                          ? "LLM CONFIGURED"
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
            disabled={user?.role !== "admin"}
            onClick={handleClearCache}
            title={
              user?.role === "admin"
                ? "Clear shared Postgres/Redis market cache"
                : "Administrator privileges required to clear shared cache"
            }
            className="cursor-pointer inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[14px] font-bold hover:bg-[#1F2937] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {user?.role === "admin"
              ? "Clear cached market data"
              : "Clear cache (Admin only)"}
          </button>
        </div>
      </section>

      <DataQualityCentre refreshKey={providerMode} />

      {user?.role === "admin" && <AdminGovernancePanel />}
    </WorkspaceShell>
  );
}
