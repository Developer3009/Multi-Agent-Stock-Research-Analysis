import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { Pool } from "pg";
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
  `);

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
    const adminEmail = (
      process.env.APP_ADMIN_EMAIL?.trim() || "divyeshlaptopa15@gmail.com"
    ).toLowerCase();
    db.prepare(
      "UPDATE users SET role = 'admin' WHERE lower(email) = lower(?) AND password_hash IS NOT NULL"
    ).run(adminEmail);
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
  const roleColCheck = await pool.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'role'`
  );
  const usersMissingRoleBefore = (roleColCheck.rowCount ?? 0) === 0;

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
  `);

  if (usersMissingRoleBefore) {
    const adminEmail = (
      process.env.APP_ADMIN_EMAIL?.trim() || "divyeshlaptopa15@gmail.com"
    ).toLowerCase();
    await pool.query(
      "UPDATE users SET role = 'admin' WHERE lower(email) = lower($1) AND password_hash IS NOT NULL",
      [adminEmail]
    );
  }
}

function getSqliteDb(): DatabaseSync {
  const targetPath = resolveSqlitePath();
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
  const adminEmail = (
    process.env.APP_ADMIN_EMAIL?.trim() || "divyeshlaptopa15@gmail.com"
  ).toLowerCase();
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

export async function syncAdminRoleForVerifiedPasswordAccount(
  userId: string,
  email: string
): Promise<DbUserRow | null> {
  const targetRole = resolveUserRole(email);
  if (targetRole === "admin") {
    await execute(
      "UPDATE users SET role = 'admin' WHERE id = ? AND password_hash IS NOT NULL AND role != 'admin'",
      [userId]
    );
  }
  return findUserById(userId);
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
    id: r.id,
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
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      await execute(
        `INSERT INTO source_documents (
          id, job_id, provider, source_type, title, source_url, published_at, retrieved_at, content_hash, excerpt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(job_id, source_url) DO NOTHING`,
        [
          doc.id,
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
