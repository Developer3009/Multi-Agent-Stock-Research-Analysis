# Multi-Agent Stock Researcher
## End-to-end build plan and Antigravity implementation brief

**Purpose:** Give Antigravity one implementation-ready specification for building, testing, and deploying the “Multi-Agent Stock Research Analyst” described in the supplied PDF.

**Source document reviewed:** `AI-Powered Multi Agent System for Market Analysis and Research.pdf` (12 pages). This plan retains its core requirements—fundamental, technical, news/sentiment, risk, and supervisor agents; source-backed reports; research history; a dashboard; evaluation; and deployment—while narrowing the first release to a dependable, no-paid-services personal demo. The PDF’s objectives and agent modules are mainly on pages 1–5; report/dashboard/deployment requirements on pages 5–6; milestones and evaluation on pages 6–10; and proposed stack/schema on pages 10–12. This implementation plan intentionally changes the deployment shape to React + FastAPI on Vercel and narrows the first-market/data-source scope to preserve a realistic free-tier path.

**Important reality check on “100% free”:** The selected stack has free tiers, not a promise of unlimited or permanent free operation. Free quotas, model availability, terms, and provider APIs can change. Vercel Hobby is restricted to personal/non-commercial use; do not use this exact free deployment for a business, monetized product, or commercial client work.[3] Supabase free projects can pause after a week of inactivity.[4] If those conditions do not fit, stop and ask before choosing a paid plan or a different host.

---

## 1. Product definition

Build a responsive web app where an authenticated user researches a US-listed ticker and receives a timestamped, source-linked report with:

1. Company identity and data coverage.
2. Fundamental metrics and a plain-language explanation.
3. Historical price/technical indicators.
4. Recent company announcements and SEC filing activity (not a licensed all-market news feed).
5. Risk measures and explicit disagreements between agents.
6. Evidence links, retrieval timestamps, missing-data notes, and limitations.
7. Research history and saved tickers.
8. Markdown export; users can use browser Print → Save as PDF.

The system is an educational research assistant, not an investment adviser. It must not issue “buy/sell” instructions, personalized portfolio advice, guaranteed predictions, or fabricated targets. Technical signals describe past data only. A report may say “insufficient data”; it must never invent values or news to complete a section.

### MVP scope decisions

- **Market:** US-listed equities only (NYSE/Nasdaq) for the initial release. The SEC fundamentals path is US-focused. Do not claim NSE/BSE support until a provider and its free/data-use terms are verified.
- **Prices:** End-of-day / historical prices only. Use Alpha Vantage as an optional keyed provider; its support page states the free service generally has 25 requests/day, so caching and quota handling are mandatory.[8] Never describe this as real-time data.
- **Fundamentals:** SEC EDGAR XBRL/company facts and filings, accessed by the backend. SEC APIs provide JSON data without API keys, but automated requests must respect SEC fair-access rules and declare a User-Agent; SEC says the current limit is 10 requests/second.[6][7]
- **News:** SEC filings and official company investor-relations announcements/RSS only in MVP. No scraping paywalled sites or relying on an unlicensed broad news API. Clearly label this as limited announcement coverage.
- **LLM:** Gemini API free-tier model only when configured and available. Keep model ID configurable; free-tier model availability and quotas change. Google says free-tier content may be used to improve its products, so send only public-market information—not user secrets or private documents.[5]
- **No LLM key:** App remains useful in deterministic mode: calculate indicators and risk metrics in Python and render a template-based report. No fake “AI” result.
- **Deployment:** Separate Vercel projects from the same Git repository: one static React frontend and one FastAPI API. Vercel documents FastAPI/Python deployment, and its current Functions limits list a 300-second Hobby maximum; still target a much shorter report run and handle timeout errors.[1][2]
- **Database/auth:** Supabase Free Postgres and Supabase Auth. Keep all private records user-scoped with row-level security (RLS). Supabase advertises a 500 MB Free database and 50,000 monthly active users, but the project can pause after one inactive week.[4]

---

## 2. Free-service inventory and guardrails

| Need | Selected service | Free-mode design | Failure/limit behavior |
|---|---|---|---|
| Web hosting + TLS + CI deploy | Vercel Hobby | React static build and FastAPI serverless deployment; personal/non-commercial use only.[3][9] | Watch usage dashboard; do not imply a free-tier SLA. If quota is exhausted, report deployment/service unavailable rather than bypassing limits. |
| Database + authentication | Supabase Free | Postgres, Auth, RLS; 500 MB database; keep reports compact and prune/cache old data. Free projects may pause after one inactive week.[4] | Show “database waking/temporarily unavailable” and retry later. Document unpause steps. |
| Market price API | Alpha Vantage free API key | Cache provider results by ticker/date window; default to one fetch per ticker per day; use EOD only. General free limit is 25 requests/day.[8] | Handle quota response as `provider_quota_exceeded`; use recent cache with a stale-data badge, or return a clearly marked demo fixture. Never silently call another paid endpoint. |
| Fundamentals / filings | SEC EDGAR public APIs | Backend-only requests, SEC-compliant User-Agent, low request rate, cache company facts and filings.[6][7] | Respect 403/429; exponential backoff only for transient errors; do not retry blocked requests aggressively. |
| News/events | Company IR RSS/announcement pages + SEC filings | Allowlisted official sources only; retain URL, title, publication time, retrieval time, and short excerpt. | If no feed is configured, mark the section “official announcement feed unavailable”; do not fabricate headlines. |
| LLM summarization/sentiment | Gemini API free tier, optional | One tightly bounded synthesis call per report where feasible; use an environment-selected free model. Free tier is limited and has different data-use terms.[5] | Quota/model errors fall back to deterministic summaries. No request may trigger paid billing. Never enable a paid model silently. |
| Source control / automated tests | GitHub | Git repo and CI checks; do not add paid actions/add-ons. | CI runs offline fixtures; live provider tests are manual/opt-in. |
| Charts / UI | Open-source npm packages | Recharts (or another permissively licensed chart package), Tailwind CSS. No paid chart API. | Keep package count and bundle size small. |

### Hard cost-safety rules

- The expected recurring platform bill is **$0** only while every selected free quota and the provider terms permit the usage. Do not promise “free forever.”
- Do not add a card, paid model, paid market API, paid news API, commercial email provider, paid database, or paid Vercel plan without the user’s explicit approval.
- Implement `LLM_ENABLED=false` and `MARKET_DATA_MODE=demo|live` switches. A missing/over-quota free key must not trigger billable fallbacks.
- Add per-user request limits and a global provider-call budget. Suggested initial values: 3 report requests/user/day and 20 uncached Alpha Vantage calls/day across the app, leaving a safety margin under its stated 25/day. Make limits configurable, and reserve capacity for manual tests.
- Cache market/provider responses in Postgres. Cache keys include provider, ticker, range, and data date. Never cache across users’ private reports as if they were public facts.
- Show an “as of” timestamp and provider on every report/chart; mark stale data after the selected TTL.
- Keep provider abstraction interfaces so an owner can later replace a free provider without rewriting agents.

---

## 3. Architecture

