# Goverdoc Admin — Control Plane Comercial & Licenciamento

Portal administrativo **exclusivo do fornecedor** para gerenciar hospitais clientes, assinar licenças offline **Ed25519 (`GVD1.`)**, guardar tokens temporários de registry **GHCR** e gerar **Kits Turnkey (`.zip`)** em 1 clique com instalador automático (`instalar-linux.sh` e `instalar-windows.ps1`).

> **Isolamento de Segurança:** esta pasta é ignorada pelo `.dockerignore` raiz. A imagem Docker enviada aos hospitais **não contém** este portal nem sua chave privada.

---

## Deploy no Coolify (VPS do Fornecedor)

### 1. Banco de Dados
No mesmo ambiente do Coolify (ou em um projeto separado), crie um recurso **PostgreSQL 16** dedicado para o Control Plane (ex.: banco `goverdoc_admin`) e copie a **Postgres URL (internal)**.

### 2. Aplicação no Coolify
Crie uma **New Application** apontando para o mesmo repositório Git (`main`):
- **Build strategy:** `Dockerfile`
- **Base directory:** `/` *(importante: mantém acesso a `docker-compose.enterprise.yml`, `SQL/` e `docs/` para montar os Kits `.zip`)*
- **Dockerfile location:** `/goverdoc-admin/Dockerfile`
- **Exposed ports:** `3001`
- **Healthcheck:** `GET http://127.0.0.1:3001/api/health` (Expected code `200`, Start period `20s`)
- **Domain:** ex.: `https://admin.goverdoc.wguedes.com.br`

### 3. Environment Variables (Runtime)
| Variável | Valor |
| :--- | :--- |
| `DATABASE_URL` | `Postgres URL (internal)` do PostgreSQL 16 do Control Plane |
| `ENCRYPTION_KEY` | Chave AES-256 (`openssl rand -hex 32`) |
| `DEFAULT_ADMIN_PASSWORD` | Senha inicial forte do usuário `admin` (`SUPER_ADMIN`) |
| `GOVERDOC_LICENSE_PRIVATE_KEY` | Chave privada Ed25519 em uma linha (`-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----`) |
| `DEFAULT_GOVERDOC_IMAGE` | `ghcr.io/wellguedes25/goverdoc-pro:v1.0.0` |

> **Não tem uma chave Ed25519 ainda?** Suba o portal mesmo sem `GOVERDOC_LICENSE_PRIVATE_KEY`, acesse `/licencas`, clique em **"Gerar Novo Par Ed25519"**, cole a variável `GOVERDOC_LICENSE_PRIVATE_KEY` gerada no Coolify e clique em **Restart**.

---

## Fluxo Diário (Mínimo Trabalho para Implantar em um Hospital)

1. Acesse **Visão Geral (`/`)** → clique em **Nova POC em 1 Clique (.zip)**.
2. Preencha Nome do Hospital, CNPJ, versão Oracle (`19c`/`11g`) e escolha o token GHCR.
3. O portal cria o cadastro, assina `data/license.key` em Ed25519, gera `.env` com chaves fortes exclusivas daquele cliente e baixa `kit-goverdoc-<hospital>.zip`.
4. Envie o `.zip` ao hospital. No servidor deles, o DBA roda `SQL/00_grants_minimos_governanca_mv.sql` e a TI roda apenas:
   ```bash
   chmod +x instalar-linux.sh && ./instalar-linux.sh
   ```

---

## Desenvolvimento Local

```bash
cd goverdoc-admin
cp .env.example .env
npm install
npm run dev   # http://localhost:3001
```
