import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { ghcrTokens } from '@/db/schema';
import { ensureAdminDatabaseReady, getDb } from '@/db';
import { requireAdminSession } from '@/lib/session';
import { canManageTokens, canReadTokens } from '@/lib/rbac';
import { encryptSecret } from '@/lib/crypto';
import { extractClientIp, recordAdminAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

function maskToken(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 10) return '****';
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

export async function GET() {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!canReadTokens(auth.session.role)) {
    return NextResponse.json({ tokens: [] });
  }

  await ensureAdminDatabaseReady();
  const db = getDb();
  const rows = await db.select().from(ghcrTokens).orderBy(desc(ghcrTokens.createdAt));

  return NextResponse.json({
    tokens: rows.map((t) => ({
      id: t.id,
      label: t.label,
      registryUser: t.registryUser,
      tokenPreview: t.tokenPreview,
      customerId: t.customerId,
      expiresAt: t.expiresAt ? t.expiresAt.toISOString() : null,
      active: t.active,
      createdBy: t.createdBy,
      createdAt: t.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!canManageTokens(auth.session.role)) {
    return NextResponse.json({ error: 'Apenas SUPER_ADMIN cadastra tokens GHCR.' }, { status: 403 });
  }

  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as {
      label?: string;
      registryUser?: string;
      token?: string;
      customerId?: string;
      expiresAt?: string;
    };

    const label = String(body.label || '').trim();
    const registryUser = String(body.registryUser || '').trim();
    const rawToken = String(body.token || '').trim();

    if (!label || !registryUser || !rawToken) {
      return NextResponse.json(
        { error: 'Rótulo, usuário GitHub/GHCR e token PAT são obrigatórios.' },
        { status: 400 }
      );
    }

    const db = getDb();
    const id = crypto.randomUUID();
    const [created] = await db
      .insert(ghcrTokens)
      .values({
        id,
        label,
        registryUser,
        encryptedToken: encryptSecret(rawToken),
        tokenPreview: maskToken(rawToken),
        customerId: body.customerId?.trim() || null,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        active: true,
        createdBy: auth.session.username,
      })
      .returning();

    await recordAdminAudit({
      actorUsername: auth.session.username,
      actorRole: auth.session.role,
      action: 'GHCR_TOKEN_CREATE',
      targetType: 'GHCR_TOKEN',
      targetId: id,
      details: { label, registryUser, preview: created.tokenPreview },
      ipAddress: extractClientIp(request),
    });

    return NextResponse.json(
      {
        token: {
          id: created.id,
          label: created.label,
          registryUser: created.registryUser,
          tokenPreview: created.tokenPreview,
          active: created.active,
          expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao salvar token GHCR.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;
  if (!canManageTokens(auth.session.role)) {
    return NextResponse.json({ error: 'Apenas SUPER_ADMIN altera tokens GHCR.' }, { status: 403 });
  }

  const body = (await request.json()) as { id?: string; active?: boolean };
  if (!body.id) return NextResponse.json({ error: 'ID obrigatório.' }, { status: 400 });

  await ensureAdminDatabaseReady();
  const db = getDb();
  const [updated] = await db
    .update(ghcrTokens)
    .set({ active: Boolean(body.active) })
    .where(eq(ghcrTokens.id, body.id))
    .returning();

  if (!updated) return NextResponse.json({ error: 'Token não encontrado.' }, { status: 404 });
  return NextResponse.json({ success: true });
}

export async function DELETE(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;
  if (!canManageTokens(auth.session.role)) {
    return NextResponse.json({ error: 'Apenas SUPER_ADMIN remove tokens GHCR.' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'ID obrigatório.' }, { status: 400 });

  await ensureAdminDatabaseReady();
  const db = getDb();
  await db.delete(ghcrTokens).where(eq(ghcrTokens.id, id));
  return NextResponse.json({ success: true });
}
