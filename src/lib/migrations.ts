export interface MigrationDefinition {
  version: string;
  description: string;
  sqliteUp: string;
  postgresUp: string;
  sqliteDown: string;
  postgresDown: string;
}

/**
 * Formal versioned & reversible database migrations (Alembic-style registry).
 * Applied idempotently on SQLite and PostgreSQL using a single authoritative schema.
 */
export const ADVANCED_MIGRATIONS: MigrationDefinition[] = [
  {
    version: "005_job_queue_and_snapshots",
    description:
      "Persistent research_snapshots, job queue status/attempt/recovery columns, and checkpoint resume metadata",
    sqliteUp: `
      CREATE TABLE IF NOT EXISTS research_snapshots (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL,
        provider TEXT NOT NULL,
        currency TEXT NOT NULL,
        exchange TEXT NOT NULL,
        adjusted_status TEXT NOT NULL DEFAULT 'adjusted',
        data_as_of TEXT NOT NULL,
        snapshot_hash TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        fallback_used INTEGER NOT NULL DEFAULT 0,
        fallback_reason TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_research_snapshots_symbol ON research_snapshots(symbol, created_at DESC);

      CREATE TABLE IF NOT EXISTS research_job_queue (
        job_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL DEFAULT '1Y',
        question TEXT,
        include_filings INTEGER NOT NULL DEFAULT 1,
        mode TEXT NOT NULL DEFAULT 'auto',
        idempotency_key TEXT,
        status TEXT NOT NULL DEFAULT 'QUEUED',
        snapshot_id TEXT REFERENCES research_snapshots(id) ON DELETE SET NULL,
        completed_stages_json TEXT NOT NULL DEFAULT '[]',
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        recovery_attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        locked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        UNIQUE(user_id, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS idx_job_queue_status ON research_job_queue(status, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_job_queue_user ON research_job_queue(user_id, created_at DESC);
    `,
    postgresUp: `
      CREATE TABLE IF NOT EXISTS research_snapshots (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL,
        provider TEXT NOT NULL,
        currency TEXT NOT NULL,
        exchange TEXT NOT NULL,
        adjusted_status TEXT NOT NULL DEFAULT 'adjusted',
        data_as_of TEXT NOT NULL,
        snapshot_hash TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        fallback_used INTEGER NOT NULL DEFAULT 0,
        fallback_reason TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_research_snapshots_symbol ON research_snapshots(symbol, created_at DESC);

      CREATE TABLE IF NOT EXISTS research_job_queue (
        job_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL DEFAULT '1Y',
        question TEXT,
        include_filings INTEGER NOT NULL DEFAULT 1,
        mode TEXT NOT NULL DEFAULT 'auto',
        idempotency_key TEXT,
        status TEXT NOT NULL DEFAULT 'QUEUED',
        snapshot_id TEXT REFERENCES research_snapshots(id) ON DELETE SET NULL,
        completed_stages_json TEXT NOT NULL DEFAULT '[]',
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        recovery_attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        locked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        UNIQUE(user_id, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS idx_job_queue_status ON research_job_queue(status, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_job_queue_user ON research_job_queue(user_id, created_at DESC);
    `,
    sqliteDown: `
      DROP TABLE IF EXISTS research_job_queue;
      DROP TABLE IF EXISTS research_snapshots;
    `,
    postgresDown: `
      DROP TABLE IF EXISTS research_job_queue;
      DROP TABLE IF EXISTS research_snapshots;
    `,
  },
  {
    version: "006_evidence_claims_and_alerts",
    description:
      "Claim-level evidence_claims audit trail plus persistent alert_rules and alert_events",
    sqliteUp: `
      CREATE TABLE IF NOT EXISTS evidence_claims (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        statement TEXT NOT NULL,
        metric_key TEXT,
        supporting_value TEXT,
        calculation_formula TEXT,
        reporting_period TEXT,
        verification_status TEXT NOT NULL,
        supporting_source_ids_json TEXT NOT NULL DEFAULT '[]',
        contradicting_source_ids_json TEXT NOT NULL DEFAULT '[]',
        semantic_audit_score REAL NOT NULL DEFAULT 1.0,
        audit_note TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_evidence_claims_job ON evidence_claims(job_id);
      CREATE INDEX IF NOT EXISTS idx_evidence_claims_user ON evidence_claims(user_id, symbol);

      CREATE TABLE IF NOT EXISTS alert_rules (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        rule_type TEXT NOT NULL,
        threshold REAL NOT NULL,
        channel TEXT NOT NULL DEFAULT 'in_app',
        enabled INTEGER NOT NULL DEFAULT 1,
        last_triggered_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_alert_rules_user ON alert_rules(user_id, enabled);

      CREATE TABLE IF NOT EXISTS alert_events (
        id TEXT PRIMARY KEY,
        rule_id TEXT REFERENCES alert_rules(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        detail TEXT NOT NULL,
        read_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_alert_events_user ON alert_events(user_id, created_at DESC);
    `,
    postgresUp: `
      CREATE TABLE IF NOT EXISTS evidence_claims (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        statement TEXT NOT NULL,
        metric_key TEXT,
        supporting_value TEXT,
        calculation_formula TEXT,
        reporting_period TEXT,
        verification_status TEXT NOT NULL,
        supporting_source_ids_json TEXT NOT NULL DEFAULT '[]',
        contradicting_source_ids_json TEXT NOT NULL DEFAULT '[]',
        semantic_audit_score DOUBLE PRECISION NOT NULL DEFAULT 1.0,
        audit_note TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_evidence_claims_job ON evidence_claims(job_id);
      CREATE INDEX IF NOT EXISTS idx_evidence_claims_user ON evidence_claims(user_id, symbol);

      CREATE TABLE IF NOT EXISTS alert_rules (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        rule_type TEXT NOT NULL,
        threshold DOUBLE PRECISION NOT NULL,
        channel TEXT NOT NULL DEFAULT 'in_app',
        enabled INTEGER NOT NULL DEFAULT 1,
        last_triggered_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_alert_rules_user ON alert_rules(user_id, enabled);

      CREATE TABLE IF NOT EXISTS alert_events (
        id TEXT PRIMARY KEY,
        rule_id TEXT REFERENCES alert_rules(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        detail TEXT NOT NULL,
        read_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_alert_events_user ON alert_events(user_id, created_at DESC);
    `,
    sqliteDown: `
      DROP TABLE IF EXISTS alert_events;
      DROP TABLE IF EXISTS alert_rules;
      DROP TABLE IF EXISTS evidence_claims;
    `,
    postgresDown: `
      DROP TABLE IF EXISTS alert_events;
      DROP TABLE IF EXISTS alert_rules;
      DROP TABLE IF EXISTS evidence_claims;
    `,
  },
  {
    version: "007_portfolios_and_backtests",
    description:
      "Multi-portfolio virtual holdings and persisted strategy backtest_runs",
    sqliteUp: `
      CREATE TABLE IF NOT EXISTS portfolios (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        base_currency TEXT NOT NULL DEFAULT 'USD',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_portfolios_user ON portfolios(user_id);

      CREATE TABLE IF NOT EXISTS portfolio_holdings (
        id TEXT PRIMARY KEY,
        portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        name TEXT NOT NULL,
        sector TEXT NOT NULL DEFAULT 'Other',
        currency TEXT NOT NULL DEFAULT 'USD',
        shares REAL NOT NULL,
        avg_cost REAL NOT NULL,
        added_at TEXT NOT NULL,
        UNIQUE(portfolio_id, symbol)
      );
      CREATE INDEX IF NOT EXISTS idx_portfolio_holdings_portfolio ON portfolio_holdings(portfolio_id);

      CREATE TABLE IF NOT EXISTS backtest_runs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        strategy TEXT NOT NULL,
        params_json TEXT NOT NULL,
        metrics_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_backtest_runs_user ON backtest_runs(user_id, created_at DESC);
    `,
    postgresUp: `
      CREATE TABLE IF NOT EXISTS portfolios (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        base_currency TEXT NOT NULL DEFAULT 'USD',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_portfolios_user ON portfolios(user_id);

      CREATE TABLE IF NOT EXISTS portfolio_holdings (
        id TEXT PRIMARY KEY,
        portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        name TEXT NOT NULL,
        sector TEXT NOT NULL DEFAULT 'Other',
        currency TEXT NOT NULL DEFAULT 'USD',
        shares DOUBLE PRECISION NOT NULL,
        avg_cost DOUBLE PRECISION NOT NULL,
        added_at TEXT NOT NULL,
        UNIQUE(portfolio_id, symbol)
      );
      CREATE INDEX IF NOT EXISTS idx_portfolio_holdings_portfolio ON portfolio_holdings(portfolio_id);

      CREATE TABLE IF NOT EXISTS backtest_runs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        strategy TEXT NOT NULL,
        params_json TEXT NOT NULL,
        metrics_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_backtest_runs_user ON backtest_runs(user_id, created_at DESC);
    `,
    sqliteDown: `
      DROP TABLE IF EXISTS backtest_runs;
      DROP TABLE IF EXISTS portfolio_holdings;
      DROP TABLE IF EXISTS portfolios;
    `,
    postgresDown: `
      DROP TABLE IF EXISTS backtest_runs;
      DROP TABLE IF EXISTS portfolio_holdings;
      DROP TABLE IF EXISTS portfolios;
    `,
  },
  {
    version: "008_filings_and_events",
    description:
      "Structured corporate_events table and provider_health_logs for Data Quality Centre",
    sqliteUp: `
      CREATE TABLE IF NOT EXISTS corporate_events (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        event_date TEXT NOT NULL,
        impacted_metric TEXT,
        source_url TEXT,
        source_provider TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_corporate_events_symbol ON corporate_events(symbol, event_date DESC);

      CREATE TABLE IF NOT EXISTS provider_health_logs (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        status TEXT NOT NULL,
        latency_ms REAL NOT NULL DEFAULT 0,
        error_message TEXT,
        checked_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_provider_health_provider ON provider_health_logs(provider, checked_at DESC);
    `,
    postgresUp: `
      CREATE TABLE IF NOT EXISTS corporate_events (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        event_date TEXT NOT NULL,
        impacted_metric TEXT,
        source_url TEXT,
        source_provider TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_corporate_events_symbol ON corporate_events(symbol, event_date DESC);

      CREATE TABLE IF NOT EXISTS provider_health_logs (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        status TEXT NOT NULL,
        latency_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
        error_message TEXT,
        checked_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_provider_health_provider ON provider_health_logs(provider, checked_at DESC);
    `,
    sqliteDown: `
      DROP TABLE IF EXISTS provider_health_logs;
      DROP TABLE IF EXISTS corporate_events;
    `,
    postgresDown: `
      DROP TABLE IF EXISTS provider_health_logs;
      DROP TABLE IF EXISTS corporate_events;
    `,
  },
];

export function getMigrationByVersion(version: string): MigrationDefinition | null {
  return ADVANCED_MIGRATIONS.find((m) => m.version === version) ?? null;
}
