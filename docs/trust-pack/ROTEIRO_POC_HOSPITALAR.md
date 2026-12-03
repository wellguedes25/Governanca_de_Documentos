# Roteiro de POC Hospitalar (Avaliação Controlada 15–30 Dias) — Goverdoc Pro

Este roteiro consolida em uma única referência o processo completo para conduzir uma **Prova de Conceito (POC / Avaliação Técnica)** do **Goverdoc Pro** diretamente no servidor on-premise de um hospital cliente (usando **MV Editor 2.0 / Editor 3.0**), com **risco zero ao banco de produção** e licenciamento offline temporário.

---

## 1. Resumo Executivo para TI, DBA e DPO do Hospital

Antes de iniciar a implantação piloto, compartilhe este quadro de garantias com a equipe técnica e o Encarregado de Dados (DPO):

| Pilar | Garantia Técnica do Goverdoc Pro |
| :--- | :--- |
| **Integridade do MV** | **100% Somente Leitura (`SELECT`)** no banco Oracle (`DBAMV` / `EDITOR`). Nenhuma tabela, view ou trigger é criada no Oracle do hospital. |
| **Controle de Recursos Oracle** | Usuário dedicado (`GOVERDOC_RO`) vinculado ao `GOVERDOC_RO_PROFILE` (limita sessões simultâneas, `IDLE_TIME`, `CPU_PER_CALL` e `LOGICAL_READS_PER_CALL`). |
| **Persistência Isolada** | Usuários, conexões (criptografadas com **AES-256-GCM**), Kanban de migração, similaridade e logs residem em **PostgreSQL 16** dentro do próprio servidor do cliente. |
| **Conformidade LGPD** | Operação **100% on-premise** (nenhum dado clínico sai da rede do hospital), **Privacy-by-Default** na comparação de similaridade e trilha imutável em `/auditoria-lgpd`. |
| **Desinstalação Limpa** | Ao término da POC, basta remover os containers/volumes Docker e dropar o usuário `GOVERDOC_RO` — sem deixar nenhum resquício no ambiente MV. |

### Pré-requisitos Mínimos para a POC
- **Servidor Linux** (Ubuntu 22.04+, Debian 12+ ou RHEL/Rocky 8/9) com **Docker Engine + Docker Compose v2**.
- **Recursos:** mínimo `2 vCPUs` e `4 GB RAM` + `10 GB` em disco.
- **Rede:** acesso TCP do servidor da aplicação ao listener do Oracle MV (normalmente porta `1521`, **preferencialmente réplica Data Guard / Standby**) e acesso HTTP/HTTPS interno na porta `3000` para os avaliadores.
- **Tempo estimado de implantação:** **15 a 30 minutos** (DBA + Infraestrutura).

---

## 2. Passo a Passo no Servidor do Hospital (Cliente)

### Passo 1 — DBA Oracle MV: Criar Usuário Somente Leitura (5 min)
Conectado como `SYS` ou `SYSTEM` (preferencialmente na instância **Standby / Data Guard**):

1. Execute o script [`SQL/00_grants_minimos_governanca_mv.sql`](../../SQL/00_grants_minimos_governanca_mv.sql).
2. Confirme que foram criados:
   - O profile `GOVERDOC_RO_PROFILE`;
   - O usuário dedicado (ex.: `GOVERDOC_RO`) com privilégios exclusivos de `CREATE SESSION` e `SELECT` nas tabelas listadas no script.

---

### Passo 2 — Infraestrutura TI: Subir a Aplicação Enterprise (10 min)

1. Copie a pasta do **Kit POC** recebida para o servidor (ex.: `/opt/goverdoc-poc`) e entre nela:
   ```bash
   cd /opt/goverdoc-poc
   ```
2. Gere uma chave criptográfica forte (`ENCRYPTION_KEY`) e configure uma senha para o PostgreSQL local no arquivo `.env`:
   ```bash
   # Gera uma chave AES-256 de 64 caracteres hexadecimais
   openssl rand -hex 32
   ```
   Edite o `.env` e preencha:
   - `ENCRYPTION_KEY=` *(cole a chave gerada acima)*
   - `POSTGRES_PASSWORD=` *(defina uma senha forte para o PostgreSQL interno)*
   - *(Opcional)* `DEFAULT_ADMIN_PASSWORD=` *(defina a senha inicial do `admin`, ou deixe em branco para senha aleatória no log de primeiro boot)*
   - *(Somente se o Oracle MV for versão **11g**)*: defina `ORACLE_THICK_MODE=true` e informe `ORACLE_CLIENT_PATH` com o volume montado do Instant Client. Para **Oracle 12c, 19c, 21c+**, não é necessário nenhum driver externo (**Thin Mode** nativo).
