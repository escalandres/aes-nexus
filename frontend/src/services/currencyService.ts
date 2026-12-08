export type PrimaryDisplayCurrency = string

export interface DisplayCurrencyOption {
  code: string
  label: string
  shortLabel: string
  symbol: string
}

export interface OperatingCurrencyItem {
  code: string
  name: string
  symbol: string
  rateToMxn: number
  decimals: 0 | 2 | 4
  enabled: boolean
  isCustom?: boolean
  notes?: string
}

export interface WorkspaceCurrenciesSettings {
  allowMultiCurrency: boolean
  autoConvertReports: boolean
  currencies: OperatingCurrencyItem[]
  updatedAt?: string
}

export const STORAGE_KEY_CURRENCIES = 'aes_nexus_settings_currencies'
export const OPERATING_CURRENCIES_CHANGED_EVENT = 'aes_nexus_currencies_changed'

export const DEFAULT_CURRENCY_CATALOG: ReadonlyArray<OperatingCurrencyItem> = [
  { code: 'MXN', name: 'Peso mexicano', symbol: '$', rateToMxn: 1, decimals: 2, enabled: true, isCustom: false },
  { code: 'USD', name: 'Dólar estadounidense', symbol: 'US$', rateToMxn: 17.5, decimals: 2, enabled: true, isCustom: false },
  { code: 'EUR', name: 'Euro', symbol: '€', rateToMxn: 19.1, decimals: 2, enabled: true, isCustom: false },
  { code: 'VES', name: 'Bolívar venezolano', symbol: 'Bs.', rateToMxn: 0.39, decimals: 2, enabled: false, isCustom: false },
  { code: 'COP', name: 'Peso colombiano', symbol: 'COL$', rateToMxn: 0.0042, decimals: 0, enabled: false, isCustom: false },
  { code: 'BRL', name: 'Real brasileño', symbol: 'R$', rateToMxn: 3.05, decimals: 2, enabled: false, isCustom: false },
  { code: 'GBP', name: 'Libra esterlina', symbol: '£', rateToMxn: 22.15, decimals: 2, enabled: false, isCustom: false },
  { code: 'CAD', name: 'Dólar canadiense', symbol: 'CA$', rateToMxn: 12.65, decimals: 2, enabled: false, isCustom: false },
  { code: 'ARS', name: 'Peso argentino', symbol: 'ARS$', rateToMxn: 0.017, decimals: 2, enabled: false, isCustom: false },
  { code: 'CLP', name: 'Peso chileno', symbol: 'CLP$', rateToMxn: 0.018, decimals: 0, enabled: false, isCustom: false },
  { code: 'PEN', name: 'Sol peruano', symbol: 'S/', rateToMxn: 4.65, decimals: 2, enabled: false, isCustom: false },
  { code: 'GTQ', name: 'Quetzal guatemalteco', symbol: 'Q', rateToMxn: 2.26, decimals: 2, enabled: false, isCustom: false },
  { code: 'CRC', name: 'Colón costarricense', symbol: '₡', rateToMxn: 0.034, decimals: 2, enabled: false, isCustom: false },
  { code: 'DOP', name: 'Peso dominicano', symbol: 'RD$', rateToMxn: 0.29, decimals: 2, enabled: false, isCustom: false },
  { code: 'PAB', name: 'Balboa panameño', symbol: 'B/.', rateToMxn: 17.5, decimals: 2, enabled: false, isCustom: false },
  { code: 'UYU', name: 'Peso uruguayo', symbol: '$U', rateToMxn: 0.41, decimals: 2, enabled: false, isCustom: false },
  { code: 'PYG', name: 'Guaraní paraguayo', symbol: '₲', rateToMxn: 0.0023, decimals: 0, enabled: false, isCustom: false },
  { code: 'BOB', name: 'Boliviano', symbol: 'Bs', rateToMxn: 2.53, decimals: 2, enabled: false, isCustom: false },
  { code: 'HNL', name: 'Lempira hondureño', symbol: 'L', rateToMxn: 0.7, decimals: 2, enabled: false, isCustom: false },
  { code: 'NIO', name: 'Córdoba nicaragüense', symbol: 'C$', rateToMxn: 0.47, decimals: 2, enabled: false, isCustom: false },
  { code: 'JMD', name: 'Dólar jamaiquino', symbol: 'J$', rateToMxn: 0.11, decimals: 2, enabled: false, isCustom: false },
  { code: 'TTD', name: 'Dólar de Trinidad y Tobago', symbol: 'TT$', rateToMxn: 2.58, decimals: 2, enabled: false, isCustom: false },
  { code: 'CHF', name: 'Franco suizo', symbol: 'CHF', rateToMxn: 19.9, decimals: 2, enabled: false, isCustom: false },
  { code: 'SEK', name: 'Corona sueca', symbol: 'kr', rateToMxn: 1.66, decimals: 2, enabled: false, isCustom: false },
  { code: 'NOK', name: 'Corona noruega', symbol: 'kr', rateToMxn: 1.61, decimals: 2, enabled: false, isCustom: false },
  { code: 'DKK', name: 'Corona danesa', symbol: 'kr', rateToMxn: 2.56, decimals: 2, enabled: false, isCustom: false },
  { code: 'PLN', name: 'Złoty polaco', symbol: 'zł', rateToMxn: 4.42, decimals: 2, enabled: false, isCustom: false },
  { code: 'CZK', name: 'Corona checa', symbol: 'Kč', rateToMxn: 0.75, decimals: 2, enabled: false, isCustom: false },
  { code: 'HUF', name: 'Forinto húngaro', symbol: 'Ft', rateToMxn: 0.047, decimals: 2, enabled: false, isCustom: false },
  { code: 'RON', name: 'Leu rumano', symbol: 'lei', rateToMxn: 3.84, decimals: 2, enabled: false, isCustom: false },
  { code: 'TRY', name: 'Lira turca', symbol: '₺', rateToMxn: 0.5, decimals: 2, enabled: false, isCustom: false },
  { code: 'JPY', name: 'Yen japonés', symbol: '¥', rateToMxn: 0.115, decimals: 0, enabled: false, isCustom: false },
  { code: 'CNY', name: 'Yuan chino', symbol: '¥', rateToMxn: 2.42, decimals: 2, enabled: false, isCustom: false },
  { code: 'HKD', name: 'Dólar de Hong Kong', symbol: 'HK$', rateToMxn: 2.25, decimals: 2, enabled: false, isCustom: false },
  { code: 'SGD', name: 'Dólar de Singapur', symbol: 'S$', rateToMxn: 13.05, decimals: 2, enabled: false, isCustom: false },
  { code: 'KRW', name: 'Won surcoreano', symbol: '₩', rateToMxn: 0.0126, decimals: 0, enabled: false, isCustom: false },
  { code: 'TWD', name: 'Nuevo dólar taiwanés', symbol: 'NT$', rateToMxn: 0.54, decimals: 2, enabled: false, isCustom: false },
  { code: 'INR', name: 'Rupia india', symbol: '₹', rateToMxn: 0.207, decimals: 2, enabled: false, isCustom: false },
  { code: 'IDR', name: 'Rupia indonesia', symbol: 'Rp', rateToMxn: 0.0011, decimals: 0, enabled: false, isCustom: false },
  { code: 'THB', name: 'Baht tailandés', symbol: '฿', rateToMxn: 0.51, decimals: 2, enabled: false, isCustom: false },
  { code: 'PHP', name: 'Peso filipino', symbol: '₱', rateToMxn: 0.3, decimals: 2, enabled: false, isCustom: false },
  { code: 'MYR', name: 'Ringgit malayo', symbol: 'RM', rateToMxn: 3.95, decimals: 2, enabled: false, isCustom: false },
  { code: 'VND', name: 'Dong vietnamita', symbol: '₫', rateToMxn: 0.0007, decimals: 0, enabled: false, isCustom: false },
  { code: 'AUD', name: 'Dólar australiano', symbol: 'A$', rateToMxn: 11.45, decimals: 2, enabled: false, isCustom: false },
  { code: 'NZD', name: 'Dólar neozelandés', symbol: 'NZ$', rateToMxn: 10.35, decimals: 2, enabled: false, isCustom: false },
  { code: 'AED', name: 'Dírham de Emiratos Árabes', symbol: 'AED', rateToMxn: 4.76, decimals: 2, enabled: false, isCustom: false },
  { code: 'SAR', name: 'Riyal saudí', symbol: 'SAR', rateToMxn: 4.66, decimals: 2, enabled: false, isCustom: false },
  { code: 'ILS', name: 'Nuevo séquel israelí', symbol: '₪', rateToMxn: 4.78, decimals: 2, enabled: false, isCustom: false },
  { code: 'ZAR', name: 'Rand sudafricano', symbol: 'R', rateToMxn: 0.97, decimals: 2, enabled: false, isCustom: false },
]

