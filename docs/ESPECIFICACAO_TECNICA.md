# Especificação Técnica — Goverdoc Pro

> Plataforma de **Governança de Documentos Clínicos** para ambientes hospitalares **MV** (**Editor 2.0 Flex / `DBAMV`** e **Editor 3.0 HTML5 / `EDITOR`**), construída em Next.js com execução SQL **100% Read-Only (somente `SELECT`)** sobre o banco Oracle MV e banco próprio **PostgreSQL 16 + Drizzle ORM** para persistência transacional, resultados de similaridade e trilha de auditoria LGPD.

---

## 1. Visão Arquitetural

O **Goverdoc Pro** opera como uma aplicação web standalone (Node.js + Next.js App Router) que se conecta ao banco Oracle do hospital em modo **100% Read-Only** via **Thin Mode** (`node-oracledb` v6+ sem necessidade de Instant Client, com fallback automático para **Thick Mode** quando configurado) e persiste configurações, usuários, Kanban de migração, inventário BI, resultados de similaridade e trilha de auditoria LGPD em **PostgreSQL 16** (com fallback JSON/NDJSON em desenvolvimento sem `DATABASE_URL`). O **Modo Demonstração (Sandbox)** é controlado por `ENABLE_DEMO_MODE` (desabilitado em produção por padrão).

```mermaid
flowchart TB
    Browser["Navegador do Usuário (UI Sylva + Privacy-by-Default + Idle Timeout)"]
    MW["Middleware RBAC & Sessão HMAC-SHA256 (src/middleware.ts)"]
    Guard["Route Guard Defense-in-Depth (src/lib/auth-guard.ts) + Rate Limit"]
    API["Next.js App Router APIs (/api/*) + Audit Logger LGPD"]
    Macro["Motor SQL Dinâmico (Period + Hospitais + Default Queries)"]
    SecSQL["Trava Read-Only (assertReadOnlySql + validateSafeSqlQuery)"]
    Cache["Cache SHA-256 em Memória (NodeCache TTL 300s-900s)"]
    Pool["Pool oracledb 6.x (Thin Mode padrão / Thick Fallback)"]
    Oracle[("Oracle DBAMV & EDITOR (100% SELECT + Profile GOVERDOC_RO_PROFILE)")]
    AppPG[("PostgreSQL 16 + Drizzle ORM (app_users, app_state AES-256-GCM, similarity_audit_results, lgpd_audit_logs)")]

    Browser --> MW
    MW -->|"Cookie goverdoc_session válido"| Guard
    Guard --> API
    API --> Macro
    Macro --> SecSQL
    SecSQL --> Cache
    Cache -->|"Cache Miss"| Pool
    Pool -->|"SELECT / WITH + Bind Variables"| Oracle
    API <--> AppPG
```

---

## 2. Stacks de Desenvolvimento e Dependências

Extraído diretamente de [`package.json`](../package.json):

### Core & Runtime
| Tecnologia | Versão | Função |
| :--- | :--- | :--- |
| **Next.js (App Router + Standalone Output)** | `^16.5.0` | Framework Full-Stack SSR/CSR, rotas de API e empacotamento standalone Docker (`output: 'standalone'`) |
| **React / React DOM** | `19.2.3` | Interface reativa com React Compiler habilitado no lint |
| **TypeScript** | `^5` | Tipagem estrita end-to-end entre UI, APIs e camadas Oracle |
| **Node.js (Container Base)** | `20-bookworm-slim` | Runtime de servidor e execução nativa de scripts |

