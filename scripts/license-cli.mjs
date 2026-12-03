#!/usr/bin/env node
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const TOKEN_PREFIX = 'GVD1.';

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input) {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(pad), 'base64');
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = 'true';
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

function printHelp() {
  console.log(`Uso:
  node scripts/license-cli.mjs keygen [--out-dir ./keys]
  node scripts/license-cli.mjs sign --private-key <pem> --customer <nome> --cnpj <cnpj> --tier <STANDARD|PRO|ENTERPRISE> --max-hospitals <n> --days <n> [--grace-days 15] [--features similaridade,sso,aiOllama,ha] [--out <arquivo>]
  node scripts/license-cli.mjs verify --public-key <pem> --license <token|arquivo>`);
}

const [, , command, ...rest] = process.argv;
const opts = parseArgs(rest);

if (command === 'keygen') {
  const outDir = path.resolve(opts['out-dir'] || './keys');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const privPath = path.join(outDir, 'license-private.pem');
  const pubPath = path.join(outDir, 'license-public.pem');
  fs.writeFileSync(privPath, privateKey, { encoding: 'utf-8', mode: 0o600 });
  fs.writeFileSync(pubPath, publicKey, { encoding: 'utf-8' });
  console.log(`Par Ed25519 gerado com sucesso:\n  Privada (MANTENHA EM SIGILO): ${privPath}\n  Pública (envie na app):       ${pubPath}`);
} else if (command === 'sign') {
  const privKeyPath = opts['private-key'];
  const customerName = opts['customer'];
  const cnpj = opts['cnpj'] || '00.000.000/0001-00';
  const tier = String(opts['tier'] || 'ENTERPRISE').toUpperCase();
  const maxHospitals = Number(opts['max-hospitals'] ?? 0);
  const days = Number(opts['days'] ?? 365);
  const gracePeriodDays = Number(opts['grace-days'] ?? 15);
  const rawFeatures = String(opts['features'] || 'similaridade,sso,aiOllama,ha')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!privKeyPath || !customerName) {
    printHelp();
    process.exit(1);
  }

  const privateKeyPem = fs.readFileSync(path.resolve(privKeyPath), 'utf-8');
  const privateKey = crypto.createPrivateKey(privateKeyPem);

  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + days * 86_400_000);
  const payload = {
    licenseId: `LIC-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
    customerName,
    cnpj,
    tier,
    maxHospitals,
    features: {
      similaridade: rawFeatures.includes('similaridade'),
      sso: rawFeatures.includes('sso'),
      aiOllama: rawFeatures.includes('aiOllama'),
      ha: rawFeatures.includes('ha'),
    },
    issuedAt: issuedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    gracePeriodDays,
  };

  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signingInput = Buffer.from(`${TOKEN_PREFIX}${payloadB64}`, 'utf8');
  const signature = crypto.sign(null, signingInput, privateKey);
  const token = `${TOKEN_PREFIX}${payloadB64}.${base64UrlEncode(signature)}`;

  if (opts['out']) {
    const outPath = path.resolve(opts['out']);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${token}\n`, 'utf-8');
    console.log(`Licença gravada em: ${outPath}`);
  } else {
    console.log(token);
  }
} else if (command === 'verify') {
  const pubKeyPath = opts['public-key'];
  const licenseInput = opts['license'];
  if (!pubKeyPath || !licenseInput) {
    printHelp();
    process.exit(1);
  }

  const publicKeyPem = fs.readFileSync(path.resolve(pubKeyPath), 'utf-8');
  const publicKey = crypto.createPublicKey(publicKeyPem);
  const token = fs.existsSync(licenseInput)
    ? fs.readFileSync(licenseInput, 'utf-8').trim()
    : licenseInput.trim();

  if (!token.startsWith(TOKEN_PREFIX)) {
    console.error('Erro: prefixo de licença inválido.');
    process.exit(1);
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    console.error('Erro: estrutura de token inválida.');
    process.exit(1);
  }

  const [, payloadB64, sigB64] = parts;
  const ok = crypto.verify(
    null,
    Buffer.from(`${TOKEN_PREFIX}${payloadB64}`, 'utf8'),
    publicKey,
    base64UrlDecode(sigB64)
  );
  if (!ok) {
    console.error('Assinatura Ed25519 INVÁLIDA!');
    process.exit(1);
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  console.log('Assinatura Ed25519 VÁLIDA!');
  console.log(JSON.stringify(payload, null, 2));
} else {
  printHelp();
  process.exit(command ? 1 : 0);
}
