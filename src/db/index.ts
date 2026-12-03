import { Pool } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema';

export type GoverdocDatabase = NodePgDatabase<typeof schema>;

declare global {
  var __goverdocPgPool: Pool | undefined;
  var __goverdocDrizzleDb: GoverdocDatabase | undefined;
  var __goverdocDbInitPromise: Promise<void> | undefined;
}

export function isDatabaseConfigured(): boolean {
  return Boolean((process.env.DATABASE_URL || '').trim());
}

export function getPgPool(): Pool {
  const url = (process.env.DATABASE_URL || '').trim();
  if (!url) {
    throw new Error('DATABASE_URL não configurada.');
  }
  if (!globalThis.__goverdocPgPool) {
    globalThis.__goverdocPgPool = new Pool({
      connectionString: url,
      max: 15,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalThis.__goverdocPgPool;
}

export function getDb(): GoverdocDatabase {
  if (!globalThis.__goverdocDrizzleDb) {
    globalThis.__goverdocDrizzleDb = drizzle(getPgPool(), { schema });
  }
  return globalThis.__goverdocDrizzleDb;
}

export async function ensureDatabaseReady(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (!globalThis.__goverdocDbInitPromise) {
    globalThis.__goverdocDbInitPromise = (async () => {
      const pool = getPgPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS app_users (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          role TEXT NOT NULL,
          active BOOLEAN NOT NULL DEFAULT TRUE,
          must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
          password_hash TEXT NOT NULL,
          totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
          totp_secret TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS totp_secret TEXT;

        CREATE TABLE IF NOT EXISTS app_state (
          key TEXT PRIMARY KEY,
          payload JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS migrations_kanban (
          id TEXT PRIMARY KEY,
          connection_id TEXT NOT NULL,
          documento_flex_id TEXT NOT NULL,
          documento_html5_id TEXT,
          status TEXT NOT NULL,
          complexidade TEXT NOT NULL,
          payload JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_migrations_kanban_conn ON migrations_kanban (connection_id);
        CREATE INDEX IF NOT EXISTS idx_migrations_kanban_status ON migrations_kanban (status);

        CREATE TABLE IF NOT EXISTS bi_dependencies (
          id TEXT PRIMARY KEY,
          nome TEXT NOT NULL,
          tipo TEXT NOT NULL,
          ferramenta TEXT NOT NULL,
          criticidade TEXT NOT NULL,
          responsavel TEXT NOT NULL,
          payload JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_bi_dependencies_tipo ON bi_dependencies (tipo);

        CREATE TABLE IF NOT EXISTS similarity_audit_results (
          id BIGSERIAL PRIMARY KEY,
          connection_id TEXT NOT NULL,
          engine TEXT NOT NULL,
          cd_atendimento BIGINT NOT NULL,
          cd_documento INTEGER NOT NULL,
          ds_documento TEXT,
          identificador_filtro TEXT NOT NULL,
          dh_fechamento TIMESTAMPTZ NOT NULL,
          cd_prestador INTEGER,
          nm_prestador TEXT,
          cd_empresa INTEGER,
          nm_empresa TEXT,
          leito TEXT,
          unidade TEXT,
          grau_similaridade DOUBLE PRECISION NOT NULL,
          dt_processamento TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_sim_audit_lookup
          ON similarity_audit_results (connection_id, cd_documento, identificador_filtro, dh_fechamento);
        CREATE INDEX IF NOT EXISTS idx_sim_audit_empresa
          ON similarity_audit_results (cd_empresa);

        CREATE TABLE IF NOT EXISTS lgpd_audit_logs (
          id BIGSERIAL PRIMARY KEY,
          user_id TEXT,
          username TEXT NOT NULL,
          role TEXT,
          ip_address TEXT,
          action TEXT NOT NULL,
          resource_type TEXT,
          resource_ref TEXT,
          reason TEXT,
          metadata JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_lgpd_audit_created ON lgpd_audit_logs (created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_lgpd_audit_action ON lgpd_audit_logs (action);
        CREATE INDEX IF NOT EXISTS idx_lgpd_audit_username ON lgpd_audit_logs (username);
      `);
    })().catch((err) => {
      globalThis.__goverdocDbInitPromise = undefined;
      throw err;
    });
  }
  await globalThis.__goverdocDbInitPromise;
}

export * from './schema';