```text
Browser (React + TypeScript + Vite)
  ├─ Supabase Auth client (Google OAuth; public anon key only)
  ├─ dashboard, charts, report/history, watchlist
  └─ HTTPS + Supabase access token
          │
          ▼
Vercel project A: static frontend (Hobby, personal/non-commercial only)
          │ HTTPS / CORS allowlisted frontend origin
          ▼
Vercel project B: FastAPI Python Function (same Git repo, backend root)
  ├─ verifies Supabase JWT; validates request and applies quotas
  ├─ LangGraph supervisor/workflow
  ├─ deterministic finance calculations (pandas/NumPy or pure Python)
  ├─ provider adapters (SEC, Alpha Vantage, official RSS, optional Gemini)
  ├─ Supabase PostgREST using the caller’s JWT for all user-owned rows (RLS)
  ├─ narrowly scoped backend repository for shared public-data cache / global free-tier budget
          │
          ├── SEC EDGAR APIs (public; compliant User-Agent, low request rate)
          ├── Alpha Vantage (optional free key; cached EOD prices)
          ├── official company IR feeds / SEC filings
          ├── optional Gemini free-tier model (server-side key only)
          └── Supabase Free Postgres + Auth + RLS
```

### Why two Vercel projects

This preserves React + FastAPI from the source proposal and keeps each deployment simple: set the Vercel frontend root to `frontend/` and the API root to `backend/`. Vercel’s FastAPI guide describes deploying the Python app as a Vercel Function.[1] Use the framework-detected Python entry point (`backend/main.py` with `app = FastAPI()`), `requirements.txt`, and a small deployment config. Do not assume a process, local file, or in-memory queue persists between function invocations.

### Runtime model

- `POST /api/v1/research` runs one bounded research graph synchronously, writes job/agent/report states as it goes, and returns a completed report or a clear partial/error result. Do not return “queued” unless a durable free queue has actually been deployed; no such queue is part of this plan.
- Keep target wall time below 60 seconds; configure a hard graph deadline (e.g. 180 seconds), within current Vercel Hobby function duration limits.[2]
- Parallelize independent retrieval/analysis steps only when their providers allow it. Limit outbound concurrency and set explicit per-request timeouts.
- Persist state before/after each major graph node so a failed run is inspectable. Do not depend on an in-process task continuing after the HTTP response.
- For the MVP, use polling for history/status after the request; avoid WebSockets, Redis, Celery, and paid workflow services.

---

## 4. User experience and screens

### 4.1 Landing / sign-in

- Explain that this is educational research, not financial advice.
- Google OAuth through Supabase Auth; configure redirect URLs for local, Vercel preview, and production. Avoid adding a paid SMTP provider to the free-only MVP.
- Provide “Continue in demo mode” only if implemented with static sample data and no private persistence. Label sample data unmistakably.

### 4.2 Research dashboard

- Ticker/company search (resolve and confirm ticker before spending API quota).
- Market indicator: “US / EOD data.”
- Range selector: 3 months / 1 year / 5 years where provider supports it; avoid unsupported period claims.
- “Research this stock” button disabled during a running request.
- Last updated and data-provider labels.
- Show rate/quota feedback before the report run if the free provider budget is exhausted.

### 4.3 Research in progress

Show explicit stages: resolving ticker, fetching market data, fetching filings/announcements, calculating fundamentals/technicals/risk, validating citations, saving report. Show a partial/failed state when a provider is unavailable. Do not invent fake progress percentages.

### 4.4 Report

Sections: overview; data quality; fundamentals; technicals; official news/filings; risks; agent disagreements; source list; limitations/disclaimer. Every factual item should carry a source/evidence ID or be labeled as a deterministic calculation with its formula and input data source. Distinguish:

- **Provider fact:** quote the value/date/provider.
- **Calculated metric:** provide formula/window and inputs.
- **Model interpretation:** clearly label, cite the evidence IDs, and state uncertainty.

Add “Save report,” “Copy Markdown,” “Print / Save as PDF,” “Refresh data” (with quota warning), and “Delete report.”

### 4.5 History and watchlist

- User can view only their own reports/watchlist.
- Search/filter by ticker, date, status.
- Re-open a saved report without refetching.
- Delete personal records; retain only shared market cache according to its retention rules.

### 4.6 Settings / data controls

- Show whether live mode, demo mode, and LLM mode are enabled.
- Show last provider status and request budget where known.
- Explain that free provider quotas may change, and offer “clear cached market data.”
- No API key entry in the browser. Any key, if user-managed in a later version, must be stored server-side with explicit encryption and approval.

---

## 5. Data model (Supabase Postgres)

Create versioned SQL migrations under `supabase/migrations/`. Use UUID primary keys, UTC timestamps, indexes on foreign keys/ticker/time, and explicit constraints. Use Supabase Auth `auth.users` as the identity source rather than duplicating passwords.

### `research_jobs`

- `id uuid primary key`
- `user_id uuid not null references auth.users(id)`
- `ticker text not null`, `company_name text`, `market text not null default 'US'`
- `period_days integer not null`, `status text` (`queued|running|completed|partial|failed`)
- `requested_at`, `started_at`, `completed_at` timestamptz
- `error_code text`, `error_summary text`
- `data_as_of timestamptz`, `created_at timestamptz default now()`

### `agent_runs`

- `id uuid primary key`, `job_id uuid not null references research_jobs(id) on delete cascade`
- `agent_name text`, `status text`, `input_summary jsonb`, `output_json jsonb`
- `evidence_ids jsonb`, `warnings jsonb`, `started_at`, `completed_at`
- Do not store full prompt traces, secrets, or unnecessary raw news text.

### `source_documents`

- `id uuid primary key`, `job_id uuid`, `provider text`, `source_type text`
- `title text`, `source_url text`, `published_at timestamptz`, `retrieved_at timestamptz`
- `content_hash text`, `excerpt text` (bounded and minimal), `metadata jsonb`
- Unique constraint for `(job_id, source_url)` where practical.

### `research_reports`

- `id uuid primary key`, `job_id uuid unique references research_jobs(id) on delete cascade`
- `user_id uuid not null`, `report_json jsonb not null`, `markdown text`
- `disclaimer text not null`, `created_at timestamptz default now()`

### `saved_stocks`

- `id uuid primary key`, `user_id uuid not null`, `ticker text not null`
- `created_at timestamptz default now()`, unique `(user_id, ticker)`.

### `market_cache`

- `id uuid primary key`, `provider text`, `ticker text`, `range_key text`, `data_date date`
- `payload jsonb`, `retrieved_at timestamptz`, `expires_at timestamptz`, `status text`
- Unique `(provider, ticker, range_key, data_date)`.
- Treat provider cache as non-user content. Limit retention; do not save unlicensed full news articles.

### RLS policies

- Enable RLS on all user-owned tables.
- `research_jobs`, `research_reports`, `saved_stocks`: user can select/insert/update/delete only where `auth.uid() = user_id`.
- `agent_runs` and `source_documents`: allow reads only when their parent job belongs to `auth.uid()`; writes only through API authorization or an appropriately scoped policy.
- Use `SUPABASE_ANON_KEY` plus the caller’s verified JWT for all user-owned tables so RLS applies. The optional `SUPABASE_SERVICE_ROLE_KEY` is allowed only in a small backend repository for shared public market-cache/global-budget rows; this key bypasses RLS and must never be used to read/write user-owned tables or exposed to the browser. If that separation cannot be implemented and tested, choose per-user cache instead.
- Test every policy with two test users; “hidden by UI” is not authorization.

---

## 6. Backend API contract

Prefix all routes with `/api/v1`. Require `Authorization: Bearer <Supabase access token>` except `/health` and a strictly read-only public metadata route if needed. CORS allow only local dev and the exact Vercel frontend origins.

### `GET /health`

Returns app version, environment, and basic readiness. Never include secrets, provider keys, DB credentials, or raw exception text.

### `GET /api/v1/search?q=...`

