import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { LicenseFeaturesMap } from '@/db/schema';

export type LicenseTier = 'STANDARD' | 'PRO' | 'ENTERPRISE';

export interface SignedLicensePayload {
  licenseId: string;
  customerName: string;
  cnpj: string;
  tier: LicenseTier;
  maxHospitals: number;
  features: LicenseFeaturesMap;
  issuedAt: string;
  expiresAt: string;
  gracePeriodDays: number;
}

export interface LicenseVerificationResult {
  valid: boolean;
  state: 'ACTIVE' | 'GRACE_PERIOD' | 'EXPIRED' | 'INVALID';
  daysRemaining: number | null;
  graceDaysRemaining: number | null;
  payload: SignedLicensePayload | null;
  message: string;
}

const TOKEN_PREFIX = 'GVD1.';

function base64UrlEncode(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): Buffer {
  const norm = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (norm.length % 4)) % 4;
  return Buffer.from(norm + '='.repeat(pad), 'base64');
}

export function readPrivateKeyPem(): string | null {
  const inline = (process.env.GOVERDOC_LICENSE_PRIVATE_KEY || '').trim();
  if (inline) {
    return inline.replace(/\\n/g, '\n');
  }
  const keyPath = (process.env.GOVERDOC_LICENSE_PRIVATE_KEY_PATH || '').trim();
  if (keyPath && fs.existsSync(keyPath)) {
    return fs.readFileSync(keyPath, 'utf-8').trim();
  }
  return null;
}

export function isSigningKeyConfigured(): boolean {
  return readPrivateKeyPem() !== null;
}

export function getPublicKeyPemFromPrivate(privateKeyPem?: string): string {
  const pem = (privateKeyPem || readPrivateKeyPem() || '').trim();
  if (!pem) {
    throw new Error(
      'Chave privada Ed25519 não configurada (GOVERDOC_LICENSE_PRIVATE_KEY). Configure no Coolify para assinar licenças.'
    );
  }
  const privKeyObj = crypto.createPrivateKey(pem);
  const pubKeyObj = crypto.createPublicKey(privKeyObj);
  return pubKeyObj.export({ type: 'spki', format: 'pem' }).toString().trim();
}

export function generateEd25519Keypair(): {
  privateKeyPem: string;
  publicKeyPem: string;
  privateKeySingleLine: string;
  publicKeySingleLine: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return {
    privateKeyPem: privateKey.trim(),
    publicKeyPem: publicKey.trim(),
    privateKeySingleLine: privateKey.trim().replace(/\n/g, '\\n'),
    publicKeySingleLine: publicKey.trim().replace(/\n/g, '\\n'),
  };
}

