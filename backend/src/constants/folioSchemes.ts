export type FolioPrefixScheme = 'es' | 'en'

export interface FolioPrefixMapping {
  es: string
  en: string
  label: string
}

export const FOLIO_PREFIX_CATALOG: ReadonlyArray<FolioPrefixMapping> = [
  { es: 'COT', en: 'QT', label: 'Cotizaciones' },
  { es: 'PED', en: 'SO', label: 'Pedidos de venta' },
  { es: 'FAC', en: 'INV', label: 'Facturas de venta' },
  { es: 'DEV-CLI', en: 'CR-CUS', label: 'Devoluciones de cliente' },
  { es: 'NC', en: 'CN', label: 'Notas de crédito de cliente' },
  { es: 'REQ', en: 'PR', label: 'Requisiciones de compra' },
  { es: 'OC', en: 'PO', label: 'Órdenes de compra' },
  { es: 'REC', en: 'GRN', label: 'Recepciones de compra' },
  { es: 'FP', en: 'VB', label: 'Facturas de proveedor' },
  { es: 'DEV-PRV', en: 'RET-SUP', label: 'Devoluciones a proveedor' },
  { es: 'NC-PRV', en: 'CN-SUP', label: 'Notas de crédito a proveedor' },
  { es: 'MOV', en: 'MOV', label: 'Movimientos de inventario' },
  { es: 'TRF', en: 'TRF', label: 'Traspasos de almacén' },
  { es: 'DESP', en: 'SHP', label: 'Envíos y despachos' },
  { es: 'CXC', en: 'AR', label: 'Cuentas por cobrar' },
  { es: 'CXP', en: 'AP', label: 'Cuentas por pagar' },
  { es: 'COB', en: 'RCPT', label: 'Cobros recibidos' },
  { es: 'PAG', en: 'PAY', label: 'Pagos emitidos' },
  { es: 'TXN', en: 'TXN', label: 'Movimientos bancarios' },
  { es: 'EBP', en: 'BPB', label: 'Pagos masivos por lotes' },
  { es: 'BNK', en: 'BNK', label: 'Cuentas bancarias' },
  { es: 'GST', en: 'EXP', label: 'Gastos' },
  { es: 'NOM', en: 'PAYR', label: 'Corridas de nómina' },
]

const ES_TO_EN_MAP: Record<string, string> = Object.fromEntries(
  FOLIO_PREFIX_CATALOG.map((entry) => [entry.es, entry.en])
)

export function normalizeFolioPrefixScheme(raw: unknown): FolioPrefixScheme {
  if (typeof raw === 'string' && raw.trim().toLowerCase() === 'en') {
    return 'en'
  }
  return 'es'
}

export function resolveFolioPrefix(canonicalPrefix: string, scheme: FolioPrefixScheme): string {
  const clean = canonicalPrefix.trim().toUpperCase()
  if (!clean) return 'DOC'
  if (scheme === 'en') {
    return ES_TO_EN_MAP[clean] || clean
  }
  return clean
}
