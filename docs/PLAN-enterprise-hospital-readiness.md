# Plano Mestre — Goverdoc Pro Enterprise Self-Hosted (4 Fases)

> Roadmap arquitetural e de segurança (Opção B — **Enterprise Self-Hosted**) para escalar o **Goverdoc Pro** para grandes hospitais e redes hospitalares que utilizam **MV** (**Editor 2.0 / `DBAMV`** e **Editor 3.0 / `EDITOR`**), garantindo conformidade com **LGPD**, **DBA Oracle** e auditorias de **Segurança da Informação (CISO / Pentest)**.

---

## Decisões Arquiteturais Aprovadas

| Decisão | Diretriz Definida | Justificativa |
| :--- | :--- | :--- |
| **Modelo de Entrega** | **100% Self-Hosted (On-Premise)** | Zero tráfego de dados clínicos (PHI) para nuvem externa; conformidade imediata com LGPD e sigilo médico (CFM). |
| **Banco da Aplicação** | **PostgreSQL 16 + Drizzle ORM** (Fase 2) | Substitui os arquivos JSON em `./data` (`users.json`, `storage.json`, `migracoes.json`, `dependencias-bi.json`) para suportar alta concorrência, múltiplas réplicas e milhões de registros de auditoria. |
| **Banco Oracle MV** | **100% Read-Only (faseado)** | Na Fase 1, somente leitura em `DBAMV`/`EDITOR` com `PROFILE` de limites e gravação isolada apenas na tabela dedicada de similaridade (quando habilitada). Na Fase 2, a similaridade passa a gravar no PostgreSQL próprio — tornando o Oracle MV **100% `SELECT` sem exceções**. |
| **Compatibilidade Oracle** | **node-oracledb v6+ Thin Mode padrão** | Elimina a obrigatoriedade do Oracle Instant Client na maioria dos ambientes (Docker slim e Windows Server), mantendo fallback automático para Thick Mode quando `ORACLE_CLIENT_PATH` / `ORACLE_THICK_MODE=true` for configurado (ex.: Oracle 11g legado). |
| **Licenciamento** | **Offline Assinado (Ed25519)** (Fase 4) | Controle de CNPJ, validade, limite de `CD_MULTI_EMPRESA` e feature flags por tier (`Standard`, `Pro`, `Enterprise`) sem necessidade de acesso externo à internet. |

---

## Fase 1 — Blindagem de Segurança, Supply Chain & Base Oracle Read-Only

**Objetivo:** Eliminar todos os bloqueadores críticos de pentest, supply chain e implantação Oracle antes da primeira auditoria hospitalar.

### Escopo & Checklist
- [x] **Supply Chain & Exportação Segura (`package.json`, `src/lib/excel.ts`):**
  - [x] Remover `xlsx@0.18.5` (vulnerabilidades conhecidas, pacote descontinuado no npm) e instalar `exceljs` (licença MIT).
  - [x] Migrar consumidores (`src/app/dependencias-bi/page.tsx`, `src/app/similaridade/page.tsx`, `src/components/documentos/DocumentDetailsModal.tsx`) para `src/lib/excel.ts`.
  - [x] Atualizar `next` (`16.5.0+`), `eslint-config-next`, `oracledb` (`^6.x`) e dependências vulneráveis (`npm audit` sem vulnerabilidades Críticas).
- [x] **Sessão, Criptografia & Credenciais (`src/lib/session.ts`, `src/lib/encryption.ts`, `src/lib/users.ts`, `src/lib/rate-limit.ts`):**
  - [x] Remover fallback literal hardcoded de `SESSION_SECRET` (fail-closed em produção via `SESSION_SECRET` / `ENCRYPTION_KEY`) e validar assinatura HMAC em tempo constante via `crypto.subtle.verify`.
  - [x] Migrar `encrypt()` para **AES-256-GCM** (`enc-gcm:`) mantendo leitura retrocompatível com registros legados `AES-256-CBC` (`encrypted:`).
  - [x] Remover seed hardcoded `analista` / `analista123`; gerar senha aleatória forte caso `DEFAULT_ADMIN_PASSWORD` não seja informada; implementar flag `mustChangePassword` e política mínima de senha forte (8+ caracteres, letra + número, bloqueio de senhas triviais).
  - [x] Rate limit deslizante em memória (`src/lib/rate-limit.ts`) para proteção contra força bruta no login (`429 Too Many Requests`).
  - [x] Controlar `DEMO_ACCESS` via `ENABLE_DEMO_MODE` (bloqueado em produção por padrão) e não vazar usuário/host Oracle em `GET /api/auth/connect` sem sessão.
  - [x] Criar `GET /api/health` dedicado para healthcheck sem exposição de credenciais/conexões.