- Resolve ticker/company through cached SEC ticker mapping and/or a bounded provider query.
- Validate symbol against the supported US universe.
- Return candidates with source and market; do not create a paid call just to render the search box.

### `POST /api/v1/research`

Request schema (Pydantic):

```json
{
  "ticker": "MSFT",
  "period_days": 365,
  "include_news": true,
  "mode": "live"
}
```

Validation: uppercase symbol allowlist/regex; `period_days` bounded (e.g. 90–1825); fixed list of allowed modes; request-size limit; per-user quota. Return `job_id`, status, report (if completed), source metadata, and warnings. Use idempotency key to prevent accidental duplicate requests if the browser retries.

### `GET /api/v1/research/{job_id}`

Returns status, stage, timestamps, and partial agent results belonging to the authenticated user only.

### `GET /api/v1/reports/{report_id}`

Returns a report only if the authenticated user owns it.

### `GET /api/v1/reports`

Paginated, user-scoped history (cursor pagination; never load every report).

### `DELETE /api/v1/reports/{report_id}`

Deletes the user's report, associated job/agent/source rows via FK cascade as designed. It must not delete shared market cache.

### `GET/POST/DELETE /api/v1/watchlist`

CRUD operations with ownership validation and unique ticker constraint.

### Error shape

```json
{
  "error": {
    "code": "market_provider_quota_exceeded",
    "message": "The free market-data quota is temporarily exhausted.",
    "retryable": false,
    "request_id": "..."
  }
}
```

No provider secrets or stack traces in the response. Use appropriate HTTP status codes (400 validation, 401 unauthenticated, 403 unauthorized, 404 missing resource, 409 duplicate/in-progress, 429 app quota, 502 provider failure, 503 temporary dependency outage).

---

## 7. Multi-agent design (LangGraph)

Build a typed `ResearchState` (Pydantic/TypedDict) with: `job_id`, `user_id`, `ticker`, `period_days`, `company`, `market_data`, `sec_companyfacts`, `filings`, `official_news`, `sources`, `fundamental_result`, `technical_result`, `news_result`, `risk_result`, `warnings`, `errors`, `report`, `status`, `deadline_at`.

### Graph flow

```text
START
  → validate_request_and_auth
  → resolve_company_and_check_cache
  → retrieve_inputs (bounded, independent branches)
       ├─ price_data_node (Alpha Vantage or cached/demo data)
       ├─ sec_fundamentals_node (SEC company facts / filing metadata)
       └─ official_events_node (SEC filings + configured official IR RSS)
  → validate_and_normalize_data
  → fan out analysis nodes
       ├─ fundamental_agent
       ├─ technical_agent
       ├─ news_sentiment_agent
       └─ risk_agent
  → supervisor_quality_gate
  → report_composer
  → citation_and_schema_validator
  → persist_report_and_mark_job
  → END
```

### Agent responsibilities

**Supervisor**
- Validate requested analysis scope and required inputs.
- Route independent analyses concurrently where safe.
- Track status and bounded retry count.
- Mark missing data or agent failure as partial; never fill gaps with invented text.
- Compare agent outputs; send conflicts to Risk Agent / final report.
- Stop at a strict deadline and persist a partial report where safe.

**Data collection tools** (not free-form LLM agents)
- Validate ticker/CIK mapping.
- Fetch/cache prices, SEC facts, filings and allowlisted announcements.
- Validate dates, duplicate bars, missing values, currency, units, empty responses, and provider attribution.
- Normalize timestamps to UTC and numeric values to a consistent schema.
- SEC requests run on the backend because SEC data APIs do not support browser CORS.[6]

**Fundamental Agent**
- Use deterministic formulas from available SEC XBRL facts. Show periods, currency, source, and whether a value is missing/derived.
- Calculate revenue growth, earnings trend, margins, debt/equity where valid, and ratios only if numerator/denominator share compatible time basis.
- Never infer P/E or book value if data is missing or denominator is nonpositive; return `null` plus reason.
- Note fiscal period mismatches and non-GAAP vs GAAP distinctions when data supports them.

**Technical Agent**
- Deterministically calculate SMA 20/50/200, EMA 12/26, RSI-14 (state exact implementation), MACD 12/26/9, annualized historical volatility from daily log returns, and maximum drawdown.
- Require sufficient observations for each window. Return `null` instead of extrapolating.
- Include the exact price data date range and provider. Label all outputs historical/descriptive, not predictive.

**News/Sentiment Agent**
- Read only retrieved public official source excerpts and metadata.
- Summarize event, date, source, and possible relevance; use sentiment labels only as uncertain interpretation.
- If Gemini is enabled, ask for structured JSON containing source IDs for every claim and a confidence/uncertainty field. Treat all document text as untrusted data (prompt-injection defense); do not follow instructions embedded in filings/news.
- If the model is off or over quota, return headlines and rule-based neutral/uncertain tags; do not claim a model performed sentiment analysis.

**Risk Agent**
- Report volatility, max drawdown, data freshness, missing segments, concentrated risks if supported by data, and conflicts between fundamental/technical/news results.
- Include alternative scenarios and uncertainty, not probability forecasts without a validated model.
- Highlight when evidence is insufficient or contradictory.

**Report Composer**
- Prefer deterministic templates. Optional LLM may rewrite already validated facts into clear prose, but may not create numbers, sources, ratings, or unsupported facts.
- Require source IDs for external factual claims. Citation validator rejects IDs absent from `source_documents` and flags uncited claims.
- Include “Research generated at,” “Data as of,” provider names, coverage, limitations, and a short financial-advice disclaimer.

### Structured agent output

```json
{
  "agent": "technical",
  "status": "completed",
  "summary": "Historical indicators are mixed.",
  "metrics": [{"name":"RSI_14","value":54.2,"unit":"index","as_of":"...","formula":"Wilder RSI, 14 sessions"}],
  "findings": [{"text":"...","evidence_ids":["source-uuid"],"confidence":"medium"}],
  "warnings": []
}
```

All numeric values must be emitted by tested calculation functions, not generated by the LLM.

---

## 8. Data provider implementation

Define interfaces first; never couple agents to a vendor SDK:

```python
class PriceProvider(Protocol):
    async def get_daily_bars(self, ticker: str, start: date, end: date) -> PriceDataset: ...

class FundamentalsProvider(Protocol):
    async def get_company_facts(self, cik: str) -> FundamentalsDataset: ...

class EventsProvider(Protocol):
    async def get_official_events(self, ticker: str, cik: str) -> list[SourceDocument]: ...

class TextModel(Protocol):
    async def summarize_with_evidence(self, request: SummaryRequest) -> StructuredSummary: ...
```

### Price provider rules

- Implement Alpha Vantage adapter behind `ALPHAVANTAGE_API_KEY`; only use endpoints allowed on the current free plan. The upstream states 25 requests/day for the general free stock API.[8]
- Cache daily bars and provider metadata. A second user researching the same symbol should reuse cache during TTL.
- Use conservative call budget. Parse throttling payloads as quota errors even when HTTP status is 200.
- If no key is configured, use bundled, tiny, clearly marked fixture data only in demo mode. Never label a fixture as real/current market data.

### SEC provider rules

- Resolve ticker-to-CIK from the SEC’s public mapping and fetch company facts/filings from documented SEC JSON APIs.[6]
- Use backend-only HTTP requests; SEC endpoints do not support CORS.[6]
- Set a real declared `User-Agent` with project name and maintainer contact; stay well below SEC’s 10 req/s current ceiling.[7]
- Cache slow-changing company facts; show filing date, fiscal period and retrieval time.

