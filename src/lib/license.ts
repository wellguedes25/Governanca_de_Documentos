import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type LicenseTier = 'STANDARD' | 'PRO' | 'ENTERPRISE';
export type LicenseFeatureKey = 'similaridade' | 'sso' | 'aiOllama' | 'ha';

export interface LicensePayload {
  licenseId: string;
  customerName: string;
  cnpj: string;
  tier: LicenseTier;
  maxHospitals: number;
  features: Record<LicenseFeatureKey, boolean>;
  issuedAt: string;
  expiresAt: string;
  gracePeriodDays: number;
}

export interface LicenseStatus {
  state: 'ACTIVE' | 'GRACE_PERIOD' | 'EXPIRED' | 'INVALID' | 'UNLICENSED_DEV';
  enforced: boolean;
  daysRemaining: number | null;
  graceDaysRemaining: number | null;
  payload: LicensePayload | null;
  message: string;
}

declare global {
  var __goverdocLicenseCache: { status: LicenseStatus; cachedAt: number } | undefined;
}

const LICENSE_CACHE_TTL_MS = 60_000;
const TOKEN_PREFIX = 'GVD1.';

function readPublicKeyPem(): string | null {
  const inline = (process.env.GOVERDOC_LICENSE_PUBLIC_KEY || '').trim();
  if (inline) {
    return inline.replace(/\\n/g, '\n');
  }
  const keyPath = (process.env.GOVERDOC_LICENSE_PUBLIC_KEY_PATH || '').trim();
  if (keyPath && fs.existsSync(keyPath)) {
    return fs.readFileSync(keyPath, 'utf-8').trim();
  }
  return null;
}

function readLicenseToken(): string | null {
  const inline = (process.env.GOVERDOC_LICENSE || '').trim();
  if (inline) return inline;

  const filePath =
    (process.env.GOVERDOC_LICENSE_PATH || '').trim() ||
    path.join(process.cwd(), 'data', 'license.key');

  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, 'utf-8').trim();
    return raw || null;
  }
  return null;
}

function base64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(pad), 'base64');
}

