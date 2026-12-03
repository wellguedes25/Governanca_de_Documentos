import { NextResponse } from 'next/server';
import { getPgPool } from '@/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const pool = getPgPool();
    await pool.query('SELECT 1');
    return NextResponse.json({
      status: 'ok',
      service: 'goverdoc-admin',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        status: 'degraded',
        service: 'goverdoc-admin',
        error: err instanceof Error ? err.message : 'Database unreachable',
      },
      { status: 503 }
    );
  }
}
