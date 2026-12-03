# Dossiê Técnico de Segurança & Arquitetura — Goverdoc Pro (Self-Hosted)

> Documento destinado a equipes de **Segurança da Informação (CISO / InfoSec)**, **DBA Oracle** e **Comitê de TI Hospitalar** para homologação técnica em ambientes **MV (Editor 2.0 `DBAMV` e Editor 3.0 `EDITOR`)**.

---

## 1. Modelo de Implantação & Soberania de Dados

- **100% On-Premise (Self-Hosted):** A aplicação roda integralmente dentro da rede interna do hospital (via container Docker ou servidor local). **Nenhum dado assistencial, metadado de prontuário ou credencial trafega para nuvem externa.**
- **Zero Telemetria / Zero Phone-Home:** O licenciamento utiliza tokens assinados offline com **Ed25519**, sem chamadas externas de validação.
- **Proteção de Propriedade Intelectual:** Em implantações Enterprise (`docker-compose.enterprise.yml`), o hospital executa imagem Docker pré-compilada assinada (**Cosign**) com **SBOM CycloneDX** e varredura **Trivy** sem acesso ao código-fonte.

---

## 2. Garantias para o DBA Oracle (MV)

| Controle | Implementação | Evidência |
| :--- | :--- | :--- |
| **100% Read-Only no Oracle MV** | Nenhuma operação `INSERT`, `UPDATE`, `DELETE`, `DDL` ou `PL/SQL` é executada no Oracle do hospital; todos os resultados próprios (incluindo Similaridade) ficam em PostgreSQL isolado. | [`SQL/00_grants_minimos_governanca_mv.sql`](../../SQL/00_grants_minimos_governanca_mv.sql) |
| **Privilégio Mínimo + Profile** | Usuário dedicado `GOVERDOC_RO` com `CREATE SESSION` + `SELECT` restrito às tabelas listadas, vinculado ao `GOVERDOC_RO_PROFILE` (`SESSIONS_PER_USER`, `IDLE_TIME`, `CONNECT_TIME`, `CPU_PER_CALL`, `LOGICAL_READS_PER_CALL`). | [`SQL/00_grants_minimos_governanca_mv.sql`](../../SQL/00_grants_minimos_governanca_mv.sql) |
| **Compatibilidade Data Guard** | Projetado para apontar preferencialmente para réplica **Oracle Data Guard / Standby**, eliminando impacto no banco primário do PEP. | [`docs/GUIA_IMPLANTACAO_HOSPITALAR.md`](../GUIA_IMPLANTACAO_HOSPITALAR.md) |
| **Trava em Camada de Aplicação** | `assertReadOnlySql()` + `validateSafeSqlQuery()` rejeitam comandos fora de `SELECT`/`WITH`, múltiplos statements e objetos `SYS.`/`DBA_*`/`UTL_*`. SQL ad-hoc é restrito ao perfil `ADMIN`. | [`src/lib/oracle.ts`](../../src/lib/oracle.ts), [`src/app/api/oracle/execute/route.ts`](../../src/app/api/oracle/execute/route.ts) |
| **Driver Moderno (Thin Mode)** | `node-oracledb` v6+ em Thin Mode padrão (sem exigir Oracle Instant Client no host), com fallback Thick Mode para Oracle 11g legado. | [`src/lib/oracle.ts`](../../src/lib/oracle.ts) |

---

## 3. Segurança da Aplicação, Criptografia & Controle de Acesso

- **Criptografia em Repouso:** Senhas de conexões Oracle e segredos 2FA TOTP são criptografados com **AES-256-GCM** autenticada (IV de 12 bytes + tag de autenticação de 16 bytes); hashes de senha utilizam `crypto.scrypt` com salt aleatório de 16 bytes e comparação em tempo constante (`crypto.timingSafeEqual`).
- **Sessão & Segredos Fail-Closed:** Cookie `HttpOnly` + `SameSite=Lax` + `Secure` (em produção), assinado via **HMAC-SHA256** e verificado em tempo constante (`crypto.subtle.verify`). Em produção, a ausência de `ENCRYPTION_KEY`/`SESSION_SECRET` bloqueia emissão de sessão.
- **Defense-in-Depth:** Além do `src/middleware.ts`, todas as APIs validam autenticação e autorização internamente via `requireAuth()`, `requireRoles()` ou `requireAdmin()` (`src/lib/auth-guard.ts`).
- **Identidade Corporativa & 2FA:**
  - **OIDC / OAuth 2.0 (PKCE S256 + JWKS)** para Microsoft Entra ID, Keycloak e Okta.
  - **Active Directory via LDAPS** (TLS obrigatório em produção e escape RFC 4515 contra LDAP Injection).
  - **2FA TOTP (RFC 6238)** nativo para contas locais e rate limiting deslizante (`5` falhas em `15 min` → `HTTP 429`).
- **RBAC Granular (4 Perfis):** `ADMIN`, `AUDITOR_LGPD`, `ANALISTA` e `VISUALIZADOR` (este último sem acesso a mutações operacionais nem visualização de conteúdo clínico).

---

## 4. Conformidade LGPD & Estações Compartilhadas

- **Trilha Imutável (`/auditoria-lgpd`):** Tabela `lgpd_audit_logs` no PostgreSQL registrando `LOGIN`, `LOGIN_FAIL`, `LOGOUT`, `VIEW_CLINICAL_TEXT`, `RUN_SIMILARITY`, `EXPORT_EXCEL`, `SQL_EXECUTE`, `USER_MUTATION` e `CONFIG_CHANGE` com usuário, perfil, IP, recurso e justificativa.
- **Privacy-by-Default:** Textos clínicos comparados na auditoria de similaridade não são armazenados em `sessionStorage`/`localStorage` e permanecem ocultos até clique explícito em **"Revelar texto clínico (ação auditada LGPD)"**.
- **Idle Timeout:** Encerramento automático de sessão e limpeza de cache local após período configurável de inatividade (`NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES`, padrão `20` minutos).