### Interface, Visualização de Grafos & Dados
| Biblioteca | Versão | Aplicação no Sistema |
| :--- | :--- | :--- |
| **Tailwind CSS** | `^4` (`@tailwindcss/postcss`) | Design System **Sylva Frosted Glass** (`Dark` & `Light` com CSS variables semânticas) |
| **@xyflow/react** | `^12.12.0` | Renderização do **Mapa em Rede** no grafo de linhagem global (nós interativos, self-loop e MiniMap) |
| **ELKjs** | `^0.12.2` | Algoritmo de layout hierárquico ortogonal (`layered` / `RIGHT`) para posicionamento automático no React Flow |
| **html-to-image** | `^1.11.13` | Exportação PNG de alta resolução do grafo de linhagem |
| **@dagrejs/dagre** | `^3.1.1` | Cálculo auxiliar de posicionamento de grafos direcionados |
| **D3** | `^7.9.0` | Cálculos visuais e escalas gráficas |
| **Recharts / Tremor** | `^3.8.1` / `^3.18.7` | Gráficos analíticos (Curva ABC, SLA, Turnos, Auditoria de Similaridade) |
| **Diff** | `^7.0.0` | Comparação visual texto-a-texto em auditoria de prontuários e versões |
| **ExcelJS** | `^4.4.0` | Exportação e importação em planilhas Excel (`.xlsx` e `.csv` via `src/lib/excel.ts`) |
| **Lucide React** | `^0.577.0` | Iconografia unificada |
| **Headless UI / Radix UI** | `^2.2.10` / `^1.2.x` | Primitivos acessíveis (tooltips, slots, menus) |
| **React Hot Toast** | `^2.6.0` | Feedback instantâneo não bloqueante |

### Banco de Dados, Cache & Qualidade
| Tecnologia | Versão | Função |
| :--- | :--- | :--- |
| **node-oracledb** | `^6.10.0` | Driver Oracle configurado em `serverExternalPackages` com pool (`poolMin: 2`, `poolMax: 15`, `poolPingInterval: 1`) e **Thin Mode padrão** (`fetchAsString = [CLOB]`) |
| **PostgreSQL 16 + Drizzle ORM (`pg`)** | `drizzle-orm` / `pg` | Banco próprio da aplicação (`src/db/`) para usuários, estado criptografado, Kanban, BI, resultados de similaridade e trilha LGPD |
| **Oracle Instant Client (Opcional / Thick Mode)** | `23.x` | Opcional — necessário apenas quando `ORACLE_THICK_MODE=true` (ex.: Oracle 11g legado) |
| **node-cache** | `^5.1.2` | Cache em memória de respostas SQL indexado por hash `SHA-256` da query completa |
| **ESLint (`eslint-config-next`)** | `^9` / `^16.5.0` | Análise estática e regras React Hooks / TypeScript |

---

## 3. Segurança, Autenticação e Governança Read-Only

O Goverdoc Pro foi projetado para operar em redes hospitalares sob requisitos rígidos de conformidade (LGPD e auditoria assistencial):

