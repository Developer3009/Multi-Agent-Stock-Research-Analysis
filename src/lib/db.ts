import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { Pool } from "pg";
import { ADVANCED_MIGRATIONS, getMigrationByVersion } from "@/lib/migrations";
import {
  deleteRedisByPrefix,
  getRedisDailyQuota,
  getRedisJson,
  incrementRedisDailyQuota,
  setRedisJson,
} from "@/lib/redis";
import type {
  AuthUser,
  DataSourceKind,
  ProviderMode,
  ResearchJobRecord,
  SourceDocumentRecord,
  StageRunRecord,
  StockDetailPayload,
  Timeframe,
} from "@/types/stock";

export interface DbUserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string | null;
  provider: AuthUser["provider"];
  role?: "user" | "admin";
  avatar_url: string | null;
  custom_name_set: number;
  created_at: string;
  last_login_at: string;
}

export interface DbAuditLogRow {
  id: string;
  user_id: string | null;
  action: string;
  status: string;
  ip_address: string | null;
  user_agent: string | null;
  request_id: string | null;
  details_json: string | null;
  created_at: string;
}

export interface DbSessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  jti: string | null;
  user_agent: string | null;
  ip_address: string | null;
  last_seen_at: string | null;
  revoked_at: string | null;
  expires_at: string;
  created_at: string;
}

export interface WatchlistRow {
  id: string;
  user_id: string;
  symbol: string;
  company_name: string;
  exchange: string;
  created_at: string;
}

const globalForDb = globalThis as unknown as {
  __stockMindSqlite?: DatabaseSync;
  __stockMindSqlitePath?: string;
  __stockMindPgPool?: Pool;
  __stockMindPgUrl?: string;
  __stockMindPgInitPromise?: Promise<void>;
};

function isPostgresConfigured(): boolean {
  if (process.env.STOCKMIND_DB_PATH?.trim()) {
    return false;
  }
  return Boolean(process.env.DATABASE_URL?.trim());
}

function resolveSqlitePath(): string {
  return (
    process.env.STOCKMIND_DB_PATH?.trim() ||
    path.join(process.cwd(), ".data", "stockmind.db")
  );
}

function initSqliteSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT,
      provider TEXT NOT NULL DEFAULT 'email',
      role TEXT NOT NULL DEFAULT 'user',
      avatar_url TEXT,
      custom_name_set INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      jti TEXT,
      user_agent TEXT,
      ip_address TEXT,
      last_seen_at TEXT,
      revoked_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS saved_stocks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      company_name TEXT NOT NULL,
      exchange TEXT NOT NULL DEFAULT 'NASDAQ',
      created_at TEXT NOT NULL,
      UNIQUE(user_id, symbol)
    );

    CREATE INDEX IF NOT EXISTS idx_saved_stocks_user ON saved_stocks(user_id);

    CREATE TABLE IF NOT EXISTS research_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      company_name TEXT NOT NULL,
      period_days INTEGER NOT NULL,
      timeframe TEXT NOT NULL,
      status TEXT NOT NULL,
      citations_count INTEGER NOT NULL DEFAULT 0,
      wall_time_sec REAL NOT NULL DEFAULT 0,
      data_as_of TEXT NOT NULL,
      source TEXT NOT NULL,
      include_filings INTEGER NOT NULL DEFAULT 1,
      idempotency_key TEXT,
      report_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_research_jobs_user_created
      ON research_jobs(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
      agent_name TEXT NOT NULL,
      status TEXT NOT NULL,
      input_summary_json TEXT NOT NULL,
      output_json TEXT NOT NULL,
      evidence_ids_json TEXT NOT NULL,
      warnings_json TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_agent_runs_job ON agent_runs(job_id);

    CREATE TABLE IF NOT EXISTS source_documents (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      source_type TEXT NOT NULL,
      title TEXT NOT NULL,
      source_url TEXT NOT NULL,
      published_at TEXT,
      retrieved_at TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      excerpt TEXT,
      UNIQUE(job_id, source_url)
    );

    CREATE INDEX IF NOT EXISTS idx_source_documents_job ON source_documents(job_id);

    CREATE TABLE IF NOT EXISTS research_reports (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL UNIQUE REFERENCES research_jobs(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      report_json TEXT NOT NULL,
      markdown TEXT NOT NULL,
      disclaimer TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_research_reports_user ON research_reports(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS market_cache (
      cache_key TEXT PRIMARY KEY,
      symbol TEXT NOT NULL,
      timeframe TEXT NOT NULL,
      source TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      retrieved_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      provider_mode TEXT NOT NULL DEFAULT 'auto',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_quota_usage (
      usage_date TEXT NOT NULL,
      provider TEXT NOT NULL,
      call_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (usage_date, provider)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      request_id TEXT,
      details_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prediction_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      job_id TEXT REFERENCES research_jobs(id) ON DELETE SET NULL,
      symbol TEXT NOT NULL,
      baseline_price REAL NOT NULL,
      signal_bias TEXT NOT NULL,
      composite_score INTEGER NOT NULL,
      horizon_days INTEGER NOT NULL DEFAULT 20,
      created_at TEXT NOT NULL,
      evaluated_at TEXT,
      actual_price REAL,
      actual_return_pct REAL,
      directional_hit INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_prediction_history_user ON prediction_history(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS simulation_scenarios (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      inputs_json TEXT NOT NULL,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_simulation_scenarios_user ON simulation_scenarios(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS assistant_messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT,
      role TEXT NOT NULL,
      intent TEXT,
      content TEXT NOT NULL,
      engine TEXT,
      evidence_ids_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assistant_messages_user ON assistant_messages(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS telemetry_runs (
      id TEXT PRIMARY KEY,
      job_id TEXT,
      symbol TEXT NOT NULL,
      engine TEXT NOT NULL,
      model TEXT NOT NULL,
      wall_time_ms REAL NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      cache_hit INTEGER NOT NULL DEFAULT 0,
      retries_used INTEGER NOT NULL DEFAULT 0,
      llm_calls INTEGER NOT NULL DEFAULT 0,
      fallback_calls INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_telemetry_runs_created ON telemetry_runs(created_at DESC);

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens(user_id);
  `);

  const nowIso = new Date().toISOString();
  const migrations: Array<[string, string]> = [
    ["001_baseline_core", "Users, sessions, saved_stocks, research_jobs, agent_runs, source_documents, research_reports, market_cache, user_settings, quotas, audit_logs"],
    ["002_intelligence_and_accountability", "prediction_history and simulation_scenarios tables"],
    ["003_copilot_and_telemetry", "assistant_messages and telemetry_runs tables"],
    ["004_password_reset_tokens", "Single-use SHA-256 password_reset_tokens table"],
  ];
  const migStmt = db.prepare(
    "INSERT OR IGNORE INTO schema_migrations (version, description, applied_at) VALUES (?, ?, ?)"
  );
  for (const [ver, desc] of migrations) {
    migStmt.run(ver, desc, nowIso);
  }

  for (const mig of ADVANCED_MIGRATIONS) {
    const exists = db
      .prepare("SELECT version FROM schema_migrations WHERE version = ?")
      .get(mig.version) as { version: string } | undefined;
    if (!exists) {
      db.exec(mig.sqliteUp);
      migStmt.run(mig.version, mig.description, nowIso);
    }
  }

  const userCols = db.prepare("PRAGMA table_info(users)").all() as Array<{
    name: string;
  }>;
  if (!userCols.some((col) => col.name === "custom_name_set")) {
    db.exec(
      "ALTER TABLE users ADD COLUMN custom_name_set INTEGER NOT NULL DEFAULT 0"
    );
  }
  if (!userCols.some((col) => col.name === "role")) {
    db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
  }

  const jobCols = db.prepare("PRAGMA table_info(research_jobs)").all() as Array<{
    name: string;
  }>;
  if (!jobCols.some((col) => col.name === "idempotency_key")) {
    db.exec("ALTER TABLE research_jobs ADD COLUMN idempotency_key TEXT");
  }
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_research_jobs_user_idem ON research_jobs(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL"
  );

  const sessionCols = db.prepare("PRAGMA table_info(sessions)").all() as Array<{
    name: string;
  }>;
  const missingSessionCols: Array<[string, string]> = [
    ["jti", "TEXT"],
    ["user_agent", "TEXT"],
    ["ip_address", "TEXT"],
    ["last_seen_at", "TEXT"],
    ["revoked_at", "TEXT"],
  ];
  for (const [colName, colType] of missingSessionCols) {
    if (!sessionCols.some((col) => col.name === colName)) {
      db.exec(`ALTER TABLE sessions ADD COLUMN ${colName} ${colType}`);
    }
  }
}

async function initPostgresSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT,
      provider TEXT NOT NULL DEFAULT 'email',
      role TEXT NOT NULL DEFAULT 'user',
      avatar_url TEXT,
      custom_name_set INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL
    );

    ALTER TABLE users ADD COLUMN IF NOT EXISTS custom_name_set INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user';

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      jti TEXT,
      user_agent TEXT,
      ip_address TEXT,
      last_seen_at TEXT,
      revoked_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS jti TEXT;
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_agent TEXT;
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS ip_address TEXT;
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_seen_at TEXT;
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS revoked_at TEXT;

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS saved_stocks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      company_name TEXT NOT NULL,
      exchange TEXT NOT NULL DEFAULT 'NASDAQ',
      created_at TEXT NOT NULL,
      UNIQUE(user_id, symbol)
    );

    CREATE INDEX IF NOT EXISTS idx_saved_stocks_user ON saved_stocks(user_id);

    CREATE TABLE IF NOT EXISTS research_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      company_name TEXT NOT NULL,
      period_days INTEGER NOT NULL,
      timeframe TEXT NOT NULL,
      status TEXT NOT NULL,
      citations_count INTEGER NOT NULL DEFAULT 0,
      wall_time_sec DOUBLE PRECISION NOT NULL DEFAULT 0,
      data_as_of TEXT NOT NULL,
      source TEXT NOT NULL,
      include_filings INTEGER NOT NULL DEFAULT 1,
      idempotency_key TEXT,
      report_json TEXT,
      created_at TEXT NOT NULL
    );

    ALTER TABLE research_jobs ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
    CREATE INDEX IF NOT EXISTS idx_research_jobs_user_created ON research_jobs(user_id, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_research_jobs_user_idem ON research_jobs(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
      agent_name TEXT NOT NULL,
      status TEXT NOT NULL,
      input_summary_json TEXT NOT NULL,
      output_json TEXT NOT NULL,
      evidence_ids_json TEXT NOT NULL,
      warnings_json TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_agent_runs_job ON agent_runs(job_id);

    CREATE TABLE IF NOT EXISTS source_documents (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      source_type TEXT NOT NULL,
      title TEXT NOT NULL,
      source_url TEXT NOT NULL,
      published_at TEXT,
      retrieved_at TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      excerpt TEXT,
      UNIQUE(job_id, source_url)
    );

    CREATE INDEX IF NOT EXISTS idx_source_documents_job ON source_documents(job_id);

    CREATE TABLE IF NOT EXISTS research_reports (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL UNIQUE REFERENCES research_jobs(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      report_json TEXT NOT NULL,
      markdown TEXT NOT NULL,
      disclaimer TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_research_reports_user ON research_reports(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS market_cache (
      cache_key TEXT PRIMARY KEY,
      symbol TEXT NOT NULL,
      timeframe TEXT NOT NULL,
      source TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      retrieved_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      provider_mode TEXT NOT NULL DEFAULT 'auto',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_quota_usage (
      usage_date TEXT NOT NULL,
      provider TEXT NOT NULL,
      call_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (usage_date, provider)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      request_id TEXT,
      details_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prediction_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      job_id TEXT REFERENCES research_jobs(id) ON DELETE SET NULL,
      symbol TEXT NOT NULL,
      baseline_price DOUBLE PRECISION NOT NULL,
      signal_bias TEXT NOT NULL,
      composite_score INTEGER NOT NULL,
      horizon_days INTEGER NOT NULL DEFAULT 20,
      created_at TEXT NOT NULL,
      evaluated_at TEXT,
      actual_price DOUBLE PRECISION,
      actual_return_pct DOUBLE PRECISION,
      directional_hit INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_prediction_history_user ON prediction_history(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS simulation_scenarios (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      inputs_json TEXT NOT NULL,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_simulation_scenarios_user ON simulation_scenarios(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS assistant_messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT,
      role TEXT NOT NULL,
      intent TEXT,
      content TEXT NOT NULL,
      engine TEXT,
      evidence_ids_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assistant_messages_user ON assistant_messages(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS telemetry_runs (
      id TEXT PRIMARY KEY,
      job_id TEXT,
      symbol TEXT NOT NULL,
      engine TEXT NOT NULL,
      model TEXT NOT NULL,
      wall_time_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
      cache_hit INTEGER NOT NULL DEFAULT 0,
      retries_used INTEGER NOT NULL DEFAULT 0,
      llm_calls INTEGER NOT NULL DEFAULT 0,
      fallback_calls INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_telemetry_runs_created ON telemetry_runs(created_at DESC);

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens(user_id);
  `);

  const nowIso = new Date().toISOString();
  const migrations: Array<[string, string]> = [
    ["001_baseline_core", "Users, sessions, saved_stocks, research_jobs, agent_runs, source_documents, research_reports, market_cache, user_settings, quotas, audit_logs"],
    ["002_intelligence_and_accountability", "prediction_history and simulation_scenarios tables"],
    ["003_copilot_and_telemetry", "assistant_messages and telemetry_runs tables"],
    ["004_password_reset_tokens", "Single-use SHA-256 password_reset_tokens table"],
  ];
  for (const [ver, desc] of migrations) {
    await pool.query(
      "INSERT INTO schema_migrations (version, description, applied_at) VALUES ($1, $2, $3) ON CONFLICT (version) DO NOTHING",
      [ver, desc, nowIso]
    );
  }

  for (const mig of ADVANCED_MIGRATIONS) {
    const existing = await pool.query(
      "SELECT version FROM schema_migrations WHERE version = $1",
      [mig.version]
    );
    if (existing.rowCount === 0) {
      await pool.query(mig.postgresUp);
      await pool.query(
        "INSERT INTO schema_migrations (version, description, applied_at) VALUES ($1, $2, $3) ON CONFLICT (version) DO NOTHING",
        [mig.version, mig.description, nowIso]
      );
    }
  }
}

function getSqliteDb(): DatabaseSync {
  const targetPath = resolveSqlitePath();
  if (
    !process.env.STOCKMIND_DB_PATH?.trim() &&
    (process.env.VERCEL === "1" || process.env.NODE_ENV === "production")
  ) {
    throw new Error(
      "DATABASE_URL must be configured in production (ephemeral SQLite fallback is disabled)."
    );
  }
  if (
    globalForDb.__stockMindSqlite &&
    globalForDb.__stockMindSqlitePath === targetPath
  ) {
    return globalForDb.__stockMindSqlite;
  }

  if (targetPath !== ":memory:") {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  initSqliteSchema(db);
  globalForDb.__stockMindSqlite = db;
  globalForDb.__stockMindSqlitePath = targetPath;
  return db;
}

async function getPgPool(): Promise<Pool> {
  const url = process.env.DATABASE_URL!.trim();
  if (!globalForDb.__stockMindPgPool || globalForDb.__stockMindPgUrl !== url) {
    if (globalForDb.__stockMindPgPool) {
      await globalForDb.__stockMindPgPool.end().catch(() => undefined);
    }
    globalForDb.__stockMindPgPool = new Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
    globalForDb.__stockMindPgUrl = url;
    globalForDb.__stockMindPgInitPromise = undefined;
  }

  if (!globalForDb.__stockMindPgInitPromise) {
    globalForDb.__stockMindPgInitPromise = initPostgresSchema(
      globalForDb.__stockMindPgPool
    ).catch((err) => {
      globalForDb.__stockMindPgInitPromise = undefined;
      throw err;
    });
  }

  await globalForDb.__stockMindPgInitPromise;
  return globalForDb.__stockMindPgPool;
}

function toPgPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

async function queryAll<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (isPostgresConfigured()) {
    const pool = await getPgPool();
    const res = await pool.query(toPgPlaceholders(sql), params);
    return res.rows as T[];
  }
  const db = getSqliteDb();
  return db.prepare(sql).all(...(params as SQLInputValue[])) as unknown as T[];
}

async function queryOne<T>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  if (isPostgresConfigured()) {
    const pool = await getPgPool();
    const res = await pool.query(toPgPlaceholders(sql), params);
    return (res.rows[0] as T | undefined) ?? null;
  }
  const db = getSqliteDb();
  const row = db
    .prepare(sql)
    .get(...(params as SQLInputValue[])) as unknown as T | undefined;
  return row ?? null;
}

async function execute(sql: string, params: unknown[] = []): Promise<number> {
  if (isPostgresConfigured()) {
    const pool = await getPgPool();
    const res = await pool.query(toPgPlaceholders(sql), params);
    return Number(res.rowCount ?? 0);
  }
  const db = getSqliteDb();
  const res = db.prepare(sql).run(...(params as SQLInputValue[]));
  return Number(res.changes ?? 0);
}

export function getDb(): DatabaseSync {
  return getSqliteDb();
}

export async function initializeDatabase(): Promise<"postgres" | "sqlite"> {
  if (isPostgresConfigured()) {
    await getPgPool();
    return "postgres";
  }
  getSqliteDb();
  return "sqlite";
}

export async function pingDatabase(): Promise<{
  kind: "postgres" | "sqlite";
  ok: boolean;
}> {
  const kind: "postgres" | "sqlite" = isPostgresConfigured()
    ? "postgres"
    : "sqlite";
  try {
    await queryOne("SELECT 1 as ok");
    return { kind, ok: true };
  } catch {
    return { kind, ok: false };
  }
}

export function resetDbForTests(): void {
  if (globalForDb.__stockMindSqlite) {
    try {
      globalForDb.__stockMindSqlite.close();
    } catch {
      // ignore close errors
    }
  }
  globalForDb.__stockMindSqlite = undefined;
  globalForDb.__stockMindSqlitePath = undefined;
}

export async function findUserByEmail(
  email: string
): Promise<DbUserRow | null> {
  return queryOne<DbUserRow>(
    "SELECT * FROM users WHERE lower(email) = lower(?)",
    [email.trim()]
  );
}

export async function findUserById(id: string): Promise<DbUserRow | null> {
  return queryOne<DbUserRow>("SELECT * FROM users WHERE id = ?", [id]);
}

export async function touchUserLastLogin(userId: string): Promise<void> {
  await execute("UPDATE users SET last_login_at = ? WHERE id = ?", [
    new Date().toISOString(),
    userId,
  ]);
}

export async function createSessionRecord(params: {
  id: string;
  userId: string;
  tokenHash: string;
  jti?: string | null;
  userAgent?: string | null;
  ipAddress?: string | null;
  lastSeenAt?: string | null;
  expiresAt: string;
  createdAt: string;
}): Promise<void> {
  await execute(
    `INSERT INTO sessions (
      id, user_id, token_hash, jti, user_agent, ip_address, last_seen_at, revoked_at, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    [
      params.id,
      params.userId,
      params.tokenHash,
      params.jti ?? null,
      params.userAgent ?? null,
      params.ipAddress ?? null,
      params.lastSeenAt ?? params.createdAt,
      params.expiresAt,
      params.createdAt,
    ]
  );
}

export async function findSessionById(
  sessionId: string
): Promise<DbSessionRow | null> {
  return queryOne<DbSessionRow>("SELECT * FROM sessions WHERE id = ?", [
    sessionId,
  ]);
}

export async function findSessionByTokenHash(
  tokenHash: string
): Promise<DbSessionRow | null> {
  return queryOne<DbSessionRow>(
    "SELECT * FROM sessions WHERE token_hash = ?",
    [tokenHash]
  );
}

export async function listActiveUserSessions(
  userId: string
): Promise<DbSessionRow[]> {
  const now = new Date().toISOString();
  return queryAll<DbSessionRow>(
    `SELECT * FROM sessions
     WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
     ORDER BY COALESCE(last_seen_at, created_at) DESC, created_at DESC`,
    [userId, now]
  );
}

export async function touchSessionActivity(sessionId: string): Promise<void> {
  await execute("UPDATE sessions SET last_seen_at = ? WHERE id = ?", [
    new Date().toISOString(),
    sessionId,
  ]);
}

export async function rotateSessionToken(params: {
  sessionId: string;
  expectedJti: string;
  jti: string;
  tokenHash: string;
  expiresAt: string;
}): Promise<boolean> {
  const now = new Date().toISOString();
  const changes = await execute(
    `UPDATE sessions
     SET jti = ?, token_hash = ?, expires_at = ?, last_seen_at = ?
     WHERE id = ? AND jti = ? AND revoked_at IS NULL`,
    [
      params.jti,
      params.tokenHash,
      params.expiresAt,
      now,
      params.sessionId,
      params.expectedJti,
    ]
  );
  return changes > 0;
}

export async function revokeExpiredSessionIfUnchanged(params: {
  userId: string;
  sessionId: string;
  expectedJti: string | null;
  expectedExpiresAt: string;
}): Promise<boolean> {
  const now = new Date().toISOString();
  const changes = await execute(
    `UPDATE sessions
     SET revoked_at = ?
     WHERE id = ? AND user_id = ? AND revoked_at IS NULL
       AND expires_at = ? AND expires_at < ?
       AND COALESCE(jti, '') = COALESCE(?, '')`,
    [
      now,
      params.sessionId,
      params.userId,
      params.expectedExpiresAt,
      now,
      params.expectedJti ?? "",
    ]
  );
  return changes > 0;
}

export async function revokeSessionById(
  userId: string,
  sessionId: string
): Promise<boolean> {
  const changes = await execute(
    "UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
    [new Date().toISOString(), sessionId, userId]
  );
  return changes > 0;
}

export async function revokeSessionByTokenHash(
  tokenHash: string
): Promise<string | null> {
  const row = await queryOne<{ id: string }>(
    "SELECT id FROM sessions WHERE token_hash = ? AND revoked_at IS NULL",
    [tokenHash]
  );
  if (!row) return null;
  await execute("UPDATE sessions SET revoked_at = ? WHERE id = ?", [
    new Date().toISOString(),
    row.id,
  ]);
  return row.id;
}

export async function revokeOtherUserSessions(
  userId: string,
  keepSessionId: string
): Promise<string[]> {
  const rows = await queryAll<{ id: string }>(
    "SELECT id FROM sessions WHERE user_id = ? AND id != ? AND revoked_at IS NULL",
    [userId, keepSessionId]
  );
  if (rows.length === 0) return [];
  await execute(
    "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL",
    [new Date().toISOString(), userId, keepSessionId]
  );
  return rows.map((r) => r.id);
}

export async function revokeAllUserSessions(userId: string): Promise<string[]> {
  const rows = await queryAll<{ id: string }>(
    "SELECT id FROM sessions WHERE user_id = ? AND revoked_at IS NULL",
    [userId]
  );
  if (rows.length === 0) return [];
  await execute(
    "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL",
    [new Date().toISOString(), userId]
  );
  return rows.map((r) => r.id);
}

export async function deleteSessionByTokenHash(
  tokenHash: string
): Promise<void> {
  await revokeSessionByTokenHash(tokenHash);
}

export async function seedStarterWorkspaceForUser(
  userId: string
): Promise<void> {
  const existing = await queryOne<{ cnt: number | string }>(
    "SELECT COUNT(*) as cnt FROM saved_stocks WHERE user_id = ?",
    [userId]
  );

  if (Number(existing?.cnt ?? 0) === 0) {
    const now = new Date().toISOString();
    const starterTickers = [
      ["MSFT", "Microsoft Corp.", "NASDAQ"],
      ["AAPL", "Apple Inc.", "NASDAQ"],
      ["COST", "Costco Wholesale", "NASDAQ"],
      ["NVDA", "NVIDIA Corp.", "NASDAQ"],
    ];
    for (const [sym, name, exch] of starterTickers) {
      await execute(
        "INSERT INTO saved_stocks (id, user_id, symbol, company_name, exchange, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, symbol) DO NOTHING",
        [crypto.randomUUID(), userId, sym, name, exch, now]
      );
    }
  }

  await execute(
    "INSERT INTO user_settings (user_id, provider_mode, updated_at) VALUES (?, 'auto', ?) ON CONFLICT(user_id) DO NOTHING",
    [userId, new Date().toISOString()]
  );
}

function resolveUserRole(email: string): "user" | "admin" {
  const adminEmail = process.env.APP_ADMIN_EMAIL?.trim().toLowerCase() || "";
  if (!adminEmail) return "user";
  return email.trim().toLowerCase() === adminEmail ? "admin" : "user";
}

export async function recordAuditLog(params: {
  userId?: string | null;
  action: string;
  status: "SUCCESS" | "FAILURE" | "BLOCKED";
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await execute(
      `INSERT INTO audit_logs (
        id, user_id, action, status, ip_address, user_agent, request_id, details_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        params.userId ?? null,
        params.action,
        params.status,
        params.ipAddress ?? null,
        params.userAgent ?? null,
        params.requestId ?? null,
        params.details ? JSON.stringify(params.details) : null,
        new Date().toISOString(),
      ]
    );
  } catch {
    // Audit logging must not crash primary request flow
  }
}

export async function listUserAuditLogs(
  userId: string,
  limit = 15
): Promise<DbAuditLogRow[]> {
  return queryAll<DbAuditLogRow>(
    "SELECT * FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    [userId, limit]
  );
}

export async function upsertOAuthUser(params: {
  email: string;
  name: string;
  provider: AuthUser["provider"];
  avatarUrl?: string | null;
  verifiedEmail?: boolean;
}): Promise<DbUserRow> {
  const now = new Date().toISOString();
  const normalizedEmail = params.email.trim().toLowerCase();
  const canGrantAdmin =
    params.provider === "google" && params.verifiedEmail === true;
  const role: "user" | "admin" = canGrantAdmin
    ? resolveUserRole(normalizedEmail)
    : "user";
  const existing = await findUserByEmail(normalizedEmail);

  if (existing) {
    const nextRole: "user" | "admin" =
      existing.role === "admin" && params.provider !== "demo"
        ? "admin"
        : role;
    const promotingToAdmin = nextRole === "admin" && existing.role !== "admin";
    if (promotingToAdmin) {
      // Clear any unverified pre-registered password and revoke prior sessions on admin promotion
      await execute(
        "UPDATE users SET name = CASE WHEN custom_name_set = 1 THEN name ELSE ? END, provider = ?, role = ?, password_hash = NULL, avatar_url = COALESCE(?, avatar_url), last_login_at = ? WHERE id = ?",
        [
          params.name.trim() || existing.name,
          params.provider,
          nextRole,
          params.avatarUrl ?? null,
          now,
          existing.id,
        ]
      );
      await revokeAllUserSessions(existing.id);
    } else {
      await execute(
        "UPDATE users SET name = CASE WHEN custom_name_set = 1 THEN name ELSE ? END, provider = ?, role = ?, avatar_url = COALESCE(?, avatar_url), last_login_at = ? WHERE id = ?",
        [
          params.name.trim() || existing.name,
          params.provider,
          nextRole,
          params.avatarUrl ?? null,
          now,
          existing.id,
        ]
      );
    }
    return (await findUserById(existing.id))!;
  }

  const id = crypto.randomUUID();
  await execute(
    "INSERT INTO users (id, email, name, password_hash, provider, role, avatar_url, custom_name_set, created_at, last_login_at) VALUES (?, ?, ?, NULL, ?, ?, ?, 0, ?, ?)",
    [
      id,
      normalizedEmail,
      params.name.trim() || "Lucid Trade AI Researcher",
      params.provider,
      role,
      params.avatarUrl ?? null,
      now,
      now,
    ]
  );

  await seedStarterWorkspaceForUser(id);
  return (await findUserById(id))!;
}

export async function createEmailUser(params: {
  email: string;
  name: string;
  passwordHash: string;
  customNameSet?: boolean;
}): Promise<DbUserRow> {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const customFlag = params.customNameSet ? 1 : 0;
  const normalizedEmail = params.email.trim().toLowerCase();
  // Unverified public email signups must always start with standard 'user' role
  const role: "user" | "admin" = "user";
  await execute(
    "INSERT INTO users (id, email, name, password_hash, provider, role, avatar_url, custom_name_set, created_at, last_login_at) VALUES (?, ?, ?, ?, 'email', ?, NULL, ?, ?, ?)",
    [
      id,
      normalizedEmail,
      params.name.trim(),
      params.passwordHash,
      role,
      customFlag,
      now,
      now,
    ]
  );

  await seedStarterWorkspaceForUser(id);
  return (await findUserById(id))!;
}

export async function updateUserName(
  userId: string,
  name: string
): Promise<DbUserRow | null> {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const changes = await execute(
    "UPDATE users SET name = ?, custom_name_set = 1 WHERE id = ?",
    [trimmed, userId]
  );
  if (changes === 0) return null;
  return findUserById(userId);
}

export async function listUserWatchlist(
  userId: string
): Promise<WatchlistRow[]> {
  return queryAll<WatchlistRow>(
    "SELECT * FROM saved_stocks WHERE user_id = ? ORDER BY created_at DESC",
    [userId]
  );
}

export async function addUserWatchlistItem(params: {
  userId: string;
  symbol: string;
  companyName: string;
  exchange: string;
}): Promise<WatchlistRow> {
  const sym = params.symbol.trim().toUpperCase();
  const existing = await queryOne<WatchlistRow>(
    "SELECT * FROM saved_stocks WHERE user_id = ? AND symbol = ?",
    [params.userId, sym]
  );
  if (existing) return existing;

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await execute(
    "INSERT INTO saved_stocks (id, user_id, symbol, company_name, exchange, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [id, params.userId, sym, params.companyName, params.exchange, now]
  );

  return (await queryOne<WatchlistRow>(
    "SELECT * FROM saved_stocks WHERE id = ?",
    [id]
  ))!;
}

export async function removeUserWatchlistItem(
  userId: string,
  symbol: string
): Promise<boolean> {
  const changes = await execute(
    "DELETE FROM saved_stocks WHERE user_id = ? AND symbol = ?",
    [userId, symbol.trim().toUpperCase()]
  );
  return changes > 0;
}

interface RawResearchJobRow {
  id: string;
  user_id: string;
  symbol: string;
  company_name: string;
  period_days: number;
  timeframe: string;
  status: string;
  citations_count: number;
  wall_time_sec: number;
  data_as_of: string;
  source: string;
  include_filings: number;
  report_json: string | null;
  created_at: string;
}

function mapJobRow(row: RawResearchJobRow): ResearchJobRecord {
  return {
    id: row.id,
    symbol: row.symbol,
    companyName: row.company_name,
    periodDays: Number(row.period_days),
    timeframe: row.timeframe as Timeframe,
    status: row.status as ResearchJobRecord["status"],
    citationsCount: Number(row.citations_count),
    wallTimeSec: Number(row.wall_time_sec),
    dataAsOf: row.data_as_of,
    source: row.source as DataSourceKind,
    includeFilings: Boolean(row.include_filings),
    createdAt: row.created_at,
  };
}

export async function listUserResearchJobs(
  userId: string,
  limit = 50,
  options?: {
    ticker?: string;
    status?: string;
    cursorCreatedAt?: string;
  }
): Promise<ResearchJobRecord[]> {
  const clauses = ["user_id = ?"];
  const args: unknown[] = [userId];

  if (options?.ticker?.trim()) {
    clauses.push("symbol = ?");
    args.push(options.ticker.trim().toUpperCase());
  }
  if (options?.status?.trim()) {
    clauses.push("status = ?");
    args.push(options.status.trim().toUpperCase());
  }
  if (options?.cursorCreatedAt?.trim()) {
    clauses.push("created_at < ?");
    args.push(options.cursorCreatedAt.trim());
  }

  args.push(Math.max(1, Math.min(100, limit)));
  const rows = await queryAll<RawResearchJobRow>(
    `SELECT * FROM research_jobs WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT ?`,
    args
  );
  return rows.map(mapJobRow);
}

export async function listSourceDocumentsForJob(
  jobId: string
): Promise<SourceDocumentRecord[]> {
  const rows = await queryAll<{
    id: string;
    provider: string;
    source_type: SourceDocumentRecord["sourceType"];
    title: string;
    source_url: string;
    published_at: string | null;
    retrieved_at: string;
    content_hash: string;
    excerpt: string | null;
  }>(
    "SELECT * FROM source_documents WHERE job_id = ? ORDER BY retrieved_at ASC",
    [jobId]
  );
  return rows.map((r) => ({
    id: r.id.startsWith(`${jobId}:`) ? r.id.slice(jobId.length + 1) : r.id,
    provider: r.provider,
    sourceType: r.source_type,
    title: r.title,
    sourceUrl: r.source_url,
    publishedAt: r.published_at,
    retrievedAt: r.retrieved_at,
    contentHash: r.content_hash,
    excerpt: r.excerpt,
  }));
}

export async function listStageRunsForJob(
  jobId: string
): Promise<StageRunRecord[]> {
  const rows = await queryAll<{
    id: string;
    agent_name: string;
    status: StageRunRecord["status"];
    input_summary_json: string;
    output_json: string;
    evidence_ids_json: string;
    warnings_json: string;
    started_at: string;
    completed_at: string;
  }>("SELECT * FROM agent_runs WHERE job_id = ? ORDER BY started_at ASC", [
    jobId,
  ]);
  return rows.map((r) => ({
    id: r.id,
    agentName: r.agent_name,
    status: r.status,
    inputSummary: JSON.parse(r.input_summary_json) as Record<string, unknown>,
    outputJson: JSON.parse(r.output_json) as Record<string, unknown>,
    evidenceIds: JSON.parse(r.evidence_ids_json) as string[],
    warnings: JSON.parse(r.warnings_json) as string[],
    startedAt: r.started_at,
    completedAt: r.completed_at,
  }));
}

export async function getUserResearchJobWithReport(
  userId: string,
  jobId: string
): Promise<{
  job: ResearchJobRecord;
  report: StockDetailPayload | null;
  markdown: string | null;
  sourceDocuments: SourceDocumentRecord[];
  stageRuns: StageRunRecord[];
} | null> {
  const row = await queryOne<RawResearchJobRow>(
    "SELECT * FROM research_jobs WHERE id = ? AND user_id = ?",
    [jobId, userId]
  );
  if (!row) return null;

  const repRow = await queryOne<{ report_json: string; markdown: string }>(
    "SELECT report_json, markdown FROM research_reports WHERE job_id = ? AND user_id = ?",
    [jobId, userId]
  );

  let report: StockDetailPayload | null = null;
  const rawJson = repRow?.report_json ?? row.report_json;
  if (rawJson) {
    try {
      report = JSON.parse(rawJson) as StockDetailPayload;
    } catch {
      report = null;
    }
  }

  const [sourceDocuments, stageRuns] = await Promise.all([
    listSourceDocumentsForJob(jobId),
    listStageRunsForJob(jobId),
  ]);

  return {
    job: mapJobRow(row),
    report,
    markdown: repRow?.markdown ?? report?.markdown ?? null,
    sourceDocuments,
    stageRuns,
  };
}

export async function getResearchJobByIdempotencyKey(
  userId: string,
  idempotencyKey: string
): Promise<{
  job: ResearchJobRecord;
  report: StockDetailPayload | null;
  markdown: string | null;
  sourceDocuments: SourceDocumentRecord[];
  stageRuns: StageRunRecord[];
} | null> {
  const row = await queryOne<{ id: string }>(
    "SELECT id FROM research_jobs WHERE user_id = ? AND idempotency_key = ?",
    [userId, idempotencyKey]
  );
  if (!row) return null;
  return getUserResearchJobWithReport(userId, row.id);
}

export async function insertUserResearchJob(params: {
  userId: string;
  job: ResearchJobRecord;
  report?: StockDetailPayload | null;
  markdown?: string | null;
  sourceDocuments?: SourceDocumentRecord[];
  stageRuns?: StageRunRecord[];
  idempotencyKey?: string | null;
}): Promise<ResearchJobRecord> {
  await execute(
    `INSERT INTO research_jobs (
      id, user_id, symbol, company_name, period_days, timeframe, status,
      citations_count, wall_time_sec, data_as_of, source, include_filings,
      idempotency_key, report_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      citations_count = excluded.citations_count,
      wall_time_sec = excluded.wall_time_sec,
      data_as_of = excluded.data_as_of,
      source = excluded.source,
      report_json = excluded.report_json`,
    [
      params.job.id,
      params.userId,
      params.job.symbol,
      params.job.companyName,
      params.job.periodDays,
      params.job.timeframe,
      params.job.status,
      params.job.citationsCount,
      params.job.wallTimeSec,
      params.job.dataAsOf,
      params.job.source,
      params.job.includeFilings ? 1 : 0,
      params.idempotencyKey ?? null,
      params.report ? JSON.stringify(params.report) : null,
      params.job.createdAt,
    ]
  );

  if (params.report) {
    const md = params.markdown ?? params.report.markdown ?? "";
    const disclaimer =
      params.report.analysis?.disclaimer ??
      "Educational stock research only. Not investment advice.";
    await execute(
      `INSERT INTO research_reports (
        id, job_id, user_id, report_json, markdown, disclaimer, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(job_id) DO UPDATE SET
        report_json = excluded.report_json,
        markdown = excluded.markdown,
        disclaimer = excluded.disclaimer`,
      [
        crypto.randomUUID(),
        params.job.id,
        params.userId,
        JSON.stringify(params.report),
        md,
        disclaimer,
        params.job.createdAt,
      ]
    );
  }

  if (params.sourceDocuments?.length) {
    for (const doc of params.sourceDocuments) {
      const scopedDocId = doc.id.startsWith(`${params.job.id}:`)
        ? doc.id
        : `${params.job.id}:${doc.id}`;
      await execute(
        `INSERT INTO source_documents (
          id, job_id, provider, source_type, title, source_url, published_at, retrieved_at, content_hash, excerpt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT DO NOTHING`,
        [
          scopedDocId,
          params.job.id,
          doc.provider,
          doc.sourceType,
          doc.title,
          doc.sourceUrl,
          doc.publishedAt,
          doc.retrievedAt,
          doc.contentHash,
          doc.excerpt,
        ]
      );
    }
  }

  if (params.stageRuns?.length) {
    for (const st of params.stageRuns) {
      await execute(
        `INSERT INTO agent_runs (
          id, job_id, agent_name, status, input_summary_json, output_json, evidence_ids_json, warnings_json, started_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          output_json = excluded.output_json,
          evidence_ids_json = excluded.evidence_ids_json,
          warnings_json = excluded.warnings_json,
          completed_at = excluded.completed_at`,
        [
          st.id,
          params.job.id,
          st.agentName,
          st.status,
          JSON.stringify(st.inputSummary),
          JSON.stringify(st.outputJson),
          JSON.stringify(st.evidenceIds),
          JSON.stringify(st.warnings),
          st.startedAt,
          st.completedAt,
        ]
      );
    }
  }

  return params.job;
}

export async function deleteUserResearchJob(
  userId: string,
  jobId: string
): Promise<boolean> {
  const changes = await execute(
    "DELETE FROM research_jobs WHERE id = ? AND user_id = ?",
    [jobId, userId]
  );
  return changes > 0;
}

export async function countTodayUserResearchJobs(
  userId: string
): Promise<number> {
  const dayPrefix = new Date().toISOString().slice(0, 10);
  const row = await queryOne<{ cnt: number | string }>(
    "SELECT COUNT(*) as cnt FROM research_jobs WHERE user_id = ? AND created_at LIKE ?",
    [userId, `${dayPrefix}%`]
  );
  return Number(row?.cnt ?? 0);
}

export async function getUserProviderMode(
  userId: string
): Promise<ProviderMode> {
  const row = await queryOne<{ provider_mode: string }>(
    "SELECT provider_mode FROM user_settings WHERE user_id = ?",
    [userId]
  );
  return row?.provider_mode === "simulated" ? "simulated" : "auto";
}

export async function setUserProviderMode(
  userId: string,
  mode: ProviderMode
): Promise<ProviderMode> {
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO user_settings (user_id, provider_mode, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET provider_mode = excluded.provider_mode, updated_at = excluded.updated_at`,
    [userId, mode, now]
  );
  return mode;
}

export async function getCachedMarketPayload(
  cacheKey: string
): Promise<StockDetailPayload | null> {
  const redisHit = await getRedisJson<StockDetailPayload>(
    `stockmind:market:${cacheKey}`
  );
  if (redisHit) {
    return redisHit;
  }

  const row = await queryOne<{ payload_json: string; expires_at: string }>(
    "SELECT payload_json, expires_at FROM market_cache WHERE cache_key = ?",
    [cacheKey]
  );
  if (!row) return null;
  if (row.expires_at < new Date().toISOString()) {
    await execute("DELETE FROM market_cache WHERE cache_key = ?", [cacheKey]);
    return null;
  }

  try {
    const parsed = JSON.parse(row.payload_json) as StockDetailPayload;
    const ttlSeconds = Math.max(
      60,
      Math.round((new Date(row.expires_at).getTime() - Date.now()) / 1000)
    );
    await setRedisJson(`stockmind:market:${cacheKey}`, parsed, ttlSeconds);
    return parsed;
  } catch {
    return null;
  }
}

export async function setCachedMarketPayload(params: {
  cacheKey: string;
  symbol: string;
  timeframe: string;
  source: string;
  payload: StockDetailPayload;
  ttlMinutes?: number;
}): Promise<void> {
  const now = Date.now();
  const ttlMinutes = params.ttlMinutes ?? 15;
  const ttlMs = ttlMinutes * 60 * 1000;

  if (ttlMinutes > 0) {
    await setRedisJson(
      `stockmind:market:${params.cacheKey}`,
      params.payload,
      ttlMinutes * 60
    );
  }

  await execute(
    `INSERT INTO market_cache (cache_key, symbol, timeframe, source, payload_json, retrieved_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       source = excluded.source,
       payload_json = excluded.payload_json,
       retrieved_at = excluded.retrieved_at,
       expires_at = excluded.expires_at`,
    [
      params.cacheKey,
      params.symbol,
      params.timeframe,
      params.source,
      JSON.stringify(params.payload),
      new Date(now).toISOString(),
      new Date(now + ttlMs).toISOString(),
    ]
  );
}

export async function clearMarketCache(): Promise<number> {
  const [redisRemoved, dbRemoved] = await Promise.all([
    deleteRedisByPrefix("stockmind:market:"),
    execute("DELETE FROM market_cache"),
  ]);
  return Math.max(redisRemoved, dbRemoved);
}

export async function getProviderQuotaCount(provider: string): Promise<number> {
  const redisCount = await getRedisDailyQuota(provider);
  if (redisCount !== null) return redisCount;

  const usageDate = new Date().toISOString().slice(0, 10);
  const row = await queryOne<{ call_count: number | string }>(
    "SELECT call_count FROM provider_quota_usage WHERE usage_date = ? AND provider = ?",
    [usageDate, provider]
  );
  return Number(row?.call_count ?? 0);
}

export async function incrementProviderQuota(
  provider: string
): Promise<number> {
  const redisCount = await incrementRedisDailyQuota(provider);

  const usageDate = new Date().toISOString().slice(0, 10);
  await execute(
    `INSERT INTO provider_quota_usage (usage_date, provider, call_count)
     VALUES (?, ?, 1)
     ON CONFLICT(usage_date, provider) DO UPDATE SET call_count = provider_quota_usage.call_count + 1`,
    [usageDate, provider]
  );

  if (redisCount !== null) return redisCount;
  return getProviderQuotaCount(provider);
}

// ============================================================
// Intelligence Layer: Prediction Accountability & Scenarios
// ============================================================

export interface DbPredictionRow {
  id: string;
  user_id: string;
  job_id: string | null;
  symbol: string;
  baseline_price: number;
  signal_bias: string;
  composite_score: number;
  horizon_days: number;
  created_at: string;
  evaluated_at: string | null;
  actual_price: number | null;
  actual_return_pct: number | null;
  directional_hit: number | null;
}

export async function recordPredictionSnapshot(params: {
  userId: string;
  jobId: string | null;
  symbol: string;
  baselinePrice: number;
  signalBias: string;
  compositeScore: number;
  horizonDays?: number;
}): Promise<string> {
  const id = `pred_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO prediction_history (id, user_id, job_id, symbol, baseline_price, signal_bias, composite_score, horizon_days, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.userId,
      params.jobId,
      params.symbol.toUpperCase(),
      params.baselinePrice,
      params.signalBias,
      Math.round(params.compositeScore),
      params.horizonDays ?? 20,
      now,
    ]
  );
  return id;
}

export async function listUserPredictions(
  userId: string,
  limit = 100
): Promise<DbPredictionRow[]> {
  return queryAll<DbPredictionRow>(
    "SELECT * FROM prediction_history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    [userId, Math.min(200, Math.max(1, limit))]
  );
}

export async function updatePredictionEvaluation(params: {
  id: string;
  userId: string;
  actualPrice: number;
  actualReturnPct: number;
  directionalHit: boolean | null;
}): Promise<boolean> {
  const now = new Date().toISOString();
  const hitVal =
    params.directionalHit === null ? null : params.directionalHit ? 1 : 0;
  const changes = await execute(
    `UPDATE prediction_history
     SET evaluated_at = ?, actual_price = ?, actual_return_pct = ?, directional_hit = ?
     WHERE id = ? AND user_id = ?`,
    [now, params.actualPrice, params.actualReturnPct, hitVal, params.id, params.userId]
  );
  return changes > 0;
}

export interface DbScenarioRow {
  id: string;
  user_id: string;
  symbol: string;
  inputs_json: string;
  result_json: string;
  created_at: string;
}

export async function saveScenarioSimulation(params: {
  userId: string;
  symbol: string;
  inputs: Record<string, unknown>;
  result: Record<string, unknown>;
}): Promise<string> {
  const id = `scen_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO simulation_scenarios (id, user_id, symbol, inputs_json, result_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.userId,
      params.symbol.toUpperCase(),
      JSON.stringify(params.inputs),
      JSON.stringify(params.result),
      now,
    ]
  );
  return id;
}

export async function listUserScenarios(
  userId: string,
  limit = 20
): Promise<DbScenarioRow[]> {
  return queryAll<DbScenarioRow>(
    "SELECT * FROM simulation_scenarios WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    [userId, Math.min(100, Math.max(1, limit))]
  );
}

// ============================================================
// Research Copilot Conversation History
// ============================================================

export interface DbAssistantMessageRow {
  id: string;
  user_id: string;
  symbol: string | null;
  role: "user" | "assistant";
  intent: string | null;
  content: string;
  engine: string | null;
  evidence_ids_json: string | null;
  created_at: string;
}

export async function saveAssistantMessage(params: {
  userId: string;
  symbol: string | null;
  role: "user" | "assistant";
  intent?: string | null;
  content: string;
  engine?: string | null;
  evidenceIds?: string[];
}): Promise<string> {
  const id = `msg_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO assistant_messages (id, user_id, symbol, role, intent, content, engine, evidence_ids_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.userId,
      params.symbol ? params.symbol.toUpperCase() : null,
      params.role,
      params.intent ?? null,
      params.content,
      params.engine ?? null,
      JSON.stringify(params.evidenceIds ?? []),
      now,
    ]
  );
  return id;
}

export async function listAssistantMessages(
  userId: string,
  symbol?: string | null,
  limit = 40
): Promise<DbAssistantMessageRow[]> {
  if (symbol?.trim()) {
    return queryAll<DbAssistantMessageRow>(
      "SELECT * FROM assistant_messages WHERE user_id = ? AND symbol = ? ORDER BY created_at ASC LIMIT ?",
      [userId, symbol.trim().toUpperCase(), Math.min(100, Math.max(1, limit))]
    );
  }
  return queryAll<DbAssistantMessageRow>(
    "SELECT * FROM assistant_messages WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    [userId, Math.min(100, Math.max(1, limit))]
  );
}

export async function clearAssistantMessages(
  userId: string,
  symbol?: string | null
): Promise<number> {
  if (symbol?.trim()) {
    return execute(
      "DELETE FROM assistant_messages WHERE user_id = ? AND symbol = ?",
      [userId, symbol.trim().toUpperCase()]
    );
  }
  return execute("DELETE FROM assistant_messages WHERE user_id = ?", [userId]);
}

// ============================================================
// Telemetry & Admin Governance Queries
// ============================================================

export async function recordTelemetryRun(params: {
  jobId: string | null;
  symbol: string;
  engine: string;
  model: string;
  wallTimeMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  cacheHit: boolean;
  retriesUsed: number;
  llmCalls: number;
  fallbackCalls: number;
  status: string;
}): Promise<void> {
  const id = `tel_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO telemetry_runs (id, job_id, symbol, engine, model, wall_time_ms, input_tokens, output_tokens, estimated_cost_usd, cache_hit, retries_used, llm_calls, fallback_calls, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.jobId,
      params.symbol.toUpperCase(),
      params.engine,
      params.model,
      params.wallTimeMs,
      Math.round(params.inputTokens),
      Math.round(params.outputTokens),
      params.estimatedCostUsd,
      params.cacheHit ? 1 : 0,
      Math.round(params.retriesUsed),
      Math.round(params.llmCalls),
      Math.round(params.fallbackCalls),
      params.status,
      now,
    ]
  );
}

export async function listRecentTelemetryRuns(limit = 50): Promise<
  Array<{
    id: string;
    jobId: string | null;
    symbol: string;
    engine: string;
    model: string;
    wallTimeMs: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    cacheHit: boolean;
    retriesUsed: number;
    llmCalls: number;
    fallbackCalls: number;
    status: string;
    createdAt: string;
  }>
> {
  const rows = await queryAll<{
    id: string;
    job_id: string | null;
    symbol: string;
    engine: string;
    model: string;
    wall_time_ms: number;
    input_tokens: number;
    output_tokens: number;
    estimated_cost_usd: number;
    cache_hit: number;
    retries_used: number;
    llm_calls: number;
    fallback_calls: number;
    status: string;
    created_at: string;
  }>(
    "SELECT * FROM telemetry_runs ORDER BY created_at DESC LIMIT ?",
    [Math.min(200, Math.max(1, limit))]
  );
  return rows.map((r) => ({
    id: r.id,
    jobId: r.job_id,
    symbol: r.symbol,
    engine: r.engine,
    model: r.model,
    wallTimeMs: Number(r.wall_time_ms),
    inputTokens: Number(r.input_tokens),
    outputTokens: Number(r.output_tokens),
    estimatedCostUsd: Number(r.estimated_cost_usd),
    cacheHit: Number(r.cache_hit) === 1,
    retriesUsed: Number(r.retries_used),
    llmCalls: Number(r.llm_calls),
    fallbackCalls: Number(r.fallback_calls),
    status: r.status,
    createdAt: r.created_at,
  }));
}

export async function listAppliedMigrations(): Promise<
  Array<{ version: string; description: string; applied_at: string }>
> {
  return queryAll<{ version: string; description: string; applied_at: string }>(
    "SELECT version, description, applied_at FROM schema_migrations ORDER BY version ASC"
  );
}

export async function getAdminOverviewStats(): Promise<{
  databaseKind: "postgres" | "sqlite";
  counts: Record<string, number>;
  migrations: Array<{ version: string; description: string; applied_at: string }>;
  quotasToday: Array<{ provider: string; call_count: number }>;
  topTickers: Array<{ symbol: string; count: number }>;
}> {
  const safeCount = async (table: string): Promise<number> => {
    const allowed = new Set([
      "users",
      "sessions",
      "research_jobs",
      "research_reports",
      "source_documents",
      "saved_stocks",
      "prediction_history",
      "simulation_scenarios",
      "assistant_messages",
      "telemetry_runs",
      "audit_logs",
      "research_job_queue",
      "research_snapshots",
      "evidence_claims",
      "alert_rules",
      "alert_events",
      "portfolios",
      "portfolio_holdings",
      "backtest_runs",
      "corporate_events",
    ]);
    if (!allowed.has(table)) return 0;
    const row = await queryOne<{ cnt: number | string }>(
      `SELECT COUNT(*) as cnt FROM ${table}`
    );
    return Number(row?.cnt ?? 0);
  };

  const today = new Date().toISOString().slice(0, 10);
  const [
    users,
    sessions,
    research_jobs,
    research_reports,
    source_documents,
    saved_stocks,
    prediction_history,
    simulation_scenarios,
    assistant_messages,
    telemetry_runs,
    audit_logs,
    research_job_queue,
    research_snapshots,
    evidence_claims,
    alert_rules,
    alert_events,
    portfolios,
    portfolio_holdings,
    backtest_runs,
    corporate_events,
    migrations,
    quotasToday,
    topTickers,
  ] = await Promise.all([
    safeCount("users"),
    safeCount("sessions"),
    safeCount("research_jobs"),
    safeCount("research_reports"),
    safeCount("source_documents"),
    safeCount("saved_stocks"),
    safeCount("prediction_history"),
    safeCount("simulation_scenarios"),
    safeCount("assistant_messages"),
    safeCount("telemetry_runs"),
    safeCount("audit_logs"),
    safeCount("research_job_queue"),
    safeCount("research_snapshots"),
    safeCount("evidence_claims"),
    safeCount("alert_rules"),
    safeCount("alert_events"),
    safeCount("portfolios"),
    safeCount("portfolio_holdings"),
    safeCount("backtest_runs"),
    safeCount("corporate_events"),
    listAppliedMigrations(),
    queryAll<{ provider: string; call_count: number | string }>(
      "SELECT provider, call_count FROM provider_quota_usage WHERE usage_date = ?",
      [today]
    ),
    queryAll<{ symbol: string; cnt: number | string }>(
      "SELECT symbol, COUNT(*) as cnt FROM research_jobs GROUP BY symbol ORDER BY cnt DESC LIMIT 10"
    ),
  ]);

  return {
    databaseKind: isPostgresConfigured() ? "postgres" : "sqlite",
    counts: {
      users,
      sessions,
      research_jobs,
      research_reports,
      source_documents,
      saved_stocks,
      prediction_history,
      simulation_scenarios,
      assistant_messages,
      telemetry_runs,
      audit_logs,
      research_job_queue,
      research_snapshots,
      evidence_claims,
      alert_rules,
      alert_events,
      portfolios,
      portfolio_holdings,
      backtest_runs,
      corporate_events,
    },
    migrations,
    quotasToday: quotasToday.map((q) => ({
      provider: q.provider,
      call_count: Number(q.call_count),
    })),
    topTickers: topTickers.map((t) => ({
      symbol: t.symbol,
      count: Number(t.cnt),
    })),
  };
}

// ============================================================
// Single-Use Password Reset Tokens
// ============================================================

export async function createPasswordResetToken(params: {
  userId: string;
  tokenHash: string;
  ttlMinutes?: number;
}): Promise<{ id: string; expiresAt: string }> {
  const id = `prt_${crypto.randomBytes(6).toString("hex")}`;
  const now = Date.now();
  const expiresAt = new Date(now + (params.ttlMinutes ?? 30) * 60 * 1000).toISOString();

  await execute(
    "UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
    [new Date(now).toISOString(), params.userId]
  );

  await execute(
    `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [id, params.userId, params.tokenHash, expiresAt, new Date(now).toISOString()]
  );
  return { id, expiresAt };
}

export async function consumePasswordResetToken(params: {
  tokenHash: string;
  newPasswordHash: string;
}): Promise<{ ok: true; userId: string } | { ok: false; reason: string }> {
  const nowIso = new Date().toISOString();
  const row = await queryOne<{
    id: string;
    user_id: string;
    expires_at: string;
    used_at: string | null;
  }>(
    "SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?",
    [params.tokenHash]
  );
  if (!row) return { ok: false, reason: "Invalid or expired reset token." };
  if (row.used_at) return { ok: false, reason: "Reset token has already been used." };
  if (row.expires_at < nowIso) return { ok: false, reason: "Reset token has expired." };

  const consumed = await execute(
    "UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL",
    [nowIso, row.id]
  );
  if (consumed === 0) {
    return { ok: false, reason: "Reset token has already been used." };
  }

  await execute("UPDATE users SET password_hash = ? WHERE id = ?", [
    params.newPasswordHash,
    row.user_id,
  ]);
  await revokeAllUserSessions(row.user_id);
  return { ok: true, userId: row.user_id };
}

// ============================================================
// Reversible Migrations Helper (005–008)
// ============================================================

export async function rollbackMigration(version: string): Promise<boolean> {
  const mig = getMigrationByVersion(version);
  if (!mig) return false;
  if (isPostgresConfigured()) {
    const pool = await getPgPool();
    await pool.query(mig.postgresDown);
    await pool.query("DELETE FROM schema_migrations WHERE version = $1", [version]);
    return true;
  }
  const db = getSqliteDb();
  db.exec(mig.sqliteDown);
  db.prepare("DELETE FROM schema_migrations WHERE version = ?").run(version);
  return true;
}

export async function reapplyMigration(version: string): Promise<boolean> {
  const mig = getMigrationByVersion(version);
  if (!mig) return false;
  const nowIso = new Date().toISOString();
  if (isPostgresConfigured()) {
    const pool = await getPgPool();
    await pool.query(mig.postgresUp);
    await pool.query(
      "INSERT INTO schema_migrations (version, description, applied_at) VALUES ($1, $2, $3) ON CONFLICT (version) DO NOTHING",
      [mig.version, mig.description, nowIso]
    );
    return true;
  }
  const db = getSqliteDb();
  db.exec(mig.sqliteUp);
  db.prepare(
    "INSERT OR IGNORE INTO schema_migrations (version, description, applied_at) VALUES (?, ?, ?)"
  ).run(mig.version, mig.description, nowIso);
  return true;
}

// ============================================================
// Shared Research Snapshots & Persistent Job Queue
// ============================================================

export type QueueJobStatus =
  | "QUEUED"
  | "RUNNING"
  | "RETRYING"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED"
  | "ARCHIVED";

export interface DbSnapshotRow {
  id: string;
  symbol: string;
  timeframe: string;
  provider: string;
  currency: string;
  exchange: string;
  adjusted_status: string;
  data_as_of: string;
  snapshot_hash: string;
  payload_json: string;
  fallback_used: number;
  fallback_reason: string | null;
  created_at: string;
}

export interface DbJobQueueRow {
  job_id: string;
  user_id: string;
  symbol: string;
  timeframe: string;
  question: string | null;
  include_filings: number;
  mode: string;
  idempotency_key: string | null;
  status: QueueJobStatus;
  snapshot_id: string | null;
  completed_stages_json: string;
  attempts: number;
  max_attempts: number;
  recovery_attempts: number;
  last_error: string | null;
  locked_at: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export async function saveResearchSnapshot(params: {
  symbol: string;
  timeframe: string;
  payload: StockDetailPayload;
  fallbackUsed?: boolean;
  fallbackReason?: string | null;
}): Promise<{ id: string; snapshotHash: string }> {
  const payloadJson = JSON.stringify(params.payload);
  const snapshotHash = crypto.createHash("sha256").update(payloadJson).digest("hex");
  const id = `snap_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO research_snapshots (id, symbol, timeframe, provider, currency, exchange, adjusted_status, data_as_of, snapshot_hash, payload_json, fallback_used, fallback_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'adjusted', ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.symbol.toUpperCase(),
      params.timeframe,
      params.payload.source,
      params.payload.quote.currency,
      params.payload.quote.exchange,
      params.payload.dataQuality?.dataAsOf ?? params.payload.quote.updatedAt.slice(0, 10),
      snapshotHash,
      payloadJson,
      params.fallbackUsed || params.payload.source === "simulated" ? 1 : 0,
      params.fallbackReason ?? null,
      now,
    ]
  );
  return { id, snapshotHash };
}

export async function getResearchSnapshotById(id: string): Promise<DbSnapshotRow | null> {
  return queryOne<DbSnapshotRow>("SELECT * FROM research_snapshots WHERE id = ?", [id]);
}

export async function countResearchSnapshots(): Promise<number> {
  const row = await queryOne<{ cnt: number | string }>(
    "SELECT COUNT(*) as cnt FROM research_snapshots"
  );
  return Number(row?.cnt ?? 0);
}

export async function createQueuedJob(params: {
  jobId: string;
  userId: string;
  symbol: string;
  timeframe: string;
  question?: string | null;
  includeFilings: boolean;
  mode: string;
  idempotencyKey?: string | null;
  maxAttempts?: number;
}): Promise<DbJobQueueRow> {
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO research_job_queue (job_id, user_id, symbol, timeframe, question, include_filings, mode, idempotency_key, status, completed_stages_json, attempts, max_attempts, recovery_attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED', '[]', 0, ?, 0, ?, ?)`,
    [
      params.jobId,
      params.userId,
      params.symbol.toUpperCase(),
      params.timeframe,
      params.question ?? null,
      params.includeFilings ? 1 : 0,
      params.mode,
      params.idempotencyKey ?? null,
      params.maxAttempts ?? 3,
      now,
      now,
    ]
  );
  return (await getQueuedJobForUser(params.userId, params.jobId))!;
}

export async function getQueuedJobByIdempotencyKey(
  userId: string,
  idempotencyKey: string
): Promise<DbJobQueueRow | null> {
  return queryOne<DbJobQueueRow>(
    "SELECT * FROM research_job_queue WHERE user_id = ? AND idempotency_key = ?",
    [userId, idempotencyKey]
  );
}

export async function getQueuedJobForUser(
  userId: string,
  jobId: string
): Promise<DbJobQueueRow | null> {
  return queryOne<DbJobQueueRow>(
    "SELECT * FROM research_job_queue WHERE user_id = ? AND job_id = ?",
    [userId, jobId]
  );
}

export async function listUserQueuedJobs(
  userId: string,
  limit = 30
): Promise<DbJobQueueRow[]> {
  return queryAll<DbJobQueueRow>(
    "SELECT * FROM research_job_queue WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    [userId, Math.min(100, Math.max(1, limit))]
  );
}

export async function updateQueuedJobState(params: {
  jobId: string;
  userId: string;
  status: QueueJobStatus;
  snapshotId?: string | null;
  completedStages?: string[];
  attempts?: number;
  recoveryAttempts?: number;
  lastError?: string | null;
  completedAt?: string | null;
}): Promise<boolean> {
  const now = new Date().toISOString();
  const sets: string[] = ["status = ?", "updated_at = ?"];
  const vals: unknown[] = [params.status, now];

  if (params.snapshotId !== undefined) {
    sets.push("snapshot_id = ?");
    vals.push(params.snapshotId);
  }
  if (params.completedStages !== undefined) {
    sets.push("completed_stages_json = ?");
    vals.push(JSON.stringify(params.completedStages));
  }
  if (params.attempts !== undefined) {
    sets.push("attempts = ?");
    vals.push(params.attempts);
  }
  if (params.recoveryAttempts !== undefined) {
    sets.push("recovery_attempts = ?");
    vals.push(params.recoveryAttempts);
  }
  if (params.lastError !== undefined) {
    sets.push("last_error = ?");
    vals.push(params.lastError);
  }
  if (params.completedAt !== undefined) {
    sets.push("completed_at = ?");
    vals.push(params.completedAt);
  }
  vals.push(params.jobId, params.userId);
  const changed = await execute(
    `UPDATE research_job_queue SET ${sets.join(", ")} WHERE job_id = ? AND user_id = ?`,
    vals
  );
  return changed > 0;
}

// ============================================================
// Claim-Level Evidence Explorer Persistence
// ============================================================

export interface DbEvidenceClaimRow {
  id: string;
  job_id: string;
  user_id: string;
  symbol: string;
  agent_name: string;
  statement: string;
  metric_key: string | null;
  supporting_value: string | null;
  calculation_formula: string | null;
  reporting_period: string | null;
  verification_status: string;
  supporting_source_ids_json: string;
  contradicting_source_ids_json: string;
  semantic_audit_score: number;
  audit_note: string | null;
  created_at: string;
}

export async function saveEvidenceClaims(
  userId: string,
  claims: Array<{
    id: string;
    jobId: string;
    symbol: string;
    agentName: string;
    statement: string;
    metricKey: string | null;
    supportingValue: string | null;
    calculationFormula: string | null;
    reportingPeriod: string | null;
    verificationStatus: string;
    supportingSourceIds: string[];
    contradictingSourceIds: string[];
    semanticAuditScore: number;
    auditNote: string;
  }>
): Promise<void> {
  const now = new Date().toISOString();
  for (const c of claims) {
    const pk = `${c.jobId}_${c.id}`;
    await execute(
      `INSERT INTO evidence_claims (id, job_id, user_id, symbol, agent_name, statement, metric_key, supporting_value, calculation_formula, reporting_period, verification_status, supporting_source_ids_json, contradicting_source_ids_json, semantic_audit_score, audit_note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         statement = excluded.statement,
         verification_status = excluded.verification_status,
         semantic_audit_score = excluded.semantic_audit_score,
         audit_note = excluded.audit_note`,
      [
        pk,
        c.jobId,
        userId,
        c.symbol.toUpperCase(),
        c.agentName,
        c.statement,
        c.metricKey,
        c.supportingValue,
        c.calculationFormula,
        c.reportingPeriod,
        c.verificationStatus,
        JSON.stringify(c.supportingSourceIds),
        JSON.stringify(c.contradictingSourceIds),
        c.semanticAuditScore,
        c.auditNote,
        now,
      ]
    );
  }
}

export async function listEvidenceClaimsForJob(
  userId: string,
  jobId: string
): Promise<DbEvidenceClaimRow[]> {
  return queryAll<DbEvidenceClaimRow>(
    "SELECT * FROM evidence_claims WHERE user_id = ? AND job_id = ? ORDER BY id ASC",
    [userId, jobId]
  );
}

// ============================================================
// Continuous Alerts Centre Persistence
// ============================================================

export interface DbAlertRuleRow {
  id: string;
  user_id: string;
  symbol: string;
  rule_type: string;
  threshold: number;
  channel: string;
  enabled: number;
  last_triggered_at: string | null;
  created_at: string;
}

export interface DbAlertEventRow {
  id: string;
  rule_id: string | null;
  user_id: string;
  symbol: string;
  severity: string;
  title: string;
  detail: string;
  read_at: string | null;
  created_at: string;
}

export async function createAlertRule(params: {
  userId: string;
  symbol: string;
  ruleType: string;
  threshold: number;
  channel?: string;
}): Promise<string> {
  const id = `alr_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO alert_rules (id, user_id, symbol, rule_type, threshold, channel, enabled, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
    [id, params.userId, params.symbol.toUpperCase(), params.ruleType, params.threshold, params.channel ?? "in_app", now]
  );
  return id;
}

export async function listUserAlertRules(userId: string): Promise<DbAlertRuleRow[]> {
  return queryAll<DbAlertRuleRow>(
    "SELECT * FROM alert_rules WHERE user_id = ? ORDER BY created_at DESC LIMIT 100",
    [userId]
  );
}

export async function deleteAlertRule(userId: string, id: string): Promise<boolean> {
  return (await execute("DELETE FROM alert_rules WHERE user_id = ? AND id = ?", [userId, id])) > 0;
}

export async function recordAlertEvent(params: {
  ruleId: string | null;
  userId: string;
  symbol: string;
  severity: string;
  title: string;
  detail: string;
}): Promise<string> {
  const id = `ale_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO alert_events (id, rule_id, user_id, symbol, severity, title, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, params.ruleId, params.userId, params.symbol.toUpperCase(), params.severity, params.title, params.detail, now]
  );
  if (params.ruleId) {
    await execute("UPDATE alert_rules SET last_triggered_at = ? WHERE id = ? AND user_id = ?", [
      now,
      params.ruleId,
      params.userId,
    ]);
  }
  return id;
}

export async function listUserAlertEvents(userId: string, limit = 50): Promise<DbAlertEventRow[]> {
  return queryAll<DbAlertEventRow>(
    "SELECT * FROM alert_events WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    [userId, Math.min(100, Math.max(1, limit))]
  );
}

export async function markAlertEventRead(userId: string, id: string): Promise<boolean> {
  return (
    (await execute("UPDATE alert_events SET read_at = ? WHERE user_id = ? AND id = ?", [
      new Date().toISOString(),
      userId,
      id,
    ])) > 0
  );
}

// ============================================================
// Multi-Portfolio Virtual Holdings & Backtest Runs
// ============================================================

export interface DbPortfolioRow {
  id: string;
  user_id: string;
  name: string;
  base_currency: string;
  created_at: string;
}

export interface DbPortfolioHoldingRow {
  id: string;
  portfolio_id: string;
  user_id: string;
  symbol: string;
  name: string;
  sector: string;
  currency: string;
  shares: number;
  avg_cost: number;
  added_at: string;
}

export async function createPortfolio(params: {
  userId: string;
  name: string;
  baseCurrency?: string;
}): Promise<string> {
  const id = `pf_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  await execute(
    "INSERT INTO portfolios (id, user_id, name, base_currency, created_at) VALUES (?, ?, ?, ?, ?)",
    [id, params.userId, params.name.trim().slice(0, 80), params.baseCurrency ?? "USD", now]
  );
  return id;
}

export async function listUserPortfolios(userId: string): Promise<DbPortfolioRow[]> {
  return queryAll<DbPortfolioRow>(
    "SELECT * FROM portfolios WHERE user_id = ? ORDER BY created_at DESC",
    [userId]
  );
}

export async function upsertPortfolioHolding(params: {
  portfolioId: string;
  userId: string;
  symbol: string;
  name: string;
  sector: string;
  currency: string;
  shares: number;
  avgCost: number;
}): Promise<string> {
  const owner = await queryOne<{ id: string }>(
    "SELECT id FROM portfolios WHERE id = ? AND user_id = ?",
    [params.portfolioId, params.userId]
  );
  if (!owner) {
    throw new Error("Portfolio not found.");
  }
  const id = `ph_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO portfolio_holdings (id, portfolio_id, user_id, symbol, name, sector, currency, shares, avg_cost, added_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(portfolio_id, symbol) DO UPDATE SET
       shares = excluded.shares,
       avg_cost = excluded.avg_cost,
       name = excluded.name,
       sector = excluded.sector`,
    [
      id,
      params.portfolioId,
      params.userId,
      params.symbol.toUpperCase(),
      params.name,
      params.sector || "Other",
      params.currency || "USD",
      params.shares,
      params.avgCost,
      now,
    ]
  );
  return id;
}

export async function listPortfolioHoldings(
  userId: string,
  portfolioId: string
): Promise<DbPortfolioHoldingRow[]> {
  return queryAll<DbPortfolioHoldingRow>(
    "SELECT * FROM portfolio_holdings WHERE user_id = ? AND portfolio_id = ? ORDER BY symbol ASC",
    [userId, portfolioId]
  );
}

export async function deletePortfolioHolding(
  userId: string,
  portfolioId: string,
  symbol: string
): Promise<boolean> {
  return (
    (await execute(
      "DELETE FROM portfolio_holdings WHERE user_id = ? AND portfolio_id = ? AND symbol = ?",
      [userId, portfolioId, symbol.toUpperCase()]
    )) > 0
  );
}

export async function saveBacktestRun(params: {
  userId: string;
  symbol: string;
  strategy: string;
  params: Record<string, unknown>;
  metrics: Record<string, unknown>;
}): Promise<string> {
  const id = `bt_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  await execute(
    "INSERT INTO backtest_runs (id, user_id, symbol, strategy, params_json, metrics_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [id, params.userId, params.symbol.toUpperCase(), params.strategy, JSON.stringify(params.params), JSON.stringify(params.metrics), now]
  );
  return id;
}

export async function listUserBacktestRuns(userId: string, limit = 20): Promise<
  Array<{
    id: string;
    symbol: string;
    strategy: string;
    params: Record<string, unknown>;
    metrics: Record<string, unknown>;
    createdAt: string;
  }>
> {
  const rows = await queryAll<{
    id: string;
    symbol: string;
    strategy: string;
    params_json: string;
    metrics_json: string;
    created_at: string;
  }>(
    "SELECT * FROM backtest_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    [userId, Math.min(50, Math.max(1, limit))]
  );
  return rows.map((r) => ({
    id: r.id,
    symbol: r.symbol,
    strategy: r.strategy,
    params: JSON.parse(r.params_json),
    metrics: JSON.parse(r.metrics_json),
    createdAt: r.created_at,
  }));
}

export async function saveCorporateEvents(
  events: Array<{
    id: string;
    symbol: string;
    category: string;
    title: string;
    eventDate: string;
    impactedMetric: string;
    sourceUrl: string;
    sourceProvider: string;
  }>
): Promise<void> {
  const now = new Date().toISOString();
  for (const ev of events) {
    await execute(
      `INSERT INTO corporate_events (id, symbol, category, title, event_date, impacted_metric, source_url, source_provider, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`,
      [ev.id, ev.symbol.toUpperCase(), ev.category, ev.title, ev.eventDate, ev.impactedMetric, ev.sourceUrl, ev.sourceProvider, now]
    );
  }
}

export async function listCorporateEvents(symbol: string, limit = 20) {
  return queryAll<{
    id: string;
    symbol: string;
    category: string;
    title: string;
    event_date: string;
    impacted_metric: string | null;
    source_url: string | null;
    source_provider: string;
  }>(
    "SELECT id, symbol, category, title, event_date, impacted_metric, source_url, source_provider FROM corporate_events WHERE symbol = ? ORDER BY event_date DESC LIMIT ?",
    [symbol.toUpperCase(), Math.min(50, Math.max(1, limit))]
  );
}
