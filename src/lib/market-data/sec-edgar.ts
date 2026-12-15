import crypto from "node:crypto";
import { getAdminEmail } from "@/lib/auth";
import { getRedisJson, setRedisJson } from "@/lib/redis";
import type { SourceDocumentRecord, StockFundamentals } from "@/types/stock";

export interface SecTickerEntry {
  cik: string;
  ticker: string;
  title: string;
}

export interface SecCompanySnapshot {
  cik: string;
  entityName: string;
  sicDescription: string | null;
  filings: SourceDocumentRecord[];
  factsSummary: Partial<StockFundamentals>;
  stockholdersEquity?: number | null;
  sourceDocuments: SourceDocumentRecord[];
  retrievedAt: string;
}

const ALLOWED_SOURCE_HOSTS = new Set([
  "sec.gov",
  "www.sec.gov",
  "data.sec.gov",
  "finance.yahoo.com",
  "query1.finance.yahoo.com",
  "www.alphavantage.co",
  "finnhub.io",
]);

const SEC_MIN_INTERVAL_MS = 200; // <= 5 req/s, well under SEC 10 req/s ceiling
let lastSecRequestAt = 0;

const tickerCache: {
  entries: SecTickerEntry[];
  expiresAt: number;
} = {
  entries: [],
  expiresAt: 0,
};

export function isAllowedSourceUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    return ALLOWED_SOURCE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function padCik(cik: string | number): string {
  const digits = String(cik).replace(/\D/g, "");
  return digits.padStart(10, "0");
}

function secHeaders(): HeadersInit {
  const contact = getAdminEmail() || "research@lucidtrade.local";
  return {
    "User-Agent": `LucidTradeAI/1.0 (${contact})`,
    Accept: "application/json",
  };
}

