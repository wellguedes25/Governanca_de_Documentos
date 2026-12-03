import {
  pgTable,
  text,
  boolean,
  timestamp,
  jsonb,
  bigserial,
  bigint,
  integer,
  doublePrecision,
  index,
} from 'drizzle-orm/pg-core';

export const appUsers = pgTable('app_users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  name: text('name').notNull(),
  role: text('role').notNull(),
  active: boolean('active').notNull().default(true),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  passwordHash: text('password_hash').notNull(),
  totpEnabled: boolean('totp_enabled').notNull().default(false),
  totpSecret: text('totp_secret'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const appState = pgTable('app_state', {
  key: text('key').primaryKey(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const migrationsKanban = pgTable(
  'migrations_kanban',
  {
    id: text('id').primaryKey(),
    connectionId: text('connection_id').notNull(),
    documentoFlexId: text('documento_flex_id').notNull(),
    documentoHtml5Id: text('documento_html5_id'),
    status: text('status').notNull(),
    complexidade: text('complexidade').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_migrations_kanban_conn').on(table.connectionId),
    index('idx_migrations_kanban_status').on(table.status),
  ]
);

export const biDependencies = pgTable(
  'bi_dependencies',
  {
    id: text('id').primaryKey(),
    nome: text('nome').notNull(),
    tipo: text('tipo').notNull(),
    ferramenta: text('ferramenta').notNull(),
    criticidade: text('criticidade').notNull(),
    responsavel: text('responsavel').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_bi_dependencies_tipo').on(table.tipo)]
);

export const similarityAuditResults = pgTable(
  'similarity_audit_results',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    connectionId: text('connection_id').notNull(),
    engine: text('engine').notNull(),
    cdAtendimento: bigint('cd_atendimento', { mode: 'number' }).notNull(),
    cdDocumento: integer('cd_documento').notNull(),
    dsDocumento: text('ds_documento'),
    identificadorFiltro: text('identificador_filtro').notNull(),
    dhFechamento: timestamp('dh_fechamento', { withTimezone: true }).notNull(),
    cdPrestador: integer('cd_prestador'),
    nmPrestador: text('nm_prestador'),
    cdEmpresa: integer('cd_empresa'),
    nmEmpresa: text('nm_empresa'),
    leito: text('leito'),
    unidade: text('unidade'),
    grauSimilaridade: doublePrecision('grau_similaridade').notNull(),
    dtProcessamento: timestamp('dt_processamento', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_sim_audit_lookup').on(
      table.connectionId,
      table.cdDocumento,
      table.identificadorFiltro,
      table.dhFechamento
    ),
    index('idx_sim_audit_empresa').on(table.cdEmpresa),
  ]
);

export const lgpdAuditLogs = pgTable(
  'lgpd_audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: text('user_id'),
    username: text('username').notNull(),
    role: text('role'),
    ipAddress: text('ip_address'),
    action: text('action').notNull(),
    resourceType: text('resource_type'),
    resourceRef: text('resource_ref'),
    reason: text('reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_lgpd_audit_created').on(table.createdAt),
    index('idx_lgpd_audit_action').on(table.action),
    index('idx_lgpd_audit_username').on(table.username),
  ]
);
