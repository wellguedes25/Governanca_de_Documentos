import crypto from 'crypto';
import { mapCorporateGroupsToRole, type UserRole } from '@/lib/rbac';

export const OIDC_TX_COOKIE_NAME = 'goverdoc_oidc_tx';

interface OidcDiscoveryDoc {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
}

interface JwkKey extends crypto.JsonWebKey {
  kid?: string;
  use?: string;
  alg?: string;
  kty?: string;
}

export interface OidcTransaction {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectPath: string;
  expiresAt: number;
}

export interface OidcAuthenticatedUser {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  groups: string[];
}

declare global {
  var __goverdocOidcDiscovery: { url: string; doc: OidcDiscoveryDoc; fetchedAt: number } | undefined;
  var __goverdocOidcJwks: { uri: string; keys: JwkKey[]; fetchedAt: number } | undefined;
}

export function isOidcEnabled(): boolean {
  return (
    process.env.OIDC_ENABLED === 'true' &&
    Boolean((process.env.OIDC_ISSUER_URL || '').trim()) &&
    Boolean((process.env.OIDC_CLIENT_ID || '').trim()) &&
    Boolean((process.env.OIDC_CLIENT_SECRET || '').trim())
  );
}

export function getOidcProviderName(): string {
  return (process.env.OIDC_PROVIDER_NAME || '').trim() || 'SSO Corporativo';
}

function getTxSigningKey(): string {
  const secret = (process.env.SESSION_SECRET || process.env.ENCRYPTION_KEY || '').trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET ou ENCRYPTION_KEY é obrigatória para OIDC em produção.');
  }
  return 'goverdoc-dev-oidc-tx-key';
}

function signTxPayload(encodedPayload: string): string {
  return crypto.createHmac('sha256', getTxSigningKey()).update(encodedPayload).digest('hex');
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(pad), 'base64');
}

export function createOidcTransactionCookie(redirectPath: string): {
  tx: OidcTransaction;
  cookieValue: string;
} {
  const safeRedirect = redirectPath.startsWith('/') && !redirectPath.startsWith('//')
    ? redirectPath
    : '/dashboard';

  const tx: OidcTransaction = {
    state: base64UrlEncode(crypto.randomBytes(24)),
    nonce: base64UrlEncode(crypto.randomBytes(24)),
    codeVerifier: base64UrlEncode(crypto.randomBytes(32)),
    redirectPath: safeRedirect,
    expiresAt: Date.now() + 10 * 60 * 1000,
  };

  const encoded = base64UrlEncode(JSON.stringify(tx));
  const sig = signTxPayload(encoded);
  return { tx, cookieValue: `${encoded}.${sig}` };
}

export function verifyOidcTransactionCookie(rawCookie: string | undefined): OidcTransaction | null {
  if (!rawCookie) return null;
  const parts = rawCookie.split('.');
  if (parts.length !== 2) return null;

  const [encoded, sigHex] = parts;
  const expectedHex = signTxPayload(encoded);
  if (sigHex.length !== expectedHex.length) return null;

  const validSig = crypto.timingSafeEqual(
    Buffer.from(sigHex, 'utf8'),
    Buffer.from(expectedHex, 'utf8')
  );
  if (!validSig) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded).toString('utf8')) as OidcTransaction;
    if (!parsed.state || !parsed.nonce || !parsed.codeVerifier) return null;
    if (Date.now() > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getOidcDiscovery(): Promise<OidcDiscoveryDoc> {
  const issuer = (process.env.OIDC_ISSUER_URL || '').trim().replace(/\/+$/, '');
  if (!issuer) throw new Error('OIDC_ISSUER_URL não configurada.');

  const cached = globalThis.__goverdocOidcDiscovery;
  if (cached && cached.url === issuer && Date.now() - cached.fetchedAt < 3600_000) {
    return cached.doc;
  }

  const res = await fetch(`${issuer}/.well-known/openid-configuration`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Falha ao consultar OIDC Discovery (${res.status}).`);
  }
  const doc = (await res.json()) as OidcDiscoveryDoc;
  if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
    throw new Error('Documento OIDC Discovery incompleto.');
  }

  globalThis.__goverdocOidcDiscovery = { url: issuer, doc, fetchedAt: Date.now() };
  return doc;
}

export function resolveOidcRedirectUri(requestUrl: string): string {
  const explicit = (process.env.OIDC_REDIRECT_URI || '').trim();
  if (explicit) return explicit;
  const base = (process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (base) return `${base}/api/auth/oidc/callback`;
  const url = new URL(requestUrl);
  return `${url.origin}/api/auth/oidc/callback`;
}

export async function buildOidcAuthorizationUrl(
  tx: OidcTransaction,
  requestUrl: string
): Promise<string> {
  const discovery = await getOidcDiscovery();
  const clientId = (process.env.OIDC_CLIENT_ID || '').trim();
  const scopes = (process.env.OIDC_SCOPES || 'openid profile email').trim();
  const codeChallenge = base64UrlEncode(
    crypto.createHash('sha256').update(tx.codeVerifier).digest()
  );

  const authUrl = new URL(discovery.authorization_endpoint);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', resolveOidcRedirectUri(requestUrl));
  authUrl.searchParams.set('scope', scopes);
  authUrl.searchParams.set('state', tx.state);
  authUrl.searchParams.set('nonce', tx.nonce);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  return authUrl.toString();
}

async function fetchJwksKeys(jwksUri: string, forceRefresh = false): Promise<JwkKey[]> {
  const cached = globalThis.__goverdocOidcJwks;
  if (!forceRefresh && cached && cached.uri === jwksUri && Date.now() - cached.fetchedAt < 3600_000) {
    return cached.keys;
  }

  const res = await fetch(jwksUri, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Falha ao carregar JWKS do provedor OIDC (${res.status}).`);
  }
  const data = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  globalThis.__goverdocOidcJwks = { uri: jwksUri, keys, fetchedAt: Date.now() };
  return keys;
}

