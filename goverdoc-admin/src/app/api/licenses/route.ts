import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { customers, licenses, type LicenseFeaturesMap } from '@/db/schema';
import { ensureAdminDatabaseReady, getDb } from '@/db';
import { requireAdminSession } from '@/lib/session';
import { canIssueLicense, canRevokeLicense } from '@/lib/rbac';
import { signLicensePayload, type LicenseTier } from '@/lib/licensing';
import { extractClientIp, recordAdminAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  await ensureAdminDatabaseReady();
  const db = getDb();
  const { searchParams } = new URL(request.url);
  const customerId = searchParams.get('customerId');

  const [allCustomers, allLicenses] = await Promise.all([
    db.select().from(customers),
    customerId
      ? db.select().from(licenses).where(eq(licenses.customerId, customerId)).orderBy(desc(licenses.issuedAt))
      : db.select().from(licenses).orderBy(desc(licenses.issuedAt)),
  ]);

  const customerMap = new Map(allCustomers.map((c) => [c.id, c]));
  const items = allLicenses.map((lic) => {
    const cust = customerMap.get(lic.customerId);
    return {
      ...lic,
      customerName: cust?.name || 'Desconhecido',
      cnpj: cust?.cnpj || '',
      issuedAt: lic.issuedAt.toISOString(),
      expiresAt: lic.expiresAt.toISOString(),
      revokedAt: lic.revokedAt ? lic.revokedAt.toISOString() : null,
      createdAt: lic.createdAt.toISOString(),
    };
  });

  return NextResponse.json({ licenses: items });
}

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as {
      customerId?: string;
      licenseType?: 'POC' | 'ANUAL';
      tier?: LicenseTier;
      maxHospitals?: number;
      days?: number;
      gracePeriodDays?: number;
      features?: Partial<LicenseFeaturesMap>;
      notes?: string;
    };

    const customerId = String(body.customerId || '').trim();
    const licenseType = body.licenseType === 'ANUAL' ? 'ANUAL' : 'POC';
    const tierRaw = String(body.tier || 'PRO').toUpperCase();
    const tier: LicenseTier =
      tierRaw === 'STANDARD' || tierRaw === 'ENTERPRISE' ? tierRaw : 'PRO';
    const days = Math.max(1, Number(body.days ?? (licenseType === 'POC' ? 30 : 365)));
    const gracePeriodDays = Math.max(0, Number(body.gracePeriodDays ?? (licenseType === 'POC' ? 5 : 15)));
    const maxHospitals = Math.max(0, Number(body.maxHospitals ?? (tier === 'STANDARD' ? 1 : tier === 'PRO' ? 3 : 0)));

    if (!canIssueLicense(auth.session.role, licenseType, days)) {
      return NextResponse.json(
        {
          error:
            auth.session.role === 'COMERCIAL'
              ? 'Perfil COMERCIAL só pode emitir licenças POC de até 30 dias.'
              : 'Sem permissão para emitir licenças.',
        },
        { status: 403 }
      );
    }

    if (!customerId) {
      return NextResponse.json({ error: 'Selecione um hospital/cliente.' }, { status: 400 });
    }

    const db = getDb();
    const custRows = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
    const customer = custRows[0];
    if (!customer) {
      return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });
    }

    const features: LicenseFeaturesMap = {
      similaridade: body.features?.similaridade ?? tier !== 'STANDARD',
      sso: body.features?.sso ?? tier === 'ENTERPRISE',
      aiOllama: body.features?.aiOllama ?? tier !== 'STANDARD',
      ha: body.features?.ha ?? tier === 'ENTERPRISE',
    };

    const { token, payload } = signLicensePayload({
      customerName: customer.name,
      cnpj: customer.cnpj,
      tier,
      maxHospitals,
      features,
      days,
      gracePeriodDays,
    });

    const id = crypto.randomUUID();
    const [created] = await db
      .insert(licenses)
      .values({
        id,
        licenseId: payload.licenseId,
        customerId: customer.id,
        licenseType,
        tier,
        maxHospitals,
        features,
        issuedAt: new Date(payload.issuedAt),
        expiresAt: new Date(payload.expiresAt),
        gracePeriodDays,
        token,
        issuedBy: auth.session.username,
        notes: body.notes?.trim() || null,
      })
      .returning();

    // Atualiza status comercial do cliente automaticamente
    await db
      .update(customers)
      .set({
        status: licenseType === 'POC' ? 'POC' : 'ATIVO',
        updatedAt: new Date(),
      })
      .where(eq(customers.id, customer.id));

    await recordAdminAudit({
      actorUsername: auth.session.username,
      actorRole: auth.session.role,
      action: 'LICENSE_ISSUE',
      targetType: 'LICENSE',
      targetId: payload.licenseId,
      details: {
        customerId: customer.id,
        customerName: customer.name,
        licenseType,
        tier,
        days,
      },
      ipAddress: extractClientIp(request),
    });

    return NextResponse.json(
      {
        license: {
          ...created,
          customerName: customer.name,
          cnpj: customer.cnpj,
          issuedAt: created.issuedAt.toISOString(),
          expiresAt: created.expiresAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao emitir licença.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!canRevokeLicense(auth.session.role)) {
    return NextResponse.json({ error: 'Apenas SUPER_ADMIN pode revogar licenças.' }, { status: 403 });
  }

  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as { id?: string; reason?: string };
    const id = String(body.id || '').trim();
    if (!id) {
      return NextResponse.json({ error: 'ID da licença obrigatório.' }, { status: 400 });
    }

    const db = getDb();
    const [revoked] = await db
      .update(licenses)
      .set({
        revokedAt: new Date(),
        revokeReason: body.reason?.trim() || 'Revogada administrativamente (não renovar).',
      })
      .where(eq(licenses.id, id))
      .returning();

    if (!revoked) {
      return NextResponse.json({ error: 'Licença não encontrada.' }, { status: 404 });
    }

    await recordAdminAudit({
      actorUsername: auth.session.username,
      actorRole: auth.session.role,
      action: 'LICENSE_REVOKE',
      targetType: 'LICENSE',
      targetId: revoked.licenseId,
      details: { reason: revoked.revokeReason },
      ipAddress: extractClientIp(request),
    });

    return NextResponse.json({ license: revoked });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao revogar licença.' },
      { status: 500 }
    );
  }
}
