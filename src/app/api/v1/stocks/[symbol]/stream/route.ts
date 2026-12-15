import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  applyLiveTickToBars,
  computeIntradayPrediction,
  getExchangeSessionStatus,
} from "@/lib/intraday-forecast";
import { fetchLiveIntradaySessionData } from "@/lib/market-data/provider";
import {
  checkRateLimit,
  createRateLimitErrorResponse,
  getClientIp,
} from "@/lib/rate-limit";
import { getLiveTickSnapshot } from "@/lib/redis";
import { normalizeTickerSymbol } from "@/lib/validate";
import type { LiveMarketStreamEvent, LiveTickSnapshot, ProviderMode } from "@/types/stock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ symbol: string }> }
) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required for live market streaming.",
    });
  }

  const rl = await checkRateLimit({
    key: `live-stream:${user.id}:${getClientIp(request)}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(rl, "Live stream connection rate limit exceeded.");
  }

  const { symbol: rawSymbol } = await context.params;
  const symbol = normalizeTickerSymbol(rawSymbol);
  if (!symbol) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Invalid stock symbol for live stream.",
    });
  }

  const modeParam = request.nextUrl.searchParams.get("mode");
  const mode: ProviderMode =
    modeParam === "simulated" ? "simulated" : "auto";
  const oneshot = request.nextUrl.searchParams.get("oneshot") === "1";

  const buildStreamEvent = async (
    baseBars?: Awaited<ReturnType<typeof fetchLiveIntradaySessionData>>["bars"]
  ): Promise<{
    eventPayload: LiveMarketStreamEvent;
    bars: Awaited<ReturnType<typeof fetchLiveIntradaySessionData>>["bars"];
    isRedisSubSecond: boolean;
  }> => {
    const startMs = Date.now();
    const session = getExchangeSessionStatus(symbol);
    const redisTick = mode !== "simulated" ? await getLiveTickSnapshot(symbol) : null;

    if (redisTick) {
      const barsSource = baseBars ?? (await fetchLiveIntradaySessionData(symbol, mode)).bars;
      const mergedBars = applyLiveTickToBars(
        barsSource,
        redisTick.price,
        redisTick.volume,
        redisTick.timestamp
      );
      const { vwapSeries, prediction } = computeIntradayPrediction(
        mergedBars,
        redisTick.price
      );
      return {
        eventPayload: {
          tick: {
            ...redisTick,
            latencyMs: Date.now() - startMs,
            marketOpen: session.isOpen,
            marketSessionLabel: session.label,
          },
          bars: mergedBars,
          vwapSeries,
          intradayPrediction: prediction,
          exchangeTimeLabel: session.localTimeStr,
        },
        bars: mergedBars,
        isRedisSubSecond: true,
      };
    }

    const intraday = await fetchLiveIntradaySessionData(symbol, mode);
    const tick: LiveTickSnapshot = {
      symbol: intraday.symbol,
      price: intraday.price,
      previousClose: intraday.previousClose,
      change: intraday.change,
      changePercent: intraday.changePercent,
      volume: intraday.volume,
      timestamp: new Date().toISOString(),
      feedSource: intraday.feedSource,
      latencyMs: Date.now() - startMs,
      marketOpen: session.isOpen,
      marketSessionLabel: session.label,
    };
    const { vwapSeries, prediction } = computeIntradayPrediction(
      intraday.bars,
      tick.price
    );

    return {
      eventPayload: {
        tick,
        bars: intraday.bars,
        vwapSeries,
        intradayPrediction: prediction,
        exchangeTimeLabel: session.localTimeStr,
      },
      bars: intraday.bars,
      isRedisSubSecond: false,
    };
  };

  if (oneshot) {
    const { eventPayload } = await buildStreamEvent();
    return NextResponse.json(eventPayload, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const cleanupAbort = () => {
        closed = true;
      };
      request.signal.addEventListener("abort", cleanupAbort);

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(sseFrame(event, data)));
        } catch {
          closed = true;
        }
      };

      try {
        const initial = await buildStreamEvent();
        let cachedBars = initial.bars;
        send("tick", initial.eventPayload);

        // Keep each SSE connection bounded (~33s) so serverless platforms never time out;
        // browser EventSource reconnects automatically when Live Session is enabled.
        const maxCycles = initial.isRedisSubSecond ? 45 : 10;
        const waitMs = initial.isRedisSubSecond ? 700 : 3000;

        for (let cycle = 0; cycle < maxCycles && !closed; cycle++) {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          if (closed) break;
          const next = await buildStreamEvent(
            initial.isRedisSubSecond ? cachedBars : undefined
          );
          cachedBars = next.bars;
          send("tick", next.eventPayload);
        }
      } catch (err) {
        send("error", {
          message: err instanceof Error ? err.message : "Live stream interrupted.",
        });
      } finally {
        request.signal.removeEventListener("abort", cleanupAbort);
        if (!closed) {
          try {
            controller.close();
          } catch {
            // ignore close race
          }
        }
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