/**
 * Reference table expressed as MXN per 1 unit of currency.
 * Used as baseline fallback when workspace-specific FX overrides are absent.
 */
export const SIMULATED_FX_RATES_TO_MXN: Record<string, number> = Object.fromEntries(
  DEFAULT_CURRENCY_CATALOG.map((c) => [c.code, c.rateToMxn])
)

export const SIMULATED_FX_UPDATED_LABEL = 'Tasa de referencia configurada'

export const DISPLAY_CURRENCY_OPTIONS: ReadonlyArray<DisplayCurrencyOption> = [
  { code: 'MXN', label: 'MXN · Peso mexicano', shortLabel: 'MXN', symbol: '$' },
  { code: 'USD', label: 'USD · Dólar EE.UU.', shortLabel: 'USD', symbol: 'US$' },
  { code: 'EUR', label: 'EUR · Euro', shortLabel: 'EUR', symbol: '€' },
  { code: 'VES', label: 'VES · Bolívar', shortLabel: 'VES', symbol: 'Bs.' },
]

function sanitizeCurrencyItem(
  raw: Partial<OperatingCurrencyItem> & { code: string },
  primaryCode: string
): OperatingCurrencyItem | null {
  const code = String(raw.code || '').trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(code)) return null
  const catalogMatch = DEFAULT_CURRENCY_CATALOG.find((c) => c.code === code)
  const name = String(raw.name || catalogMatch?.name || code).trim().slice(0, 80) || code
  const symbol = String(raw.symbol || catalogMatch?.symbol || code).trim().slice(0, 8) || code
  const rawRate = Number(raw.rateToMxn)
  const rateToMxn =
    code === 'MXN'
      ? 1
      : Number.isFinite(rawRate) && rawRate > 0 && rawRate <= 1_000_000
      ? Number(rawRate.toFixed(6))
      : catalogMatch?.rateToMxn ?? 1
  const decimals: 0 | 2 | 4 =
    raw.decimals === 0 || raw.decimals === 4 ? raw.decimals : catalogMatch?.decimals ?? 2
  const enabled = code === primaryCode ? true : Boolean(raw.enabled)
  const isCustom = typeof raw.isCustom === 'boolean' ? raw.isCustom : !catalogMatch
  const notes = typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim().slice(0, 240) : undefined

  return {
    code,
    name,
    symbol,
    rateToMxn,
    decimals,
    enabled,
    isCustom,
    ...(notes ? { notes } : {}),
  }
}