3. Carregue a imagem Docker da aplicação:
   - **Ambiente com acesso ao registry (GHCR):**
     ```bash
     docker login ghcr.io -u <usuario_fornecido> -p <token_leitura>
     ```
   - **Ambiente air-gapped (sem acesso à internet, via arquivo `.tar.gz`):**
     ```bash
     docker load -i goverdoc-pro.tar.gz
     ```
4. Suba o ambiente completo (PostgreSQL 16 + Goverdoc Pro):
   ```bash
   docker compose -f docker-compose.enterprise.yml up -d
   ```
5. Aguarde ~25 segundos e valide a saúde da aplicação:
   ```bash
   curl -fsS http://127.0.0.1:3000/api/health
   ```
   A resposta esperada é `{"status":"ok",...}`.

---

### Passo 3 — Onboarding Inicial no Navegador (5 min)

Acesse `http://<IP_DO_SERVIDOR>:3000` (ou a URL HTTPS configurada no proxy reverso do hospital):

1. **Login inicial (`/connect`):**
   - Entre com usuário **`admin`** e a senha definida em `DEFAULT_ADMIN_PASSWORD` (se deixou em branco, consulte a senha gerada automaticamente rodando `docker compose -f docker-compose.enterprise.yml logs goverdoc-pro`).
   - Em **Configurações (`/configuracoes`) → Usuários & Acesso**, altere a senha do `admin`, ative **2FA TOTP** se desejar e crie contas de teste para os avaliadores (`ANALISTA`, `AUDITOR_LGPD` ou `VISUALIZADOR`).
2. **Conexão Oracle MV:**
   - Em **Configurações → Conexões Oracle**, clique em **Nova Conexão** usando o usuário `GOVERDOC_RO`, senha e Connect String (`host:1521/servico`).
   - Clique em **Testar Conectividade** e depois em **Ativar**.
3. **Ativar Hospitais (`CD_MULTI_EMPRESA`):**
   - Em **Configurações → Instituições (MV)**, habilite apenas as unidades assistenciais relevantes e defina siglas curtas (ex.: `HOSP1`, `UTI`).
4. **Parâmetros & Report Web:**
   - Ajuste a janela de dias (`auditDays`) e, se desejar abrir laudos fechados direto do portal, informe a URL base do MV Editor Report.

---

### Passo 4 — Roteiro de Avaliação de Valor (5 Testes Práticos na POC)

Sugira que a equipe de Governança Clínica / TI / DPO execute estes 5 cenários durante a janela de testes:

1. **Visão Geral & Saneamento (`/dashboard`):**
   - Analisar taxa de assinatura, Curva ABC (Top 10 templates mais usados) e identificar templates **ociosos / sem produção** para saneamento de catálogo.
2. **Catálogo & Comparador de Versões (`/documentos` e `/documentos/[id]/versoes`):**
   - Selecionar um documento clínico relevante e comparar mudanças estruturais entre versões (Campos, Regras e Consultas SQL).
3. **Grafo de Linhagem (`/linhagem`):**
   - Inspecionar dependências SQL entre documentos, campos e tabelas para mapear impacto antes de manutenções no PEP.
4. **Auditoria de Similaridade com Privacy-by-Default (`/similaridade`):**
   - Mapear 1 ou 2 templates textuais na aba **Mapeamentos Oracle**, rodar a auditoria e validar que:
     - Os resultados são gravados apenas no PostgreSQL (nada no Oracle MV);
     - Os trechos clínicos vêm ocultos por padrão (*Privacy-by-Default*), exigindo revelação explícita.
5. **Prestação de Contas LGPD (`/auditoria-lgpd`):**
   - Abrir a trilha imutável (como `ADMIN` ou `AUDITOR_LGPD`) e confirmar que os logins, alterações de conexão, execuções SQL e revelações de conteúdo clínico foram registrados com usuário, IP e data/hora.

---

### Passo 5 — Encerramento da POC (Conversão para Produção ou Remoção Limpa)

