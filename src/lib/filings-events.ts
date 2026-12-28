import crypto from "node:crypto";
import { tagNewsEvent } from "@/lib/validation";
import type { NewsItem } from "@/types/stock";

export interface CorporateEventRecord {
  id: string;
  symbol: string;
  category:
    | "earnings"
    | "guidance"
    | "acquisition"
    | "regulatory"
    | "dividend"
    | "management"
    | "buyback"
    | "filing"
    | "macro"
    | "general";
  title: string;
  eventDate: string;
  impactedMetric: string;
  sourceUrl: string;
  sourceProvider: string;
}

const METRIC_IMPACT_BY_CATEGORY: Record<CorporateEventRecord["category"], string> = {
  earnings: "Revenue, EPS & Operating Margin",
  guidance: "Forward Revenue, Margin & Valuation Multiple",
  acquisition: "Goodwill, Net Debt & Revenue Mix",
  regulatory: "Compliance Cost, Risk Premium & Multiple",
  dividend: "Cash Return Yield & Retained Earnings",
  management: "Capital Allocation & Strategy Execution",
  buyback: "Share Count & EPS Accretion",
  filing: "Statutory Disclosures & Balance Sheet",
  macro: "Discount Rate (WACC) & FX/Input Costs",
  general: "Market Sentiment & Positioning",
};

function classifyCorporateEvent(title: string): CorporateEventRecord["category"] {
  const lower = title.toLowerCase();
  if (/\b(ceo|cfo|cto|board|director|resigns?|appointed|leadership|management)\b/.test(lower)) {
    return "management";
  }
  if (/\b(buyback|repurchase)\b/.test(lower)) {
    return "buyback";
  }
  if (/\b(10-k|10-q|8-k|20-f|annual report|filing|xbrl|prospectus)\b/.test(lower)) {
    return "filing";
  }
  return tagNewsEvent(title);
}

/**
 * Retrieves public SEC EDGAR recent filings (US tickers) and transforms news/announcements
 * into structured Corporate Event Timeline records mapped to affected financial metrics.
 */
export async function collectCorporateEvents(params: {
  symbol: string;
  cik?: string;
  news: NewsItem[];
}): Promise<CorporateEventRecord[]> {
  const sym = params.symbol.toUpperCase();
  const events: CorporateEventRecord[] = [];
  const seen = new Set<string>();

  const pushUnique = (ev: CorporateEventRecord) => {
    const key = `${ev.eventDate.slice(0, 10)}:${ev.title.toLowerCase().slice(0, 60)}`;
    if (seen.has(key)) return;
    seen.add(key);
    events.push(ev);
  };

  // Map news headlines into structured corporate events
  for (const item of params.news) {
    const category = classifyCorporateEvent(item.title);
    pushUnique({
      id: `evt_${crypto.createHash("sha256").update(`${sym}:${item.title}`).digest("hex").slice(0, 10)}`,
      symbol: sym,
      category,
      title: item.title,
      eventDate: item.publishedAt,
      impactedMetric: METRIC_IMPACT_BY_CATEGORY[category],
      sourceUrl: item.url,
      sourceProvider: item.publisher,
    });
  }

  // Pull real recent SEC filings (10-K / 10-Q / 8-K) when CIK is resolved for US stocks
  const cleanCik = params.cik?.replace(/\D/g, "");
  if (cleanCik && !sym.endsWith(".NS") && !sym.endsWith(".BO")) {
    const padded = cleanCik.padStart(10, "0");
    try {
      const contact = process.env.APP_ADMIN_EMAIL?.trim() || "research@lucidtrade.local";
      const res = await fetch(`https://data.sec.gov/submissions/CIK${padded}.json`, {
        headers: {
          "User-Agent": `LucidTradeAI/1.0 (${contact})`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          filings?: {
            recent?: {
              form?: string[];
              filingDate?: string[];
              accessionNumber?: string[];
              primaryDocument?: string[];
            };
          };
        };
        const recent = json.filings?.recent;
        const forms = recent?.form ?? [];
        const dates = recent?.filingDate ?? [];
        const accs = recent?.accessionNumber ?? [];
        const docs = recent?.primaryDocument ?? [];
        const important = new Set(["10-K", "10-Q", "8-K", "20-F", "6-K"]);
        let added = 0;
        for (let i = 0; i < forms.length && added < 6; i++) {
          const form = forms[i];
          if (!important.has(form)) continue;
          const accNo = (accs[i] ?? "").replace(/-/g, "");
          const doc = docs[i] ?? "";
          const url =
            accNo && doc
              ? `https://www.sec.gov/Archives/edgar/data/${Number(cleanCik)}/${accNo}/${doc}`
              : `https://www.sec.gov/edgar/browse/?CIK=${padded}`;
          const cat: CorporateEventRecord["category"] =
            form === "8-K" ? "earnings" : "filing";
          pushUnique({
            id: `sec_${accNo || i}`,
            symbol: sym,
            category: cat,
            title: `SEC Form ${form} Filing (${dates[i] ?? "Recent"})`,
            eventDate: dates[i] ? `${dates[i]}T00:00:00.000Z` : new Date().toISOString(),
            impactedMetric: METRIC_IMPACT_BY_CATEGORY[cat],
            sourceUrl: url,
            sourceProvider: "SEC EDGAR",
          });
          added += 1;
        }
      }
    } catch {
      // ignore offline SEC fetch failure gracefully
    }
  }

  return events.sort((a, b) => b.eventDate.localeCompare(a.eventDate)).slice(0, 16);
}