1. **Política Estrita Somente Leitura nas Tabelas MV (`src/lib/oracle.ts`, `src/app/api/oracle/execute/route.ts` e `SQL/00_grants_minimos_governanca_mv.sql`)**
   - `assertReadOnlySql()` remove comentários e literais e rejeita qualquer comando que não inicie com `SELECT` ou `WITH`, além de bloquear palavras-chave DDL/DML (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`, `GRANT`, `REVOKE`, `MERGE`, `CREATE`).
   - `validateSafeSqlQuery()` adiciona proteção extra em consultas dinâmicas submetidas à API `/api/oracle/execute` (restritas ao perfil `ADMIN`), bloqueando múltiplos statements (`;`), `EXEC`/`CALL`/`DECLARE`/`BEGIN` e acesso a objetos administrativos Oracle (`SYS.`, `SYSTEM.`, `DBA_*`, `V$*`, `GV$*`, `ALL_USERS`, `UTL_*`, `DBMS_SCHEDULER`, `DBMS_SQL`).
   - No banco Oracle, o usuário dedicado `GOVERDOC_RO` recebe **exclusivamente `SELECT`** nas tabelas listadas na seção 6 e opera sob o `PROFILE GOVERDOC_RO_PROFILE` com limites de sessões, `IDLE_TIME`, `CPU_PER_CALL` e `LOGICAL_READS_PER_CALL` (recomendado apontar para Oracle Data Guard / Standby). Os resultados calculados pelo motor de Similaridade (`/api/scripts`, restrito a `ADMIN`) são persistidos exclusivamente na tabela `similarity_audit_results` no **PostgreSQL próprio** da aplicação (`src/lib/similarity-store.ts`), tornando o Oracle MV **100% Read-Only sem exceções**.
   - **Trilha de Auditoria LGPD & Privacy-by-Default (`src/lib/audit-log.ts`, `src/app/auditoria-lgpd/page.tsx`, `src/components/LayoutContent.tsx`)**: eventos críticos (`LOGIN`, `LOGIN_FAIL`, `LOGOUT`, `VIEW_CLINICAL_TEXT`, `RUN_SIMILARITY`, `EXPORT_EXCEL`, `SQL_EXECUTE`, `USER_MUTATION`, `CONFIG_CHANGE`) são gravados na tabela imutável `lgpd_audit_logs`. Textos clínicos em `/similaridade` não são armazenados em `sessionStorage` e exigem revelação explícita auditada, com logout automático por inatividade (`NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES`, padrão 20 min).
   - Consultas parametrizadas utilizam **Bind Variables nomeadas** (`:CD_DOCUMENTO`, `:ID`, `:CD_PERFIL`, `:DATA_INI`, `:DATA_FIM`) prevenindo SQL Injection.

2. **Criptografia de Credenciais em Repouso (`src/lib/encryption.ts`)**
   - Senhas das conexões Oracle salvas em `data/storage.json` são criptografadas com **AES-256-GCM** autenticada (IV aleatório de 12 bytes + tag de autenticação de 16 bytes, prefixo `enc-gcm:`), mantendo leitura retrocompatível com registros legados **AES-256-CBC** (`encrypted:`).
   - A chave é carregada em ordem de prioridade: variável de ambiente `ENCRYPTION_KEY` (obrigatória em produção), arquivo protegido `data/.encryption_key` (`0600`), fallback `.env`.

3. **Sessão, Identidade Corporativa (OIDC/LDAPS), 2FA TOTP, Rate Limiting & RBAC (`src/lib/session.ts`, `src/lib/rbac.ts`, `src/lib/auth-oidc.ts`, `src/lib/auth-ldap.ts`, `src/lib/totp.ts`, `src/lib/auth-guard.ts`)**
   - Cookie HTTP `goverdoc_session` assinado via **HMAC-SHA256** (Web Crypto API compatível com Edge Runtime) e verificado em tempo constante (`crypto.subtle.verify`), validade de **24 horas**, com modo *fail-closed* em produção quando `SESSION_SECRET`/`ENCRYPTION_KEY` não estiverem definidas.
   - **Identidade Corporativa**: suporte nativo a **OIDC / OAuth 2.0 (PKCE S256 + JWKS)** (Entra ID, Keycloak, Okta) e **Active Directory via LDAPS** (`ldapts` com escape RFC 4515), mapeando grupos corporativos (`SSO_GROUP_*`) para os perfis internos.
   - **2FA TOTP (RFC 6238)** nativo opcional para contas locais (segredos armazenados criptografados com **AES-256-GCM**).
   - **Defense-in-Depth**: todas as rotas protegidas de `/api/*` validam `requireAuth()`, `requireRoles()` ou `requireAdmin()` diretamente no servidor via `src/lib/auth-guard.ts`, independentemente do middleware.
   - **Proteção contra força bruta & política de senha**: rate limiter deslizante (`5` falhas em `15 min` por IP + usuário -> `HTTP 429`), ausência de contas padrão fracas hardcoded (`analista123` removida; `admin` inicial exige troca de senha via `mustChangePassword`), e mínimo de 8 caracteres com letra + número.
   - Perfis de acesso (`src/lib/rbac.ts`):
     - **`ADMIN`**: acesso completo a todos os módulos, **Central de Configurações** (`/configuracoes`), `/auditoria-lgpd`, `/api/users`, `/api/scripts`, SQL customizado e mutações em `/api/connections`.
     - **`AUDITOR_LGPD`**: acesso analítico completo + **Trilha de Auditoria LGPD** (`/auditoria-lgpd` e `GET /api/audit-logs`) + comparação textual auditada; bloqueado em `/configuracoes` e mutações operacionais.
     - **`ANALISTA`**: acesso aos painéis analíticos, operacionais e comparação textual auditada; bloqueado em `/configuracoes`, `/auditoria-lgpd` e SQL ad-hoc.
     - **`VISUALIZADOR`**: acesso somente leitura a dashboards e catálogo estrutural; bloqueado em mutações operacionais e em visualização de textos clínicos (`SIMILARITY_COMPARE`).

4. **Cabeçalhos de Segurança HTTP (`next.config.ts`)**
   - `X-Frame-Options: DENY`
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy: strict-origin-when-cross-origin`
   - `Permissions-Policy: camera=(), microphone=(), geolocation=()`

---

## 4. Motor Dinâmico de Consultas SQL e Macros

Todas as consultas padrão residem em [`src/lib/default-queries.ts`](../src/lib/default-queries.ts) e podem ser personalizadas por hospital na Central de Configurações (`/configuracoes`). O motor substitui macros em tempo de execução antes de gerar a chave de cache e consultar o Oracle:

| Macro | Função | Origem do Valor |
| :--- | :--- | :--- |
| `/* DYNAMIC_PERIOD_DAYS */` | Define a janela de análise em dias ou converte para faixa `TO_DATE` fechada | Seletor global da UI (`30d`, `60d`, `90d`, `180d`, `365d` ou intervalo `Data Inicial → Data Final` até 365 dias) |
| `/* DYNAMIC_HOSPITALS_IN */` | Injeta lista de IDs `CD_MULTI_EMPRESA` ativos | Aba `Instituições (MV)` em `/configuracoes?tab=instituicoes` |
| `/* DYNAMIC_HOSPITALS_PIVOT */` | Gera colunas dinâmicas `MAX(CASE WHEN CD_MULTI_EMPRESA = ...)` por sigla de unidade | Aba `Instituições (MV)` |
| `/* DYNAMIC_HOSPITALS_DECODE(col) */` | Gera expressão `Decode(col, id1, 'SIGLA1', ...)` para exibir siglas amigáveis | Aba `Instituições (MV)` |

### Regra de Janelas Dinâmicas vs. Operacionais Fixas
- **Consultas com Período Selecionável**: Catálogo de Documentos, Volume Geral, Taxa de Assinatura, Curva ABC (Top 10), Documentos Ociosos, Adesão por Unidade, Inatividade por Unidade e KPIs/Detalhamento de Hospitais. Padrão ao abrir a página: **`30d`** (limitação máxima de **`365 dias`** em intervalos personalizados).
- **Consultas com Janela Fixa Preservada**:
  - **Produção Recente**: sempre `SYSDATE - 1` (24 horas).
  - **Dinâmica de Turnos (Dia/Noite)**: sempre `TRUNC(SYSDATE) - 7` (últimos 7 dias).
  - **SLA de Assinatura**: sempre `TRUNC(SYSDATE) - 30` (últimos 30 dias).

---

## 5. Cache Multinível e Resiliência

- **Backend (`src/lib/cache.ts`)**: `NodeCache` compartilhado (`stdTTL: 600s`). `generateCacheKey()` aplica **SHA-256 sobre a query SQL completa** + `connectionId` + `binds`, eliminando colisões entre períodos com a mesma contagem de caracteres (`30d`/`60d`/`90d` ou `180d`/`365d`). Ao salvar alterações em queries ou empresas, `clearQueryCache()` limpa tanto `queryCache` quanto `dashboardCache`.
- **Frontend (`src/lib/safe-storage.ts`, `src/context/UIContext.tsx` e `src/app/similaridade/page.tsx`)**:
  - `safeSessionSetItem()` realiza evicção automática de chaves antigas caso o `sessionStorage` do navegador atinja a cota de ~5 MB em catálogos muito grandes (> 600 documentos com dezenas de empresas), evitando exceções `QuotaExceededError`.
  - `setCached()` no `UIContext` mantém o cache em memória viva (`memoryCache`, TTL de 30 min com escopo por conexão ativa) e limita a persistência em `sessionStorage` a payloads de até **1,5 MB**, evitando que consultas extensas derrubem caches de outras telas.
  - A página `/similaridade` preserva resultados, filtros, busca instantânea, paginação, seleções de unidades/prestadores, aba ativa e comparações textuais (`SIMILARITY_COMPARE`) entre trocas de menu, invalidando o cache automaticamente ao concluir uma nova execução do motor NLP.

---

## 6. Dicionário de Tabelas Oracle Consultadas (Schemas `DBAMV` e `EDITOR`)

### Schema `DBAMV` (Comum + Editor 2.0 Flex + Perfis)
- `DBAMV.MULTI_EMPRESAS`
- `DBAMV.PW_DOCUMENTO_CLINICO`
- `DBAMV.PW_EDITOR_CLINICO`
- `DBAMV.ATENDIME`
- `DBAMV.PRESTADOR`
- `DBAMV.EDITOR_DOCUMENTO`
- `DBAMV.EDITOR_VERSAO_DOCUMENTO`
- `DBAMV.EDITOR_TIPO_VERSAO`
- `DBAMV.EDITOR_LAYOUT`
- `DBAMV.EDITOR_TIPO_LAYOUT`
- `DBAMV.EDITOR_LAYOUT_CAMPO`
- `DBAMV.EDITOR_CAMPO`
- `DBAMV.EDITOR_TIPO_VISUALIZACAO`
- `DBAMV.EDITOR_CAMPO_PROP_VAL`
- `DBAMV.EDITOR_LAYOUT_REGRA`
- `DBAMV.EDITOR_REGRA`
- `DBAMV.EDITOR_TIPO_REGRA`
- `DBAMV.EDITOR_REGRA_CONDICAO`
- `DBAMV.EDITOR_TIPO_CONECTOR`
- `DBAMV.EDITOR_TIPO_OPERACAO`
- `DBAMV.EDITOR_REGRA_CAMPO`
- `DBAMV.PERFIL_AMBULATORIAL`, `DBAMV.PERFIL_AMBULATORIAL_EMPRESA`, `DBAMV.PERFIL_AMBULATORIAL_TIP_PREST`
- `DBAMV.PW_PERFIL_MODULO`, `DBAMV.PW_PERFIL_MODULO_PARAMETRO`
- `DBAMV.PW_TIPO_DOCUMENTO_CONSULTA`, `DBAMV.PW_TIPO_DOCUMENTO_MODULO`, `DBAMV.PW_TIPO_DOCUMENTO_MODULO_PARAM`
- `DBAMV.PAGU_OBJETO`, `DBAMV.PW_DOCUMENTO_OBJETO`, `DBAMV.ESPECIALID`, `DBAMV.TIP_PRESTA`, `DBAMV.SETOR`
- `DBAMV.PW_TIPO_DOCUMENTO`, `DBAMV.LEITO`, `DBAMV.UNID_INT`, `DBAMV.EDITOR_REGISTRO_CAMPO` *(leitura clínica opcional do módulo de Similaridade no Editor 2.0 V2; todos os resultados calculados são gravados exclusivamente no PostgreSQL próprio em `similarity_audit_results`)*

### Schema `EDITOR` (Editor 3.0 HTML5)
- `EDITOR.EDITOR_DOCUMENTO`
- `EDITOR.EDITOR_VERSAO_DOCUMENTO`
- `EDITOR.EDITOR_LAYOUT`
- `EDITOR.EDITOR_TIPO_LAYOUT`
- `EDITOR.EDITOR_LAYOUT_CAMPO`
- `EDITOR.EDITOR_CAMPO`
- `EDITOR.EDITOR_TIPO_VISUALIZACAO`
- `EDITOR.EDITOR_CAMPO_PROP_VAL`
- `EDITOR.EDITOR_REGISTRO_CAMPO` *(leitura de conteúdo clínico para Auditoria de Similaridade V3 e comparação lado a lado)*
- `EDITOR.EDITOR_REGRA`
- `EDITOR.EDITOR_TIPO_REGRA`
- `EDITOR.EDITOR_REGRA_CONDICAO`
- `EDITOR.EDITOR_REGRA_CONECTOR`
- `EDITOR.EDITOR_REGRA_OPERADOR`
- `EDITOR.EDITOR_REGRA_CAMPO`
- `EDITOR.EDITOR_REGRA_PROP_VAL`

---

## 7. Catálogo de Rotas de API (`src/app/api`)

| Rota | Métodos | Finalidade |
| :--- | :--- | :--- |
| `/api/health` | `GET` | Liveness/healthcheck público para container/orquestrador (sem exposição de dados sensíveis) |
| `/api/auth/connect`, `/session`, `/disconnect` | `GET`, `POST` | Login local/LDAP + 2FA TOTP com rate limiting, controle de Sandbox (`ENABLE_DEMO_MODE`), inspeção de sessão e logout |
| `/api/auth/oidc/login`, `/callback` | `GET` | Fluxo SSO OIDC (PKCE S256 + validação JWKS) para Microsoft Entra ID / Keycloak / Okta |
| `/api/connections` | `GET`, `POST` | Gestão de instâncias Oracle, queries V2/V3, hospitais, visibilidade de páginas (`SAVE_ENABLED_PAGES` / `enabledPages`), URL Report Web e parâmetros |
| `/api/users` | `GET`, `POST`, `PUT`, `DELETE` | CRUD de usuários locais com 4 perfis RBAC (exclusivo `ADMIN`) |
| `/api/users/2fa` | `POST` | Configuração/ativação/desativação de 2FA TOTP para contas locais |
| `/api/oracle/execute` | `POST` | Execução Read-Only para Catálogo, Perfis, Metadados, Objetos Vinculados (`DOC_OBJECTS`), Regras, Campos (`DOC_FIELDS`), Ações, Busca de Similaridade (`SIMILARIDADE`), Comparação Lado a Lado (`SIMILARITY_COMPARE`) e Teste de Conexão |
| `/api/oracle/health` | `GET` | Healthcheck da conexão Oracle ativa e do pool |
| `/api/oracle/lineage` | `GET` | Extração e resolução de grafo completo de dependências SQL (Ações + Regras) com ponte híbrida bidirecional V2 ↔ V3 |
| `/api/dashboard/stats`, `/analytics`, `/quality`, `/custom` | `GET`, `POST` | KPIs executivos, Curva ABC, ociosidade, turnos, SLA e cards personalizados |
| `/api/hospitals/stats`, `/quality` | `GET` | Métricas detalhadas, top 5 e SLA segmentados por `CD_MULTI_EMPRESA` |
| `/api/empresas` | `GET` | Listagem de `DBAMV.MULTI_EMPRESAS` no banco ativo |
| `/api/documentos/compare` | `GET`, `POST` | Comparação estrutural e SQL entre versões de documentos (Editor 2.0 V2 e Editor 3.0 V3: Campos, Regras e Consultas SQL via `src/lib/version-diff.ts` e compatibilidade legada com grafo) |
| `/api/migracao` | `GET`, `POST`, `PUT`, `DELETE` | Kanban e rastreamento de migração Editor 2.0 → 3.0 |
| `/api/dependencias-bi` | `GET`, `POST`, `PUT`, `DELETE` | Inventário de impacto de documentos em painéis BI (Power BI, Metabase, Oracle Views, etc.) |
| `/api/ai/ollama` | `POST` | Integração opcional com Ollama local para sugestão e otimização de SQL Oracle |
| `/api/audit-logs` | `GET`, `POST` | Consulta paginada da trilha LGPD (`ADMIN` e `AUDITOR_LGPD`) e registro auditado de exportações |
| `/api/license` | `GET` | Consulta do status da licença offline Ed25519 (tier, CNPJ, validade, limite de hospitais e features) |
| `/api/scripts` | `POST` | Motor nativo Node.js de auditoria NLP de similaridade (Ratcliff/Obershelp) com leitura Oracle `SELECT` e gravação em `similarity_audit_results` no PostgreSQL |


---

## Atualização de Conformidade Pública e Estabilidade Sandbox (Dez/2026)

- **Páginas públicas LGPD (`/privacidade` e `/termos`):**
  - Configuradas como rotas públicas em `src/middleware.ts` (`PUBLIC_PATHS`) e acessíveis em 1 clique a partir da tela `/connect` (formulário de login e rodapé).
  - Metadados de controlador e DPO centralizados em `src/lib/legal.ts` (`NEXT_PUBLIC_LGPD_CONTROLLER`, `NEXT_PUBLIC_LGPD_DPO_NAME`, `NEXT_PUBLIC_LGPD_DPO_EMAIL`).
- **Reconciliação do Modo Demonstração (`src/lib/demo-mock.ts`) e KPIs:**
  - `DEMO_DOCS` mantém os 10 documentos fictícios (`9001..9010`) disponíveis no catálogo V3 (`activeQueryV3`), com `TOTAL_TEMPLATES` / `TOTAL_DOCS_OCIOSOS` tratados em `executeDemoQuery` (`9` ativos de `10` templates).
  - Cálculo de SLA global (`src/app/api/dashboard/quality/route.ts`) desconsidera faixas `Mais de 24h`, `Acima de 24 horas` e `Pendente de Assinatura`.
  - Carregamento dinâmico de `exceljs` em `src/lib/excel.ts` normalizado via `loadExcelJS()` para compatibilidade de exportação `.xlsx` no navegador.
- **Retorno contextual de comparação de versões (`/documentos/[id]/versoes`) e trilha clínica:**
  - Link de retorno em `src/app/documentos/[id]/versoes/page.tsx` navega para `/documentos?docId=[id]`, reabrindo automaticamente o modal de detalhes do documento na aba de histórico em `src/app/documentos/page.tsx`.
  - Ação `SIMILARITY_COMPARE` em `src/app/similaridade/page.tsx` e `src/app/api/oracle/execute/route.ts` exige justificativa obrigatória (mínimo de 5 caracteres) antes de revelar texto clínico.

### Melhorias de Usabilidade e Consistência (P1)
- **Busca Global com RBAC (`src/components/GlobalSearchModal.tsx`):** Filtra módulos administrativos (`Conexões Oracle`, `Motores SQL`, `Usuários & Acesso`) conforme `canAccessAdmin(role)` obtido de `/api/auth/session`, impedindo navegação silenciosa sem permissão.
- **Padronização de Datas (`src/lib/utils.ts` e `src/components/documentos/DocumentosCardsGrid.tsx`):** `formatDateTime` exibe data/hora local com fuso horário explícito (`UTC±X`) em tabelas e cards.
- **Ranking Top 10 com Nomes (`src/app/dashboard/page.tsx`):** Eixo X da Curva ABC exibe o nome abreviado do modelo clínico (com nome completo no tooltip e `title`), e nomes da sandbox (`src/lib/demo-mock.ts`) seguem ortografia acentuada em português.
- **Persistência de Filtros na URL (`src/context/UIContext.tsx`):** Alterações de período (`days`, `startDate`, `endDate`) são sincronizadas via `window.history.replaceState` e restauradas automaticamente ao recarregar ou compartilhar o link.

### Polimento Responsivo, Gráficos e Erros Amigáveis (P2)
- **Responsividade 360px (`src/components/Topbar.tsx` e `src/app/documentos/page.tsx`):** Breadcrumb e busca global compactos no mobile sem corte de palavras; em viewports `< md`, o catálogo exibe `DocumentosCardsGrid` automaticamente no lugar da tabela horizontal.
- **Estado Explicativo em Gráficos (`src/app/similaridade/page.tsx` e `src/app/dashboard/page.tsx`):** Gráficos comparativos com menos de 3 pontos exibem estado explicativo em português em vez de barra única em 100%.
- **Mensagens de Erro em Português (`src/lib/error-formatter.ts` e `src/app/documentos/page.tsx`):** `formatFriendlyErrorMessage` traduz falhas de rede/fetch para português e o banner de erro do catálogo oferece ação direta de `Tentar novamente`.

### Hierarquia e Respiro Visual (D-4)
- **Painel (`src/app/dashboard/page.tsx`) e Catálogo (`src/app/documentos/page.tsx`):** Blocos organizados em seções semânticas (`Indicadores Principais`, `Análise de Uso e Distribuição`, `Operação e Próximos Passos`, `Matriz de Modelos Clínicos`) com espaçamento `space-y-6`/`space-y-7` e subordinação visual dos indicadores secundários.
