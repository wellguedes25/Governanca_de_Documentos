import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';

function resolveAssetsRoot(): string {
  const fromEnv = (process.env.KIT_ASSETS_DIR || '').trim();
  if (fromEnv && fs.existsSync(/*turbopackIgnore: true*/ fromEnv)) return fromEnv;

  const containerPath = '/app/kit-assets';
  if (fs.existsSync(/*turbopackIgnore: true*/ containerPath)) return containerPath;

  const repoRoot = path.resolve(/*turbopackIgnore: true*/ process.cwd(), '..');
  if (fs.existsSync(/*turbopackIgnore: true*/ path.join(repoRoot, 'docker-compose.enterprise.yml'))) {
    return repoRoot;
  }

  throw new Error('Diretório de templates do Kit (kit-assets) não encontrado.');
}

function readAsset(relativePath: string, fallback = ''): string {
  try {
    const root = resolveAssetsRoot();
    const fullPath = path.join(/*turbopackIgnore: true*/ root, relativePath);
    if (fs.existsSync(/*turbopackIgnore: true*/ fullPath)) {
      return fs.readFileSync(/*turbopackIgnore: true*/ fullPath, 'utf-8');
    }
  } catch {
    // ignore and return fallback
  }
  return fallback;
}

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'hospital';
}

function randomPassword(length = 20): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export interface BuildHospitalKitInput {
  customerName: string;
  cnpj: string;
  oracleVersion: string;
  mvVersion: string;
  licenseId: string;
  licenseType: string;
  tier: string;
  expiresAt: string;
  licenseToken: string;
  publicKeyPem: string;
  imageRef: string;
  releaseTag: string;
  ghcrUsername?: string | null;
  ghcrToken?: string | null;
  enableSsoPlaceholder?: boolean;
}

