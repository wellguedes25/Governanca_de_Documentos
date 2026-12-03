import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { customers, licenses } from '@/db/schema';
import { ensureAdminDatabaseReady, getDb } from '@/db';
import { requireAdminSession } from '@/lib/session';
import { canDeleteCustomers, canEditCustomers } from '@/lib/rbac';
import { extractClientIp, recordAdminAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  await ensureAdminDatabaseReady();
  const db = getDb();

  const [allCustomers, allLicenses] = await Promise.all([
    db.select().from(customers).orderBy(desc(customers.updatedAt)),
    db.select().from(licenses).orderBy(desc(licenses.issuedAt)),
  ]);

  const latestLicenseByCustomer = new Map<string, (typeof allLicenses)[number]>();
  for (const lic of allLicenses) {
    if (!latestLicenseByCustomer.has(lic.customerId)) {
      latestLicenseByCustomer.set(lic.customerId, lic);
    }
  }

  const enriched = allCustomers.map((c) => {
    const latest = latestLicenseByCustomer.get(c.id) || null;
    return {
      ...c,
      latestLicense: latest
        ? {
            id: latest.id,
            licenseId: latest.licenseId,
            licenseType: latest.licenseType,
            tier: latest.tier,
            maxHospitals: latest.maxHospitals,
            expiresAt: latest.expiresAt.toISOString(),
            revokedAt: latest.revokedAt ? latest.revokedAt.toISOString() : null,
          }
        : null,
    };
  });

  return NextResponse.json({ customers: enriched });
}

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!canEditCustomers(auth.session.role)) {
    return NextResponse.json({ error: 'Sem permissão para cadastrar hospitais.' }, { status: 403 });
  }

  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as {
      name?: string;
      tradeName?: string;
      cnpj?: string;
      contactName?: string;
      contactEmail?: string;
      contactPhone?: string;
      oracleVersion?: string;
      mvVersion?: string;
      status?: string;
      notes?: string;
    };

    const name = String(body.name || '').trim();
    const cnpj = String(body.cnpj || '').trim();
    if (!name || !cnpj) {
      return NextResponse.json({ error: 'Nome do hospital e CNPJ são obrigatórios.' }, { status: 400 });
    }

    const db = getDb();
    const existing = await db.select().from(customers).where(eq(customers.cnpj, cnpj)).limit(1);
    if (existing.length > 0) {
      return NextResponse.json({ error: 'Já existe um hospital cadastrado com este CNPJ.' }, { status: 409 });
    }

    const id = crypto.randomUUID();
    const [created] = await db
      .insert(customers)
      .values({
        id,
        name,
        tradeName: body.tradeName?.trim() || null,
        cnpj,
        contactName: body.contactName?.trim() || null,
        contactEmail: body.contactEmail?.trim() || null,
        contactPhone: body.contactPhone?.trim() || null,
        oracleVersion: body.oracleVersion?.trim() || '19c',
        mvVersion: body.mvVersion?.trim() || 'Editor 3.0',
        status: body.status?.trim() || 'LEAD',
        notes: body.notes?.trim() || null,
      })
      .returning();

    await recordAdminAudit({
      actorUsername: auth.session.username,
      actorRole: auth.session.role,
      action: 'CUSTOMER_CREATE',
      targetType: 'CUSTOMER',
      targetId: id,
      details: { name, cnpj },
      ipAddress: extractClientIp(request),
    });

    return NextResponse.json({ customer: created }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao criar cliente.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!canEditCustomers(auth.session.role)) {
    return NextResponse.json({ error: 'Sem permissão para editar hospitais.' }, { status: 403 });
  }

  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as {
      id?: string;
      name?: string;
      tradeName?: string;
      cnpj?: string;
      contactName?: string;
      contactEmail?: string;
      contactPhone?: string;
      oracleVersion?: string;
      mvVersion?: string;
      status?: string;
      notes?: string;
    };

    const id = String(body.id || '').trim();
    if (!id) {
      return NextResponse.json({ error: 'ID do cliente obrigatório.' }, { status: 400 });
    }

    const db = getDb();
    const [updated] = await db
      .update(customers)
      .set({
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.tradeName !== undefined ? { tradeName: body.tradeName.trim() || null } : {}),
        ...(body.cnpj !== undefined ? { cnpj: body.cnpj.trim() } : {}),
        ...(body.contactName !== undefined ? { contactName: body.contactName.trim() || null } : {}),
        ...(body.contactEmail !== undefined ? { contactEmail: body.contactEmail.trim() || null } : {}),
        ...(body.contactPhone !== undefined ? { contactPhone: body.contactPhone.trim() || null } : {}),
        ...(body.oracleVersion !== undefined ? { oracleVersion: body.oracleVersion.trim() } : {}),
        ...(body.mvVersion !== undefined ? { mvVersion: body.mvVersion.trim() } : {}),
        ...(body.status !== undefined ? { status: body.status.trim() } : {}),
        ...(body.notes !== undefined ? { notes: body.notes.trim() || null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(customers.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });
    }

    await recordAdminAudit({
      actorUsername: auth.session.username,
      actorRole: auth.session.role,
      action: 'CUSTOMER_UPDATE',
      targetType: 'CUSTOMER',
      targetId: id,
      details: { name: updated.name, status: updated.status },
      ipAddress: extractClientIp(request),
    });

    return NextResponse.json({ customer: updated });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao atualizar cliente.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!canDeleteCustomers(auth.session.role)) {
    return NextResponse.json({ error: 'Apenas SUPER_ADMIN pode excluir hospitais.' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'ID obrigatório.' }, { status: 400 });
  }

  await ensureAdminDatabaseReady();
  const db = getDb();
  const deleted = await db.delete(customers).where(eq(customers.id, id)).returning();
  if (deleted.length === 0) {
    return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });
  }

  await recordAdminAudit({
    actorUsername: auth.session.username,
    actorRole: auth.session.role,
    action: 'CUSTOMER_DELETE',
    targetType: 'CUSTOMER',
    targetId: id,
    details: { name: deleted[0].name, cnpj: deleted[0].cnpj },
    ipAddress: extractClientIp(request),
  });

  return NextResponse.json({ success: true });
}