export function normalizeCurrenciesConfig(
  raw: Partial<WorkspaceCurrenciesSettings> | null | undefined,
  reportingCurrencyOverride?: string
): WorkspaceCurrenciesSettings {
  const rawPrimary = String(reportingCurrencyOverride || getRawStoredReportingCurrency() || 'MXN')
    .trim()
    .toUpperCase()
  const primaryCode = /^[A-Z]{3}$/.test(rawPrimary) ? rawPrimary : 'MXN'

  const allowMultiCurrency =
    typeof raw?.allowMultiCurrency === 'boolean' ? raw.allowMultiCurrency : true
  const autoConvertReports =
    typeof raw?.autoConvertReports === 'boolean' ? raw.autoConvertReports : true

  const byCode = new Map<string, OperatingCurrencyItem>()
  const inputList = Array.isArray(raw?.currencies) ? raw.currencies : []

  if (inputList.length > 0) {
    for (const item of inputList) {
      if (!item || typeof item !== 'object' || !item.code) continue
      const clean = sanitizeCurrencyItem(item, primaryCode)
      if (clean && !byCode.has(clean.code)) {
        byCode.set(clean.code, clean)
      }
    }
  } else {
    for (const item of DEFAULT_CURRENCY_CATALOG) {
      if (!item.enabled && item.code !== primaryCode) continue
      byCode.set(item.code, {
        ...item,
        enabled: true,
      })
    }
  }

  if (!byCode.has(primaryCode)) {
    const fallback = sanitizeCurrencyItem({ code: primaryCode, enabled: true }, primaryCode)
    if (fallback) byCode.set(primaryCode, fallback)
  } else {
    const curr = byCode.get(primaryCode)!
    byCode.set(primaryCode, { ...curr, enabled: true })
  }

  const ordered = Array.from(byCode.values()).sort((a, b) => {
    if (a.code === primaryCode) return -1
    if (b.code === primaryCode) return 1
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1
    return a.code.localeCompare(b.code)
  })

  return {
    allowMultiCurrency,
    autoConvertReports,
    currencies: ordered,
    ...(raw?.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  }
}

function getRawStoredReportingCurrency(): string {
  if (typeof window === 'undefined') return 'MXN'
  try {
    const saved = window.localStorage.getItem('aes_nexus_settings_general')
    if (saved) {
      const parsed = JSON.parse(saved)
      if (typeof parsed?.reportingCurrency === 'string') {
        const clean = parsed.reportingCurrency.trim().toUpperCase()
        if (/^[A-Z]{3}$/.test(clean)) return clean
      }
    }
  } catch {
    // fallback
  }
  return 'MXN'
}

export function getStoredCurrenciesConfig(reportingCurrencyOverride?: string): WorkspaceCurrenciesSettings {
  if (typeof window === 'undefined') {
    return normalizeCurrenciesConfig(null, reportingCurrencyOverride || 'MXN')
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY_CURRENCIES)
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<WorkspaceCurrenciesSettings>
      return normalizeCurrenciesConfig(parsed, reportingCurrencyOverride)
    }
  } catch {
    // fallback
  }
  return normalizeCurrenciesConfig(null, reportingCurrencyOverride)
}

