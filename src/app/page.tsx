import { LandingPageClient } from "@/components/LandingPageClient";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [aapl, cost, msft, nvda, googl, amzn, meta, amd] = await Promise.all([
    getStockAnalysisPayload("AAPL", "1Y", "auto"),
    getStockAnalysisPayload("COST", "1Y", "auto"),
    getStockAnalysisPayload("MSFT", "1Y", "auto"),
    getStockAnalysisPayload("NVDA", "1Y", "auto"),
    getStockAnalysisPayload("GOOGL", "1Y", "auto"),
    getStockAnalysisPayload("AMZN", "1Y", "auto"),
    getStockAnalysisPayload("META", "1Y", "auto"),
    getStockAnalysisPayload("AMD", "1Y", "auto"),
  ]);

  return (
    <LandingPageClient
      sampleDossiers={{
        AAPL: aapl,
        MSFT: msft,
        NVDA: nvda,
        GOOGL: googl,
        AMZN: amzn,
        META: meta,
        COST: cost,
        AMD: amd,
      }}
    />
  );
}