- [x] **Defense-in-Depth nas APIs (`src/lib/auth-guard.ts`):**
  - [x] Validar `requireAuth()` / `requireAdmin()` dentro de todas as rotas `/api/*`, independentemente do `src/middleware.ts`.
  - [x] Restringir queries SQL ad-hoc (`!isPredefined`) em `/api/oracle/execute` exclusivamente a `ADMIN`.
- [x] **Driver Oracle v6 Thin Mode & Profile (`src/lib/oracle.ts`, `Dockerfile`, `docker-compose.yml`, `SQL/00_grants_minimos_governanca_mv.sql`):**
  - [x] Migrar para `oracledb` v6+ em Thin Mode padrão com `fetchAsString = [oracledb.CLOB]` e fallback Thick Mode opcional.
  - [x] Tornar instalação do Instant Client opcional no `Dockerfile` (`INSTALL_ORACLE_INSTANT_CLIENT=false`).
  - [x] Adicionar `CREATE PROFILE GOVERDOC_RO_PROFILE` com limites de CPU, sessões, `IDLE_TIME` e `LOGICAL_READS_PER_CALL`, além da recomendação oficial de uso sobre Oracle Data Guard / Standby.
- [x] **Documentação Contínua & Build Air-Gapped:**
  - [x] Remover dependência de `fonts.googleapis.com` em `src/app/layout.tsx` + fallbacks tipográficos em `src/app/globals.css`.
  - [x] Atualizar `.env.example`, `README.md`, `docs/ESPECIFICACAO_TECNICA.md` e `docs/GUIA_IMPLANTACAO_HOSPITALAR.md`.

---

## Fase 2 — Banco Próprio (PostgreSQL 16), Similaridade 100% Fora do Oracle & Trilha LGPD

**Objetivo:** Tornar o Oracle MV **100% Read-Only sem exceções**, eliminar arquivos JSON locais em favor de PostgreSQL transacional e implantar trilha de auditoria LGPD + Privacy-by-Default no frontend.

### Escopo Planejado
- [x] **PostgreSQL 16 + Drizzle ORM (`src/db/`):**
  - [x] Definir schema relacional: `app_users`, `app_state` (senhas `AES-256-GCM`), `migrations_kanban`, `bi_dependencies`, `similarity_audit_results` e `lgpd_audit_logs`.
  - [x] Provisionar serviço `postgres:16-alpine` no `docker-compose.yml` com suporte a `DATABASE_URL` externo (PostgreSQL corporativo do hospital).
  - [x] Migração idempotente automática dos dados legados (`./data/*.json`) no primeiro startup.
- [x] **Similaridade 100% Fora do Oracle (`src/app/api/scripts/route.ts`, `src/app/api/oracle/execute/route.ts`):**
  - [x] Ler textos clínicos do MV em modo exclusivamente `SELECT`, executar Ratcliff/Obershelp no Node.js e gravar resultados em `similarity_audit_results` no PostgreSQL.
  - [x] Remover dependência de `TB_AUDITORIA_SIMILARIDADE` e `V_AUDITORIA_COPIA_COLA` no Oracle MV, atualizando `SQL/00_grants_minimos_governanca_mv.sql` para conter apenas `SELECT`.
- [x] **Trilha de Auditoria LGPD Imutável:**
  - [x] Helper `recordAuditLog()` registrando `user_id`, `username`, `role`, `ip`, `action` (`LOGIN`, `LOGIN_FAIL`, `LOGOUT`, `VIEW_CLINICAL_TEXT`, `RUN_SIMILARITY`, `EXPORT_EXCEL`, `SQL_EXECUTE`, `USER_MUTATION`, `CONFIG_CHANGE`), `resource_ref` (`CD_ATENDIMENTO`, `CD_DOCUMENTO`), `reason` e `created_at`.
  - [x] Nova tela `/auditoria-lgpd` para consulta, filtro e exportação para o DPO.
