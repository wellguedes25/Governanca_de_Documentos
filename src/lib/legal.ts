/**
 * Centralizes public LGPD / legal metadata displayed on /privacidade, /termos, and /connect.
 * Values default to Goverdoc Pro / W. Guedes and can be overridden via NEXT_PUBLIC_LGPD_* env vars.
 */
export const LEGAL_INFO = {
  productName: 'Goverdoc Pro',
  controllerName:
    process.env.NEXT_PUBLIC_LGPD_CONTROLLER?.trim() || 'Goverdoc Pro / W. Guedes',
  dpoName:
    process.env.NEXT_PUBLIC_LGPD_DPO_NAME?.trim() ||
    'Encarregado de Dados (DPO) — Goverdoc Pro',
  dpoEmail:
    process.env.NEXT_PUBLIC_LGPD_DPO_EMAIL?.trim() ||
    'privacidade@wguedes.com.br',
  lastUpdated: '06 de dezembro de 2026',
} as const;
