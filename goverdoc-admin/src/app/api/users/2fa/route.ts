import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { adminUsers } from '@/db/schema';
import { ensureAdminDatabaseReady, getDb } from '@/db';
import { requireAdminSession } from '@/lib/session';
import { canManageTeam } from '@/lib/rbac';
import {
  buildTotpUri,
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  verifyTotpCode,
} from '@/lib/crypto';
import { extractClientIp, recordAdminAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as {
      action?: 'setup' | 'confirm' | 'disable';
      userId?: string;
      code?: string;
    };

    const targetId = body.userId || auth.session.userId;
    const isSelf = targetId === auth.session.userId;
    if (!isSelf && !canManageTeam(auth.session.role)) {
      return NextResponse.json({ error: 'Sem permissão.' }, { status: 403 });
    }

    const db = getDb();
    const rows = await db.select().from(adminUsers).where(eq(adminUsers.id, targetId)).limit(1);
    const user = rows[0];
    if (!user) {
      return NextResponse.json({ error: 'Usuário não encontrado.' }, { status: 404 });
    }

    if (body.action === 'setup') {
      const secret = generateTotpSecret();
      await db
        .update(adminUsers)
        .set({ totpSecret: encryptSecret(secret), totpEnabled: false, updatedAt: new Date() })
        .where(eq(adminUsers.id, user.id));

      return NextResponse.json({
        secret,
        otpauthUri: buildTotpUri(secret, user.username),
      });
    }

    if (body.action === 'confirm') {
      if (!user.totpSecret) {
        return NextResponse.json({ error: 'Inicie o setup do 2FA primeiro.' }, { status: 400 });
      }
      const secret = decryptSecret(user.totpSecret);
      if (!verifyTotpCode(secret, body.code || '')) {
        return NextResponse.json({ error: 'Código TOTP inválido.' }, { status: 400 });
      }
      await db
        .update(adminUsers)
        .set({ totpEnabled: true, updatedAt: new Date() })
        .where(eq(adminUsers.id, user.id));

      await recordAdminAudit({
        actorUsername: auth.session.username,
        actorRole: auth.session.role,
        action: 'TEAM_USER_2FA_ENABLED',
        targetType: 'ADMIN_USER',
        targetId: user.id,
        ipAddress: extractClientIp(request),
      });
      return NextResponse.json({ success: true, totpEnabled: true });
    }

    if (body.action === 'disable') {
      await db
        .update(adminUsers)
        .set({ totpEnabled: false, totpSecret: null, updatedAt: new Date() })
        .where(eq(adminUsers.id, user.id));

      await recordAdminAudit({
        actorUsername: auth.session.username,
        actorRole: auth.session.role,
        action: 'TEAM_USER_2FA_DISABLED',
        targetType: 'ADMIN_USER',
        targetId: user.id,
        ipAddress: extractClientIp(request),
      });
      return NextResponse.json({ success: true, totpEnabled: false });
    }

    return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao configurar 2FA.' },
      { status: 500 }
    );
  }
}