export function saveStoredCurrenciesConfig(
  next: Partial<WorkspaceCurrenciesSettings>,
  reportingCurrencyOverride?: string
): WorkspaceCurrenciesSettings {
  const normalized = normalizeCurrenciesConfig(next, reportingCurrencyOverride)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY_CURRENCIES, JSON.stringify(normalized))
      window.dispatchEvent(
        new CustomEvent(OPERATING_CURRENCIES_CHANGED_EVENT, { detail: normalized })
      )
    } catch {
      // ignore storage quota errors
    }
  }
  return normalized
}

export function getActiveOperatingCurrencies(reportingCurrencyOverride?: string): OperatingCurrencyItem[] {
  const cfg = getStoredCurrenciesConfig(reportingCurrencyOverride)
  const primaryCode = String(reportingCurrencyOverride || getRawStoredReportingCurrency() || 'MXN')
    .trim()
    .toUpperCase()
  if (!cfg.allowMultiCurrency) {
    const primary = cfg.currencies.find((c) => c.code === primaryCode)
    return primary ? [primary] : cfg.currencies.slice(0, 1)
  }
  return cfg.currencies.filter((c) => c.enabled)
}

export function getActiveOperatingCurrencyOptions(reportingCurrencyOverride?: string): DisplayCurrencyOption[] {
  return getActiveOperatingCurrencies(reportingCurrencyOverride).map((c) => ({
    code: c.code,
    label: `${c.code} · ${c.name}`,
    shortLabel: c.code,
    symbol: c.symbol,
  }))
}

