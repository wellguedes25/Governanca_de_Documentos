import crypto from 'crypto';
import { Pool } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema';
import { hashPassword } from '@/lib/crypto';

export type AdminDatabase = NodePgDatabase<typeof schema>;

declare global {
  var __goverdocAdminPgPool: Pool | undefined;
  var __goverdocAdminDrizzleDb: AdminDatabase | undefined;
  var __goverdocAdminInitPromise: Promise<void> | undefined;
}

export function getPgPool(): Pool {
  const url = (process.env.DATABASE_URL || '').trim();
  if (!url) {
    throw new Error('DATABASE_URL não configurada no Goverdoc Admin.');
  }
  if (!globalThis.__goverdocAdminPgPool) {
    globalThis.__goverdocAdminPgPool = new Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalThis.__goverdocAdminPgPool;
}

export function getDb(): AdminDatabase {
  if (!globalThis.__goverdocAdminDrizzleDb) {
    globalThis.__goverdocAdminDrizzleDb = drizzle(getPgPool(), { schema });
  }
  return globalThis.__goverdocAdminDrizzleDb;
}

export async function ensureAdminDatabaseReady(): Promise<void> {
  if (!globalThis.__goverdocAdminInitPromise) {
    globalThis.__goverdocAdminInitPromise = (async () => {
      const pool = getPgPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS admin_users (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          email TEXT,
          role TEXT NOT NULL,
          active BOOLEAN NOT NULL DEFAULT TRUE,
          must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
          password_hash TEXT NOT NULL,
          totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
          totp_secret TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS customers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          trade_name TEXT,
          cnpj TEXT NOT NULL UNIQUE,
          contact_name TEXT,
          contact_email TEXT,
          contact_phone TEXT,
          oracle_version TEXT NOT NULL DEFAULT '19c',
          mv_version TEXT NOT NULL DEFAULT 'Editor 3.0',
          status TEXT NOT NULL DEFAULT 'LEAD',
          notes TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_customers_status ON customers (status);

        CREATE TABLE IF NOT EXISTS licenses (
          id TEXT PRIMARY KEY,
          license_id TEXT NOT NULL UNIQUE,
          customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
          license_type TEXT NOT NULL,
          tier TEXT NOT NULL,
          max_hospitals INTEGER NOT NULL DEFAULT 1,
          features JSONB NOT NULL,
          issued_at TIMESTAMPTZ NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          grace_period_days INTEGER NOT NULL DEFAULT 15,
          token TEXT NOT NULL,
          revoked_at TIMESTAMPTZ,
          revoke_reason TEXT,
          issued_by TEXT NOT NULL,
          notes TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_licenses_customer ON licenses (customer_id);
        CREATE INDEX IF NOT EXISTS idx_licenses_expires_at ON licenses (expires_at);

        CREATE TABLE IF NOT EXISTS releases (
          id TEXT PRIMARY KEY,
          tag TEXT NOT NULL UNIQUE,
          image_ref TEXT NOT NULL,
          notes TEXT,
          is_default BOOLEAN NOT NULL DEFAULT FALSE,
          created_by TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS ghcr_tokens (
          id TEXT PRIMARY KEY,
          label TEXT NOT NULL,
          registry_user TEXT NOT NULL,
          encrypted_token TEXT NOT NULL,
          token_preview TEXT NOT NULL,
          customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
          expires_at TIMESTAMPTZ,
          active BOOLEAN NOT NULL DEFAULT TRUE,
          created_by TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS admin_audit_logs (
          id BIGSERIAL PRIMARY KEY,
          actor_username TEXT NOT NULL,
          actor_role TEXT NOT NULL,
          action TEXT NOT NULL,
          target_type TEXT NOT NULL,
          target_id TEXT,
          details JSONB,
          ip_address TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs (created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_logs (actor_username);
      `);

      // Seed usuário inicial admin se tabela estiver vazia
      const userCountRes = await pool.query<{ total: string }>('SELECT COUNT(*)::text AS total FROM admin_users');
      if (Number(userCountRes.rows[0]?.total || 0) === 0) {
        const envPassword = (process.env.DEFAULT_ADMIN_PASSWORD || '').trim();
        const generated = !envPassword;
        const initialPassword =
          envPassword || `${crypto.randomBytes(6).toString('hex')}G@${crypto.randomInt(10, 99)}`;

        await pool.query(
          `INSERT INTO admin_users (id, username, name, email, role, active, must_change_password, password_hash)
           VALUES ($1, $2, $3, $4, $5, TRUE, $6, $7)
           ON CONFLICT (username) DO NOTHING`,
          [
            crypto.randomUUID(),
            'admin',
            'Administrador Control Plane',
            null,
            'SUPER_ADMIN',
            generated,
            hashPassword(initialPassword),
          ]
        );

        if (generated) {
          console.log(
            `[Goverdoc Admin Bootstrap] Usuário 'admin' criado com senha temporária: ${initialPassword} (altere após o primeiro acesso).`
          );
        } else {
          console.log(`[Goverdoc Admin Bootstrap] Usuário 'admin' criado a partir de DEFAULT_ADMIN_PASSWORD.`);
        }
      }

      // Seed release padrão v1.0.0 se tabela estiver vazia
      const relCountRes = await pool.query<{ total: string }>('SELECT COUNT(*)::text AS total FROM releases');
      if (Number(relCountRes.rows[0]?.total || 0) === 0) {
        const defaultImage =
          (process.env.DEFAULT_GOVERDOC_IMAGE || '').trim() ||
          'ghcr.io/wellguedes25/goverdoc-pro:v1.0.0';
        const tagPart = defaultImage.split(':').pop() || 'v1.0.0';
        await pool.query(
          `INSERT INTO releases (id, tag, image_ref, notes, is_default, created_by)
           VALUES ($1, $2, $3, $4, TRUE, 'system')
           ON CONFLICT (tag) DO NOTHING`,
          [
            crypto.randomUUID(),
            tagPart,
            defaultImage,
            'Release inicial Enterprise Self-Hosted (PostgreSQL 16 + Oracle Thin Mode + LGPD + Ed25519)',
          ]
        );
      }
    })();
  }
  await globalThis.__goverdocAdminInitPromise;
}