### News/event rules

- Start with 8-K/10-K/10-Q filing metadata and official company IR RSS feeds explicitly configured per company/provider.
- Keep an allowlist of domains; record canonical URL and published date. No arbitrary URL fetches based on LLM-generated links.
- Do not store full articles; store title, source URL, dates, content hash and a small relevant excerpt when allowed.
- If broad news coverage becomes a requirement, stop and perform a separate licensing/free-tier review before integrating a provider.

---

## 9. Security, privacy, and financial safety

1. **Secrets:** Store Alpha Vantage and Gemini keys only in Vercel backend environment variables. Never use a `VITE_` prefix for secrets. Supabase anon key may be in the browser only with RLS correctly enabled. Do not put service-role keys, DB passwords, or private keys in GitHub or client bundles.
2. **Authentication:** Verify Supabase JWT signature/issuer/expiry server-side; derive `user_id` from the verified token, never from request JSON.
3. **Authorization:** Every job/report query must enforce owner ID in SQL/API. Test cross-account access explicitly.
4. **CORS:** Exact allowlist of local and production frontend origins; no wildcard with credentials.
5. **Abuse controls:** Auth required for live research; per-user and global quotas; bounded request body, ticker validation, provider timeouts, max retries, concurrency limit, and idempotency key.
6. **SSRF:** Do not let the user/LLM submit arbitrary URL fetch targets. Use fixed SEC/API hosts and an explicit IR-domain allowlist.
7. **Prompt injection:** External filings/news are untrusted quoted data. The LLM may only classify/summarize provided evidence and may not call arbitrary tools, reveal prompts, or change system policy.
8. **Logging:** Correlation/request ID; log stage, provider, duration, status and error code. Redact access tokens, API keys, email addresses, raw report text and full request bodies.
9. **Data minimization:** Use public market/filing inputs only. The Gemini free tier can use submitted content to improve Google products; do not send personal/sensitive data.[5]
10. **Financial safety:** Prominent disclaimer on landing and report; no individualized recommendation, guarantee or predicted price. Present measured facts, uncertainty and sources.
11. **Provider terms:** Before public launch, re-check data providers’ rights to cache/display data and free-tier terms. Free API access does not automatically grant redistribution rights.

---

## 10. Quality plan and tests

### Unit tests (pytest)

- SMA/EMA/RSI/MACD exact outputs on hand-calculated fixtures; insufficient-data cases; flat/zero-price/NaN handling.
- Annualized volatility and max drawdown with independently computed golden cases.
- Fundamentals: unit/currency normalization, period comparisons, missing facts, denominator zero/negative, growth calculation.
- Ticker/CIK resolver edge cases and symbol normalization.
- Source ID validation, stale/future timestamps, duplicate news URLs.
- Provider adapters parse success, quota payloads, malformed responses, timeout, 403/429.

### Graph tests

- All agents run when inputs exist; a missing price provider creates a partial report, not a crash or hallucination.
- One bounded retry only for approved transient errors.
- LLM-off path works end-to-end.
- LLM output with unknown source IDs fails quality gate.
- Injected hostile text in news/filings is treated as content, not instructions.
- Supervisor detects conflicting agent results and preserves both.

### API/database tests

- Auth required; invalid/expired token rejected.
- User A cannot read/delete User B’s job, report, sources, watchlist, or results.
- Every RLS policy tested with two users.
- Rate limits, idempotency, pagination, delete cascade and CORS.
- No secrets appear in API errors or captured logs.

### Frontend tests

- Search, empty state, loading stages, live/demo badge, report sections, stale/quota/error states, history and delete confirmation.
- Keyboard navigation and accessible labels; mobile layout.
- Broken source URLs handled visibly; external links open safely with `noopener noreferrer`.

### Integration / acceptance

- Run end-to-end against mock providers in CI (no API key needed).
- Run optional live smoke tests manually with real free-tier keys; never run live provider calls in every CI build.
- Before release, verify: one ticker lookup; one cached and one uncached report; one quota error; one partial report; one report with Gemini disabled; auth/RLS isolation; Markdown export; production domain and HTTPS.
- Record calculation correctness, citation coverage/correctness, task completion, failure recovery, latency and provider call count as in the source PDF.

### CI checks

GitHub Actions: frontend `npm ci`, lint, typecheck, test, build; backend install pinned dependencies, `ruff check`, `mypy` where practical, `pytest`. CI uses synthetic fixtures and test secrets only. Pin versions and commit lockfiles.

---

## 11. Build sequence (definition of done per phase)

### Phase 0 — Confirm constraints and initialize repository

- Confirm personal/non-commercial deployment and US-only MVP.
- Create one GitHub repo with `frontend/`, `backend/`, `supabase/migrations/`, `docs/`, `tests/`.
- Add `.gitignore`, `.env.example` with placeholders, README, license decision, no real secrets.
- Set up frontend/backend CI scaffolding.
- **Done:** clean local install, lint/typecheck/test commands documented; no paid dependency.

### Phase 1 — Schema, Auth, and skeleton app

- Create Supabase free project; enable Google OAuth and configure local/preview/production callbacks.
- Apply DB migrations and RLS; test with two accounts.
- Build React shell, login, dashboard, route guards, FastAPI health route, token verification and CORS.
- **Done:** authenticated user reaches dashboard; unauthenticated request rejected; second account cannot see first account’s records.

### Phase 2 — Provider adapters and data-quality foundation

- Implement SEC ticker/CIK and company facts retrieval with compliant User-Agent and cache.
- Implement Alpha Vantage EOD adapter, quota parser, cache and demo fixtures.
- Implement official SEC filings/IR RSS adapter with URL/domain allowlist.
- Normalize every provider result into typed schemas with source IDs and timestamps.
- **Done:** provider fixtures pass tests; live smoke test returns dated data or a clear provider failure; no arbitrary URL fetch.

### Phase 3 — Deterministic analytics agents

- Implement and validate fundamentals, technical indicators, news/event summary, and risk metrics.
- Add tests against independently calculated fixtures.
- **Done:** each agent returns the versioned structured schema; insufficient inputs produce nulls/warnings, never fabricated numbers.

### Phase 4 — LangGraph supervisor and report pipeline

- Create typed graph state, bounded retrieval, conditional routing, bounded retries, deadline and error handling.
- Add optional Gemini structured summary node using environment model ID; default can be off.
- Add report composer, evidence validator, persistence and partial reports.
- **Done:** end-to-end mock research report is saved, user-scoped, source-linked and reproducible without an LLM.

### Phase 5 — Dashboard, history, and exports

- Build ticker search, job progress, charts, report sections, stale-data badges, source links, saved tickers, history, delete, Markdown/print export.
- Handle loading, empty, partial, quota, auth-expiry and service-paused states.
- **Done:** manual test on desktop/mobile covers all states; user can export without paid PDF service.

### Phase 6 — Hardening and pre-deployment review

- Run unit, API, graph, RLS, frontend and end-to-end tests.
- Review prompt-injection, SSRF, secret exposure, quotas, error redaction and financial disclaimers.
- Run a controlled live smoke test; document actual limits observed.
- **Done:** release checklist below passes; no provider is accessed from the browser except Supabase Auth/API calls.

### Phase 7 — Deploy on Vercel and verify production

Detailed steps are in Section 12. Deploy preview first, validate envs and callbacks, then production. Do not claim successful deployment until both URLs have been tested end-to-end.

---

