import {
  pgTable,
  text,
  boolean,
  integer,
  timestamp,
  serial,
  jsonb,
  index,
} from 'drizzle-orm/pg-core';

export interface LicenseFeaturesMap {
  similaridade: boolean;
  sso: boolean;
  aiOllama: boolean;
  ha: boolean;
}

export const adminUsers = pgTable('admin_users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  name: text('name').notNull(),
  email: text('email'),
  role: text('role').notNull(),
  active: boolean('active').notNull().default(true),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  passwordHash: text('password_hash').notNull(),
  totpEnabled: boolean('totp_enabled').notNull().default(false),
  totpSecret: text('totp_secret'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const customers = pgTable(
  'customers',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    tradeName: text('trade_name'),
    cnpj: text('cnpj').notNull().unique(),
    contactName: text('contact_name'),
    contactEmail: text('contact_email'),
    contactPhone: text('contact_phone'),
    oracleVersion: text('oracle_version').notNull().default('19c'),
    mvVersion: text('mv_version').notNull().default('Editor 3.0'),
    status: text('status').notNull().default('LEAD'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_customers_status').on(table.status)]
);

export const licenses = pgTable(
  'licenses',
  {
    id: text('id').primaryKey(),
    licenseId: text('license_id').notNull().unique(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    licenseType: text('license_type').notNull(),
    tier: text('tier').notNull(),
    maxHospitals: integer('max_hospitals').notNull().default(1),
    features: jsonb('features').$type<LicenseFeaturesMap>().notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    gracePeriodDays: integer('grace_period_days').notNull().default(15),
    token: text('token').notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokeReason: text('revoke_reason'),
    issuedBy: text('issued_by').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_licenses_customer').on(table.customerId),
    index('idx_licenses_expires_at').on(table.expiresAt),
  ]
);

export const releases = pgTable('releases', {
  id: text('id').primaryKey(),
  tag: text('tag').notNull().unique(),
  imageRef: text('image_ref').notNull(),
  notes: text('notes'),
  isDefault: boolean('is_default').notNull().default(false),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const ghcrTokens = pgTable('ghcr_tokens', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  registryUser: text('registry_user').notNull(),
  encryptedToken: text('encrypted_token').notNull(),
  tokenPreview: text('token_preview').notNull(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  active: boolean('active').notNull().default(true),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const adminAuditLogs = pgTable(
  'admin_audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUsername: text('actor_username').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    details: jsonb('details').$type<Record<string, unknown>>(),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_admin_audit_created').on(table.createdAt),
    index('idx_admin_audit_actor').on(table.actorUsername),
  ]
);
