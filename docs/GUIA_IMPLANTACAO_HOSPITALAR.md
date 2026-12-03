# Guia de Implantação Hospitalar — Goverdoc Pro

Este guia foi elaborado para que equipes de **TI Hospitalar / DBA Oracle** implantem o **Goverdoc Pro** no servidor do hospital em poucos minutos, com execução **100% Read-Only (somente `SELECT`) no banco Oracle do MV** (`DBAMV` e `EDITOR`) e persistência da aplicação em **PostgreSQL 16**.

---

## 1. Pré-requisitos de Infraestrutura

### Requisitos do Servidor de Aplicação
- **CPU / RAM**: mínimo `2 vCPUs` e `2 GB RAM` (recomendado `4 GB RAM` caso o hospital possua > 1.000 templates clínicos e múltiplos analistas simultâneos).
- **Sistema Operacional**:
  - **Linux (Ubuntu 22.04+, Debian 12+, RHEL/Rocky 8/9)** com Docker Engine + Docker Compose v2 (**forma mais rápida e recomendada** — já inclui Node.js 20 e driver `node-oracledb` v6+ em **Thin Mode** sem precisar de Oracle Instant Client; para Oracle 11g legado, compile com `INSTALL_ORACLE_INSTANT_CLIENT=true`).
  - **Windows Server (2019/2022)** via Docker Desktop **ou** Node.js 20 LTS (sem Instant Client obrigatório graças ao **Thin Mode**; Instant Client 64-bit é opcional apenas para Oracle 11g legado).
- **Rede**: acesso TCP do servidor da aplicação ao listener do banco Oracle MV (normalmente porta `1521`). Porta HTTP publicada padrão `3000` (recomenda-se publicar via Nginx/Traefik/IIS com HTTPS interno na rede hospitalar).

---

## 2. Passo 1 — Criar Usuário Oracle Somente Leitura (DBA MV)

Por segurança assistencial e auditoria, **nunca utilize o usuário `DBAMV` ou `SYS` em produção** na aplicação. Sempre que disponível, aponte a conexão para a réplica **Oracle Data Guard / Standby**.

1. Execute o script oficial [`SQL/00_grants_minimos_governanca_mv.sql`](../SQL/00_grants_minimos_governanca_mv.sql) conectado como DBA (`SYS` / `SYSTEM`).
2. O script cria o `PROFILE GOVERDOC_RO_PROFILE` (limites de sessões simultâneas, `IDLE_TIME`, `CPU_PER_CALL` e `LOGICAL_READS_PER_CALL`) e o usuário dedicado (ex.: `GOVERDOC_RO`) com permissão exclusiva de `CREATE SESSION` e `SELECT` nas tabelas necessárias dos schemas `DBAMV` e `EDITOR`.

---

## 3. Passo 2 — Instalação em 1 Comando

### Opção A — Linux com Docker (Recomendado)

Clone ou copie o repositório para o servidor e execute o instalador automatizado:

```bash
chmod +x scripts/deploy-linux.sh
./scripts/deploy-linux.sh
```

**O que o script faz automaticamente:**
1. Valida `docker` e `docker compose`.
2. Cria o diretório persistente `./data` (onde ficam conexões criptografadas, usuários, migrações e inventário BI).
3. Gera o arquivo `.env` a partir de `.env.example` e cria automaticamente uma chave criptográfica aleatória de 64 caracteres hexadecimais em `ENCRYPTION_KEY` (caso ainda não exista).
4. Solicita ou aplica a senha inicial do administrador (`DEFAULT_ADMIN_PASSWORD`, padrão inicial caso não editado).
5. Executa `docker compose up -d --build` e aguarda o healthcheck responder `200 OK` na porta `3000`.

### Opção B — Windows Server (PowerShell)

Abra o PowerShell na pasta do projeto e execute:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\scripts\deploy-windows.ps1
```

O script detecta automaticamente se o servidor possui **Docker** (subindo o container igual ao Linux) ou, na ausência de Docker, gera `.env` + `./data`, instala dependências (`npm ci --legacy-peer-deps`), executa `npm run build` e orienta/inicia a execução na porta `3000`.

### Opção C — Produção Enterprise (Imagem Pré-Compilada + Licença Offline Ed25519)

Para hospitais e redes que consomem imagem Docker privada pré-compilada (sem código-fonte no servidor):

1. Utilize o arquivo [`docker-compose.enterprise.yml`](../docker-compose.enterprise.yml).
2. Configure `GOVERDOC_IMAGE`, `GOVERDOC_LICENSE_PUBLIC_KEY` e forneça o token de licença em `GOVERDOC_LICENSE` ou `./data/license.key`.
3. Suba com `docker compose -f docker-compose.enterprise.yml up -d`.

### Opção D — Coolify / Portainer / Docker Compose Manual

1. Copie `.env.example` para `.env` e preencha:
   - `ENCRYPTION_KEY` (**obrigatória em produção**): gere com `openssl rand -hex 32`
   - `SESSION_SECRET` *(opcional)*: segredo dedicado para assinatura HMAC de sessão (usa `ENCRYPTION_KEY` se omitido)
   - `DEFAULT_ADMIN_PASSWORD` *(opcional)*: senha inicial do usuário `admin`; se omitida, uma senha aleatória forte é gerada e exibida no log do primeiro boot
   - `ENABLE_DEMO_MODE=false` *(padrão recomendado em produção para desativar o acesso Sandbox)*
2. Monte um volume persistente em `/app/data` para não perder configurações ao atualizar a imagem.
3. Suba com:
   ```bash
   docker compose up -d --build
   ```

---

## 4. Passo 3 — Onboarding Pós-Instalação no Portal (5 Minutos)

Após acessar `http://SEU_SERVIDOR:3000`:

