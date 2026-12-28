import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  createPortfolio,
  deletePortfolioHolding,
  getUserProviderMode,
  listPortfolioHoldings,
  listUserPortfolios,
  upsertPortfolioHolding,
} from "@/lib/db";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import {
  computePortfolioMetrics,
  computePortfolioRiskAnalytics,
} from "@/lib/portfolio";
import { verifySameOrigin } from "@/lib/security";
import { normalizeTickerSymbol, parseJsonBody } from "@/lib/validate";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  let portfolios = await listUserPortfolios(user.id);
  if (portfolios.length === 0) {
    await createPortfolio({
      userId: user.id,
      name: "Core Research Portfolio",
      baseCurrency: "USD",
    });
    portfolios = await listUserPortfolios(user.id);
  }

  const selectedId =
    request.nextUrl.searchParams.get("id")?.trim() || portfolios[0].id;
  const activePortfolio =
    portfolios.find((p) => p.id === selectedId) ?? portfolios[0];
  const rawHoldings = await listPortfolioHoldings(user.id, activePortfolio.id);

  const mode = await getUserProviderMode(user.id);
  const priceBySymbol: Record<string, number> = {};
  const betaBySymbol: Record<string, number | null> = {};
  const dailyReturnsBySymbol: Record<string, number[]> = {};

  await Promise.all(
    rawHoldings.map(async (h) => {
      const p = await getStockAnalysisPayload(h.symbol, "1Y", mode).catch(() => null);
      if (!p) return;
      priceBySymbol[h.symbol] = p.quote.price;
      betaBySymbol[h.symbol] = p.fundamentals.beta;
      const rets: number[] = [];
      for (let i = 1; i < p.bars.length; i++) {
        const prev = p.bars[i - 1].close;
        rets.push(prev > 0 ? (p.bars[i].close - prev) / prev : 0);
      }
      dailyReturnsBySymbol[h.symbol] = rets;
    })
  );

  const metrics = computePortfolioMetrics(
    rawHoldings.map((h) => ({
      symbol: h.symbol,
      name: h.name,
      sector: h.sector,
      shares: h.shares,
      avgCost: h.avg_cost,
      addedAt: h.added_at,
    })),
    priceBySymbol
  );

  const risk = computePortfolioRiskAnalytics({
    holdings: metrics.holdings.map((h) => ({
      symbol: h.symbol,
      weightPct: h.weightPct,
      beta: betaBySymbol[h.symbol] ?? 1.0,
      marketValue: h.marketValue,
    })),
    dailyReturnsBySymbol,
    totalValue: metrics.totalValue,
  });

  return NextResponse.json({
    portfolios,
    activePortfolio,
    metrics,
    risk,
  });
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const parsed = await parseJsonBody<{
    action?: "create_portfolio" | "add_holding";
    name?: string;
    baseCurrency?: string;
    portfolioId?: string;
    symbol?: string;
    shares?: number;
    avgCost?: number;
  }>(request);
  if (!parsed.ok) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: parsed.error,
    });
  }

  if (parsed.data.action === "create_portfolio") {
    const name = parsed.data.name?.trim() || "";
    if (name.length < 2) {
      return createApiErrorResponse({
        status: 400,
        code: "invalid_request",
        message: "Portfolio name must be at least 2 characters.",
      });
    }
    const id = await createPortfolio({
      userId: user.id,
      name,
      baseCurrency: parsed.data.baseCurrency === "INR" ? "INR" : "USD",
    });
    return NextResponse.json({ id, name }, { status: 201 });
  }

  const symbol = normalizeTickerSymbol(parsed.data.symbol);
  const shares = Number(parsed.data.shares);
  if (!symbol || !Number.isFinite(shares) || shares <= 0) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Valid symbol and positive share count required.",
    });
  }

  let portfolioId = parsed.data.portfolioId?.trim() || "";
  if (!portfolioId) {
    const existing = await listUserPortfolios(user.id);
    portfolioId = existing[0]?.id ?? (await createPortfolio({ userId: user.id, name: "Core Research Portfolio" }));
  }

  const mode = await getUserProviderMode(user.id);
  const payload = await getStockAnalysisPayload(symbol, "3M", mode);
  const avgCost =
    typeof parsed.data.avgCost === "number" && Number.isFinite(parsed.data.avgCost) && parsed.data.avgCost > 0
      ? parsed.data.avgCost
      : payload.quote.price;

  try {
    const id = await upsertPortfolioHolding({
      portfolioId,
      userId: user.id,
      symbol: payload.quote.symbol,
      name: payload.quote.name,
      sector: payload.quote.sector || "Other",
      currency: payload.quote.currency || "USD",
      shares,
      avgCost,
    });
    return NextResponse.json({ id, portfolioId, symbol: payload.quote.symbol }, { status: 201 });
  } catch (err) {
    return createApiErrorResponse({
      status: 404,
      code: "not_found",
      message: err instanceof Error ? err.message : "Portfolio not found.",
    });
  }
}

export async function DELETE(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const portfolioId = request.nextUrl.searchParams.get("portfolioId")?.trim() ?? "";
  const symbol = normalizeTickerSymbol(request.nextUrl.searchParams.get("symbol"));
  if (!portfolioId || !symbol) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "portfolioId and symbol are required.",
    });
  }
  const deleted = await deletePortfolioHolding(user.id, portfolioId, symbol);
  return NextResponse.json({ deleted });
}
