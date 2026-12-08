# Goverdoc Pro — Governança de Documentos Clínicos (MV)

Plataforma corporativa de **Governança, Auditoria e Observabilidade de Documentos Clínicos** para hospitais que operam os prontuários eletrônicos **MV Editor 2.0 (Flex / `DBAMV`)** e **MV Editor 3.0 (HTML5 / `EDITOR`)**.

Projetada com execução **100% Read-Only (somente `SELECT`)** no banco Oracle do MV (`DBAMV` e `EDITOR`), persistência própria em **PostgreSQL 16 + Drizzle ORM** (incluindo resultados de Similaridade e trilha imutável de Auditoria LGPD em `/auditoria-lgpd`), **SSO corporativo (OIDC / Entra ID + Active Directory LDAPS)** com **RBAC granular** (`ADMIN`, `AUDITOR_LGPD`, `ANALISTA`, `VISUALIZADOR`), **2FA TOTP** para contas locais, criptografia **AES-256-GCM**, Privacy-by-Default no frontend, defense-in-depth em todas as rotas de API, rate limiting e instalação simplificada via **Docker** com **node-oracledb v6+ Thin Mode**.

---

## Implantação Rápida no Servidor do Hospital

### 1. Criar Usuário Oracle Somente Leitura
Peça ao DBA para executar o script de privilégios mínimos em `SYS` / `SYSTEM`:
- [`SQL/00_grants_minimos_governanca_mv.sql`](SQL/00_grants_minimos_governanca_mv.sql)

### 2. Subir a Aplicação em 1 Comando

**Linux (Docker — Thin Mode padrão, Instant Client opcional):**
```bash
chmod +x scripts/deploy-linux.sh
./scripts/deploy-linux.sh
```

**Windows Server (PowerShell — Docker ou Node.js):**
```powershell
.\scripts\deploy-windows.ps1
```

Após subir, acesse **`http://localhost:3000`**, autentique-se com `admin` (usando a senha configurada em `DEFAULT_ADMIN_PASSWORD` no `.env` ou a senha temporária exibida no log inicial) e altere a senha no primeiro acesso. Em ambientes de homologação (`ENABLE_DEMO_MODE=true`), também é possível explorar o **Modo Demonstração (Sandbox)**.

---

## Principais Módulos

- **Visão Geral (`/dashboard`)**: KPIs assistenciais, Produção 24h, Taxa de Assinatura, Curva ABC (Top 10), Adesão por Unidade, Dinâmica de Turnos (Dia/Noite) e Saneamento de Templates Ociosos, com filtro global (`30d | 60d | 90d | 180d | 365d` ou intervalo personalizado até 365 dias).
- **Catálogo de Documentos & Inspector 360° (`/documentos`, `/documentos/[id]/campos` e `/documentos/[id]/versoes`)**: Matriz multi-empresa de uso, histórico de versões, comparador de mudanças entre versões no Editor 2.0 (V2) e Editor 3.0 (V3) (Campos, Regras e Consultas SQL), objetos de banco vinculados (`PW_DOCUMENTO_OBJETO` / `PAGU_OBJETO`), metadados técnicos, ações SQL, regras clínicas e inspeção completa de campos.
- **Perfis Clínicos (`/perfis-clinicos`)**: Mapeamento de perfis ambulatoriais (`SIS`), especialidades, setores e árvore hierárquica de módulos/parâmetros do PEP.
- **Migração Flex → HTML5 (`/migracao`)**: Quadro Kanban, backlog priorizado por uso real e comparador estrutural V2 × V3.
- **Grafo de Linhagem & Dependências (`/linhagem`)**: Visão híbrida (**Fluxo em Colunas** + **Mapa em Rede React Flow/ELK**) rastreando dependências SQL, vínculos híbridos bidirecionais (V2 ↔ V3), autoalimentação (cópias) e alertas de vínculos quebrados antes de alterações em produção.
- **Unidades Hospitalares (`/hospitais`)**: Indicadores, SLA de assinatura e detalhamento por `CD_MULTI_EMPRESA`.
- **Auditoria de Similaridade (`/similaridade`)**: Motor nativo Node.js (Gestalt / Ratcliff-Obershelp) com telemetria em tempo real, mapeamentos Oracle por motor (`V3`/`V2`), persistência dos scores no PostgreSQL próprio da aplicação (zero gravação no Oracle MV) e comparação lado a lado (*diff*) sob **Privacy-by-Default** com revelação explícita auditada.
- **Trilha de Auditoria LGPD (`/auditoria-lgpd`)**: Registro imutável (acessível a `ADMIN` e `AUDITOR_LGPD`) de acessos a textos clínicos, logins/falhas, execuções SQL, mutações de usuários/configurações e exportações Excel para prestação de contas ao DPO.
- **Dependências BI & Indicadores (`/dependencias-bi`)**: Inventário de impacto em Power BI, relatórios e views corporativas com exportação/importação Excel.
- **Central de Configurações (`/configuracoes`)**: Hub unificado (exclusivo `ADMIN`) para **Conexões Oracle**, **Motores SQL (Editor 3.0 & 2.0 com IA)**, **Instituições (MV)**, **Configurações Gerais** (visibilidade de páginas/módulos do portal, URL Report Web e parâmetros de auditoria) e **Usuários & Acesso (RBAC)**.

---

## Documentação Completa

| Documento | Conteúdo |
| :--- | :--- |
| [**Especificação Técnica**](docs/ESPECIFICACAO_TECNICA.md) | Arquitetura, diagrama Mermaid, stacks/versões, segurança Read-Only & AES-256, macros SQL e catálogo de APIs |
| [**Catálogo de Funcionalidades & Governança**](docs/CATALOGO_FUNCIONALIDADES_E_GOVERNANCA.md) | Detalhamento completo de todas as telas e seu valor estratégico para Governança Clínica, ONA/JCI e TI |
| [**Guia de Implantação Hospitalar**](docs/GUIA_IMPLANTACAO_HOSPITALAR.md) | Passo a passo para Linux/Windows/Enterprise, onboarding em 5 minutos, backup e troubleshooting Oracle |
| [**Script Oracle Read-Only**](SQL/00_grants_minimos_governanca_mv.sql) | Grants mínimos `SELECT` para `DBAMV` e `EDITOR` + `GOVERDOC_RO_PROFILE` |
| [**Trust Pack — Segurança & Arquitetura**](docs/trust-pack/DOSSIE_SEGURANCA_E_ARQUITETURA.md) | Dossiê executivo para CISO, InfoSec e DBA Oracle |
| [**Trust Pack — Roteiro de POC Hospitalar**](docs/trust-pack/ROTEIRO_POC_HOSPITALAR.md) | Guia de avaliação (15–30 dias) no servidor do hospital + checklist de emissão do Kit POC |
| [**Trust Pack — RIPD LGPD & ANVISA**](docs/trust-pack/TEMPLATE_RIPD_LGPD_E_ENQUADRAMENTO_ANVISA.md) | Template RIPD (Art. 38), enquadramento não-SaMD (RDC 657/2022) e cláusulas DPA |
| [**Trust Pack — INPI & Licenças Ed25519**](docs/trust-pack/CHECKLIST_REGISTRO_INPI_E_COMERCIALIZACAO.md) | Registro e-INPI, marcas NCL 09/42 e emissão offline com `scripts/license-cli.mjs` |
| [**Goverdoc Admin (Control Plane)**](goverdoc-admin/README.md) | Portal isolado do fornecedor para clientes, emissão Ed25519 e geração de Kits Turnkey (`.zip`) |