- [x] **Frontend Privacy-by-Default (`src/app/similaridade/page.tsx`, `src/components/LayoutContent.tsx`):**
  - [x] Proibir persistência de texto clínico (`TEXTO_ATUAL`/`TEXTO_ANTERIOR`) em `sessionStorage`/`localStorage`.
  - [x] Exibição sob demanda (*"Revelar texto clínico — ação auditada LGPD"*) com registro obrigatório na trilha LGPD.
  - [x] Idle timeout configurável (padrão 20 minutos) com logout automático em estações compartilhadas.

---

## Fase 3 — Identidade Corporativa (OIDC / AD LDAPS) & RBAC Granular

**Objetivo:** Atender requisitos de grandes redes hospitalares para autenticação centralizada, governança de acessos e segregação de funções.

### Escopo Planejado
- [x] **Provedores de Identidade Corporativa (Enterprise):**
  - [x] Autenticação **OIDC / OAuth 2.0** (Microsoft Entra ID / Azure AD, Keycloak, Okta) com PKCE S256 e validação criptográfica JWKS (`src/lib/auth-oidc.ts`).
  - [x] Autenticação **Active Directory via LDAPS** (`src/lib/auth-ldap.ts` com `ldapts`, TLS estrito e escape RFC 4515).
  - [x] Mapeamento automático de grupos corporativos (`SSO_GROUP_*`) para perfis internos (`ADMIN`, `AUDITOR_LGPD`, `ANALISTA`, `VISUALIZADOR`).
- [x] **RBAC Granular & 2FA Local:**
  - [x] Novo perfil `AUDITOR_LGPD`: acesso completo à trilha de auditoria e painel de similaridade, sem alterar configurações de banco/queries.
  - [x] Novo perfil `VISUALIZADOR`: acesso a KPIs e catálogo estrutural sem acesso a textos clínicos (`EDITOR_REGISTRO_CAMPO`) nem mutações operacionais.
  - [x] Suporte opcional a **2FA TOTP** (RFC 6238) para contas locais (`src/lib/totp.ts`, `/api/users/2fa`, UI em `UsersAccessTab.tsx` e `/connect`).

---

## Fase 4 — Licenciamento Offline Self-Hosted, Empacotamento Enterprise & Trust Pack

**Objetivo:** Proteger propriedade intelectual, controlar comercialização por tiers/hospitais e entregar documentação pronta para aprovação de TI, InfoSec e Jurídico.

### Escopo Planejado
- [x] **Motor de Licença Offline Assinada (Ed25519):**
  - [x] Chave pública embutida/configurável validando `GOVERDOC_LICENSE` (arquivo/env) localmente sem acesso externo (`src/lib/license.ts`, `scripts/license-cli.mjs`, `/api/license`, `LicenseBanner.tsx`).
  - [x] Controle de CNPJ/razão social, data de expiração (com *grace period* configurável), limite de unidades ativas (`CD_MULTI_EMPRESA`) e feature flags (`similaridade`, `sso`, `aiOllama`, `ha`).
- [x] **Empacotamento & Supply Chain Assurance:**
  - [x] Pipeline CI/CD (`.github/workflows/enterprise-release.yml`) para imagem Docker privada pré-compilada (`docker-compose.enterprise.yml`) sem exposição de código-fonte no servidor do cliente.
  - [x] Geração automática de **SBOM (CycloneDX)**, assinatura de imagem (**Cosign**) e relatório **Trivy** com política zero-Critical/High por release.
- [x] **Trust Pack Comercial & Jurídico (Docs):**
  - [x] Dossiê de Segurança e Arquitetura On-Premise para CISO/DBA (`docs/trust-pack/DOSSIE_SEGURANCA_E_ARQUITETURA.md`).
  - [x] Template de RIPD (Relatório de Impacto à Proteção de Dados) para o módulo de Similaridade e guia de enquadramento não-SaMD (RDC 657/2022) (`docs/trust-pack/TEMPLATE_RIPD_LGPD_E_ENQUADRAMENTO_ANVISA.md`).
  - [x] Checklist para registro de software e marca no **INPI** (`docs/trust-pack/CHECKLIST_REGISTRO_INPI_E_COMERCIALIZACAO.md`).
