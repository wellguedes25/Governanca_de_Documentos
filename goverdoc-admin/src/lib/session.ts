import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import type { AdminRole } from '@/lib/rbac';

export const ADMIN_SESSION_COOKIE_NAME = 'goverdoc_admin_session';
export const ADMIN_SESSION_DURATION_MS = 12 * 60 * 60 * 1000; // 12 horas

declare global {
  var __goverdocAdminDevSessionSecret: string | undefined;
}

export interface AdminSession {
  userId: string;
  username: string;
  name: string;
  role: AdminRole;
  mustChangePassword?: boolean;
  createdAt: number;
  expiresAt: number;
}

function getSessionSecret(): string {
  const configured = (process.env.SESSION_SECRET || process.env.ENCRYPTION_KEY || '').trim();
  if (configured.length > 0) return configured;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET ou ENCRYPTION_KEY obrigatório em produção.');
  }

  if (!globalThis.__goverdocAdminDevSessionSecret) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    globalThis.__goverdocAdminDevSessionSecret = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return globalThis.__goverdocAdminDevSessionSecret;
}

async function importHmacKey(usage: 'sign' | 'verify'): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    'raw',
    enc.encode(getSessionSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage]
  );
}

function encodeBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(encoded: string): string {
  const norm = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (norm.length % 4)) % 4;
  const bin = atob(norm + '='.repeat(pad));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function base64UrlToUint8Array(encoded: string): Uint8Array<ArrayBuffer> {
  const norm = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (norm.length % 4)) % 4;
  const bin = atob(norm + '='.repeat(pad));
  const buffer = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function createAdminSessionToken(
  data: Omit<AdminSession, 'createdAt' | 'expiresAt'>
): Promise<string> {
  const now = Date.now();
  const payload: AdminSession = {
    ...data,
    createdAt: now,
    expiresAt: now + ADMIN_SESSION_DURATION_MS,
  };
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  const key = await importHmacKey('sign');
  const sigBuffer = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encodedPayload));
  const sigBytes = new Uint8Array(sigBuffer);
  let bin = '';
  for (let i = 0; i < sigBytes.length; i++) {
    bin += String.fromCharCode(sigBytes[i]);
  }
  const sigBase64Url = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${encodedPayload}.${sigBase64Url}`;
}

export async function verifyAdminSessionToken(token: string): Promise<AdminSession | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encodedPayload, encodedSig] = parts;
    if (!encodedPayload || !encodedSig) return null;

    const key = await importHmacKey('verify');
    const isValid = await crypto.subtle.verify(
      'HMAC',
      key,
      base64UrlToUint8Array(encodedSig),
      new TextEncoder().encode(encodedPayload)
    );
    if (!isValid) return null;

    const session = JSON.parse(decodeBase64Url(encodedPayload)) as AdminSession;
    if (!session || typeof session.expiresAt !== 'number' || Date.now() > session.expiresAt) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export async function getAdminSession(): Promise<AdminSession | null> {
  try {
    const store = await cookies();
    const token = store.get(ADMIN_SESSION_COOKIE_NAME)?.value;
    if (!token) return null;
    return await verifyAdminSessionToken(token);
  } catch {
    return null;
  }
}

export type AdminAuthGuardResult =
  | { ok: true; session: AdminSession }
  | { ok: false; response: NextResponse };

export async function requireAdminSession(allowedRoles?: AdminRole[]): Promise<AdminAuthGuardResult> {
  const session = await getAdminSession();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Sessão expirada ou não autenticada.' }, { status: 401 }),
    };
  }
  if (allowedRoles && !allowedRoles.includes(session.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Acesso negado para o perfil ${session.role}.` },
        { status: 403 }
      ),
    };
  }
  return { ok: true, session };
}
