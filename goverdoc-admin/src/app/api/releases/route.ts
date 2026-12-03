import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { releases } from '@/db/schema';
import { ensureAdminDatabaseReady, getDb } from '@/db';
import { requireAdminSession } from '@/lib/session';
import { canManageReleases } from '@/lib/rbac';
import { extractClientIp, recordAdminAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  await ensureAdminDatabaseReady();
  const db = getDb();
  const rows = await db.select().from(releases).orderBy(desc(releases.createdAt));
  return NextResponse.json({
    releases: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  });
}

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;
  if (!canManageReleases(auth.session.role)) {
    return NextResponse.json({ error: 'Apenas SUPER_ADMIN gerencia releases.' }, { status: 403 });
  }

  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as {
      tag?: string;
      imageRef?: string;
      notes?: string;
      isDefault?: boolean;
    };

    const tag = String(body.tag || '').trim();
    const imageRef = String(body.imageRef || '').trim();
    if (!tag || !imageRef) {
      return NextResponse.json({ error: 'Tag e referência da imagem são obrigatórias.' }, { status: 400 });
    }

    const db = getDb();
    if (body.isDefault) {
      await db.update(releases).set({ isDefault: false });
    }

    const id = crypto.randomUUID();
    const [created] = await db
      .insert(releases)
      .values({
        id,
        tag,
        imageRef,
        notes: body.notes?.trim() || null,
        isDefault: Boolean(body.isDefault),
        createdBy: auth.session.username,
      })
      .returning();

    await recordAdminAudit({
      actorUsername: auth.session.username,
      actorRole: auth.session.role,
      action: 'RELEASE_CREATE',
      targetType: 'RELEASE',
      targetId: id,
      details: { tag, imageRef, isDefault: Boolean(body.isDefault) },
      ipAddress: extractClientIp(request),
    });

    return NextResponse.json({ release: created }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao criar release.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;
  if (!canManageReleases(auth.session.role)) {
    return NextResponse.json({ error: 'Apenas SUPER_ADMIN gerencia releases.' }, { status: 403 });
  }

  const body = (await request.json()) as { id?: string; isDefault?: boolean };
  if (!body.id) {
    return NextResponse.json({ error: 'ID obrigatório.' }, { status: 400 });
  }

  await ensureAdminDatabaseReady();
  const db = getDb();
  if (body.isDefault) {
    await db.update(releases).set({ isDefault: false });
  }
  const [updated] = await db
    .update(releases)
    .set({ isDefault: Boolean(body.isDefault) })
    .where(eq(releases.id, body.id))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: 'Release não encontrada.' }, { status: 404 });
  }

  return NextResponse.json({ release: updated });
}

export async function DELETE(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;
  if (!canManageReleases(auth.session.role)) {
    return NextResponse.json({ error: 'Apenas SUPER_ADMIN exclui releases.' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'ID obrigatório.' }, { status: 400 });

  await ensureAdminDatabaseReady();
  const db = getDb();
  await db.delete(releases).where(eq(releases.id, id));
  return NextResponse.json({ success: true });
}
