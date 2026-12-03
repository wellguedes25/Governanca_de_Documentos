import { NextResponse } from 'next/server';
import { desc, isNull } from 'drizzle-orm';
import { customers, licenses, releases } from '@/db/schema';
import { ensureAdminDatabaseReady, getDb } from '@/db';
import { requireAdminSession } from '@/lib/session';
import { isSigningKeyConfigured } from '@/lib/licensing';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  await ensureAdminDatabaseReady();
  const db = getDb();

  const [allCustomers, activeLicenses, allReleases] = await Promise.all([
    db.select().from(customers).orderBy(desc(customers.updatedAt)),
    db.select().from(licenses).where(isNull(licenses.revokedAt)).orderBy(desc(licenses.issuedAt)),
    db.select().from(releases).orderBy(desc(releases.createdAt)),
  ]);

  const now = Date.now();
  const in7d = now + 7 * 86_400_000;
  const in30d = now + 30 * 86_400_000;

  const customerMap = new Map(allCustomers.map((c) => [c.id, c]));

  let activePocs = 0;
  let activeAnnuals = 0;
  let inGracePeriod = 0;
  let expiredCount = 0;

  const expiringSoon: Array<{
    licenseId: string;
    customerId: string;
    customerName: string;
    cnpj: string;
    licenseType: string;
    tier: string;
    expiresAt: string;
    daysLeft: number;
    state: 'EXPIRING_SOON' | 'GRACE_PERIOD' | 'EXPIRED';
  }> = [];

  // Considerar a licença mais recente por cliente para alertas
  const latestByCustomer = new Map<string, (typeof activeLicenses)[number]>();
  for (const lic of activeLicenses) {
    if (!latestByCustomer.has(lic.customerId)) {
      latestByCustomer.set(lic.customerId, lic);
    }
  }

  for (const lic of latestByCustomer.values()) {
    const expMs = lic.expiresAt.getTime();
    const graceEndMs = expMs + lic.gracePeriodDays * 86_400_000;
    const cust = customerMap.get(lic.customerId);
    const daysLeft = Math.ceil((expMs - now) / 86_400_000);

    if (now <= expMs) {
      if (lic.licenseType === 'POC') activePocs += 1;
      else activeAnnuals += 1;

      const threshold = lic.licenseType === 'POC' ? in7d : in30d;
      if (expMs <= threshold && cust) {
        expiringSoon.push({
          licenseId: lic.licenseId,
          customerId: cust.id,
          customerName: cust.name,
          cnpj: cust.cnpj,
          licenseType: lic.licenseType,
          tier: lic.tier,
          expiresAt: lic.expiresAt.toISOString(),
          daysLeft,
          state: 'EXPIRING_SOON',
        });
      }
    } else if (now <= graceEndMs) {
      inGracePeriod += 1;
      if (cust) {
        expiringSoon.push({
          licenseId: lic.licenseId,
          customerId: cust.id,
          customerName: cust.name,
          cnpj: cust.cnpj,
          licenseType: lic.licenseType,
          tier: lic.tier,
          expiresAt: lic.expiresAt.toISOString(),
          daysLeft,
          state: 'GRACE_PERIOD',
        });
      }
    } else {
      expiredCount += 1;
      if (cust) {
        expiringSoon.push({
          licenseId: lic.licenseId,
          customerId: cust.id,
          customerName: cust.name,
          cnpj: cust.cnpj,
          licenseType: lic.licenseType,
          tier: lic.tier,
          expiresAt: lic.expiresAt.toISOString(),
          daysLeft,
          state: 'EXPIRED',
        });
      }
    }
  }

  expiringSoon.sort((a, b) => a.daysLeft - b.daysLeft);

  const defaultRelease = allReleases.find((r) => r.isDefault) || allReleases[0] || null;

  return NextResponse.json({
    signingConfigured: isSigningKeyConfigured(),
    kpis: {
      totalCustomers: allCustomers.length,
      activePocs,
      activeAnnuals,
      inGracePeriod,
      expiredCount,
    },
    expiringSoon: expiringSoon.slice(0, 15),
    defaultRelease,
    releases: allReleases,
  });
}
