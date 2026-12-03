import fs from 'fs';
import path from 'path';
import { and, desc, eq, gte, ilike, lte, sql, type SQL } from 'drizzle-orm';
import { ensureDatabaseReady, getDb, isDatabaseConfigured, lgpdAuditLogs } from '@/db';

export type AuditAction =
  | 'LOGIN'
  | 'LOGIN_FAIL'
  | 'LOGOUT'
  | 'VIEW_CLINICAL_TEXT'
  | 'RUN_SIMILARITY'
  | 'EXPORT_EXCEL'
  | 'SQL_EXECUTE'
  | 'USER_MUTATION'
  | 'CONFIG_CHANGE';

export interface AuditLogInput {
  userId?: string | null;
  username: string;
  role?: string | null;
  ipAddress?: string | null;
  action: AuditAction;
  resourceType?: string | null;
  resourceRef?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface AuditLogItem {
  id: number;
  userId: string | null;
  username: string;
  role: string | null;
  ipAddress: string | null;
  action: AuditAction;
  resourceType: string | null;
  resourceRef: string | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuditLogFilters {
  action?: string;
  username?: string;
  resourceRef?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  pageSize?: number;
}

export interface AuditLogQueryResult {
  items: AuditLogItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    total: number;
    clinicalViews: number;
    failedLogins: number;
    exports: number;
  };
}

function getAuditNdjsonPath(): string {
  return path.join(process.cwd(), 'data', 'audit-logs.ndjson');
}

export function extractClientIp(request?: Request | null): string {
  if (!request) return 'internal';
  const forwarded = request.headers.get('x-forwarded-for') || '';
  const realIp = request.headers.get('x-real-ip') || '';
  const candidate = (forwarded.split(',')[0] || realIp || '').trim();
  return candidate || 'unknown';
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  try {
    const cleanUsername = String(input.username || 'desconhecido').trim() || 'desconhecido';
    if (isDatabaseConfigured()) {
      await ensureDatabaseReady();
      const db = getDb();
      await db.insert(lgpdAuditLogs).values({
        userId: input.userId ?? null,
        username: cleanUsername,
        role: input.role ?? null,
        ipAddress: input.ipAddress ?? null,
        action: input.action,
        resourceType: input.resourceType ?? null,
        resourceRef: input.resourceRef ?? null,
        reason: input.reason ?? null,
        metadata: input.metadata ?? null,
      });
      return;
    }

    const filePath = getAuditNdjsonPath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const entry: AuditLogItem = {
      id: Date.now(),
      userId: input.userId ?? null,
      username: cleanUsername,
      role: input.role ?? null,
      ipAddress: input.ipAddress ?? null,
      action: input.action,
      resourceType: input.resourceType ?? null,
      resourceRef: input.resourceRef ?? null,
      reason: input.reason ?? null,
      metadata: input.metadata ?? null,
      createdAt: new Date().toISOString(),
    };
    fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf-8');
  } catch (err) {
    console.error('[AuditLog] Falha ao gravar evento de auditoria LGPD:', err);
  }
}

function parseRangeStart(dateStr?: string): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function parseRangeEnd(dateStr?: string): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  return new Date(`${dateStr}T23:59:59.999Z`);
}

function readNdjsonLogs(): AuditLogItem[] {
  const filePath = getAuditNdjsonPath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, index) => {
        const parsed = JSON.parse(line) as AuditLogItem;
        return { ...parsed, id: parsed.id || index + 1 };
      })
      .reverse();
  } catch (err) {
    console.error('[AuditLog] Falha ao ler audit-logs.ndjson:', err);
    return [];
  }
}

export async function queryAuditLogs(filters: AuditLogFilters): Promise<AuditLogQueryResult> {
  const page = Math.max(1, Number(filters.page || 1) || 1);
  const pageSize = Math.min(200, Math.max(10, Number(filters.pageSize || 50) || 50));
  const action = (filters.action || '').trim();
  const username = (filters.username || '').trim();
  const resourceRef = (filters.resourceRef || '').trim();
  const startDate = parseRangeStart(filters.startDate);
  const endDate = parseRangeEnd(filters.endDate);

  if (isDatabaseConfigured()) {
    await ensureDatabaseReady();
    const db = getDb();
    const conditions: SQL[] = [];

    if (action && action !== 'ALL') {
      conditions.push(eq(lgpdAuditLogs.action, action));
    }
    if (username) {
      conditions.push(ilike(lgpdAuditLogs.username, `%${username}%`));
    }
    if (resourceRef) {
      conditions.push(ilike(lgpdAuditLogs.resourceRef, `%${resourceRef}%`));
    }
    if (startDate) {
      conditions.push(gte(lgpdAuditLogs.createdAt, startDate));
    }
    if (endDate) {
      conditions.push(lte(lgpdAuditLogs.createdAt, endDate));
    }

    const whereExpr = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, countRows, summaryRows] = await Promise.all([
      db
        .select()
        .from(lgpdAuditLogs)
        .where(whereExpr)
        .orderBy(desc(lgpdAuditLogs.createdAt), desc(lgpdAuditLogs.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(lgpdAuditLogs)
        .where(whereExpr),
      db
        .select({
          total: sql<number>`count(*)::int`,
          clinicalViews: sql<number>`count(*) filter (where ${lgpdAuditLogs.action} = 'VIEW_CLINICAL_TEXT')::int`,
          failedLogins: sql<number>`count(*) filter (where ${lgpdAuditLogs.action} = 'LOGIN_FAIL')::int`,
          exports: sql<number>`count(*) filter (where ${lgpdAuditLogs.action} = 'EXPORT_EXCEL')::int`,
        })
        .from(lgpdAuditLogs)
        .where(whereExpr),
    ]);

    const summaryRow = summaryRows[0];
    return {
      items: rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        username: r.username,
        role: r.role,
        ipAddress: r.ipAddress,
        action: r.action as AuditAction,
        resourceType: r.resourceType,
        resourceRef: r.resourceRef,
        reason: r.reason,
        metadata: r.metadata,
        createdAt: r.createdAt.toISOString(),
      })),
      total: Number(countRows[0]?.total ?? 0),
      page,
      pageSize,
      summary: {
        total: Number(summaryRow?.total ?? 0),
        clinicalViews: Number(summaryRow?.clinicalViews ?? 0),
        failedLogins: Number(summaryRow?.failedLogins ?? 0),
        exports: Number(summaryRow?.exports ?? 0),
      },
    };
  }

  const allLogs = readNdjsonLogs();
  const filtered = allLogs.filter((item) => {
    if (action && action !== 'ALL' && item.action !== action) return false;
    if (username && !item.username.toLowerCase().includes(username.toLowerCase())) return false;
    if (
      resourceRef &&
      !(item.resourceRef || '').toLowerCase().includes(resourceRef.toLowerCase())
    ) {
      return false;
    }
    const ts = new Date(item.createdAt).getTime();
    if (startDate && ts < startDate.getTime()) return false;
    if (endDate && ts > endDate.getTime()) return false;
    return true;
  });

  const offset = (page - 1) * pageSize;
  return {
    items: filtered.slice(offset, offset + pageSize),
    total: filtered.length,
    page,
    pageSize,
    summary: {
      total: filtered.length,
      clinicalViews: filtered.filter((i) => i.action === 'VIEW_CLINICAL_TEXT').length,
      failedLogins: filtered.filter((i) => i.action === 'LOGIN_FAIL').length,
      exports: filtered.filter((i) => i.action === 'EXPORT_EXCEL').length,
    },
  };
}