export function normalizeCurrencyCode(currency?: string): string {
  const code = String(currency || 'MXN').trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(code)) return 'MXN'
  const cfg = getStoredCurrenciesConfig()
  if (cfg.currencies.some((c) => c.code === code)) return code
  if (DEFAULT_CURRENCY_CATALOG.some((c) => c.code === code)) return code
  return 'MXN'
}

export function getRateToMxn(currency?: string): number {
  const code = normalizeCurrencyCode(currency)
  const cfg = getStoredCurrenciesConfig()
  const configured = cfg.currencies.find((c) => c.code === code)
  if (configured && Number.isFinite(configured.rateToMxn) && configured.rateToMxn > 0) {
    return configured.rateToMxn
  }
  return SIMULATED_FX_RATES_TO_MXN[code] ?? 1
}

export function getExchangeRate(fromCurrency: string = 'MXN', toCurrency: string = 'MXN'): number {
  const from = normalizeCurrencyCode(fromCurrency)
  const to = normalizeCurrencyCode(toCurrency)
  if (from === to) return 1
  const fromMxn = getRateToMxn(from)
  const toMxn = getRateToMxn(to)
  return fromMxn / toMxn
}

export function convertCurrency(
  amount: number,
  fromCurrency: string = 'MXN',
  toCurrency: string = 'MXN'
): number {
  if (!Number.isFinite(amount)) return 0
  const from = normalizeCurrencyCode(fromCurrency)
  const to = normalizeCurrencyCode(toCurrency)
  if (from === to) return amount
  return amount * getExchangeRate(from, to)
}

export function getCurrencySymbol(currency?: string): string {
  const code = normalizeCurrencyCode(currency)
  const cfg = getStoredCurrenciesConfig()
  const configured = cfg.currencies.find((c) => c.code === code)
  if (configured?.symbol) return configured.symbol
  const catalogMatch = DEFAULT_CURRENCY_CATALOG.find((c) => c.code === code)
  if (catalogMatch?.symbol) return catalogMatch.symbol
  return '$'
}

export function getCurrencyDecimals(currency?: string): 0 | 2 | 4 {
  const code = normalizeCurrencyCode(currency)
  const cfg = getStoredCurrenciesConfig()
  const configured = cfg.currencies.find((c) => c.code === code)
  if (configured) return configured.decimals
  const catalogMatch = DEFAULT_CURRENCY_CATALOG.find((c) => c.code === code)
  return catalogMatch?.decimals ?? 2
}

export function getRateSummaryLabel(targetCurrency: string = 'MXN'): string {
  const code = normalizeCurrencyCode(targetCurrency)
  if (code === 'MXN') return 'Base operativa 1.00 MXN'
  const rateFromMxn = getExchangeRate('MXN', code)
  const rateToMxn = getRateToMxn(code)
  if (rateToMxn >= 1) {
    return `1 ${code} = ${rateToMxn.toFixed(2)} MXN (${SIMULATED_FX_UPDATED_LABEL.toLowerCase()})`
  }
  return `1 MXN = ${rateFromMxn.toFixed(2)} ${code} (${SIMULATED_FX_UPDATED_LABEL.toLowerCase()})`
}

export function getStoredReportingCurrency(): string {
  return normalizeCurrencyCode(getRawStoredReportingCurrency())
}