- **Se o hospital aprovar e contratar a licença definitiva:**
  - Não é preciso reinstalar nada nem perder os mapeamentos/Kanban criados na POC. Basta substituir o arquivo `data/license.key` pelo token anual definitivo e reiniciar apenas o container da aplicação:
    ```bash
    docker compose -f docker-compose.enterprise.yml restart goverdoc-pro
    ```
- **Se o hospital optar por não prosseguir após o teste (remoção 100% limpa):**
  1. No servidor da aplicação:
     ```bash
     docker compose -f docker-compose.enterprise.yml down -v
     ```
     e remova a pasta `/opt/goverdoc-poc`.
  2. No Oracle MV (DBA):
     ```sql
     DROP USER GOVERDOC_RO CASCADE;
     DROP PROFILE GOVERDOC_RO_PROFILE;
     ```

---

## 3. Checklist Interno do Fornecedor (Emissão do Kit POC)

Execute estes passos do seu lado antes de enviar o pacote de avaliação ao hospital:

### 3.1. Publicar ou Exportar a Imagem Docker (Sem Código-Fonte)
- **Via GHCR (recomendado quando o servidor do hospital acessa `ghcr.io`):**
  ```bash
  git tag v1.0.0
  git push origin v1.0.0
  ```
  O workflow [`.github/workflows/enterprise-release.yml`](../../.github/workflows/enterprise-release.yml) compila, executa scan Trivy (zero Critical/High), gera SBOM CycloneDX, assina com Cosign e publica a imagem privada no GHCR.
- **Via arquivo offline `.tar.gz` (para hospitais sem acesso externo):**
  ```bash
  docker pull ghcr.io/<sua-org>/goverdoc-pro:v1.0.0
  docker save ghcr.io/<sua-org>/goverdoc-pro:v1.0.0 | gzip > goverdoc-pro-v1.0.0.tar.gz
  ```

### 3.2. Gerar Chave Mestra (somente na 1ª vez) e Assinar Licença de Teste
1. Gere o par Ed25519 (mantenha `license-private.pem` **em cofre privado — nunca envie ao cliente nem comite no Git**):
   ```bash
   node scripts/license-cli.mjs keygen --out-dir ./keys
   ```
2. Emita a licença temporária (ex.: `30` dias + `5` dias de carência) vinculada ao CNPJ do hospital:
   ```bash
   node scripts/license-cli.mjs sign \
     --private-key ./keys/license-private.pem \
     --customer "Hospital Exemplo LTDA" \
     --cnpj "00.000.000/0001-00" \
     --tier PRO \
     --max-hospitals 3 \
     --days 30 \
     --grace-days 5 \
     --features similaridade,sso,aiOllama,ha \
     --out ./kit-poc/data/license.key
   ```
3. Valide o token antes de enviar:
   ```bash
   node scripts/license-cli.mjs verify \
     --public-key ./keys/license-public.pem \
     --license ./kit-poc/data/license.key
   ```

### 3.3. Conteúdo do Kit POC a Entregar ao Cliente
Monte uma pasta compactada (`kit-poc-goverdoc.zip`) contendo apenas:
- `docker-compose.enterprise.yml`
- `.env` pré-preenchido com:
  - `GOVERDOC_IMAGE=ghcr.io/<sua-org>/goverdoc-pro:v1.0.0`
  - `LICENSE_ENFORCEMENT=strict`
  - `GOVERDOC_LICENSE_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----"` (conteúdo de `keys/license-public.pem`)
  - `ENCRYPTION_KEY=` *(em branco para o cliente gerar no servidor)*
  - `POSTGRES_PASSWORD=` *(em branco para o cliente definir no servidor)*
- `data/license.key` *(gerada no item 3.2)*
- `SQL/00_grants_minimos_governanca_mv.sql`
- Documentação de apoio:
  - `docs/trust-pack/ROTEIRO_POC_HOSPITALAR.md` *(este arquivo)*
  - `docs/GUIA_IMPLANTACAO_HOSPITALAR.md`
  - `docs/trust-pack/DOSSIE_SEGURANCA_E_ARQUITETURA.md`
  - `docs/trust-pack/TEMPLATE_RIPD_LGPD_E_ENQUADRAMENTO_ANVISA.md`
- **Credencial de download:** PAT com permissão mínima `read:packages` para o GHCR (expirando após a POC) **ou** o arquivo `goverdoc-pro-v1.0.0.tar.gz`.