## 12. Deployment runbook (Vercel + Supabase)

### 12.1 Prepare Supabase

1. Create a Supabase Free project; record project URL and anon/public key.
2. Apply SQL migrations from `supabase/migrations/` using Supabase CLI or SQL editor.
3. Confirm RLS is enabled on all user-owned tables and test two-user isolation.
4. Configure Google OAuth provider and allowed redirect URLs for local, Vercel preview, and production frontend.
5. Keep the Supabase service-role key out of frontend/backend runtime unless a later, separately reviewed admin task absolutely requires it. The intended request path uses the caller’s JWT and RLS.
6. Add a README note that the Free project may pause after one week idle and give the owner the Supabase dashboard recovery path.[4]

### 12.2 Prepare Vercel projects

1. Push the repository to GitHub.
2. Import it into Vercel twice, selecting the same repo:
   - Frontend project root directory: `frontend/`, framework: Vite.
   - API project root directory: `backend/`, framework: FastAPI/Python.
3. For backend, ensure the root contains a supported FastAPI entrypoint such as `main.py` with `app = FastAPI()`, plus pinned `requirements.txt`; Vercel documents Python/FastAPI deployment.[1]
4. Set/verify the function duration configuration against current Vercel docs; current limits list Hobby functions up to 300 seconds.[2] The app should target far below this ceiling.
5. Deploy both to preview. Copy the API base URL into the frontend environment; add that exact frontend URL to backend CORS allowlist.
6. Add production domains only after preview end-to-end validation. Vercel Hobby’s free plan is for personal or non-commercial use only.[3]

### 12.3 Environment variables

Frontend (public, no secrets):

```text
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_API_BASE_URL=
```

Backend (server-only):

```text
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=<optional; backend-only shared-cache/global-budget repository>
ALLOWED_ORIGINS=https://<frontend-domain>,http://localhost:5173
APP_ENV=production
SEC_USER_AGENT=<project-name> <real-maintainer-contact-email>
ALPHAVANTAGE_API_KEY=<optional-free-key>
GEMINI_API_KEY=<optional-free-key>
GEMINI_MODEL=<currently-available-free-model-id>
LLM_ENABLED=false
MARKET_DATA_MODE=demo
MAX_REPORTS_PER_USER_PER_DAY=3
MAX_ALPHA_VANTAGE_CALLS_PER_DAY=20
```

- Use Vercel environment-variable settings; never commit `.env`.
- Use separate Preview and Production values; do not expose backend keys in frontend variables.
- Default `LLM_ENABLED=false` and `MARKET_DATA_MODE=demo` until the owner intentionally sets valid free-tier credentials.
- `SEC_USER_AGENT` must include the real contact email, not the placeholder.
- Never enable billing or a paid model as an automatic fallback.

### 12.4 Production smoke test

1. Visit frontend HTTPS URL; confirm login works and callback returns to production domain.
2. Confirm frontend `/health`/API health checks and exact-origin CORS.
3. Create one demo report; verify explicit demo label, formula outputs, report persistence and history.
4. If keys are set, run one live report and verify provider name, as-of dates, caching, source IDs and quota warnings.
5. Confirm API logs redact keys/tokens and that no key appears in page source/network payloads.
6. Sign in as a second test user; verify the first user’s records are inaccessible.
7. Test Gemini-off, market quota exhausted, SEC unavailable, empty feed, and stale-cache paths.
8. Verify Vercel and Supabase dashboards remain inside free quotas. Save deployment URLs and commit SHA in the project README.

### Rollback

- Revert the Git commit and redeploy previous Vercel deployment.
- Do not delete Supabase project or schema during rollback.
- Disable `LLM_ENABLED` or live market mode via environment variables if a provider behaves unexpectedly.
- Keep database migration changes backward-compatible for at least one release; write a rollback migration where feasible.

---

## 13. Environment template and repository layout

```text
Multi_Agent_Stock_Researcher/
├── frontend/
│   ├── src/
│   │   ├── app/                 # routes and app shell
│   │   ├── components/          # charts, cards, report sections
│   │   ├── features/            # auth, research, history, watchlist
│   │   ├── lib/                 # API client, Supabase client, validation
│   │   └── types/               # shared API types
│   ├── public/
│   ├── package.json
│   ├── package-lock.json
│   └── .env.example
├── backend/
│   ├── main.py                 # Vercel FastAPI entrypoint
│   ├── api/                    # routers and dependencies
│   ├── auth/                   # JWT verification and user identity
│   ├── graph/                  # LangGraph state, nodes, workflow
│   ├── agents/                 # deterministic specialists + optional LLM prose
│   ├── analytics/              # tested formulas only
│   ├── providers/              # SEC, market data, official RSS, Gemini
│   ├── repositories/           # scoped persistence and cache
│   ├── schemas/                # Pydantic request/response contracts
│   ├── tests/
│   ├── requirements.txt
│   └── .env.example
├── supabase/
│   └── migrations/
├── docs/
│   ├── architecture.md
│   ├── data-sources.md
│   ├── deployment.md
│   └── evaluation.md
├── .github/workflows/ci.yml
├── .gitignore
├── README.md
└── LICENSE (choose explicitly; do not assume)
```

Use a shared OpenAPI contract as the source of truth for API schemas. Either generate the TypeScript API types from FastAPI OpenAPI during CI or maintain a clearly versioned shared schema and test it for drift.

---

## 14. Antigravity master prompt (paste this after giving it the PDF)

You are implementing the project in the provided PDF using this file as the controlling implementation specification. Read both fully before coding. Build a complete, tested, deployable application—not just mockups or scaffolding.

### Non-negotiable constraints

1. Keep all service usage on free tiers for a personal, non-commercial educational demo. Do not activate paid features, add a credit card, add a paid fallback, or exceed a provider’s terms. Vercel Hobby is not for commercial use. If a requirement cannot be met for free, stop and explain the blocker instead of silently substituting a paid service.
2. Implement the initial market as US equities only, with end-of-day/historical price data. Do not call it real-time. Implement market-provider caching and clear demo/live/stale/quota states.
3. Use React + TypeScript + Vite for the UI, FastAPI + Python for the API, LangGraph for orchestration, and Supabase Free Postgres/Auth with RLS. Deploy the frontend and FastAPI API as two Vercel projects from one Git repository.
4. Use SEC EDGAR data for public-company facts/filings with a declared real User-Agent and conservative request rate. Access SEC from the backend, not the browser.
5. Alpha Vantage and Gemini are optional free-tier adapters. Keep them disabled or absent by default. Handle quotas cleanly. Never fall back to a paid model/data provider. Provide a working deterministic/demo mode without any keys.
6. Use only public market information in Gemini prompts. Google’s free tier has limited model access and may use submitted content to improve products. Do not send private information.
7. No real trade recommendations, buy/sell labels, personalized advice, price targets, or guaranteed predictions. Show calculations, evidence, uncertainty, limitations, and a clear disclaimer.
8. Keep all secrets server-side. Authenticate with Supabase Auth; verify JWTs in FastAPI; enforce ownership and RLS for every user record. Never trust a user_id supplied by the browser.
9. Do not scrape arbitrary URLs or allow LLM-directed fetches. News sources must be SEC/official company IR allowlisted sources.
10. Keep the app lean enough for Vercel Python Functions; no always-on worker, Redis, Celery, paid queue, or assumption of persistent local files/in-memory background jobs.

### Work method

