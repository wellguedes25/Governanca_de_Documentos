# Checklist Jurídico, Registro no INPI & Operação de Licenças

---

## 1. Registro de Programa de Computador no INPI (e-INPI)

O registro de software no INPI garante **prova legal de autoria e titularidade** exigida por grandes redes hospitalares e processos de compras/licitações. O código-fonte permanece sigiloso (envia-se apenas o hash criptográfico).

1. **Preparar o Pacote de Código-Fonte:**
   - Gerar arquivo compactado contendo `src/`, `SQL/`, `package.json` e `scripts/`.
   - Calcular o resumo hash **SHA-512** (ou pelo próprio utilitário oficial do e-INPI):
     ```powershell
     Get-FileHash .\goverdoc-pro-release.zip -Algorithm SHA512
     ```
2. **Emitir GRU e Protocolar no Portal e-INPI:**
   - Acessar o sistema **e-INPI (Programa de Computador)**, gerar a GRU (código de serviço de registro de programa de computador) e efetuar o pagamento.
   - Preencher: Título (`Goverdoc Pro`), Linguagem (`TypeScript / JavaScript / SQL`), Campo de Aplicação (`SA-06 / Administração e Saúde`), Titular e Autores.
   - Anexar a Declaração de Veracidade (DV) assinada digitalmente (e-CPF / e-CNPJ) e o hash SHA-512.
   - O certificado digital costuma ser expedido em poucos dias úteis.

---

## 2. Registro de Marca no INPI (Classes NCL 09 e NCL 42)

Antes de ampliar divulgação comercial, protocolar pedido de marca nominativa/mista para **"Goverdoc Pro"** nas classes:
- **NCL 09:** Software de computador gravado/baixável.
- **NCL 42:** Desenvolvimento, manutenção, licenciamento técnico e consultoria em software de governança documental.

*Sempre realizar busca prévia de anterioridade na base de marcas do INPI antes do depósito.*

---

## 3. Operação de Licenciamento Offline Ed25519 (`scripts/license-cli.mjs`)

### Passo A — Gerar Par de Chaves Mestre (1 única vez, guardar `license-private.pem` em cofre)
```bash
node scripts/license-cli.mjs keygen --out-dir ./keys-secret
```
- **`license-private.pem`**: jamais enviar ao cliente nem versionar no Git.
- **`license-public.pem`**: configurar na variável `GOVERDOC_LICENSE_PUBLIC_KEY` (ou arquivo montado em `GOVERDOC_LICENSE_PUBLIC_KEY_PATH`) do ambiente do cliente.

### Passo B — Emitir Licença para um Hospital / Rede
Exemplo **Plano ENTERPRISE** (365 dias, 15 dias de carência, até 10 unidades MV, todos os módulos):
```bash
node scripts/license-cli.mjs sign \
  --private-key ./keys-secret/license-private.pem \
  --customer "Rede Hospitalar Exemplo S.A." \
  --cnpj "12.345.678/0001-90" \
  --tier ENTERPRISE \
  --max-hospitals 10 \
  --days 365 \
  --grace-days 15 \
  --features similaridade,sso,aiOllama,ha \
  --out ./hospital-exemplo.license.key
```

### Passo C — Validar Token Emitido
```bash
node scripts/license-cli.mjs verify \
  --public-key ./keys-secret/license-public.pem \
  --license ./hospital-exemplo.license.key
```

### Matriz Sugerida de Tiers Comerciais
| Recurso / Feature Flag | `STANDARD` | `PRO` | `ENTERPRISE` |
| :--- | :---: | :---: | :---: |
| Painéis, Catálogo, Perfis, Linhagem & Migração | ✅ | ✅ | ✅ |
| Auditoria de Similaridade + Trilha LGPD (`similaridade`) | ❌ | ✅ | ✅ |
| Assistente IA Ollama (`aiOllama`) | ❌ | ✅ | ✅ |
| SSO OIDC / Entra ID & Active Directory LDAPS (`sso`) | ❌ | ❌ | ✅ |
| Alta Disponibilidade / Multi-réplica (`ha`) | ❌ | ❌ | ✅ |
| Unidades `CD_MULTI_EMPRESA` ativas (`--max-hospitals`) | 1–2 | até 5 | Ilimitado (`0`) ou sob contrato |
