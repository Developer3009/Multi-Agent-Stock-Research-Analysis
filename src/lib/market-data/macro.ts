export interface MacroQuoteItem {
  id: string;
  symbol: string;
  label: string;
  region: "INDIA" | "US" | "FX" | "COMMODITY" | "RATES";
  price: number;
  changePct: number;
  unit: string;
  source: "yahoo" | "simulated";
}

export interface MacroSnapshot {
  updatedAt: string;
  mode: "live" | "mixed" | "simulated";
  regime: "Risk-On" | "Risk-Off" | "Cautious" | "Balanced";
  regimeNote: string;
  items: MacroQuoteItem[];
}

const MACRO_DEFINITIONS: Array<{
  id: string;
  symbol: string;
  label: string;
  region: MacroQuoteItem["region"];
  unit: string;
  fallbackPrice: number;
  fallbackChangePct: number;
}> = [
  { id: "nifty50", symbol: "^NSEI", label: "NIFTY 50", region: "INDIA", unit: "", fallbackPrice: 24350, fallbackChangePct: 0.42 },
  { id: "sensex", symbol: "^BSESN", label: "SENSEX", region: "INDIA", unit: "", fallbackPrice: 80120, fallbackChangePct: 0.38 },
  { id: "indiavix", symbol: "^INDIAVIX", label: "INDIA VIX", region: "INDIA", unit: "", fallbackPrice: 13.8, fallbackChangePct: -1.4 },
  { id: "sp500", symbol: "^GSPC", label: "S&P 500", region: "US", unit: "", fallbackPrice: 5980, fallbackChangePct: 0.27 },
  { id: "nasdaq", symbol: "^IXIC", label: "NASDAQ", region: "US", unit: "", fallbackPrice: 19640, fallbackChangePct: 0.51 },
  { id: "usdinr", symbol: "INR=X", label: "USD / INR", region: "FX", unit: "₹", fallbackPrice: 84.65, fallbackChangePct: 0.11 },
  { id: "crude", symbol: "CL=F", label: "Crude Oil", region: "COMMODITY", unit: "$", fallbackPrice: 70.4, fallbackChangePct: -0.65 },
  { id: "gold", symbol: "GC=F", label: "Gold", region: "COMMODITY", unit: "$", fallbackPrice: 2645, fallbackChangePct: 0.31 },
  { id: "us10y", symbol: "^TNX", label: "US 10Y Yield", region: "RATES", unit: "%", fallbackPrice: 4.38, fallbackChangePct: 0.46 },
];

let cachedMacro: { expiresAt: number; data: MacroSnapshot } | null = null;

async function fetchYahooSingle(symbol: string): Promise<{ price: number; changePct: number } | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      symbol
    )}?range=5d&interval=1d`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; LucidTradeAI/1.0)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number };
        }>;
      };
    };
    const meta = json.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    const prev = meta?.previousClose ?? meta?.chartPreviousClose;
    if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return null;
    const changePct =
      typeof prev === "number" && Number.isFinite(prev) && prev > 0
        ? ((price - prev) / prev) * 100
        : 0;
    return { price: Number(price.toFixed(2)), changePct: Number(changePct.toFixed(2)) };
  } catch {
    return null;
  }
}

export function classifyMacroRegime(items: MacroQuoteItem[]): {
  regime: MacroSnapshot["regime"];
  regimeNote: string;
} {
  const byId = new Map(items.map((i) => [i.id, i]));
  const vix = byId.get("indiavix")?.price ?? 14;
  const sp = byId.get("sp500")?.changePct ?? 0;
  const nifty = byId.get("nifty50")?.changePct ?? 0;
  const yieldChg = byId.get("us10y")?.changePct ?? 0;

  if (vix >= 20 || (sp < -1.0 && nifty < -1.0)) {
    return {
      regime: "Risk-Off",
      regimeNote: "Elevated volatility or broad index selling — favor tight risk sizing and defensive balance sheets.",
    };
  }
  if (sp > 0.3 && nifty > 0.3 && vix < 16) {
    return {
      regime: "Risk-On",
      regimeNote: "Supportive US + India equity tone with calm volatility — breakout setups historically follow through better.",
    };
  }
  if (yieldChg > 1.5 || vix >= 16.5) {
    return {
      regime: "Cautious",
      regimeNote: "Rising yields or firming volatility may pressure high-multiple growth valuations.",
    };
  }
  return {
    regime: "Balanced",
    regimeNote: "Mixed cross-asset cues — focus on stock-specific catalysts and confirmed volume levels.",
  };
}

export async function getMacroSnapshot(forceSimulated = false): Promise<MacroSnapshot> {
  if (!forceSimulated && cachedMacro && Date.now() < cachedMacro.expiresAt) {
    return cachedMacro.data;
  }

  const results = await Promise.all(
    MACRO_DEFINITIONS.map(async (def): Promise<MacroQuoteItem> => {
      if (!forceSimulated) {
        const live = await fetchYahooSingle(def.symbol);
        if (live) {
          return {
            id: def.id,
            symbol: def.symbol,
            label: def.label,
            region: def.region,
            price: live.price,
            changePct: live.changePct,
            unit: def.unit,
            source: "yahoo",
          };
        }
      }
      return {
        id: def.id,
        symbol: def.symbol,
        label: def.label,
        region: def.region,
        price: def.fallbackPrice,
        changePct: def.fallbackChangePct,
        unit: def.unit,
        source: "simulated",
      };
    })
  );

  const liveCount = results.filter((r) => r.source === "yahoo").length;
  const mode: MacroSnapshot["mode"] =
    liveCount === results.length ? "live" : liveCount > 0 ? "mixed" : "simulated";
  const { regime, regimeNote } = classifyMacroRegime(results);

  const snapshot: MacroSnapshot = {
    updatedAt: new Date().toISOString(),
    mode,
    regime,
    regimeNote,
    items: results,
  };

  if (!forceSimulated) {
    cachedMacro = { expiresAt: Date.now() + 5 * 60 * 1000, data: snapshot };
  }
  return snapshot;
}
