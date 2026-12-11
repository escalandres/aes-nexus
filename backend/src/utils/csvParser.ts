import { AppError } from '../errors/AppError.ts'

export type CsvDelimiterKey = 'comma' | 'semicolon' | 'tab' | 'pipe'

export const CSV_DELIMITERS: Record<
  CsvDelimiterKey,
  { key: CsvDelimiterKey; char: string; label: string; shortLabel: string }
> = {
  comma: { key: 'comma', char: ',', label: 'Coma (,)', shortLabel: 'Coma (,)' },
  semicolon: { key: 'semicolon', char: ';', label: 'Punto y coma (;)', shortLabel: 'Punto y coma (;)' },
  tab: { key: 'tab', char: '\t', label: 'Tabulador (TAB)', shortLabel: 'TAB' },
  pipe: { key: 'pipe', char: '|', label: 'Barra vertical (|)', shortLabel: 'Pipe (|)' },
}

export const MAX_CSV_BYTES = 5 * 1024 * 1024
export const MAX_CSV_ROWS = 2000

export function resolveDelimiterKey(raw: unknown): CsvDelimiterKey {
  if (raw === 'comma' || raw === ',') return 'comma'
  if (raw === 'semicolon' || raw === ';') return 'semicolon'
  if (raw === 'tab' || raw === '\t' || raw === '\\t') return 'tab'
  if (raw === 'pipe' || raw === '|') return 'pipe'
  throw new AppError(
    422,
    'VALIDATION_ERROR',
    'Delimitador inválido. Usa coma (,), punto y coma (;), tabulador (TAB) o barra vertical (|).'
  )
}

export function normalizeUtf8CsvText(rawText: string): string {
  if (typeof rawText !== 'string') {
    throw new AppError(422, 'VALIDATION_ERROR', 'El contenido del archivo CSV debe enviarse en formato texto UTF-8.')
  }

  const byteLen = Buffer.byteLength(rawText, 'utf8')
  if (byteLen > MAX_CSV_BYTES) {
    throw new AppError(
      413,
      'VALIDATION_ERROR',
      'El archivo CSV excede el límite permitido de 5 MB por lote.'
    )
  }

  if (rawText.includes('\u0000')) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'El archivo no está codificado en UTF-8 (contiene bytes nulos o formato binario/UTF-16). Guárdalo como CSV UTF-8.'
    )
  }

  if (rawText.includes('\uFFFD')) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Se detectaron caracteres corruptos incompatibles con UTF-8. Exporta nuevamente el archivo con codificación UTF-8.'
    )
  }

  // Strip optional UTF-8 BOM
  const clean = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText
  if (!clean.trim()) {
    throw new AppError(422, 'VALIDATION_ERROR', 'El archivo CSV está vacío.')
  }
  return clean
}

export interface ParsedCsvRow {
  rowNumber: number // 1-based line number in file (header = 1, first data row = 2)
  values: string[]
}

export interface ParsedCsvResult {
  delimiterKey: CsvDelimiterKey
  delimiterChar: string
  headers: string[]
  rows: ParsedCsvRow[]
}

export function parseCsvUtf8(rawText: string, delimiterKey: CsvDelimiterKey): ParsedCsvResult {
  const clean = normalizeUtf8CsvText(rawText)
  const delimiter = CSV_DELIMITERS[delimiterKey].char

  const matrix: string[][] = []
  let currentRow: string[] = []
  let currentCell = ''
  let inQuotes = false

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]

    if (inQuotes) {
      if (ch === '"') {
        const next = clean[i + 1]
        if (next === '"') {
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
      if (clean[i + 1] === '\n') {
        i += 1
      }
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

  if (inQuotes) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Comillas sin cerrar en el archivo CSV. Verifica que los campos entrecomillados cierren correctamente.'
    )
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell)
    matrix.push(currentRow)
  }

  // Filter trailing/empty lines while keeping real file row numbers
  const nonEmptyEntries = matrix
    .map((cells, idx) => ({ rowNumber: idx + 1, cells }))
    .filter((entry) => entry.cells.some((c) => c.trim().length > 0))

  if (nonEmptyEntries.length === 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'El archivo CSV no contiene encabezados.')
  }

  const headerEntry = nonEmptyEntries[0]
  const headers = headerEntry.cells.map((h) => h.trim())
  if (headers.length === 0 || headers.every((h) => !h)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'La primera fila debe contener los encabezados de columna.')
  }

  const seenHeaders = new Map<string, number>()
  const uniqueHeaders = headers.map((h, idx) => {
    const base = h || `columna_${idx + 1}`
    const lower = base.toLowerCase()
    const count = (seenHeaders.get(lower) || 0) + 1
    seenHeaders.set(lower, count)
    return count === 1 ? base : `${base}_${count}`
  })

  const dataEntries = nonEmptyEntries.slice(1)
  if (dataEntries.length === 0) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'El archivo CSV solo contiene encabezados y ninguna fila de datos para importar.'
    )
  }

  if (dataEntries.length > MAX_CSV_ROWS) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      `El archivo contiene ${dataEntries.length} filas y excede el máximo de ${MAX_CSV_ROWS} filas por lote.`
    )
  }

  return {
    delimiterKey,
    delimiterChar: delimiter,
    headers: uniqueHeaders,
    rows: dataEntries.map((entry) => ({
      rowNumber: entry.rowNumber,
      values: uniqueHeaders.map((_, idx) => (entry.cells[idx] ?? '').trim()),
    })),
  }
}

export function sanitizeCsvCellForExport(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value)
  if (!str) return ''
  // Neutralize formula injection (=, +, -, @, tab, cr) unless it's strictly a negative number
  const firstChar = str[0]
  const isNegativeNumeric = firstChar === '-' && /^-\d+(?:\.\d+)?$/.test(str.trim())
  if (!isNegativeNumeric && (firstChar === '=' || firstChar === '+' || firstChar === '-' || firstChar === '@' || firstChar === '\t' || firstChar === '\r')) {
    return `'${str}`
  }
  return str
}

export function formatCsvField(value: unknown, delimiterChar: string): string {
  const safe = sanitizeCsvCellForExport(value)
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

export function stringifyCsvUtf8(
  headers: string[],
  rows: unknown[][],
  delimiterKey: CsvDelimiterKey,
  includeBom = true
): string {
  const delimiterChar = CSV_DELIMITERS[delimiterKey].char
  const headerLine = headers.map((h) => formatCsvField(h, delimiterChar)).join(delimiterChar)
  const dataLines = rows.map((row) =>
    headers.map((_, idx) => formatCsvField(row[idx] ?? '', delimiterChar)).join(delimiterChar)
  )
  const body = [headerLine, ...dataLines].join('\r\n') + '\r\n'
  return includeBom ? `\uFEFF${body}` : body
}