async function throttledSecFetch(url: string): Promise<Response | null> {
  if (!isAllowedSourceUrl(url)) return null;
  const elapsed = Date.now() - lastSecRequestAt;
  if (elapsed < SEC_MIN_INTERVAL_MS) {
    await new Promise((resolve) =>
      setTimeout(resolve, SEC_MIN_INTERVAL_MS - elapsed)
    );
  }
  lastSecRequestAt = Date.now();
  try {
    const res = await fetch(url, {
      headers: secHeaders(),
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 21600 },
    });
    if (res.status === 403 || res.status === 429) {
      return null;
    }
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

export async function getSecTickerDirectory(): Promise<SecTickerEntry[]> {
  if (tickerCache.entries.length > 0 && Date.now() < tickerCache.expiresAt) {
    return tickerCache.entries;
  }

  const redisDir = await getRedisJson<SecTickerEntry[]>("stockmind:sec:tickers");
  if (redisDir && redisDir.length > 0) {
    tickerCache.entries = redisDir;
    tickerCache.expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    return redisDir;
  }

  const res = await throttledSecFetch(
    "https://www.sec.gov/files/company_tickers.json"
  );
  if (!res) return tickerCache.entries;

  try {
    const json = (await res.json()) as Record<
      string,
      { cik_str?: number | string; ticker?: string; title?: string }
    >;
    const list: SecTickerEntry[] = Object.values(json)
      .filter((row) => row.ticker && row.cik_str !== undefined)
      .map((row) => ({
        cik: padCik(row.cik_str!),
        ticker: row.ticker!.toUpperCase(),
        title: row.title ?? row.ticker!.toUpperCase(),
      }));
    if (list.length > 0) {
      tickerCache.entries = list;
      tickerCache.expiresAt = Date.now() + 24 * 60 * 60 * 1000;
      await setRedisJson("stockmind:sec:tickers", list, 24 * 60 * 60);
    }
    return list;
  } catch {
    return tickerCache.entries;
  }
}

export async function resolveSecTicker(
  symbol: string
): Promise<SecTickerEntry | null> {
  const sym = symbol.trim().toUpperCase();
  const dir = await getSecTickerDirectory();
  return dir.find((e) => e.ticker === sym) ?? null;
}

interface XbrlUnitEntry {
  val?: number;
  end?: string;
  start?: string;
  fy?: number;
  fp?: string;
  form?: string;
  filed?: string;
}

function latestAnnualXbrlValues(
  facts: Record<string, unknown>,
  tags: string[],
  unitCandidates: string[] = ["USD", "USD/shares"]
): XbrlUnitEntry[] {
  const usGaap = (facts as { "us-gaap"?: Record<string, unknown> })["us-gaap"];
  if (!usGaap) return [];

  for (const tag of tags) {
    const node = usGaap[tag] as
      | { units?: Record<string, XbrlUnitEntry[]> }
      | undefined;
    if (!node?.units) continue;

    for (const unit of unitCandidates) {
      const series = node.units[unit];
      if (!series?.length) continue;

      const annual = series
        .filter(
          (item) =>
            typeof item.val === "number" &&
            Number.isFinite(item.val) &&
            (item.form === "10-K" || item.fp === "FY")
        )
        .sort((a, b) => (b.end ?? "").localeCompare(a.end ?? ""));

      // Deduplicate by fiscal end date taking most recently filed
      const seen = new Set<string>();
      const deduped: XbrlUnitEntry[] = [];
      for (const item of annual) {
        const key = item.end ?? "";
        if (!key || seen.has(key)) continue;
        seen.add(key);
        deduped.push(item);
      }
      if (deduped.length > 0) return deduped;
    }
  }
  return [];
}

function hashText(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex").slice(0, 16);
}

export async function fetchSecCompanySnapshot(params: {
  symbol: string;
  knownCik?: string;
}): Promise<SecCompanySnapshot | null> {
  const retrievedAt = new Date().toISOString();
  const sym = params.symbol.trim().toUpperCase();

  let cik = params.knownCik ? padCik(params.knownCik) : null;
  if (!cik) {
    const resolved = await resolveSecTicker(sym);
    cik = resolved?.cik ?? null;
  }
  if (!cik) return null;

  const [subRes, factsRes] = await Promise.all([
    throttledSecFetch(`https://data.sec.gov/submissions/CIK${cik}.json`),
    throttledSecFetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`),
  ]);

  if (!subRes && !factsRes) return null;

  let entityName = sym;
  let sicDescription: string | null = null;
  const filings: SourceDocumentRecord[] = [];

  if (subRes) {
    try {
      const subJson = (await subRes.json()) as {
        name?: string;
        sicDescription?: string;
        filings?: {
          recent?: {
            accessionNumber?: string[];
            filingDate?: string[];
            form?: string[];
            primaryDocument?: string[];
            primaryDocDescription?: string[];
          };
        };
      };
      entityName = subJson.name ?? sym;
      sicDescription = subJson.sicDescription ?? null;

      const recent = subJson.filings?.recent;
      if (recent?.accessionNumber && recent.form && recent.filingDate) {
        const cikInt = String(Number(cik));
        for (
          let i = 0;
          i < recent.accessionNumber.length && filings.length < 6;
          i++
        ) {
          const form = recent.form[i] ?? "";
          if (!["10-K", "10-Q", "8-K"].includes(form)) continue;
          const acc = recent.accessionNumber[i] ?? "";
          const accNoDash = acc.replace(/-/g, "");
          const doc = recent.primaryDocument?.[i] ?? "";
          const url = doc
            ? `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accNoDash}/${doc}`
            : `https://www.sec.gov/edgar/browse/?CIK=${cik}`;
          const filed = recent.filingDate[i] ?? null;
          const desc =
            recent.primaryDocDescription?.[i] ||
            `Form ${form} filing (${sym})`;

          filings.push({
            id: `sec-${form.toLowerCase()}-${accNoDash.slice(-8)}`,
            provider: "SEC EDGAR",
            sourceType: "SEC_FILING",
            title: `${form} — ${desc}`,
            sourceUrl: url,
            publishedAt: filed ? `${filed}T00:00:00.000Z` : null,
            retrievedAt,
            contentHash: hashText(`${cik}:${acc}:${form}`),
            excerpt: `Official SEC Form ${form} filed ${filed ?? "N/A"} by ${entityName}.`,
          });
        }
      }
    } catch {
      // keep empty filings on parse failure
    }
  }

  const factsSummary: Partial<StockFundamentals> = { cik };
  let stockholdersEquity: number | null = null;
  const sourceDocuments: SourceDocumentRecord[] = [...filings];

  if (factsRes) {
    try {
      const factsJson = (await factsRes.json()) as {
        facts?: Record<string, unknown>;
      };
      const facts = factsJson.facts ?? {};

      const revenues = latestAnnualXbrlValues(facts, [
        "RevenueFromContractWithCustomerExcludingAssessedTax",
        "Revenues",
        "SalesRevenueNet",
      ]);
      const netIncome = latestAnnualXbrlValues(facts, ["NetIncomeLoss"]);
      const equity = latestAnnualXbrlValues(facts, [
        "StockholdersEquity",
        "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
      ]);
      const debt = latestAnnualXbrlValues(facts, [
        "LongTermDebt",
        "LongTermDebtAndCapitalLeaseObligations",
      ]);
      const eps = latestAnnualXbrlValues(
        facts,
        ["EarningsPerShareDiluted", "EarningsPerShareBasic"],
        ["USD/shares"]
      );
      const ocf = latestAnnualXbrlValues(facts, [
        "NetCashProvidedByUsedInOperatingActivities",
      ]);

      if (
        revenues.length >= 2 &&
        revenues[0].val !== undefined &&
        revenues[1].val !== undefined &&
        revenues[1].val > 0
      ) {
        factsSummary.revenueGrowthPct =
          Math.round(
            ((revenues[0].val - revenues[1].val) / revenues[1].val) * 1000
          ) / 10;
      }

      if (
        revenues[0]?.val &&
        revenues[0].val > 0 &&
        netIncome[0]?.val !== undefined
      ) {
        factsSummary.profitMarginPct =
          Math.round((netIncome[0].val / revenues[0].val) * 1000) / 10;
      }

      if (
        equity[0]?.val &&
        equity[0].val > 0 &&
        debt[0]?.val !== undefined &&
        debt[0].val >= 0
      ) {
        factsSummary.debtToEquity =
          Math.round((debt[0].val / equity[0].val) * 100) / 100;
      }

      if (
        equity[0]?.val &&
        equity[0].val > 0 &&
        netIncome[0]?.val !== undefined
      ) {
        stockholdersEquity = equity[0].val;
        factsSummary.roePct =
          Math.round((netIncome[0].val / equity[0].val) * 1000) / 10;
      } else if (equity[0]?.val && equity[0].val > 0) {
        stockholdersEquity = equity[0].val;
      }

      if (eps[0]?.val !== undefined) {
        factsSummary.eps = Math.round(eps[0].val * 100) / 100;
      }

      if (ocf[0]?.val !== undefined) {
        factsSummary.freeCashFlowB =
          Math.round((ocf[0].val / 1e9) * 100) / 100;
      }

      sourceDocuments.push({
        id: `sec-xbrl-${cik}`,
        provider: "SEC EDGAR XBRL",
        sourceType: "SEC_XBRL",
        title: `SEC XBRL Company Facts (${entityName}, CIK ${cik})`,
        sourceUrl: `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`,
        publishedAt: retrievedAt,
        retrievedAt,
        contentHash: hashText(`xbrl:${cik}:${retrievedAt.slice(0, 10)}`),
        excerpt: `Deterministic GAAP metrics extracted from SEC XBRL company facts.`,
      });
    } catch {
      // leave factsSummary partial if XBRL parsing fails
    }
  }

  return {
    cik,
    entityName,
    sicDescription,
    filings,
    factsSummary,
    stockholdersEquity,
    sourceDocuments,
    retrievedAt,
  };
}