1. **Primeiro Login & Troca de Senha (ou SSO Corporativo)**:
   - Entre na tela `/connect` com usuário **`admin`** e a senha definida em `DEFAULT_ADMIN_PASSWORD` (ou com o botão **SSO OIDC** / login **Active Directory LDAPS** se habilitados no `.env`).
   - Vá em **Configurações (`/configuracoes`) → aba `Usuários & Acesso`** para alterar a senha do `admin`, ativar **2FA TOTP** e cadastrar contas locais nos perfis `ADMIN`, `AUDITOR_LGPD`, `ANALISTA` ou `VISUALIZADOR`.
2. **Cadastrar a Conexão Oracle do Hospital**:
   - Em **Configurações → aba `Conexões Oracle`**:
     - Informe o **Nome do Ambiente** (ex.: `PRD MV` ou `DG Leitura`).
     - Informe o usuário Read-Only criado no Passo 1 (ex.: `GOVERDOC_RO`) e senha.
     - Informe a Connect String Oracle (ex.: `scan-mv.hospital.local:1521/PRDMV`).
     - Clique em **Registrar Conexão**, depois no ícone de frasco (**Testar Conectividade**) e em **Ativar**.
3. **Ativar Hospitais / Multi-Empresas**:
   - Em **Configurações → aba `Instituições (MV)`**, ative os códigos `CD_MULTI_EMPRESA` que correspondem às unidades assistenciais reais (desativando empresas administrativas/colégios/obras) e defina siglas curtas (ex.: `HOSP1`, `UTI`).
4. **Configurar Parâmetros, URL de Laudos e Auditoria de Similaridade (Opcional)**:
   - Em **Configurações → aba `Parâmetros & Report Web`**, ajuste a URL base do MV Editor Report para visualização direta de documentos fechados e a janela de dias (`auditDays`).
   - Os resultados do motor de Similaridade (`/api/scripts`, restrito a `ADMIN`) são gravados diretamente no **PostgreSQL próprio** da aplicação (`similarity_audit_results`), sem necessidade de criar tabelas ou views no Oracle do MV. Basta garantir os `SELECT`s da seção 5 de [`SQL/00_grants_minimos_governanca_mv.sql`](../SQL/00_grants_minimos_governanca_mv.sql).
   - Em **Auditoria de Similaridade (`/similaridade`) → aba `Mapeamentos Oracle`**, carregue o catálogo do banco e marque exatamente quais documentos e campos textuais (`TEXTO` / `TEXTAREA`) serão auditados.

---

## 5. Persistência e Rotina de Backup

O Goverdoc Pro **não grava absolutamente nenhum dado no banco Oracle do hospital (100% `SELECT`)**. Toda persistência da aplicação (usuários, conexões criptografadas com **AES-256-GCM**, configurações, Kanban de migração, inventário BI, resultados de similaridade e trilha de auditoria LGPD) reside no **PostgreSQL 16** (volume Docker `pgdata` ou banco PostgreSQL corporativo via `DATABASE_URL`). Ao subir com PostgreSQL pela primeira vez, arquivos JSON legados eventualmente existentes em `./data` são migrados automaticamente de forma idempotente.

> **Importante**: inclua o dump/snapshot do PostgreSQL (`pgdata`), o arquivo `.env` (`ENCRYPTION_KEY`) e a pasta `./data` na rotina diária de backup. Se restaurar o banco em outro servidor usando uma `ENCRYPTION_KEY` diferente, será necessário regravar a senha da conexão Oracle na interface.

---

## 6. Atualização de Versão e Troubleshooting

### Atualizar para uma nova versão
```bash
git pull origin main
docker compose up -d --build
```
Os dados em `./data` são preservados intactos durante a reconstrução.

### Solução rápida de problemas comuns
| Sintoma | Causa Provável | Resolução |
| :--- | :--- | :--- |
| `ORA-01017` / `ORA-12154` / Timeout | Credencial incorreta, firewall porta 1521 ou Service Name errado | Testar conectividade de rede do servidor ao SCAN Oracle e revisar usuário/Connect String na aba `Conexões Oracle`. |
| `NJS-045` / `DPI-1047` (Instant Client não encontrado) | `ORACLE_THICK_MODE=true` configurado sem Instant Client no servidor | Por padrão o driver `node-oracledb` v6 opera em **Thin Mode** (sem Instant Client). Desative `ORACLE_THICK_MODE` / limpe `ORACLE_CLIENT_PATH`, ou em Oracle 11g legado compile a imagem com `INSTALL_ORACLE_INSTANT_CLIENT=true` / informe o diretório 64-bit no Windows. |
| `ORA-00942` (table or view does not exist) | Usuário Oracle sem grant em alguma tabela `DBAMV`/`EDITOR` | Reexecutar [`SQL/00_grants_minimos_governanca_mv.sql`](../SQL/00_grants_minimos_governanca_mv.sql) (incluindo os `GRANT SELECT` do bloco 5 se utilizar o módulo de Similaridade). |
| Números iguais ao trocar período ou empresa | Cache antigo de browser após ajuste manual | Pressionar **Sincronizar** no cabeçalho da tela ou atualizar a aba. |