function computeLicenseStatus(): LicenseStatus {
  const publicKeyPem = readPublicKeyPem();
  const strictMode = process.env.LICENSE_ENFORCEMENT === 'strict';

  if (!publicKeyPem && !strictMode) {
    return {
      state: 'UNLICENSED_DEV',
      enforced: false,
      daysRemaining: null,
      graceDaysRemaining: null,
      payload: null,
      message: 'Modo desenvolvimento sem enforcement de licença configurado.',
    };
  }

  if (!publicKeyPem) {
    return {
      state: 'INVALID',
      enforced: true,
      daysRemaining: null,
      graceDaysRemaining: null,
      payload: null,
      message: 'Chave pública de licenciamento (GOVERDOC_LICENSE_PUBLIC_KEY) não configurada.',
    };
  }

  const token = readLicenseToken();
  if (!token) {
    return {
      state: 'INVALID',
      enforced: true,
      daysRemaining: null,
      graceDaysRemaining: null,
      payload: null,
      message: 'Arquivo ou variável de licença (GOVERDOC_LICENSE) não encontrado.',
    };
  }

  if (!token.startsWith(TOKEN_PREFIX)) {
    return {
      state: 'INVALID',
      enforced: true,
      daysRemaining: null,
      graceDaysRemaining: null,
      payload: null,
      message: 'Formato de licença inválido.',
    };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return {
      state: 'INVALID',
      enforced: true,
      daysRemaining: null,
      graceDaysRemaining: null,
      payload: null,
      message: 'Estrutura de token de licença corrompida.',
    };
  }

  const [, payloadB64, sigB64] = parts;
  try {
    const publicKey = crypto.createPublicKey(publicKeyPem);
    const signedData = Buffer.from(`${TOKEN_PREFIX}${payloadB64}`, 'utf8');
    const signature = base64UrlToBuffer(sigB64);

    const verified = crypto.verify(null, signedData, publicKey, signature);
    if (!verified) {
      return {
        state: 'INVALID',
        enforced: true,
        daysRemaining: null,
        graceDaysRemaining: null,
        payload: null,
        message: 'Assinatura criptográfica Ed25519 da licença inválida.',
      };
    }

    const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as LicensePayload;
    const expiresMs = new Date(payload.expiresAt).getTime();
    if (!Number.isFinite(expiresMs)) {
      return {
        state: 'INVALID',
        enforced: true,
        daysRemaining: null,
        graceDaysRemaining: null,
        payload: null,
        message: 'Data de expiração da licença inválida.',
      };
    }

    const nowMs = Date.now();
    const msPerDay = 86_400_000;
    const graceDays = Math.max(0, Number(payload.gracePeriodDays ?? 15) || 0);
    const graceEndMs = expiresMs + graceDays * msPerDay;

    if (nowMs <= expiresMs) {
      const daysRemaining = Math.max(0, Math.ceil((expiresMs - nowMs) / msPerDay));
      return {
        state: 'ACTIVE',
        enforced: true,
        daysRemaining,
        graceDaysRemaining: null,
        payload,
        message: `Licença ${payload.tier} ativa para ${payload.customerName} (${daysRemaining} dia(s) restante(s)).`,
      };
    }

    if (nowMs <= graceEndMs) {
      const graceDaysRemaining = Math.max(1, Math.ceil((graceEndMs - nowMs) / msPerDay));
      return {
        state: 'GRACE_PERIOD',
        enforced: true,
        daysRemaining: 0,
        graceDaysRemaining,
        payload,
        message: `Licença expirada em período de carência (${graceDaysRemaining} dia(s) restante(s)). Providencie a renovação.`,
      };
    }

    return {
      state: 'EXPIRED',
      enforced: true,
      daysRemaining: 0,
      graceDaysRemaining: 0,
      payload,
      message: `Licença expirada em ${new Date(expiresMs).toLocaleDateString('pt-BR')}. Contate o fornecedor para renovação.`,
    };
  } catch (err) {
    console.error('[License] Erro ao validar licença:', err);
    return {
      state: 'INVALID',
      enforced: true,
      daysRemaining: null,
      graceDaysRemaining: null,
      payload: null,
      message: 'Falha ao decodificar ou verificar a licença corporativa.',
    };
  }
}

export function getLicenseStatus(forceRefresh = false): LicenseStatus {
  const cached = globalThis.__goverdocLicenseCache;
  if (!forceRefresh && cached && Date.now() - cached.cachedAt < LICENSE_CACHE_TTL_MS) {
    return cached.status;
  }
  const status = computeLicenseStatus();
  globalThis.__goverdocLicenseCache = { status, cachedAt: Date.now() };
  return status;
}

export function isFeatureLicensed(feature: LicenseFeatureKey): boolean {
  const status = getLicenseStatus();
  if (!status.enforced) return true;
  if (status.state !== 'ACTIVE' && status.state !== 'GRACE_PERIOD') {
    return false;
  }
  return Boolean(status.payload?.features?.[feature]);
}

export function checkHospitalLimit(activeCount: number): {
  allowed: boolean;
  maxHospitals: number;
} {
  const status = getLicenseStatus();
  if (!status.enforced) {
    return { allowed: true, maxHospitals: 0 };
  }
  if (status.state !== 'ACTIVE' && status.state !== 'GRACE_PERIOD') {
    return { allowed: false, maxHospitals: status.payload?.maxHospitals ?? 0 };
  }
  const maxHospitals = Number(status.payload?.maxHospitals ?? 0);
  if (maxHospitals <= 0) {
    return { allowed: true, maxHospitals: 0 };
  }
  return {
    allowed: activeCount <= maxHospitals,
    maxHospitals,
  };
}
