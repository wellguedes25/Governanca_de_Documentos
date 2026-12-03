import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const LEGACY_CBC_ALGORITHM = 'aes-256-cbc';
const LEGACY_CBC_PREFIX = 'encrypted:';

const GCM_ALGORITHM = 'aes-256-gcm';
const GCM_PREFIX = 'enc-gcm:';
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;

declare global {
  var __goverdocKeyWarned: boolean | undefined;
}

function parseOrDeriveKey(rawKey: string): Buffer {
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  return crypto.createHash('sha256').update(trimmed).digest();
}

function getOrGenerateKey(): Buffer {
  // 1. Prioriza variável de ambiente (obrigatório em containers/produção)
  if (process.env.ENCRYPTION_KEY && process.env.ENCRYPTION_KEY.trim().length > 0) {
    return parseOrDeriveKey(process.env.ENCRYPTION_KEY);
  }

  // 2. Fallback para arquivo dedicado em data/ (persistente no volume)
  const dataKeyPath = path.join(process.cwd(), 'data', '.encryption_key');
  try {
    if (fs.existsSync(dataKeyPath)) {
      const saved = fs.readFileSync(dataKeyPath, 'utf-8').trim();
      if (saved.length > 0) {
        return parseOrDeriveKey(saved);
      }
    }
  } catch {
    // Segue para fallback .env
  }

  // 3. Fallback legado para .env local
  const envPath = path.join(process.cwd(), '.env');
  try {
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, 'utf-8');
      const match = envContent.match(/^ENCRYPTION_KEY=(.+)$/m);
      if (match && match[1] && match[1].trim().length > 0) {
        return parseOrDeriveKey(match[1]);
      }
    }
  } catch {
    // Ignora falha de leitura
  }

  if (process.env.NODE_ENV === 'production' && !globalThis.__goverdocKeyWarned) {
    globalThis.__goverdocKeyWarned = true;
    console.warn(
      '[Encryption] ENCRYPTION_KEY não definida no ambiente de produção. Recomenda-se configurar ENCRYPTION_KEY via variável de ambiente/Secret Manager; gerando chave local em data/.encryption_key (0600).'
    );
  }

  // 4. Gera e tenta salvar em data/.encryption_key (0600)
  const newKey = crypto.randomBytes(32).toString('hex');
  try {
    const dataDir = path.dirname(dataKeyPath);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(dataKeyPath, `${newKey}\n`, { encoding: 'utf-8', mode: 0o600 });
  } catch {
    try {
      fs.writeFileSync(envPath, `\nENCRYPTION_KEY=${newKey}\n`, { encoding: 'utf-8', flag: 'a' });
    } catch {
      // Último recurso: usa chave gerada em memória
    }
  }
  return Buffer.from(newKey, 'hex');
}

export function isEncryptedValue(value: string | undefined | null): boolean {
  if (!value) return false;
  return value.startsWith(GCM_PREFIX) || value.startsWith(LEGACY_CBC_PREFIX);
}

export function encrypt(text: string): string {
  if (!text) return text;
  if (text.startsWith(GCM_PREFIX)) return text;

  const plainText = text.startsWith(LEGACY_CBC_PREFIX) ? decrypt(text) : text;
  const key = getOrGenerateKey();
  const iv = crypto.randomBytes(GCM_IV_BYTES);
  const cipher = crypto.createCipheriv(GCM_ALGORITHM, key, iv, {
    authTagLength: GCM_TAG_BYTES,
  });

  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  return `${GCM_PREFIX}${iv.toString('hex')}:${authTag}:${encrypted}`;
}

export function decrypt(encryptedText: string): string {
  if (!encryptedText) return encryptedText;

  if (encryptedText.startsWith(GCM_PREFIX)) {
    try {
      const key = getOrGenerateKey();
      const parts = encryptedText.substring(GCM_PREFIX.length).split(':');
      if (parts.length !== 3) return encryptedText;

      const [ivHex, authTagHex, encryptedData] = parts;
      const iv = Buffer.from(ivHex, 'hex');
      const authTag = Buffer.from(authTagHex, 'hex');

      const decipher = crypto.createDecipheriv(GCM_ALGORITHM, key, iv, {
        authTagLength: GCM_TAG_BYTES,
      });
      decipher.setAuthTag(authTag);

      let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    } catch (error) {
      console.error('[Encryption] Failed to decrypt AES-GCM string', error);
      return encryptedText;
    }
  }

  if (encryptedText.startsWith(LEGACY_CBC_PREFIX)) {
    try {
      const key = getOrGenerateKey();
      const parts = encryptedText.substring(LEGACY_CBC_PREFIX.length).split(':');
      if (parts.length !== 2) return encryptedText;

      const iv = Buffer.from(parts[0], 'hex');
      const encryptedData = parts[1];

      const decipher = crypto.createDecipheriv(LEGACY_CBC_ALGORITHM, key, iv);
      let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
      decrypted += decipher.final('utf8');

      return decrypted;
    } catch (error) {
      console.error('[Encryption] Failed to decrypt legacy AES-CBC string', error);
      return encryptedText;
    }
  }

  return encryptedText;
}
