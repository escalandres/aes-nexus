import { ApiRequestError, apiRequest, buildAuthHeaders, createIdempotencyKey, getApiBaseUrl } from './apiClient'

export type CsvDelimiterKey = 'comma' | 'semicolon' | 'tab' | 'pipe'

export type CsvImportEntityKey =
  | 'subsidiaries'
  | 'departments'
  | 'locations'
  | 'clients'
  | 'vendors'
  | 'employees'
  | 'products'
  | 'inventory'
  | 'chart_accounts'

export type CsvConflictMode = 'skip' | 'upsert'

export type CsvSectionAccessLevel = 'none' | 'view' | 'create' | 'edit' | 'full'

export interface CsvDelimiterOption {
  key: CsvDelimiterKey
  char: string
  label: string
}

export interface CsvImportColumnSpec {
  key: string
  label: string
  required: boolean
  type: 'string' | 'number' | 'boolean' | 'email' | 'enum'
  aliases: string[]
  enumValues?: string[]
  example: string
  description: string
}

export interface CsvImportSchema {
  key: CsvImportEntityKey
  order: number
  label: string
  shortLabel: string
  description: string
  moduleName: string
  sectionName: string
  conflictKeyLabel: string
  templateFileBase: string
  columns: CsvImportColumnSpec[]
  sampleRows: Record<string, string>[]
  accessLevel: CsvSectionAccessLevel
  canImport: boolean
  canUpsert: boolean
}

export interface CsvSchemasResponse {
  encoding: 'UTF-8'
  delimiters: CsvDelimiterOption[]
  schemas: CsvImportSchema[]
}

export interface CsvPreviewRowResult {
  rowNumber: number
  action: 'create' | 'update' | 'skip' | 'error'
  identifier: string
  displayTitle: string
  errors: string[]
  normalizedValues: Record<string, string>
}

export interface CsvImportPreviewResult {
  entityKey: CsvImportEntityKey
  entityLabel: string
  delimiterKey: CsvDelimiterKey
  delimiterLabel: string
  encoding: 'UTF-8'
  conflictMode: CsvConflictMode
  headers: string[]
  detectedMapping: Record<string, string>
  summary: {
    totalRows: number
    validNew: number
    validUpdate: number
    skippedDuplicates: number
    errorCount: number
  }
  rows: CsvPreviewRowResult[]
}

export interface CsvImportExecuteResult {
  batchId: string
  entityKey: CsvImportEntityKey
  entityLabel: string
  fileName: string
  delimiterKey: CsvDelimiterKey
  encoding: 'UTF-8'
  conflictMode: CsvConflictMode
  summary: {
    totalRows: number
    created: number
    updated: number
    skipped: number
    errors: number
  }
  failedRows: Array<{
    rowNumber: number
    identifier: string
    errors: string[]
    rawValues: Record<string, string>
  }>
  errorCsvUtf8: string | null
  executedAtIso: string
}

export interface CsvImportHistoryRecord {
  id: string
  organizationId: string
  category: string
  operation: string
  actorName: string
  entityType: string
  entityId: string | null
  summary: string
  externalId: string | null
  externalSource: string | null
  timestampIso: string
}

export const CSV_DELIMITER_OPTIONS: readonly CsvDelimiterOption[] = [
  { key: 'comma', char: ',', label: 'Coma (,)' },
  { key: 'semicolon', char: ';', label: 'Punto y coma (;)' },
  { key: 'tab', char: '\t', label: 'Tabulador (\\t)' },
  { key: 'pipe', char: '|', label: 'Pleca / Pipe (|)' },
]

export const MAX_CSV_FILE_BYTES = 5 * 1024 * 1024

/**
 * Lee estrictamente un archivo como UTF-8.
 * Rechaza archivos con bytes UTF-16/UTF-32 BOM, NUL bytes o secuencias no válidas (ANSI / Windows-1252 / ISO-8859-1).
 */
