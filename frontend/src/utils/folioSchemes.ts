import { normalizeFolioPrefixScheme, type FolioPrefixScheme } from '../i18n/types'

export const ES_TO_EN_FOLIO_PREFIX: Readonly<Record<string, string>> = {
  COT: 'QT',
  PED: 'SO',
  FAC: 'INV',
  'DEV-CLI': 'CR-CUS',
  NC: 'CN',
  'NC-CLI': 'CN-CUS',
  REQ: 'PR',
  OC: 'PO',
  REC: 'GRN',
  FP: 'VB',
  'DEV-PRV': 'RET-SUP',
  'NC-PRV': 'CN-SUP',
  MOV: 'MOV',
  TRF: 'TRF',
  DESP: 'SHP',
  CXC: 'AR',
  CXP: 'AP',
  COB: 'RCPT',
  PAG: 'PAY',
  TXN: 'TXN',
  EBP: 'BPB',
  BNK: 'BNK',
  GST: 'EXP',
  GAS: 'EXP',
  NOM: 'PAYR',
}

export function getActiveFolioPrefixScheme(): FolioPrefixScheme {
  if (typeof window === 'undefined') return 'es'
  try {
    const saved = window.localStorage.getItem('aes_nexus_settings_regional')
    if (!saved) return 'es'
    const parsed = JSON.parse(saved) as { folioPrefixScheme?: unknown }
    return normalizeFolioPrefixScheme(parsed?.folioPrefixScheme)
  } catch {
    return 'es'
  }
}

export function resolveFolioPrefix(
  canonicalPrefix: string,
  scheme?: FolioPrefixScheme
): string {
  const clean = canonicalPrefix.trim().toUpperCase()
  if (!clean) return 'DOC'
  const effectiveScheme = scheme ?? getActiveFolioPrefixScheme()
  if (effectiveScheme === 'en') {
    return ES_TO_EN_FOLIO_PREFIX[clean] || clean
  }
  return clean
}

export function formatLocalFolio(
  canonicalPrefix: string,
  sequenceNumber: number,
  options?: {
    scheme?: FolioPrefixScheme
    year?: number
    padLength?: number
    suffixPrefix?: string
  }
): string {
  const prefix = resolveFolioPrefix(canonicalPrefix, options?.scheme)
  const year = options?.year ?? new Date().getFullYear()
  const padLength = options?.padLength ?? 3
  const suffixPrefix = options?.suffixPrefix ?? ''
  const seq = String(Math.max(1, Math.trunc(sequenceNumber))).padStart(padLength, '0')
  return `${prefix}-${year}-${suffixPrefix}${seq}`
}
