import type { UserRole } from '@/lib/rbac';

const SESSION_COOKIE_NAME = 'goverdoc_session';
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 horas

declare global {
  var __goverdocDevSessionSecret: string | undefined;
  var __goverdocDevSessionWarned: boolean | undefined;
}

export interface SessionData {
  userId: string;
  username: string;
  userName: string;
  role: UserRole;
  connectionId: string;
  connectionName: string;
  version: 'V2' | 'V3';
  mustChangePassword?: boolean;
  createdAt: number;
  expiresAt: number;
}

function getSessionSecret(): string {
  const configured = (process.env.SESSION_SECRET || process.env.ENCRYPTION_KEY || '').trim();
  if (configured.length > 0) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Configuração de segurança ausente: defina SESSION_SECRET ou ENCRYPTION_KEY em ambiente de produção.'
    );
  }

  if (!globalThis.__goverdocDevSessionSecret) {
    const randomBytes = new Uint8Array(32);
    crypto.getRandomValues(randomBytes);
    globalThis.__goverdocDevSessionSecret = Array.from(randomBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  if (!globalThis.__goverdocDevSessionWarned) {
    globalThis.__goverdocDevSessionWarned = true;
    console.warn(
      '[Session] SESSION_SECRET/ENCRYPTION_KEY ausente em desenvolvimento; utilizando segredo efêmero por processo.'
    );
  }

  return globalThis.__goverdocDevSessionSecret;
}

async function importHmacKey(usage: 'sign' | 'verify'): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const secret = getSessionSecret();
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage]
  );
}

function encodePayloadBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodePayloadBase64(payload: string): string {
  const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLength);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  const buffer = new ArrayBuffer(hex.length / 2);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Assina um payload com HMAC-SHA256 usando Web Crypto API (compatível com Edge Runtime e Node.js)
 */
async function signPayload(payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await importHmacKey('sign');
  const signature = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Cria o token assinado de sessão
 */
export async function createSessionToken(
  data: Omit<SessionData, 'createdAt' | 'expiresAt'>
): Promise<string> {
  const now = Date.now();
  const session: SessionData = {
    ...data,
    createdAt: now,
    expiresAt: now + SESSION_DURATION_MS,
  };

  const payload = encodePayloadBase64Url(JSON.stringify(session));
  const signature = await signPayload(payload);
  return `${payload}.${signature}`;
}

/**
 * Valida o token de sessão em tempo constante (compatível com Middleware e Server Routes)
 */
export async function verifySessionToken(
  token: string | undefined | null
): Promise<SessionData | null> {
  if (!token) return null;

  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [payload, signatureHex] = parts;
    const sigBytes = hexToBytes(signatureHex);
    if (!sigBytes) return null;

    const enc = new TextEncoder();
    const key = await importHmacKey('verify');
    const isValid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      enc.encode(payload)
    );

    if (!isValid) {
      return null;
    }

    const session: SessionData = JSON.parse(decodePayloadBase64(payload));

    if (typeof session.expiresAt !== 'number' || Date.now() > session.expiresAt) {
      return null;
    }

    return session;
  } catch {
    return null;
  }
}

export { SESSION_COOKIE_NAME, SESSION_DURATION_MS };