export async function readStrictUtf8CsvFile(file: File): Promise<string> {
  if (file.size <= 0) {
    throw new Error('El archivo CSV seleccionado está vacío.')
  }
  if (file.size > MAX_CSV_FILE_BYTES) {
    throw new Error('El archivo CSV excede el límite permitido de 5 MB.')
  }

  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)

  // Detectar BOM UTF-16 LE / BE / UTF-32 explícitamente
  if (
    (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) ||
    (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff)
  ) {
    throw new Error(
      'El archivo está codificado en UTF-16. Este sistema requiere estrictamente codificación UTF-8 (CSV UTF-8).'
    )
  }

  let decoded: string
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error(
      'El archivo contiene caracteres incompatibles con UTF-8 (posiblemente ANSI, Latin-1 o Windows-1252). Guárdalo nuevamente como "CSV UTF-8 (delimitado por comas)" e inténtalo de nuevo.'
    )
  }

  if (decoded.includes('\u0000') || decoded.includes('\uFFFD')) {
    throw new Error(
      'Se detectaron caracteres nulos o inválidos para UTF-8. Verifica que el archivo sea texto CSV UTF-8 válido.'
    )
  }

  const cleaned = decoded.charCodeAt(0) === 0xfeff ? decoded.slice(1) : decoded
  if (!cleaned.trim()) {
    throw new Error('El archivo CSV no contiene registros.')
  }
  return cleaned
}

export interface LocalCsvAnalysis {
  totalPhysicalLines: number
  nonEmptyLines: number
  headerCount: number
  headers: string[]
  dataRecordsCount: number
  exceedsMaxRows: boolean
  unclosedQuotes: boolean
}

export const MAX_CSV_ROWS_CLIENT = 2000

/**
 * Analiza localmente en UTF-8 cuántas líneas físicas, encabezados y registros de datos contiene el CSV,
 * respetando comillas RFC-4180 y saltos de línea embebidos dentro de celdas.
 */
export function analyzeCsvUtf8Locally(
  rawText: string,
  delimiterKey: CsvDelimiterKey
): LocalCsvAnalysis {
  const clean = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText
  const delimiter = CSV_DELIMITER_OPTIONS.find((d) => d.key === delimiterKey)?.char ?? ','
  const totalPhysicalLines = clean.length === 0 ? 0 : clean.split(/\r\n|\r|\n/).length

  const matrix: string[][] = []
  let currentRow: string[] = []
  let currentCell = ''
  let inQuotes = false

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentCell += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        currentCell += ch
      }
      continue
    }

    if (ch === '"') {
      if (currentCell.length === 0) {
        inQuotes = true
      } else {
        currentCell += ch
      }
      continue
    }

    if (ch === delimiter) {
      currentRow.push(currentCell)
      currentCell = ''
      continue
    }

    if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1
      currentRow.push(currentCell)
      matrix.push(currentRow)
      currentRow = []
      currentCell = ''
      continue
    }

    if (ch === '\n') {
      currentRow.push(currentCell)
      matrix.push(currentRow)
      currentRow = []
      currentCell = ''
      continue
    }

    currentCell += ch
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell)
    matrix.push(currentRow)
  }

  const nonEmptyRows = matrix.filter((cells) => cells.some((c) => c.trim().length > 0))
  const headers = nonEmptyRows.length > 0 ? nonEmptyRows[0].map((h) => h.trim()).filter(Boolean) : []
  const dataRecordsCount = Math.max(0, nonEmptyRows.length - 1)

  return {
    totalPhysicalLines,
    nonEmptyLines: nonEmptyRows.length,
    headerCount: headers.length,
    headers,
    dataRecordsCount,
    exceedsMaxRows: dataRecordsCount > MAX_CSV_ROWS_CLIENT,
    unclosedQuotes: inQuotes,
  }
}

export function downloadUtf8CsvText(filename: string, contentWithOrWithoutBom: string): void {
  const withBom =
    contentWithOrWithoutBom.charCodeAt(0) === 0xfeff
      ? contentWithOrWithoutBom
      : `\uFEFF${contentWithOrWithoutBom}`
  const blob = new Blob([withBom], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function sanitizeExportCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value)
  if (!str) return ''
  const firstChar = str[0]
  const isNegativeNumeric = firstChar === '-' && /^-\d+(?:\.\d+)?$/.test(str.trim())
  if (
    !isNegativeNumeric &&
    (firstChar === '=' ||
      firstChar === '+' ||
      firstChar === '-' ||
      firstChar === '@' ||
      firstChar === '\t' ||
      firstChar === '\r')
  ) {
    return `'${str}`
  }
  return str
}

