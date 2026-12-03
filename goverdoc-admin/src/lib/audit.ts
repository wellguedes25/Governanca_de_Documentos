import { desc } from 'drizzle-orm';
import { adminAuditLogs } from '@/db/schema';
import { ensureAdminDatabaseReady, getDb } from '@/db';

export function extractClientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip') || 'internal';
}

export async function recordAdminAudit(input: {
  actorUsername: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<void> {
  try {
    await ensureAdminDatabaseReady();
    const db = getDb();
    await db.insert(adminAuditLogs).values({
      actorUsername: input.actorUsername,
      actorRole: input.actorRole,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      details: input.details ?? {},
      ipAddress: input.ipAddress ?? null,
    });
  } catch (err) {
    console.error('[Goverdoc Admin Audit] Falha ao registrar log:', err);
  }
}

export async function listAdminAuditLogs(limit = 100) {
  await ensureAdminDatabaseReady();
  const db = getDb();
  return db
    .select()
    .from(adminAuditLogs)
    .orderBy(desc(adminAuditLogs.createdAt))
    .limit(Math.min(Math.max(limit, 1), 300));
}