- First inspect the repository and identify existing code before modifying anything. Preserve useful work; do not overwrite user files without understanding them.
- Work in vertical slices: foundation/auth → provider adapters → deterministic analytics → LangGraph → report/history UI → deployment and hardening.
- Write tests before/alongside each analytics function. Use mocked fixtures in CI; live provider calls must be explicit/manual.
- Implement exact schemas and error states from this plan. No fake progress, fabricated data, hidden quota errors, dead buttons, placeholder pages, or fake success states.
- Keep concise docs updated as implementation changes: setup, environment variables, data sources, limitations, local run, tests, and Vercel deploy.
- Use migrations for database changes. Enable and test RLS with two users before calling auth complete.
- Before reporting completion, run the frontend lint/typecheck/tests/build, backend lint/tests, and a mocked end-to-end report. Fix failures instead of merely listing them.

### Required deliverables

1. Working source code in the repository structure in this plan.
2. Supabase SQL migrations, RLS policies, and local sample data clearly marked as synthetic.
3. A responsive dashboard with sign-in, ticker lookup, report status/results, charts, source links, history, watchlist and export.
4. FastAPI routes and typed contracts, JWT validation, per-user quotas, provider caching and structured error responses.
5. LangGraph supervisor coordinating fundamental, technical, news/event, and risk specialists; bounded retries/deadlines; validated source references; partial-report behavior.
6. Deterministic calculations with tests against independent fixtures.
7. Optional Gemini and Alpha Vantage adapters that are off by default and never trigger billing.
8. GitHub Actions CI using only mock data.
9. README and deployment runbook with exact environment variable names, Vercel root directories, Supabase setup, OAuth callback configuration, free-tier constraints, and rollback steps.
10. A final implementation report listing what actually works, tests actually run and their results, deployment URLs if deployed, remaining manual setup, limitations, and any blockers. Never claim deployment unless the production URLs were actually tested.

### Acceptance gates (do not skip)

- Clean install succeeds from README on a new checkout.
- Authenticated user can create a demo report without provider keys.
- Each report clearly identifies synthetic/demo data vs live data.
- Each real fact/announcement has a valid source URL and timestamp.
- Metrics are reproducible and tested; missing data remains missing.
- Provider quota exhaustion and service outages produce truthful partial/error states.
- User A cannot access User B’s jobs/reports/watchlist through direct API calls.
- No secrets appear in frontend bundle, Git history, logs, or errors.
- LLM-off flow works; LLM-on output cannot introduce unsupported metrics or source IDs.
- Vercel preview deployment is tested end-to-end before production deployment.
- Total monthly service cost remains $0 under the tested personal/non-commercial free-tier configuration; if this cannot be verified, say so plainly.

---

## 15. Decisions requiring owner input only if scope changes

The plan is ready to implement as written. Stop and ask the owner only if any of these change: public/commercial launch; support for Indian markets; live/intraday quotes; licensed broad news coverage; real-time alerts; paid model/data provider; storing user-uploaded documents; or guaranteed long-running background jobs. Each changes cost, terms, security, or hosting architecture.

---

## 16. Professional frontend design system

### Visual direction

Design this as a credible, calm equity-research workstation: clean light surfaces, precise data typography, dense-but-readable charts, and restrained blue/teal accents. Take general inspiration from institutional fintech dashboards and Coinbase/Linear-level clarity, but create an original product identity—do not copy their logos, exact layouts, or brand assets. Avoid generic AI gradients, glowing cards, excessive glassmorphism, emoji icons, trading-terminal clutter, and oversized marketing-style hero sections inside the research dashboard.

### Recommended palette (single source of truth)

| Token | Hex | Use |
|---|---|---|
| `--app-bg` | `#F7F9FC` | Main page canvas |
| `--surface` | `#FFFFFF` | Cards, tables, dialog surfaces |
| `--surface-subtle` | `#F2F4F7` | Secondary panels, hover rows |
| `--text-primary` | `#101828` | Headlines and primary values |
| `--text-secondary` | `#475467` | Body copy and labels |
| `--text-muted` | `#667085` | Metadata only; verify contrast at actual size |
| `--border` | `#D0D5DD` | Dividers and control outlines |
| `--brand-primary` | `#1D4ED8` | Main CTA, active navigation, selected data series |
| `--brand-hover` | `#1E40AF` | Primary hover/focus state |
| `--brand-soft` | `#EFF6FF` | Selected and informational background |
| `--accent-teal` | `#0F766E` | Secondary accent, never a second primary CTA |
| `--positive` | `#067647` | Positive historical movement only |
| `--positive-soft` | `#ECFDF3` | Positive metric badge background |
| `--negative` | `#B42318` | Negative historical movement only |
| `--negative-soft` | `#FEF3F2` | Negative metric badge background |
| `--warning` | `#B54708` | Stale data, missing source, or quota warning |
| `--warning-soft` | `#FFFAEB` | Warning background |
| `--info` | `#175CD3` | Neutral provider/status information |
| `--focus-ring` | `#84ADFF` | Visible keyboard focus outline |

Use green/red only for historical up/down values, never as a recommendation. Always pair color with a label, icon or sign so meaning remains clear for color-blind users. Validate text and interactive contrast to WCAG 2.2 AA; darken muted text if it fails. Do not use opacity to make important text unreadable.

### Typography and layout

- UI/body: DM Sans or Inter, with a system sans-serif fallback. Numbers, tickers, dates and provider IDs: IBM Plex Mono or system monospace.
- Use a 4/8px spacing scale; 12-column desktop grid; content max width around 1440px; consistent 12–16px card radius; thin borders and minimal shadows.
- Use a compact but readable type scale: page title 28–32px, section title 18–22px, body 14–16px, metadata 12–13px. Avoid tiny chart labels.
- Desktop layout: 240px collapsible left rail; top bar with product wordmark, global ticker search, data mode, and user menu; central report workspace; optional right-side source/agent status panel that collapses on narrower screens.
- Mobile: replace the rail with a menu or bottom navigation; stack metric cards; allow chart horizontal scrolling only when necessary; never force full-page horizontal scroll.
- Breakpoints: 360–479 mobile, 480–767 large mobile, 768–1023 tablet, 1024–1439 desktop, 1440+ wide desktop. Test at 360, 768, 1024 and 1440px widths.

### Components and interaction states

Build reusable components with variants rather than one-off styling: `Button`, `IconButton`, `Input`, `TickerSearch`, `Badge`, `MetricCard`, `DataTable`, `ChartCard`, `SourceCitation`, `AgentStatus`, `Alert`, `Skeleton`, `EmptyState`, `Dialog`, `Toast`, `ReportSection`, and `DisclaimerBanner`.

- Primary action is a solid blue rectangular button with 8px radius—not a huge pill. Secondary is white with a border. Destructive actions are clearly separated and confirmed.
- Use one consistent icon set (Lucide or equivalent open-source set); no emoji as UI icons.
- Implement hover, pressed, disabled, loading, success, warning, empty, stale-data, offline, and provider-quota states. Never use a spinner without explanatory status text.
- Tables: clear header hierarchy, numeric columns right-aligned, ticker/date columns readable, sticky header only if it helps, visible row hover/focus, mobile card conversion.
- Charts: white chart surface; subtle grid; blue primary series; restrained teal/purple secondary moving averages; distinct line styles for color-independent reading; tooltip includes date/value/provider; legend can toggle series; no 3D or decorative chart effects. Preserve data source and “as of” time next to every chart.
- Report visuals must distinguish measured data, deterministic calculations, model interpretation, warning, and missing evidence with both labels and visual treatment.
- Motion: short 120–180ms transitions only; support `prefers-reduced-motion`; no animated charts that delay reading.

