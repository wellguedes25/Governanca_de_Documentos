import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { adminUsers } from '@/db/schema';
import { ensureAdminDatabaseReady, getDb } from '@/db';
import { requireAdminSession } from '@/lib/session';
import { canManageTeam, normalizeAdminRole } from '@/lib/rbac';
import { hashPassword, validateStrongPassword } from '@/lib/crypto';
import { extractClientIp, recordAdminAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  await ensureAdminDatabaseReady();
  const db = getDb();
  const rows = await db.select().from(adminUsers).orderBy(desc(adminUsers.createdAt));

  return NextResponse.json({
    users: rows.map((u) => ({
      id: u.id,
      username: u.username,
      name: u.name,
      email: u.email,
      role: u.role,
      active: u.active,
      mustChangePassword: u.mustChangePassword,
      totpEnabled: u.totpEnabled,
      createdAt: u.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!canManageTeam(auth.session.role)) {
    return NextResponse.json({ error: 'Apenas SUPER_ADMIN gerencia a equipe.' }, { status: 403 });
  }

  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as {
      username?: string;
      name?: string;
      email?: string;
      password?: string;
      role?: string;
    };

    const username = String(body.username || '').trim().toLowerCase();
    const name = String(body.name || '').trim();
    const password = String(body.password || '');
    const role = normalizeAdminRole(body.role);

    if (!username || !name) {
      return NextResponse.json({ error: 'Usuário e nome são obrigatórios.' }, { status: 400 });
    }
    validateStrongPassword(password);

    const db = getDb();
    const exists = await db
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.username, username))
      .limit(1);
    if (exists.length > 0) {
      return NextResponse.json({ error: 'Usuário já existe.' }, { status: 409 });
    }

    const id = crypto.randomUUID();
    const [created] = await db
      .insert(adminUsers)
      .values({
        id,
        username,
        name,
        email: body.email?.trim() || null,
        role,
        active: true,
        mustChangePassword: false,
        passwordHash: hashPassword(password),
      })
      .returning();

    await recordAdminAudit({
      actorUsername: auth.session.username,
      actorRole: auth.session.role,
      action: 'TEAM_USER_CREATE',
      targetType: 'ADMIN_USER',
      targetId: id,
      details: { username, role },
      ipAddress: extractClientIp(request),
    });

    return NextResponse.json(
      {
        user: {
          id: created.id,
          username: created.username,
          name: created.name,
          email: created.email,
          role: created.role,
          active: created.active,
          totpEnabled: created.totpEnabled,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao criar usuário.' },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as {
      id?: string;
      name?: string;
      role?: string;
      active?: boolean;
      password?: string;
    };

    const targetId = String(body.id || '').trim();
    if (!targetId) {
      return NextResponse.json({ error: 'ID obrigatório.' }, { status: 400 });
    }

    const isSelf = targetId === auth.session.userId;
    if (!isSelf && !canManageTeam(auth.session.role)) {
      return NextResponse.json({ error: 'Sem permissão para alterar outros usuários.' }, { status: 403 });
    }

    const updates: Partial<typeof adminUsers.$inferInsert> = { updatedAt: new Date() };

    if (body.password && body.password.trim().length > 0) {
      validateStrongPassword(body.password);
      updates.passwordHash = hashPassword(body.password);
      updates.mustChangePassword = false;
    }

    if (canManageTeam(auth.session.role)) {
      if (body.name !== undefined) updates.name = body.name.trim();
      if (body.role !== undefined) updates.role = normalizeAdminRole(body.role);
      if (body.active !== undefined && !isSelf) updates.active = Boolean(body.active);
    }

    const db = getDb();
    const [updated] = await db
      .update(adminUsers)
      .set(updates)
      .where(eq(adminUsers.id, targetId))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: 'Usuário não encontrado.' }, { status: 404 });
    }

    await recordAdminAudit({
      actorUsername: auth.session.username,
      actorRole: auth.session.role,
      action: 'TEAM_USER_UPDATE',
      targetType: 'ADMIN_USER',
      targetId,
      details: { updatedUsername: updated.username, role: updated.role },
      ipAddress: extractClientIp(request),
    });

    return NextResponse.json({
      user: {
        id: updated.id,
        username: updated.username,
        name: updated.name,
        role: updated.role,
        active: updated.active,
        totpEnabled: updated.totpEnabled,
      },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao atualizar usuário.' },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!canManageTeam(auth.session.role)) {
    return NextResponse.json({ error: 'Apenas SUPER_ADMIN remove usuários.' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'ID obrigatório.' }, { status: 400 });
  if (id === auth.session.userId) {
    return NextResponse.json({ error: 'Não é possível excluir seu próprio usuário.' }, { status: 400 });
  }

  await ensureAdminDatabaseReady();
  const db = getDb();
  await db.delete(adminUsers).where(eq(adminUsers.id, id));
  return NextResponse.json({ success: true });
}
