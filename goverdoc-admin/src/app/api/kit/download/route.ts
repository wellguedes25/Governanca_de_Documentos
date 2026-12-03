import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { customers, ghcrTokens, licenses, releases } from '@/db/schema';
import { ensureAdminDatabaseReady, getDb } from '@/db';
import { requireAdminSession } from '@/lib/session';
import { canDownloadKit } from '@/lib/rbac';
import { decryptSecret } from '@/lib/crypto';
import { getPublicKeyPemFromPrivate } from '@/lib/licensing';
import { buildHospitalKitZip } from '@/lib/kit-builder';
import { extractClientIp, recordAdminAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!canDownloadKit(auth.session.role)) {
    return NextResponse.json({ error: 'Sem permissão para gerar Kits de implantação.' }, { status: 403 });
  }

  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as {
      licenseId?: string;
      customerId?: string;
      releaseId?: string;
      ghcrTokenId?: string;
    };

    const db = getDb();

    let licRow;
    if (body.licenseId) {
      const rows = await db
        .select()
        .from(licenses)
        .where(eq(licenses.id, body.licenseId))
        .limit(1);
      licRow = rows[0];
    } else if (body.customerId) {
      const rows = await db
        .select()
        .from(licenses)
        .where(eq(licenses.customerId, body.customerId))
        .orderBy(desc(licenses.issuedAt))
        .limit(1);
      licRow = rows[0];
    }

    if (!licRow) {
      return NextResponse.json(
        { error: 'Nenhuma licença encontrada para este cliente. Emita uma licença antes de baixar o Kit.' },
        { status: 404 }
      );
    }

    const custRows = await db
      .select()
      .from(customers)
      .where(eq(customers.id, licRow.customerId))
      .limit(1);
    const customer = custRows[0];
    if (!customer) {
      return NextResponse.json({ error: 'Cliente vinculado não encontrado.' }, { status: 404 });
    }

    const allReleases = await db.select().from(releases).orderBy(desc(releases.createdAt));
    const release =
      (body.releaseId ? allReleases.find((r) => r.id === body.releaseId) : null) ||
      allReleases.find((r) => r.isDefault) ||
      allReleases[0];

    if (!release) {
      return NextResponse.json(
        { error: 'Nenhuma release GHCR cadastrada. Cadastre uma versão em Releases antes.' },
        { status: 400 }
      );
    }

    let ghcrUsername: string | null = null;
    let ghcrToken: string | null = null;
    if (body.ghcrTokenId) {
      const tokenRows = await db
        .select()
        .from(ghcrTokens)
        .where(eq(ghcrTokens.id, body.ghcrTokenId))
        .limit(1);
      const tokenEntry = tokenRows[0];
      if (tokenEntry && tokenEntry.active) {
        ghcrUsername = tokenEntry.registryUser;
        ghcrToken = decryptSecret(tokenEntry.encryptedToken);
      }
    }

    const publicKeyPem = getPublicKeyPemFromPrivate();
    const { filename, buffer } = await buildHospitalKitZip({
      customerName: customer.name,
      cnpj: customer.cnpj,
      oracleVersion: customer.oracleVersion,
      mvVersion: customer.mvVersion,
      licenseId: licRow.licenseId,
      licenseType: licRow.licenseType,
      tier: licRow.tier,
      expiresAt: licRow.expiresAt.toISOString(),
      licenseToken: licRow.token,
      publicKeyPem,
      imageRef: release.imageRef,
      releaseTag: release.tag,
      ghcrUsername,
      ghcrToken,
    });

    await recordAdminAudit({
      actorUsername: auth.session.username,
      actorRole: auth.session.role,
      action: 'KIT_DOWNLOAD',
      targetType: 'CUSTOMER',
      targetId: customer.id,
      details: {
        customerName: customer.name,
        licenseId: licRow.licenseId,
        releaseTag: release.tag,
        includedGhcrToken: Boolean(ghcrToken),
      },
      ipAddress: extractClientIp(request),
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao montar Kit ZIP.' },
      { status: 500 }
    );
  }
}
