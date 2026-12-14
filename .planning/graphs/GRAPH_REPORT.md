# Graph Report - Stock Anaysis  (2026-12-13)

## Corpus Check
- 37 files · ~27,686 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 2, .example 1)

## Summary
- 256 nodes · 587 edges · 11 communities (10 shown, 1 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- StockMindContext.tsx
- StockMindApp.tsx
- package.json
- provider.ts
- compilerOptions
- stock.ts
- indicators.ts
- LandingPageClient.tsx
- eslint.config.mjs
- layout.tsx
- postcss.config.mjs

## God Nodes (most connected - your core abstractions)
1. `getStockAnalysisPayload()` - 20 edges
2. `useStockMind()` - 19 edges
3. `next` - 17 edges
4. `WorkspaceShell()` - 16 edges
5. `compilerOptions` - 16 edges
6. `react` - 15 edges
7. `StockMindApp()` - 15 edges
8. `lucide-react` - 13 edges
9. `StockDetailPayload` - 11 edges
10. `formatCompactNumber()` - 10 edges

## Surprising Connections (you probably didn't know these)
- `StockSeedProfile` --references--> `StockFundamentals`  [EXTRACTED]
  src/lib/market-data/mock-data.ts → src/types/stock.ts
- `GET()` --calls--> `getStockAnalysisPayload()`  [EXTRACTED]
  src/app/api/stocks/[symbol]/route.ts → src/lib/market-data/provider.ts
- `GET()` --calls--> `getStockAnalysisPayload()`  [EXTRACTED]
  src/app/api/stocks/compare/route.ts → src/lib/market-data/provider.ts
- `GET()` --calls--> `searchStocks()`  [EXTRACTED]
  src/app/api/stocks/search/route.ts → src/lib/market-data/provider.ts
- `HomePage()` --calls--> `getStockAnalysisPayload()`  [EXTRACTED]
  src/app/page.tsx → src/lib/market-data/provider.ts

## Import Cycles
- None detected.

## Communities (11 total, 1 thin omitted)

### Community 0 - "StockMindContext.tsx"
Cohesion: 0.08
Nodes (35): nextConfig, lucide-react, next, react, CompareContent(), ComparePage(), LensTab, DashboardContent() (+27 more)

### Community 1 - "StockMindApp.tsx"
Cohesion: 0.10
Nodes (27): handleCopyMarkdown(), AnalysisDeck(), AnalysisDeckProps, biasBadgeClass(), DeckTab, ChartMode, StockChart(), buildLinePath() (+19 more)

### Community 2 - "package.json"
Cohesion: 0.06
Nodes (38): dependencies, lucide-react@^0.511.0, next@^15.3.3, react@^19.1.0, react-dom@^19.1.0, description, devDependencies, eslint@^9.28.0 (+30 more)

### Community 3 - "provider.ts"
Cohesion: 0.12
Nodes (29): GET(), GET(), GET(), GET(), VALID_TIMEFRAMES, analyzeHeadlineSentiment(), scoreFundamentals(), summarizeSentiment() (+21 more)

### Community 4 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 5 - "stock.ts"
Cohesion: 0.27
Nodes (15): AnalyzeRequestBody, generateWithGemini(), generateWithOpenAI(), POST(), buildQuantAnalysis(), NEGATIVE_WORDS, POSITIVE_WORDS, scoreToBias() (+7 more)

### Community 6 - "indicators.ts"
Cohesion: 0.29
Nodes (14): computeATR(), computeBollingerBands(), computeEMA(), computeIndicators(), computeMACD(), computeRSI(), toRsi(), computeSMA() (+6 more)

### Community 7 - "LandingPageClient.tsx"
Cohesion: 0.21
Nodes (10): dynamic, HomePage(), AgentTab, LandingPageClient(), handleSearchSubmit(), handleSelectSample(), LandingPageClientProps, PIPELINE_STEPS (+2 more)

### Community 8 - "eslint.config.mjs"
Cohesion: 0.29
Nodes (4): compat, __dirname, eslintConfig, __filename

### Community 9 - "layout.tsx"
Cohesion: 0.50
Nodes (3): metadata, RootLayout(), StockMindProvider()

## Knowledge Gaps
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `StockMindContext.tsx` to `package.json`, `provider.ts`, `stock.ts`, `LandingPageClient.tsx`, `layout.tsx`?**
  _High betweenness centrality (0.120) - this node is a cross-community bridge._
- **Should `StockMindContext.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07727272727272727 - nodes in this community are weakly interconnected._
- **Why does `react` connect `StockMindContext.tsx` to `StockMindApp.tsx`, `package.json`, `LandingPageClient.tsx`?**
  _High betweenness centrality (0.084) - this node is a cross-community bridge._
- **Should `StockMindApp.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.09634551495016612 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `package.json` to `StockMindApp.tsx`, `indicators.ts`?**
  _High betweenness centrality (0.084) - this node is a cross-community bridge._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.06341463414634146 - nodes in this community are weakly interconnected._
- **Should `provider.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.11764705882352941 - nodes in this community are weakly interconnected._