export async function buildHospitalKitZip(input: BuildHospitalKitInput): Promise<{
  filename: string;
  buffer: Buffer;
  generatedAdminPassword: string;
}> {
  const zip = new JSZip();
  const slug = slugify(input.customerName);
  const folderName = `kit-goverdoc-${slug}`;
  const root = zip.folder(folderName)!;

  const encryptionKey = crypto.randomBytes(32).toString('hex');
  const postgresPassword = randomPassword(22);
  const adminPassword = `${randomPassword(10)}G1`;
  const isOracle11g = input.oracleVersion.trim() === '11g';
  const publicKeySingleLine = input.publicKeyPem.trim().replace(/\r?\n/g, '\\n');

  const composeContent = readAsset(
    'docker-compose.enterprise.yml',
    '# Erro: docker-compose.enterprise.yml não encontrado nos assets.\n'
  );
  const grantsSql = readAsset(
    'SQL/00_grants_minimos_governanca_mv.sql',
    '-- Erro: SQL/00_grants_minimos_governanca_mv.sql não encontrado nos assets.\n'
  );
  const guiaImplantacao = readAsset('docs/GUIA_IMPLANTACAO_HOSPITALAR.md');
  const roteiroPoc = readAsset('docs/trust-pack/ROTEIRO_POC_HOSPITALAR.md');
  const dossieSeguranca = readAsset('docs/trust-pack/DOSSIE_SEGURANCA_E_ARQUITETURA.md');
  const templateRipd = readAsset('docs/trust-pack/TEMPLATE_RIPD_LGPD_E_ENQUADRAMENTO_ANVISA.md');

  const envLines = [
    `# ==============================================================================`,
    `# Goverdoc Pro Enterprise — Configuração Pré-Gerada para ${input.customerName}`,
    `# CNPJ: ${input.cnpj} | Licença: ${input.licenseId} (${input.licenseType} - ${input.tier})`,
    `# ==============================================================================`,
    ``,
    `GOVERDOC_IMAGE=${input.imageRef}`,
    ``,
    `# Banco próprio da aplicação (PostgreSQL 16 interno no Docker Compose)`,
    `POSTGRES_DB=goverdoc`,
    `POSTGRES_USER=goverdoc`,
    `POSTGRES_PASSWORD=${postgresPassword}`,
    ``,
    `# Chave AES-256 gerada exclusivamente para esta instalação (faça backup seguro deste .env)`,
    `ENCRYPTION_KEY=${encryptionKey}`,
    ``,
    `# Senha inicial do administrador 'admin' (altere após o primeiro acesso)`,
    `DEFAULT_ADMIN_PASSWORD=${adminPassword}`,
    ``,
    `# Timeout de inatividade para estações hospitalares compartilhadas (minutos)`,
    `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES=20`,
    ``,
    `# Licenciamento Offline Ed25519 (não requer acesso à internet)`,
    `LICENSE_ENFORCEMENT=strict`,
    `GOVERDOC_LICENSE_PUBLIC_KEY="${publicKeySingleLine}"`,
    `GOVERDOC_LICENSE_PATH=/app/data/license.key`,
    ``,
    `# Driver Oracle MV (${isOracle11g ? 'Oracle 11g detectado: Thick Mode ativado' : 'Thin Mode padrão v6'})`,
    `ORACLE_THICK_MODE=${isOracle11g ? 'true' : 'false'}`,
    isOracle11g ? `ORACLE_CLIENT_PATH=/opt/oracle/instantclient` : `# ORACLE_CLIENT_PATH=`,
    ``,
    `# SSO Corporativo (Opcional — ajuste apenas se o hospital ativar Entra ID ou AD LDAPS)`,
    `OIDC_ENABLED=false`,
    `LDAP_ENABLED=false`,
  ];

  const hasRegistryCreds = Boolean(input.ghcrUsername && input.ghcrToken);
  const registryUser = input.ghcrUsername || '';
  const registryPass = input.ghcrToken || '';

  const installLinux = [
    `#!/usr/bin/env bash`,
    `set -euo pipefail`,
    ``,
    `echo "========================================================"`,
    `echo " Instalacao Goverdoc Pro Enterprise — ${input.customerName}"`,
    `echo "========================================================"`,
    ``,
    `if ! command -v docker >/dev/null 2>&1; then`,
    `  echo "[ERRO] Docker Engine nao encontrado. Instale o Docker antes de continuar."`,
    `  exit 1`,
    `fi`,
    ``,
    `if ! docker compose version >/dev/null 2>&1; then`,
    `  echo "[ERRO] Docker Compose v2 nao encontrado."`,
    `  exit 1`,
    `fi`,
    ``,
    `mkdir -p data`,
    ``,
    hasRegistryCreds
      ? [
          `echo "[1/3] Autenticando no registry privado (ghcr.io)..."`,
          `echo "${registryPass}" | docker login ghcr.io -u "${registryUser}" --password-stdin`,
        ].join('\n')
      : [
          `echo "[1/3] Verificando pacote offline ou login previo..."`,
          `if ls *.tar.gz >/dev/null 2>&1; then`,
          `  for pkg in *.tar.gz; do`,
          `    echo "Carregando imagem offline: $pkg"`,
          `    docker load -i "$pkg"`,
          `  done`,
          `fi`,
        ].join('\n'),
    ``,
    `echo "[2/3] Subindo PostgreSQL 16 + Goverdoc Pro..."`,
    `docker compose -f docker-compose.enterprise.yml up -d`,
    ``,
    `echo "[3/3] Aguardando aplicacao responder healthcheck (porta 3000)..."`,
    `for i in $(seq 1 30); do`,
    `  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then`,
    `    echo ""`,
    `    echo "========================================================"`,
    `    echo " Goverdoc Pro NO AR com sucesso!"`,
    `    echo " URL: http://$(hostname -I | awk '{print $1}'):3000"`,
    `    echo " Usuario inicial: admin"`,
    `    echo " Senha inicial:   ${adminPassword}"`,
    `    echo " (Consulte LEIA-ME_INICIO_RAPIDO.md para os proximos passos)"`,
    `    echo "========================================================"`,
    `    exit 0`,
    `  fi`,
    `  sleep 2`,
    `done`,
    ``,
    `echo "[AVISO] O container subiu, mas o healthcheck ainda esta iniciando."`,
    `echo "Verifique os logs com: docker compose -f docker-compose.enterprise.yml logs -f goverdoc-pro"`,
  ].join('\n') + '\n';

  const installWindows = [
    `$ErrorActionPreference = "Stop"`,
    `Write-Host "========================================================" -ForegroundColor Cyan`,
    `Write-Host " Instalacao Goverdoc Pro Enterprise — ${input.customerName}" -ForegroundColor Cyan`,
    `Write-Host "========================================================" -ForegroundColor Cyan`,
    ``,
    `if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {`,
    `  Write-Error "Docker Desktop / Docker Engine nao encontrado."`,
    `  exit 1`,
    `}`,
    ``,
    `New-Item -ItemType Directory -Force -Path "data" | Out-Null`,
    hasRegistryCreds
      ? [
          `Write-Host "[1/3] Autenticando no registry privado (ghcr.io)..."`,
          `"${registryPass}" | docker login ghcr.io -u "${registryUser}" --password-stdin`,
        ].join('\n')
      : [
          `Write-Host "[1/3] Verificando imagem offline (.tar.gz)..."`,
          `Get-ChildItem -Filter "*.tar.gz" | ForEach-Object { docker load -i $_.FullName }`,
        ].join('\n'),
    ``,
    `Write-Host "[2/3] Subindo PostgreSQL 16 + Goverdoc Pro..."`,
    `docker compose -f docker-compose.enterprise.yml up -d`,
    ``,
    `Write-Host "[3/3] Aguardando healthcheck em http://127.0.0.1:3000/api/health ..."`,
    `for ($i = 0; $i -lt 30; $i++) {`,
    `  try {`,
    `    $res = Invoke-WebRequest -Uri "http://127.0.0.1:3000/api/health" -UseBasicParsing -TimeoutSec 3`,
    `    if ($res.StatusCode -eq 200) {`,
    `      Write-Host "Goverdoc Pro NO AR! Acesse http://localhost:3000 (usuario: admin | senha: ${adminPassword})" -ForegroundColor Green`,
    `      exit 0`,
    `    }`,
    `  } catch {}`,
    `  Start-Sleep -Seconds 2`,
    `}`,
    `Write-Warning "Container iniciado. Confira os logs: docker compose -f docker-compose.enterprise.yml logs -f goverdoc-pro"`,
  ].join('\r\n') + '\r\n';

  const expiresDatePt = new Date(input.expiresAt).toLocaleDateString('pt-BR');
  const quickStart = [
    `# Guia Rápido de Implantação — ${input.customerName}`,
    ``,
    `- **CNPJ Licenciado:** \`${input.cnpj}\``,
    `- **ID da Licença:** \`${input.licenseId}\` (${input.licenseType} — Plano **${input.tier}**, válida até **${expiresDatePt}**)`,
    `- **Versão da Imagem:** \`${input.imageRef}\` (Release \`${input.releaseTag}\`)`,
    `- **Ambiente Alvo:** ${input.mvVersion} / Oracle ${input.oracleVersion}`,
    ``,
    `---`,
    ``,
    `## Passo 1 — DBA Oracle MV (100% Somente Leitura)`,
    `Conectado como \`SYS\` ou \`SYSTEM\` (preferencialmente na réplica **Standby / Data Guard**):`,
    `1. Execute o arquivo \`SQL/00_grants_minimos_governanca_mv.sql\`.`,
    `2. Isso cria o perfil de segurança \`GOVERDOC_RO_PROFILE\` e o usuário dedicado \`GOVERDOC_RO\` apenas com \`CREATE SESSION\` e \`SELECT\`.`,
    ``,
    `## Passo 2 — Infraestrutura (Instalação em 1 Comando)`,
    `Copie esta pasta inteira para o servidor Linux (ex.: \`/opt/goverdoc\`) e execute:`,
    ``,
    '```bash',
    `chmod +x instalar-linux.sh`,
    `./instalar-linux.sh`,
    '```',
    ``,
    `*(Em Windows Server, execute \`.\instalar-windows.ps1\` no PowerShell como Administrador).*`,
    ``,
    `O script automaticamente:`,
    hasRegistryCreds
      ? `- Autentica no registry GHCR e baixa a imagem oficial \`${input.imageRef}\`;`
      : `- Carrega a imagem offline (se houver \`.tar.gz\`) ou usa o Docker já autenticado;`,
    `- Sobe o PostgreSQL 16 isolado e o container do Goverdoc Pro usando o \`.env\` e a \`data/license.key\` já inclusos;`,
    `- Aguarda o healthcheck responder \`200 OK\` na porta \`3000\`.`,
    ``,
    `## Passo 3 — Primeiro Acesso ao Portal`,
    `- **URL:** \`http://IP_DO_SERVIDOR:3000\``,
    `- **Usuário inicial:** \`admin\``,
    `- **Senha inicial:** \`${adminPassword}\` *(altere após o primeiro acesso em Configurações → Usuários & Acesso)*`,
    ``,
    `Após logar:`,
    `1. Vá em **Configurações → Conexões Oracle** e cadastre o usuário \`GOVERDOC_RO\` + Connect String do MV.`,
    `2. Vá em **Configurações → Instituições (MV)** e ative os códigos \`CD_MULTI_EMPRESA\` assistenciais.`,
    `3. Consulte \`docs/ROTEIRO_POC_HOSPITALAR.md\` para o roteiro sugerido de testes e validação LGPD.`,
  ].join('\n') + '\n';

  root.file('docker-compose.enterprise.yml', composeContent);
  root.file('.env', envLines.join('\n') + '\n');
  root.file('data/license.key', input.licenseToken.trim() + '\n');
  root.file('instalar-linux.sh', installLinux, { unixPermissions: '755' });
  root.file('instalar-windows.ps1', installWindows);
  root.file('LEIA-ME_INICIO_RAPIDO.md', quickStart);
  root.file('SQL/00_grants_minimos_governanca_mv.sql', grantsSql);

  if (roteiroPoc) root.file('docs/ROTEIRO_POC_HOSPITALAR.md', roteiroPoc);
  if (guiaImplantacao) root.file('docs/GUIA_IMPLANTACAO_HOSPITALAR.md', guiaImplantacao);
  if (dossieSeguranca) root.file('docs/DOSSIE_SEGURANCA_E_ARQUITETURA.md', dossieSeguranca);
  if (templateRipd) root.file('docs/TEMPLATE_RIPD_LGPD_E_ENQUADRAMENTO_ANVISA.md', templateRipd);

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'UNIX',
  });

  return {
    filename: `kit-goverdoc-${slug}-${input.releaseTag}.zip`,
    buffer,
    generatedAdminPassword: adminPassword,
  };
}
