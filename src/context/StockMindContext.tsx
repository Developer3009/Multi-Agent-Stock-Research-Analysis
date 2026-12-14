"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type {
  AuthUser,
  ProviderMode,
  ResearchJobRecord,
} from "@/types/stock";

export interface WatchlistEntry {
  symbol: string;
  name: string;
  exchange: string;
}

interface StockMindContextValue {
  user: AuthUser | null;
  authLoading: boolean;
  googleConfigured: boolean;
  adminEmail: string;
  refreshWorkspace: () => Promise<void>;
  updateDisplayName: (
    name: string
  ) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  watchlist: WatchlistEntry[];
  addToWatchlist: (entry: WatchlistEntry) => Promise<void>;
  removeFromWatchlist: (symbol: string) => Promise<void>;
  isWatchlisted: (symbol: string) => boolean;
  history: ResearchJobRecord[];
  addResearchJob: (job: ResearchJobRecord) => void;
  deleteResearchJob: (id: string) => Promise<void>;
  dailyQuotaUsed: number;
  dailyQuotaLimit: number;
  setDailyQuotaUsed: (count: number) => void;
  providerMode: ProviderMode;
  setProviderMode: (mode: ProviderMode) => Promise<void>;
  lastClearedAt: string | null;
  clearCachedMarketData: () => Promise<void>;
  selectedTicker: string;
  setSelectedTicker: (symbol: string) => void;
}

const DEFAULT_WATCHLIST: WatchlistEntry[] = [
  { symbol: "MSFT", name: "Microsoft Corp.", exchange: "NASDAQ" },
  { symbol: "AAPL", name: "Apple Inc.", exchange: "NASDAQ" },
  { symbol: "COST", name: "Costco Wholesale", exchange: "NASDAQ" },
  { symbol: "NVDA", name: "NVIDIA Corp.", exchange: "NASDAQ" },
];

const StockMindContext = createContext<StockMindContextValue | null>(null);