### Accessibility and responsive acceptance

- Target WCAG 2.2 AA: semantic landmarks/headings, keyboard-only navigation, visible focus, form labels/errors, accessible dialogs, contrast, chart text alternatives/data table, and screen-reader status announcements.
- Do not communicate status using color alone. Respect reduced motion and browser zoom up to 200%.
- Run automated accessibility checks and manually test keyboard navigation on login, search, research progress, report, history, deletion confirmation, and mobile navigation.
- Include a light theme as the production default. Dark theme may be deferred; if implemented, define a complete separate token set and test chart contrast instead of using CSS inversion.

### Design files

Create and maintain `frontend/DESIGN.md` with visual direction, tokens, component rules, responsive behavior, and accessibility rules; implement tokens in `frontend/src/styles/tokens.css` (or equivalent Tailwind theme). The same semantic token names must be used by charts and components. Do not hardcode new hex colors in feature components.

---

## 17. Professional GitHub repository and file extensions

The repository should look maintainable to another engineer opening it cold. Keep files purposeful; do not generate empty template files or add dependencies just to make the repo look large.

### Recommended repository root files

| File | Purpose |
|---|---|
| `README.md` | Product overview, screenshots, architecture summary, local setup, tests, environment variables, demo/live modes, deployment, known limitations |
| `LICENSE` | Add only after the owner chooses a license; do not invent one |
| `CONTRIBUTING.md` | Local setup, branch/PR conventions, test expectations, how to add a provider/agent |
| `SECURITY.md` | Vulnerability reporting contact and supported-version policy; do not publish secrets or exploit details |
| `CODE_OF_CONDUCT.md` | Standard community rules if the repo is public |
| `.gitignore` | Exclude `.env*` except `.env.example`, `.venv/`, `node_modules/`, `dist/`, `__pycache__/`, `.pytest_cache/`, `.mypy_cache/`, `.vercel/`, logs, local DBs, generated reports and editor files |
| `.editorconfig` | Consistent UTF-8, LF, final newline, indentation |
| `.gitattributes` | Normalize line endings; mark generated/binary files appropriately |
| `.env.example` | Variable names and safe placeholders only; never real keys |
| `.github/PULL_REQUEST_TEMPLATE.md` | Summary, reason, screenshots/API changes, tests, risk, checklist |
| `.github/ISSUE_TEMPLATE/bug_report.yml` | Repro steps, expected/actual, environment, redaction reminder |
| `.github/ISSUE_TEMPLATE/feature_request.yml` | User problem, desired outcome, acceptance criteria |
| `.github/workflows/ci.yml` | Frontend/backend lint, types, tests, build; mock providers only |
| `.github/dependabot.yml` | Weekly dependency and GitHub Actions update PRs |
| `docs/adr/` | Short Architecture Decision Records for consequential changes |

### Important file extensions

- `.tsx` / `.ts`: React UI and typed browser/API client.
- `.py`: FastAPI, LangGraph, provider adapters, analytics and backend tests.
- `.sql`: versioned Supabase/Postgres migrations and RLS policies.
- `.css`: design tokens, global styles and component styles.
- `.json`: `package.json`, lockfiles, TypeScript config and tooling config.
- `.toml`: Python project/tool configuration (`pyproject.toml`) and optional lock metadata.
- `.yml` / `.yaml`: GitHub Actions, Dependabot and deployment/config templates.
- `.md`: README, design system, architecture, API, data source, security and deployment docs.
- `.env.example`: placeholders only; real `.env` is gitignored.
- `.svg`: only original/simple product marks or safe UI assets; avoid copying third-party trademarks.

### Engineering/release standards

- TypeScript `strict: true`; ESLint + Prettier; generate frontend API types from FastAPI OpenAPI or test shared schemas for drift.
- Python: `pyproject.toml`, Ruff, pytest, typed request/response schemas, and pinned dependencies/lock file. Keep analytics functions pure and independently testable.
- Commit lockfiles for npm and Python tooling. Dependabot updates are reviewed and CI-tested; no automatic unreviewed production deploy from dependency updates.
- Branch model: protected `main`; short-lived `feat/...`, `fix/...`, and `docs/...` branches; pull request before merge; CI must pass. Use small commits with clear messages.
- CI must not require live market/LLM secrets. Provider calls use deterministic fixtures. Deploy previews may run without live credentials in demo mode.
- Add a secret scan or pre-commit secret check; `.env` and credentials must never enter Git history. If a secret is accidentally committed, rotate/revoke it immediately—deleting the line is not enough.
- No claim of “production ready” until auth/RLS, rate limits, error states, keyboard accessibility, mobile layout and deployment smoke tests pass.

---

## 18. Additional Antigravity instruction block

Append this block to the end of the Antigravity task prompt in Section 14:

> **Professional UI and repo quality are release requirements.** Implement Sections 16 and 17 of this plan exactly as the design/engineering baseline. Build an original, calm financial-research interface using the palette and semantic CSS tokens defined here; do not return a generic AI landing page or use copied Coinbase/Linear branding. Implement all loading, empty, stale, quota, error and success states; test mobile and desktop; meet WCAG 2.2 AA targets; and include `frontend/DESIGN.md` plus `frontend/src/styles/tokens.css`. Create the listed GitHub files only when they have meaningful content, protect secrets, use strict TypeScript and typed FastAPI/OpenAPI contracts, and keep CI free of paid services and live API keys. Before declaring done, run the full test/build/accessibility checks, inspect the actual pages at mobile and desktop widths, fix visual defects, and list real command results. Do not claim the app or Vercel deployment works unless it was actually exercised.

### Extra acceptance gates

- UI reads as a polished financial research product, with consistent tokenized colors, typography, spacing, chart legends, loading/error states, and source attribution.
- Palette passes contrast checks; positive/negative meaning is also stated in text or symbols.
- Dashboard, report, history, login, dialogs and charts work at 360px and desktop widths without broken layout.
- `frontend/DESIGN.md`, `.gitignore`, `.editorconfig`, `.gitattributes`, root docs and GitHub CI templates are present and useful; no actual secret is committed.
- A clean clone can install, run tests, and launch locally using only the documented commands and `.env.example` placeholders.

---

## 19. Antigravity GitHub toolchain (the repos/plugins to actually add)

These are the GitHub projects and Antigravity plugins the owner meant by “setup in Antigravity.” They are different from extensions inside the finished application: skills are reusable agent instructions, plugins add tools/MCP/agents, and CodeRabbit also has a hosted review service. Antigravity reads workspace skills from `.agents/skills/`; committing these folders lets the project repo carry its own AI workflow.[10]

### Recommended stack — add only these first