function formatCsvExportCell(value: unknown, delimiterChar = ','): string {
  const safe = sanitizeExportCell(value)
  if (
    safe.includes(delimiterChar) ||
    safe.includes('"') ||
    safe.includes('\n') ||
    safe.includes('\r')
  ) {
    return `"${safe.replace(/"/g, '""')}"`
  }
  return safe
}

/**
 * Construye y descarga un archivo CSV codificado estrictamente en UTF-8 (con BOM para Excel)
 * aplicando neutralización contra inyección de fórmulas en celdas.
 */
export function buildAndDownloadUtf8Csv(
  filename: string,
  headers: string[],
  rows: unknown[][],
  delimiterKey: CsvDelimiterKey = 'comma'
): void {
  const delimiterChar = CSV_DELIMITER_OPTIONS.find((d) => d.key === delimiterKey)?.char ?? ','
  const headerLine = headers.map((h) => formatCsvExportCell(h, delimiterChar)).join(delimiterChar)
  const dataLines = rows.map((row) =>
    headers.map((_, idx) => formatCsvExportCell(row[idx] ?? '', delimiterChar)).join(delimiterChar)
  )
  const body = [headerLine, ...dataLines].join('\r\n') + '\r\n'
  downloadUtf8CsvText(filename, body)
}

export async function fetchCsvSchemasApi(): Promise<CsvSchemasResponse> {
  const res = await apiRequest<{ data: CsvSchemasResponse }>('/configuracion/imports/schemas')
  return res.data
}

export async function downloadCsvTemplateApi(
  entityKey: CsvImportEntityKey,
  delimiter: CsvDelimiterKey,
  fallbackSchema?: CsvImportSchema
): Promise<string> {
  const url = `${getApiBaseUrl()}/configuracion/imports/template?entityKey=${encodeURIComponent(
    entityKey
  )}&delimiter=${encodeURIComponent(delimiter)}`
  const headers = buildAuthHeaders({ Accept: 'text/csv; charset=utf-8' })
  const response = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    headers,
  })

  if (!response.ok) {
    let message = `No se pudo descargar la plantilla (${response.status}).`
    try {
      const errJson = await response.json()
      if (typeof errJson?.detail === 'string') message = errJson.detail
      else if (typeof errJson?.error?.message === 'string') message = errJson.error.message
    } catch {
      // ignore non-json error
    }
    throw new ApiRequestError(message, response.status)
  }

  const text = await response.text()
  const disposition = response.headers.get('content-disposition') || ''
  const match = disposition.match(/filename="?([^"]+)"?/i)
  const fileName =
    match?.[1] || `${fallbackSchema?.templateFileBase || `plantilla_${entityKey}_utf8`}_${delimiter}.csv`
  downloadUtf8CsvText(fileName, text)
  return fileName
}

export async function previewCsvImportApi(input: {
  entityKey: CsvImportEntityKey
  csvText: string
  delimiter: CsvDelimiterKey
  conflictMode: CsvConflictMode
  columnMapping?: Record<string, string>
  fileName?: string
}): Promise<CsvImportPreviewResult> {
  const res = await apiRequest<{ data: CsvImportPreviewResult }>('/configuracion/imports/preview', {
    method: 'POST',
    body: JSON.stringify(input),
    loaderTitle: 'Validando archivo CSV UTF-8',
    loaderDetail: 'Analizando columnas, duplicados y referencias del catálogo...',
  })
  return res.data
}

export async function executeCsvImportApi(input: {
  entityKey: CsvImportEntityKey
  csvText: string
  delimiter: CsvDelimiterKey
  conflictMode: CsvConflictMode
  columnMapping?: Record<string, string>
  fileName?: string
}): Promise<CsvImportExecuteResult> {
  const res = await apiRequest<{ data: CsvImportExecuteResult }>('/configuracion/imports/execute', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('csv_import'),
    body: JSON.stringify(input),
    loaderTitle: 'Importando registros CSV',
    loaderDetail: 'Registrando lote UTF-8 en la base de datos de la organización...',
  })
  return res.data
}

export async function fetchCsvImportHistoryApi(): Promise<CsvImportHistoryRecord[]> {
  const res = await apiRequest<{ data: CsvImportHistoryRecord[] }>('/configuracion/imports/history')
  return Array.isArray(res.data) ? res.data : []
}
