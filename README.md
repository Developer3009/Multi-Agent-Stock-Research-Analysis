# Lucid Trade AI — Multi-Agent Equity Research Terminal

> **Educational Research Only — Not Financial Advice.** Lucid Trade AI is an independent equity research and technical analysis workspace covering **US Equities (NYSE / NASDAQ)** and **Indian Equities (NSE `.NS` / BSE `.BO` in ₹ INR)**. It does **not** execute trades, connect to brokerage accounts, or issue personalized buy/sell recommendations.

*Repository note: Earlier commits used the working names `Stock Mind` / `Multi-Agent-Stock-Research-Analysis`; the deployed application branding is **Lucid Trade AI** ([lucid-trade-ai.vercel.app](https://lucid-trade-ai.vercel.app)).*

---

## Architecture Overview

Unlike traditional Python-only notebooks, this repository runs a **unified full-stack TypeScript architecture (Next.js 16 App Router)** where both the interactive Groww / Angel One / Upstox-inspired terminal UI and the backend multi-agent orchestrator live inside `src/`:

```text
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── ai/analyze/          # Authenticated AI synthesis endpoint
│   │   │   ├── auth/                # Google OAuth 2.0, Email/Password, Demo, JWT Sessions
│   │   │   ├── stocks/              # Quote, OHLCV chart, Search, Peer Compare
│   │   │   └── v1/
│   │   │       ├── research/        # Streaming SSE 5-Agent research job runner
│   │   │       └── stocks/[symbol]/stream/  # Live Session SSE ticks + VWAP/ORB stream
│   │   ├── dashboard/               # Ticker resolution & live multi-agent pipeline launcher
│   │   ├── report/                  # Split-pane charting terminal & full research dossier
│   │   ├── compare/                 # Side-by-side peer fundamental & risk comparison
│   │   ├── history/                 # Saved watchlist & audited report archives
│   │   └── settings/                # Provider mode, cache control & active JWT sessions
│   ├── components/                  # Terminal UI panels (Candles/Heikin-Ashi, Overlays, R:R Calc)
│   └── lib/
│       ├── agents/
│       │   ├── orchestrator.ts      # Parallel specialist fan-out + Supervisor + Citation Gate
│       │   ├── llm-adapter.ts       # NVIDIA NIM OpenAI-compatible + optional Hermes CLI adapter
│       │   └── activity-log.ts      # Structured terminal audit stream
│       ├── market-data/
│       │   ├── provider.ts          # Yahoo Finance, Alpha Vantage, Finnhub, SEC EDGAR + fallback
│       │   ├── sec-edgar.ts         # SEC EDGAR CIK directory & XBRL/filing fetch (HTTPS allowlist)
│       │   └── mock-data.ts         # Curated US + NSE/BSE deterministic offline fallback profiles
│       ├── indicators.ts            # SMA, EMA, RSI-14, MACD, Bollinger Bands, ATR-14, Drawdown
│       ├── intraday-forecast.ts     # Session VWAP, 15m ORB, Volume Surge & 15m/60m predictor
│       ├── ml-forecast.ts           # Walk-forward Ridge Regression + EWMA volatility cones
│       ├── analysis.ts              # Deterministic scorecard (P/E, P/B, ROE) & quant engine
│       ├── format.ts                # Currency-safe formatting (INR Crores/₹, USD, CAD, EUR, etc.)
│       ├── jwt.ts / auth.ts         # HS256 JWT issuance, rotation, revocation & scrypt passwords
│       ├── db.ts                    # PostgreSQL (Neon / Local Docker) + SQLite local test adapter
│       └── rate-limit.ts / redis.ts # Upstash / Redis rate limiter, revocation & live tick store
│   └── proxy.ts                     # CSP per-request nonces, request IDs & JWT route gating
├── workers/live-market-worker.mjs   # Optional always-on Finnhub / Angel One SmartAPI WS worker
├── ml/train_cross_sectional.py      # Offline LightGBM quantile trainer (purged walk-forward CV)
├── docker-compose.yml               # Local PostgreSQL 16 + Redis 7 services
└── .github/workflows/ci.yml         # CI: typecheck, Vitest suite, ESLint, Next.js build
```

---

## Multi-Agent Pipeline & Anti-Hallucination Controls

Research jobs run via `runMultiAgentResearch` in `src/lib/agents/orchestrator.ts` and stream progress events over Server-Sent Events (`POST /api/v1/research?stream=1`):

```mermaid
flowchart LR
  Data["Market Data & SEC XBRL / News\n(src/lib/market-data/provider.ts)"] --> GateIn["Verified Source Documents\n(SHA-256 hashed IDs)"]
  GateIn --> FanOut
  subgraph FanOut["Parallel Specialist Agents (Promise.all)"]
    A1["fundamental_agent\n(Valuation, Margins, ROE, CIK)"]
    A2["technical_agent\n(RSI, MACD, SMAs, S/R Levels)"]
    A3["news_sentiment_agent\n(Headlines & Sentiment Balance)"]
    A4["risk_agent\n(Volatility, Drawdown, Data Quality)"]
    A5["ml_forecast_agent\n(Walk-Forward Ridge + EWMA Cones)"]
  end
  FanOut --> Sup["supervisor_composer\n(NVIDIA NIM / Hermes CLI / quant fallback)"]
  Sup --> CitGate["Citation Verification Gate\n(validateEvidenceIds)"]
  CitGate --> Persist["Postgres Research Archive\n(jobs, reports, source_documents, agent_runs)"]
```

### Agents & Safeguards
1. **`fundamental_agent`** — Evaluates market cap, P/E, forward P/E, P/B ratio, margins, ROE, debt-to-equity, and SEC EDGAR XBRL facts (or NSE/BSE fundamentals).
2. **`technical_agent`** — Summarizes descriptive historical indicators (RSI-14, MACD, SMA-20/50/200, Support/Resistance) strictly without guaranteed predictions.
3. **`news_sentiment_agent`** — Scores official announcements and headlines for polarity balance.
4. **`risk_agent`** — Audits annualized volatility, maximum drawdown, stale/fallback warnings, and conflicts across fundamental vs. technical signals.
5. **`ml_forecast_agent`** — Explains 7-day and 30-day statistical uncertainty cones generated by walk-forward Ridge Regression + EWMA volatility (`src/lib/ml-forecast.ts`).
6. **`supervisor_composer` + Citation Gate (`validateEvidenceIds`)**:
   - Supports **NVIDIA NIM** (or any OpenAI-compatible endpoint configured via `LLM_ENABLED=true` and `LLM_API_KEY`) and an optional local `hermes-agent` CLI (`HERMES_CLI_ENABLED=true`).
   - **Zero-key offline safety**: When no LLM key is configured, the pipeline seamlessly falls back to the deterministic `stock-mind-quant` engine (`src/lib/analysis.ts`).
   - **Strict prompt & citation boundaries**: Prompts wrap external headlines inside `<untrusted_evidence>` and enforce `SAFETY_SYSTEM_DIRECTIVE` (no invented numbers, URLs, or financial advice). Every returned `evidence_ids` entry is filtered against `<allowed_evidence_ids>` backed by real persisted `source_documents`; unknown citations are stripped and logged as warnings.

---

## Terminal Features (US & Indian NSE/BSE Markets)

- **Multi-Exchange Coverage**: Supports US tickers (`AAPL`, `MSFT`, `NVDA`) in `$ USD`, Indian NSE (`RELIANCE.NS`, `TCS.NS`, `HDFCBANK.NS`, `INFY.NS`, `ICICIBANK.NS`, `SBIN.NS`, `TMPV.NS`, `M&M.NS`) and BSE (`RELIANCE.BO`, `TCS.BO`) in `₹ INR` with Indian numbering and Market Cap in Crores (`Cr` / `L Cr`), plus currency-safe formatting for CAD/EUR/GBP/JPY.
- **Interactive Charting Terminal**:
  - `Candles`, `Heikin-Ashi`, and `Line` modes
  - Overlays: `SMA-20`, `SMA-50`, `SMA-200`, `EMA 12/26`, shaded `Bollinger Bands (20,2)`, `Auto-Fib` retracements, `VWAP`, Classic `Pivots (PP/R1/S1)`, and `ML 30D Cone`
  - **Live Session Mode**: Real-time SSE stream (`/api/v1/stocks/[symbol]/stream`) updating `1m` candles, Session VWAP, 15m ORB breakout state, and `15m`/`60m` intraday forecasts; automatically consumes sub-second Redis ticks when `npm run worker:live` (Finnhub or Angel One SmartAPI WebSocket) is active.
  - Interactive Drawing Tools: Crosshair OHLCV inspector, 2-point `Trendline` tool with `%` delta, horizontal `Price Line` pins
  - Synchronized lower `RSI (14)` and `MACD (12,26,9)` sub-panels
- **Trader Toolkit & Sticky Inspector Dock**:
  - Technical Consensus Meter, Auto Candlestick/Breakout Pattern Scanner, Classic Pivot Matrix (`S3`–`R3`) with one-click Stop-Loss/Target transfer, and an educational **Risk-Reward Position Sizing Calculator**.

---

## Financial Data Licensing & Disclaimers

- **No Financial Advice**: All scores, agent memos, candlestick scans, Risk-Reward calculations, and ML scenario ranges are for **educational and informational research only**. Nothing in this application constitutes investment advice, solicitation, or a buy/sell recommendation.
- **Market Data Sources**: Default market quotes/OHLCV bars use public Yahoo Finance chart/search endpoints (`src/lib/market-data/provider.ts`), official SEC EDGAR APIs (`https://data.sec.gov`), optional user-supplied Alpha Vantage / Finnhub API keys, and deterministic simulated profiles (`src/lib/market-data/mock-data.ts`) when upstream feeds are unavailable or disabled (`ProviderMode = "simulated"`).
- **Commercial Redistribution Notice**: Public/free financial APIs (such as Yahoo Finance or free-tier endpoints) often restrict commercial redistribution or delayed/real-time display licensing. Before deploying commercially or redistributing market quotes to external customers, configure licensed commercial exchange/market-data feeds.

---

## Local Setup & Installation

### 1. Prerequisites
- Node.js `>= 22` (developed with Node `24.x`)
- Docker & Docker Compose (for local PostgreSQL 16 & Redis 7), or managed Neon Postgres + Upstash Redis

### 2. Configure Environment Variables
```bash
cp .env.example .env.local
```
Set a strong `AUTH_SECRET` (required in production), `DATABASE_URL`, and `REDIS_URL`. Optionally add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `LLM_ENABLED=true`, and `LLM_API_KEY` (all secrets load strictly via runtime environment variables — zero API keys are committed in git history).

### 3. Start Local Postgres & Redis
```bash
docker compose up -d
```

### 4. Install Dependencies & Run
```bash
npm install
npm run dev
```
Open **http://localhost:3000** (or sign in locally via **Continue in local demo workspace** on `/login`).

---

## Testing, Linting & CI

The Vitest suite runs unit & integration tests across indicator calculations, walk-forward ML cones, multi-agent citation gating, authentication/JWT rotation/revocation, database queries, rate limiting, and multi-currency formatting:

```bash
npm run typecheck   # tsc --noEmit
npm run test        # vitest run
npm run lint        # eslint .
npm run build       # next build
```

All four checks run automatically in GitHub Actions via [`.github/workflows/ci.yml`](.github/workflows/ci.yml) on pushes and pull requests to `main`.

---

## License

Licensed under the [MIT License](./LICENSE).