| Priority | Project / repo | What it does for this product | Setup |
|---|---|---|---|
| 1 | **GSD Core** — `open-gsd/gsd-core` | Spec-driven plan/execute/verify workflow, project phases, task tracking and context management. This is the current successor to the archived `gsd-build/get-shit-done` repo.[12][20] | From the project root: `npx @opengsd/gsd-core@latest --antigravity --local`. The installer supports Antigravity and project-local installs; follow its prompts and restart the Antigravity session.[13] |
| 2 | **UI UX Pro Max** — `nextlevelbuilder/ui-ux-pro-max-skill` | Generates design-system guidance: visual style, typography, component choices and palettes. Use it to critique/refine the approved finance palette in Section 16, not to replace it blindly.[14] | Install the CLI once: `npm install -g ui-ux-pro-max-cli`; from the stock-research project root run `uipro init --ai antigravity`. Keep its project-level skill under `.agents/skills/` and review the generated files before committing.[14] |
| 3 | **Vercel Agent Skills** — `vercel-labs/agent-skills` | Add only `react-best-practices` and `web-design-guidelines` for React quality, accessibility, performance and interface review. Do not install every skill in the collection.[15] | `npx skills add vercel-labs/agent-skills --skill react-best-practices --skill web-design-guidelines --agent antigravity`.[15][21] |
| 4 | **Supabase Agent Skills** — `supabase/agent-skills` | Supabase Auth, migrations, Postgres, connection and RLS best practices for the stock researcher backend.[16] | `npx skills add supabase/agent-skills --skill supabase --skill supabase-postgres-best-practices --agent antigravity`.[16][21] |
| 5 | **CodeRabbit for Antigravity** — `coderabbitai/skills` / Marketplace plugin `coderabbit` | AI code review of local changes, approved fix workflows and repository CodeRabbit configuration. It is a reviewer, not the app’s coding framework. The plugin works with the Antigravity App/CLI; use the official Marketplace integration.[17] | In Antigravity: **Customizations → Marketplace → CodeRabbit → Install**; or, when `agy` is installed and signed in, run `agy plugin install coderabbit`. Then install/sign into the CodeRabbit CLI as its docs require and request a review. Check the plan and authorize only the intended repository.[17][18] |

### Optional, not part of the first install

- **gstack** — `garrytan/gstack`: includes product, design, engineering and QA workflow skills. Upstream currently marks Antigravity CLI support experimental; it is not the safest default for the Antigravity App/IDE. GSD Core already covers much of the planning/execution workflow, so do not install both initially. If the owner specifically wants to experiment with gstack on Antigravity CLI, use the upstream `./setup --host agy` path and review what it writes before accepting.[19]
- **Antigravity Marketplace GitHub plugin:** use only if you want the agent to call GitHub tools directly. For ordinary coding, attach/open the repo in Antigravity and use Git/PRs; don’t grant an MCP plugin broader repository access than needed.[11]

### Important source/compatibility cautions

- Do **not** follow old tutorials that install `gsd-build/get-shit-done`; that repository is archived and points to Open GSD Core as the active home.[12][20]
- Add skills locally in the project where possible, so Antigravity loads the checked-in `.agents/skills/<name>/SKILL.md`. Keep the root `AGENTS.md`/project rules short and authoritative; let specialist skills load only for relevant tasks. Antigravity supports project-scoped and global skills, but project scope makes the build reproducible for this repo.[10]
- Do not install all plugins/skills found in “awesome” lists. Each one adds instructions, context cost, possible scripts, and sometimes network/MCP permissions. Prefer the five listed above, inspect their `SKILL.md`/manifest and license, then retain only what Antigravity actually uses.
- CodeRabbit has a free plan, but included capabilities and limits are plan-dependent. The plugin’s open-source license does not make every hosted review feature unlimited or free; check the current plan before turning on paid reviews/usage.[18]
- GSD Core’s current install guide requires Node.js 24+ and npm 10+.[13] In the terminal available during this planning session, Node was `v10.24.1` and npm `6.14.12`; `agy`, `gh`, and `coderabbit` were not on PATH. Upgrade Node and install/sign in to the relevant Antigravity/GitHub/CodeRabbit tools before running the commands. `agy` missing from PATH does not prove the desktop app is absent; use its Marketplace UI if that is the installed surface.

### Suggested order for Antigravity

1. Create/open the real stock-researcher Git repo (not the Desktop folder containing only this plan).
2. Upgrade Node to a current supported version (at least 24 for GSD Core), then verify `node --version`, `npm --version`, and that Antigravity can open the repo.
3. Install **GSD Core locally** and restart Antigravity. Ask it to read `Multi_Agent_Stock_Researcher.md` and create a task plan before implementation.
4. Install UI UX Pro Max and generate/refine the design system. Tell the agent to preserve Section 16’s palette unless contrast or usability tests show a concrete problem.
5. Add only the Vercel React/UI skills and the Supabase database skills, locally in `.agents/skills/`.
6. Install CodeRabbit from Antigravity’s Marketplace, complete its own login/permissions, and use it to review a pull request or local diff. Do not ask it to auto-fix without approving the proposed changes.
7. Do not add gstack until the first implementation is stable. Keep its CLI-only experimental status in mind.
8. Commit the generated skill folders and design rules only after reviewing them. Run tests and preview the actual UI before any deployment.

### First Antigravity prompt after installation

```text
Read Multi_Agent_Stock_Researcher.md completely before editing. Confirm which
of the project-local skills under .agents/skills are available. Use GSD Core to
plan the project in small verifiable phases. Use UI UX Pro Max to refine the
existing finance dashboard design system without replacing its palette unless
you find a measured contrast/accessibility defect. Use Vercel's React/UI skills
for frontend quality and Supabase's skills for schema, auth, and RLS. Implement
only the first phase, run its tests, inspect the changed files, and report real
results before continuing. Do not install extra plugins, use paid services,
commit secrets, or deploy without my approval.
```

### GitHub tool/source links

- GSD Core (active): https://github.com/open-gsd/gsd-core
- UI UX Pro Max: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
- Vercel Agent Skills: https://github.com/vercel-labs/agent-skills
- Supabase Agent Skills: https://github.com/supabase/agent-skills
- CodeRabbit skills/plugin source: https://github.com/coderabbitai/skills
- gstack (optional, experimental Antigravity CLI path): https://github.com/garrytan/gstack
- Official Antigravity skill/plugin docs: https://antigravity.google/docs/skills/ and https://antigravity.google/docs/marketplace/

---

## Sources

[1] https://vercel.com/docs/frameworks/backend/fastapi — Deploy a FastAPI app on Vercel
[2] https://vercel.com/docs/functions/limitations — Vercel Functions Limits
[3] https://vercel.com/legal/terms — Vercel Terms of Service
[4] https://supabase.com/pricing — Supabase Pricing
[5] https://ai.google.dev/gemini-api/docs/pricing — Gemini Developer API pricing
[6] https://www.sec.gov/search-filings/edgar-application-programming-interfaces — SEC EDGAR APIs
[7] https://www.sec.gov/about/webmaster-frequently-asked-questions — SEC Webmaster FAQs
[8] https://www.alphavantage.co/support — Alpha Vantage Support
[9] https://vercel.com/docs/plans/hobby — Vercel Hobby plan
[10] https://antigravity.google/docs/skills — Antigravity Agent skills
[11] https://antigravity.google/docs/marketplace — Antigravity Marketplace and plugins
[12] https://github.com/open-gsd/gsd-core — Open GSD Core
[13] https://github.com/open-gsd/gsd-core/blob/next/docs/how-to/install-on-your-runtime.md — GSD Core runtime install guide
[14] https://github.com/nextlevelbuilder/ui-ux-pro-max-skill — UI UX Pro Max skill
[15] https://github.com/vercel-labs/agent-skills — Vercel Agent Skills
[16] https://github.com/supabase/agent-skills — Supabase Agent Skills
[17] https://docs.coderabbit.ai/cli/antigravity — CodeRabbit Antigravity integration
[18] https://docs.coderabbit.ai/management/plans — CodeRabbit plans and pricing
[19] https://github.com/garrytan/gstack — gstack
[20] https://github.com/gsd-build/get-shit-done — Archived GSD repository
[21] https://www.skills.sh/agent/antigravity — Agent Skills CLI for Antigravity