function mapJwtAlgToNodeAlg(alg: string): { hashAlg: string; isEcdsa: boolean } {
  switch (alg) {
    case 'RS256':
      return { hashAlg: 'RSA-SHA256', isEcdsa: false };
    case 'RS384':
      return { hashAlg: 'RSA-SHA384', isEcdsa: false };
    case 'RS512':
      return { hashAlg: 'RSA-SHA512', isEcdsa: false };
    case 'ES256':
      return { hashAlg: 'SHA256', isEcdsa: true };
    case 'ES384':
      return { hashAlg: 'SHA384', isEcdsa: true };
    default:
      throw new Error(`Algoritmo JWT OIDC não suportado: ${alg}`);
  }
}

async function verifyIdToken(
  idToken: string,
  discovery: OidcDiscoveryDoc,
  expectedNonce: string
): Promise<Record<string, unknown>> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('ID Token OIDC inválido.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const claims = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as Record<string, unknown>;

  if (!header.alg) {
    throw new Error('Cabeçalho do ID Token sem algoritmo.');
  }

  let keys = await fetchJwksKeys(discovery.jwks_uri, false);
  let jwk = header.kid
    ? keys.find((k) => k.kid === header.kid)
    : keys.find((k) => !k.use || k.use === 'sig');

  if (!jwk) {
    keys = await fetchJwksKeys(discovery.jwks_uri, true);
    jwk = header.kid
      ? keys.find((k) => k.kid === header.kid)
      : keys.find((k) => !k.use || k.use === 'sig');
  }

  if (!jwk) {
    throw new Error('Chave pública JWKS correspondente não encontrada.');
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const { hashAlg, isEcdsa } = mapJwtAlgToNodeAlg(header.alg);
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = base64UrlDecode(sigB64);

  const verified = isEcdsa
    ? crypto.verify(hashAlg, signingInput, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature)
    : crypto.verify(hashAlg, signingInput, publicKey, signature);

  if (!verified) {
    throw new Error('Assinatura criptográfica do ID Token OIDC inválida.');
  }

  const clientId = (process.env.OIDC_CLIENT_ID || '').trim();
  const configuredIssuer = (process.env.OIDC_ISSUER_URL || '').trim().replace(/\/+$/, '');
  const tokenIssuer = String(claims.iss || '').replace(/\/+$/, '');
  if (
    tokenIssuer !== discovery.issuer.replace(/\/+$/, '') &&
    tokenIssuer !== configuredIssuer
  ) {
    throw new Error('Emissor (iss) do ID Token não confere com o provedor configurado.');
  }

  const aud = claims.aud;
  const audValid = Array.isArray(aud) ? aud.includes(clientId) : aud === clientId;
  if (!audValid) {
    throw new Error('Audiência (aud) do ID Token inválida.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp + 60 < nowSec) {
    throw new Error('ID Token OIDC expirado.');
  }

  if (claims.nonce !== expectedNonce) {
    throw new Error('Nonce do ID Token OIDC inválido.');
  }

  return claims;
}

export async function exchangeAndVerifyOidcCode(params: {
  code: string;
  codeVerifier: string;
  expectedNonce: string;
  requestUrl: string;
}): Promise<OidcAuthenticatedUser> {
  const discovery = await getOidcDiscovery();
  const clientId = (process.env.OIDC_CLIENT_ID || '').trim();
  const clientSecret = (process.env.OIDC_CLIENT_SECRET || '').trim();

  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: resolveOidcRedirectUri(params.requestUrl),
    client_id: clientId,
    client_secret: clientSecret,
    code_verifier: params.codeVerifier,
  });

  const tokenRes = await fetch(discovery.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
    cache: 'no-store',
  });

  const tokenJson = (await tokenRes.json()) as {
    id_token?: string;
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!tokenRes.ok || !tokenJson.id_token) {
    throw new Error(
      tokenJson.error_description || tokenJson.error || 'Falha ao trocar código OIDC por token.'
    );
  }

  const claims = await verifyIdToken(tokenJson.id_token, discovery, params.expectedNonce);
  const groupsClaim = (process.env.OIDC_GROUPS_CLAIM || 'groups').trim();
  let rawGroups = claims[groupsClaim];

  if (
    !Array.isArray(rawGroups) &&
    discovery.userinfo_endpoint &&
    tokenJson.access_token &&
    process.env.OIDC_FETCH_USERINFO === 'true'
  ) {
    const uiRes = await fetch(discovery.userinfo_endpoint, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      cache: 'no-store',
    });
    if (uiRes.ok) {
      const uiJson = (await uiRes.json()) as Record<string, unknown>;
      rawGroups = uiJson[groupsClaim];
    }
  }

  const groups = Array.isArray(rawGroups)
    ? rawGroups.map((g) => String(g)).filter(Boolean)
    : typeof rawGroups === 'string'
      ? [rawGroups]
      : [];

  const sub = String(claims.sub || '');
  const username = String(claims.preferred_username || claims.email || sub || 'sso-user')
    .trim()
    .toLowerCase();
  const name = String(claims.name || claims.preferred_username || claims.email || username).trim();
  const role = mapCorporateGroupsToRole(groups);

  return {
    id: `oidc:${sub || username}`,
    username,
    name,
    role,
    groups,
  };
}