export function signLicensePayload(input: {
  licenseId?: string;
  customerName: string;
  cnpj: string;
  tier: LicenseTier;
  maxHospitals: number;
  features: LicenseFeaturesMap;
  days: number;
  gracePeriodDays: number;
}): { token: string; payload: SignedLicensePayload } {
  const privatePem = readPrivateKeyPem();
  if (!privatePem) {
    throw new Error(
      'GOVERDOC_LICENSE_PRIVATE_KEY não configurada. Adicione a chave privada Ed25519 nas variáveis do Coolify.'
    );
  }

  const privateKey = crypto.createPrivateKey(privatePem);
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + input.days * 86_400_000);
  const licenseId = input.licenseId || `LIC-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

  const payload: SignedLicensePayload = {
    licenseId,
    customerName: input.customerName.trim(),
    cnpj: input.cnpj.trim(),
    tier: input.tier,
    maxHospitals: Number(input.maxHospitals) || 0,
    features: {
      similaridade: Boolean(input.features.similaridade),
      sso: Boolean(input.features.sso),
      aiOllama: Boolean(input.features.aiOllama),
      ha: Boolean(input.features.ha),
    },
    issuedAt: issuedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    gracePeriodDays: Math.max(0, Number(input.gracePeriodDays) || 0),
  };

  const payloadEncoded = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto.sign(null, Buffer.from(payloadEncoded, 'utf8'), privateKey);
  const token = `${TOKEN_PREFIX}${payloadEncoded}.${base64UrlEncode(signature)}`;

  return { token, payload };
}

export function verifyLicenseToken(token: string, customPublicKeyPem?: string): LicenseVerificationResult {
  const cleaned = String(token || '').trim();
  if (!cleaned.startsWith(TOKEN_PREFIX)) {
    return {
      valid: false,
      state: 'INVALID',
      daysRemaining: null,
      graceDaysRemaining: null,
      payload: null,
      message: 'Token inválido (esperado prefixo GVD1.).',
    };
  }

  const body = cleaned.slice(TOKEN_PREFIX.length);
  const parts = body.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      valid: false,
      state: 'INVALID',
      daysRemaining: null,
      graceDaysRemaining: null,
      payload: null,
      message: 'Estrutura do token GVD1 corrompida.',
    };
  }

  const [payloadEncoded, sigEncoded] = parts;

  let publicPem = (customPublicKeyPem || '').trim().replace(/\\n/g, '\n');
  if (!publicPem) {
    try {
      publicPem = getPublicKeyPemFromPrivate();
    } catch {
      const envPub = (process.env.GOVERDOC_LICENSE_PUBLIC_KEY || '').trim();
      if (envPub) {
        publicPem = envPub.replace(/\\n/g, '\n');
      } else {
        const localPubPath = path.join(process.cwd(), 'keys', 'license-public.pem');
        if (fs.existsSync(localPubPath)) {
          publicPem = fs.readFileSync(localPubPath, 'utf-8').trim();
        }
      }
    }
  }

  if (!publicPem) {
    return {
      valid: false,
      state: 'INVALID',
      daysRemaining: null,
      graceDaysRemaining: null,
      payload: null,
      message: 'Nenhuma chave pública/privada disponível para verificar a assinatura.',
    };
  }

  try {
    const publicKey = crypto.createPublicKey(publicPem);
    const ok = crypto.verify(
      null,
      Buffer.from(payloadEncoded, 'utf8'),
      publicKey,
      base64UrlDecode(sigEncoded)
    );
    if (!ok) {
      return {
        valid: false,
        state: 'INVALID',
        daysRemaining: null,
        graceDaysRemaining: null,
        payload: null,
        message: 'Assinatura criptográfica Ed25519 inválida (token adulterado ou de outra chave).',
      };
    }

    const payload = JSON.parse(base64UrlDecode(payloadEncoded).toString('utf8')) as SignedLicensePayload;
    const expiresMs = Date.parse(payload.expiresAt);
    if (!Number.isFinite(expiresMs)) {
      return {
        valid: false,
        state: 'INVALID',
        daysRemaining: null,
        graceDaysRemaining: null,
        payload: null,
        message: 'Data de expiração inválida.',
      };
    }

    const nowMs = Date.now();
    const graceDays = Number(payload.gracePeriodDays ?? 15);
    const graceDeadlineMs = expiresMs + graceDays * 86_400_000;

    if (nowMs <= expiresMs) {
      const daysRemaining = Math.max(0, Math.ceil((expiresMs - nowMs) / 86_400_000));
      return {
        valid: true,
        state: 'ACTIVE',
        daysRemaining,
        graceDaysRemaining: graceDays,
        payload,
        message: `Licença autêntica e ativa para ${payload.customerName} (${daysRemaining} dias restantes).`,
      };
    }

    if (nowMs <= graceDeadlineMs) {
      const graceDaysRemaining = Math.max(0, Math.ceil((graceDeadlineMs - nowMs) / 86_400_000));
      return {
        valid: true,
        state: 'GRACE_PERIOD',
        daysRemaining: 0,
        graceDaysRemaining,
        payload,
        message: `Licença em período de carência (${graceDaysRemaining} dia(s) restantes).`,
      };
    }

    return {
      valid: false,
      state: 'EXPIRED',
      daysRemaining: 0,
      graceDaysRemaining: 0,
      payload,
      message: `Licença expirada em ${new Date(expiresMs).toLocaleDateString('pt-BR')}.`,
    };
  } catch (err: unknown) {
    return {
      valid: false,
      state: 'INVALID',
      daysRemaining: null,
      graceDaysRemaining: null,
      payload: null,
      message: err instanceof Error ? err.message : 'Erro ao validar token.',
    };
  }
}
