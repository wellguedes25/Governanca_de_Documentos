# Template de RIPD (LGPD) & Enquadramento Regulatório (ANVISA)

> Material de apoio jurídico e de privacidade para o **DPO (Encarregado de Dados)** e **Assessoria Jurídica Hospitalar**. Este documento é um modelo técnico e deve ser revisado pelo jurídico da instituição contratante.

---

## Parte I — Template de RIPD (Relatório de Impacto à Proteção de Dados — Art. 38 LGPD)

### 1. Identificação do Tratamento
- **Controlador:** `<RAZÃO SOCIAL DO HOSPITAL / REDE>` (`CNPJ: <CNPJ>`)
- **Sistema:** **Goverdoc Pro** (Implantação 100% Self-Hosted On-Premise)
- **Módulo com Acesso a Dados Pessoais Sensíveis (Art. 5º, II):** *Auditoria de Similaridade* (leitura de campos textuais de evoluções clínicas em `DBAMV.PW_DOCUMENTO_CLINICO` e `EDITOR.EDITOR_REGISTRO_CAMPO` / `DBAMV.EDITOR_REGISTRO_CAMPO`). *Os demais módulos tratam apenas metadados estruturais de templates e estatísticas agregadas.*

### 2. Finalidade & Base Legal (Art. 11 da LGPD)
- **Finalidade:** Auditoria interna de qualidade assistencial, prevenção de riscos decorrentes de cópia e cola indiscriminada ("copy-paste") em evoluções clínicas, conformidade com protocolos institucionais e padrões de acreditação (**ONA / JCI**).
- **Base Legal Sugerida (a confirmar pelo DPO):**
  - Art. 11, II, **"f"** (tutela da saúde em procedimento realizado por profissionais de saúde, serviços de saúde ou autoridade sanitária); e/ou
  - Art. 11, II, **"a"** (cumprimento de obrigação legal ou regulatória — prontuário fidedigno conforme Resoluções CFM).

### 3. Dados Tratados & Minimização (Privacy-by-Default)
- O motor de processamento compara textos em memória no servidor local do hospital e grava **exclusivamente o índice percentual (`grau_similaridade`)** e identificadores administrativos (`cd_atendimento`, `cd_documento`, `cd_prestador`, `unidade`, `leito`) no PostgreSQL próprio da aplicação (`similarity_audit_results`).
- **Os textos clínicos completos não são replicados** para a base do Goverdoc Pro.
- Na interface web, o texto clínico permanece oculto por padrão, **não é salvo em `sessionStorage`**, e só é carregado sob demanda mediante clique auditado (*"Revelar texto clínico — ação auditada LGPD"*).

### 4. Medidas de Segurança & Riscos Mitigados
| Risco Identificado | Medida Mitigadora Implementada |
| :--- | :--- |
| Exposição a terceiros / nuvem | Processamento 100% na rede interna do hospital; zero tráfego externo. |
| Acesso indevido sem rastreabilidade | Trilha `lgpd_audit_logs` registra quem revelou qual atendimento/documento, IP, horário e justificativa (`/auditoria-lgpd`). |
| Estação clínica compartilhada deixada aberta | Logout automático por inatividade (`NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES=20`) com limpeza de cache local. |
| Escalonamento de privilégio / leitura excessiva | Perfil `VISUALIZADOR` bloqueado na API `SIMILARITY_COMPARE`; usuário Oracle `GOVERDOC_RO` restrito a `SELECT`. |

---

## Parte II — Enquadramento Regulatório ANVISA (RDC nº 657/2022 — Não-SaMD)

- A **RDC ANVISA nº 657/2022** regula Software como Dispositivo Médico (**SaMD**), caracterizado por finalidade médica explícita de diagnóstico, prevenção, monitoramento, tratamento ou apoio à decisão clínica direta sobre o paciente.
- O **Goverdoc Pro** tem finalidade estritamente **administrativa, documental e de governança de TI/Qualidade Hospitalar**:
  1. Inventário e observabilidade de templates/formulários do PEP MV (Editor 2.0 / 3.0);
  2. Linhagem de regras/SQL e gestão de projetos de migração Flex → HTML5;
  3. Auditoria estatística de qualidade documental e duplicidade textual para fins administrativos e de educação continuada.
- **Diretriz Obrigatória de Comunicação e Contrato:** Nunca descrever ou utilizar a plataforma (incluindo alertas de similaridade ou assistente SQL Ollama) como ferramenta de diagnóstico médico, triagem clínica, prescrição ou recomendação terapêutica ao paciente.

---

## Parte III — Cláusulas-Modelo para Anexo de Privacidade (DPA Self-Hosted)

1. **Papel das Partes:** O **LICENCIANTE** fornece exclusivamente licença de uso de software instalado na infraestrutura própria do **LICENCIADO** (*Self-Hosted*). O **LICENCIADO** atua como **Controlador** integral dos dados tratados no ambiente MV; o **LICENCIANTE** não possui acesso remoto permanente, custódia em nuvem ou operação contínua sobre dados pessoais ou de saúde.
2. **Suporte Técnico Eventual:** Caso o **LICENCIADO** solicite acesso remoto pontual para suporte, compromete-se a fornecer ambiente de homologação anonimizado ou acompanhar o atendimento em sessão supervisionada com credenciais temporárias.
3. **Retenção e Descarte:** Ao término do contrato, todos os registros residem sob controle exclusivo do **LICENCIADO**, cabendo a este o expurgo ou arquivamento conforme tabela de temporalidade institucional.