export function StockMindProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [adminEmail, setAdminEmail] = useState("divyeshlaptopa15@gmail.com");

  const [watchlist, setWatchlist] =
    useState<WatchlistEntry[]>(DEFAULT_WATCHLIST);
  const [history, setHistory] = useState<ResearchJobRecord[]>([]);
  const [dailyQuotaUsed, setDailyQuotaUsed] = useState(0);
  const [dailyQuotaLimit, setDailyQuotaLimit] = useState(3);
  const [providerMode, setProviderModeState] = useState<ProviderMode>("auto");
  const [lastClearedAt, setLastClearedAt] = useState<string | null>(null);
  const [selectedTicker, setSelectedTickerState] = useState("MSFT");

  const refreshWorkspace = useCallback(async () => {
    setAuthLoading(true);
    try {
      const meRes = await fetch("/api/auth/me", { cache: "no-store" });
      if (!meRes.ok) {
        setUser(null);
        return;
      }
      const meJson = (await meRes.json()) as {
        user: AuthUser | null;
        googleConfigured?: boolean;
        adminEmail?: string;
      };
      setGoogleConfigured(Boolean(meJson.googleConfigured));
      if (meJson.adminEmail) setAdminEmail(meJson.adminEmail);
      setUser(meJson.user);

      if (!meJson.user) {
        setWatchlist(DEFAULT_WATCHLIST);
        setHistory([]);
        setDailyQuotaUsed(0);
        return;
      }

      const [wlRes, repRes, setRes] = await Promise.all([
        fetch("/api/v1/watchlist", { cache: "no-store" }),
        fetch("/api/v1/reports", { cache: "no-store" }),
        fetch("/api/v1/settings", { cache: "no-store" }),
      ]);

      if (wlRes.ok) {
        const wlJson = (await wlRes.json()) as { watchlist?: WatchlistEntry[] };
        if (Array.isArray(wlJson.watchlist)) {
          setWatchlist(wlJson.watchlist);
        }
      }
      if (repRes.ok) {
        const repJson = (await repRes.json()) as {
          reports?: ResearchJobRecord[];
        };
        if (Array.isArray(repJson.reports)) {
          setHistory(repJson.reports);
        }
      }
      if (setRes.ok) {
        const setJson = (await setRes.json()) as {
          providerMode?: ProviderMode;
          dailyQuotaUsed?: number;
          dailyQuotaLimit?: number;
        };
        if (
          setJson.providerMode === "auto" ||
          setJson.providerMode === "simulated"
        ) {
          setProviderModeState(setJson.providerMode);
        }
        if (typeof setJson.dailyQuotaUsed === "number") {
          setDailyQuotaUsed(setJson.dailyQuotaUsed);
        }
        if (typeof setJson.dailyQuotaLimit === "number") {
          setDailyQuotaLimit(setJson.dailyQuotaLimit);
        }
      }
    } catch {
      // keep existing state on transient network failure
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      setHistory([]);
      setDailyQuotaUsed(0);
    }
  }, []);

  const updateDisplayName = useCallback(
    async (name: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch("/api/auth/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        const json = (await res.json()) as {
          user?: AuthUser;
          error?: string;
        };
        if (!res.ok || !json.user) {
          return {
            ok: false,
            error: json.error || "Could not update display name.",
          };
        }
        setUser(json.user);
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error while saving display name." };
      }
    },
    []
  );

  const addToWatchlist = useCallback(
    async (entry: WatchlistEntry) => {
      const sym = entry.symbol.trim().toUpperCase();
      setWatchlist((prev) => {
        if (prev.some((w) => w.symbol === sym)) return prev;
        return [{ ...entry, symbol: sym }, ...prev];
      });

      if (user) {
        await fetch("/api/v1/watchlist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            symbol: sym,
            name: entry.name,
            exchange: entry.exchange,
          }),
        });
      }
    },
    [user]
  );

  const removeFromWatchlist = useCallback(
    async (symbol: string) => {
      const sym = symbol.trim().toUpperCase();
      setWatchlist((prev) => prev.filter((w) => w.symbol !== sym));
      if (user) {
        await fetch(`/api/v1/watchlist?symbol=${encodeURIComponent(sym)}`, {
          method: "DELETE",
        });
      }
    },
    [user]
  );

  const isWatchlisted = useCallback(
    (symbol: string) =>
      watchlist.some((w) => w.symbol === symbol.trim().toUpperCase()),
    [watchlist]
  );

  const addResearchJob = useCallback((job: ResearchJobRecord) => {
    setHistory((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
    setSelectedTickerState(job.symbol);
  }, []);

  const deleteResearchJob = useCallback(
    async (id: string) => {
      setHistory((prev) => prev.filter((j) => j.id !== id));
      if (user) {
        await fetch(`/api/v1/reports/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
      }
    },
    [user]
  );

  const setProviderMode = useCallback(
    async (mode: ProviderMode) => {
      setProviderModeState(mode);
      if (user) {
        await fetch("/api/v1/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ providerMode: mode }),
        });
      }
    },
    [user]
  );

  const clearCachedMarketData = useCallback(async () => {
    if (user) {
      const res = await fetch("/api/v1/cache/clear", { method: "POST" });
      if (res.ok) {
        const json = (await res.json()) as { clearedAt?: string };
        setLastClearedAt(json.clearedAt ?? new Date().toISOString());
        return;
      }
    }
    setLastClearedAt(new Date().toISOString());
  }, [user]);

  const setSelectedTicker = useCallback((symbol: string) => {
    setSelectedTickerState(symbol.trim().toUpperCase() || "MSFT");
  }, []);

  return (
    <StockMindContext.Provider
      value={{
        user,
        authLoading,
        googleConfigured,
        adminEmail,
        refreshWorkspace,
        updateDisplayName,
        signOut,
        watchlist,
        addToWatchlist,
        removeFromWatchlist,
        isWatchlisted,
        history,
        addResearchJob,
        deleteResearchJob,
        dailyQuotaUsed,
        dailyQuotaLimit,
        setDailyQuotaUsed,
        providerMode,
        setProviderMode,
        lastClearedAt,
        clearCachedMarketData,
        selectedTicker,
        setSelectedTicker,
      }}
    >
      {children}
    </StockMindContext.Provider>
  );
}

export function useStockMind(): StockMindContextValue {
  const ctx = useContext(StockMindContext);
  if (!ctx) {
    throw new Error("useStockMind must be used within StockMindProvider");
  }
  return ctx;
}
