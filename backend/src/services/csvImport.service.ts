import crypto from 'node:crypto'
import {
  CSV_IMPORT_SCHEMAS,
  findCsvImportSchema,
  type CsvImportEntityKey,
  type CsvImportSchemaDefinition,
} from '../constants/csvImportSchemas.ts'
import type {
  CatalogItemEntity,
  ChartAccountEntity,
  ChartAccountNature,
  ChartAccountType,
  ClientEntity,
  DepartmentEntity,
  EmployeeEntity,
  InventoryItemEntity,
  LocationEntity,
  SubsidiaryEntity,
  VendorEntity,
  WarehouseEntity,
} from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import { AdminRepository } from '../repositories/admin.repository.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { AuthRepository } from '../repositories/auth.repository.ts'
import { ClientsRepository } from '../repositories/clients.repository.ts'
import { EmpleadoRepository } from '../repositories/empleado.repository.ts'
import { EmpresaRepository } from '../repositories/empresa.repository.ts'
import { FinanzasRepository } from '../repositories/finanzas.repository.ts'
import { OperacionesRepository } from '../repositories/operaciones.repository.ts'
import { ProductoRepository } from '../repositories/producto.repository.ts'
import { VendorsRepository } from '../repositories/vendors.repository.ts'
import type { PaginationQuery, SectionAccessLevel, TenantContext } from '../types/common.ts'
import {
  CSV_DELIMITERS,
  parseCsvUtf8,
  resolveDelimiterKey,
  stringifyCsvUtf8,
  type CsvDelimiterKey,
} from '../utils/csvParser.ts'
import { AdminService } from './admin.service.ts'
import { CrmService } from './crm.service.ts'
import { EmpleadoService } from './empleado.service.ts'
import { EmpresaService } from './empresa.service.ts'
import { FinanzasService } from './finanzas.service.ts'
import { OperacionesService } from './operaciones.service.ts'
import { ProductoService } from './producto.service.ts'

export type CsvConflictMode = 'skip' | 'upsert'

export interface CsvImportRunInput {
  entityKey: string
  csvText: string
  delimiter?: string
  conflictMode?: CsvConflictMode
  columnMapping?: Record<string, string>
  fileName?: string
}

export interface CsvPreviewRowResult {
  rowNumber: number
  action: 'create' | 'update' | 'skip' | 'error'
  identifier: string
  displayTitle: string
  errors: string[]
  normalizedValues: Record<string, string>
}

export interface CsvImportPreviewResponse {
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

export interface CsvImportExecuteResponse {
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

const LEVEL_RANK: Record<SectionAccessLevel, number> = {
  none: 0,
  view: 1,
  create: 2,
  edit: 3,
  full: 4,
}

const FULL_LIST_QUERY: PaginationQuery = {
  page: 1,
  pageSize: 5000,
  sortBy: 'createdAt',
  sortDir: 'asc',
  search: '',
  includeDeleted: false,
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function normKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function normMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

function parseNumberStrict(raw: string, fieldLabel: string, errors: string[], opts?: { min?: number; max?: number }): number | undefined {
  const cleaned = raw.replace(/[$,\s]/g, '').trim()
  if (!cleaned) return undefined
  const num = Number(cleaned)
  if (!Number.isFinite(num)) {
    errors.push(`${fieldLabel}: "${raw}" no es un número válido.`)
    return undefined
  }
  if (opts?.min !== undefined && num < opts.min) {
    errors.push(`${fieldLabel}: debe ser >= ${opts.min}.`)
    return undefined
  }
  if (opts?.max !== undefined && num > opts.max) {
    errors.push(`${fieldLabel}: debe ser <= ${opts.max}.`)
    return undefined
  }
  return num
}

function parseBooleanFlexible(raw: string, defaultVal: boolean): boolean | null {
  const n = normMatch(raw)
  if (!n) return defaultVal
  if (['si', 'sí', 'yes', 'true', '1', 'activo', 'verdadero'].includes(n)) return true
  if (['no', 'false', '0', 'inactivo', 'falso'].includes(n)) return false
  return null
}

function matchEnumFlexible<T extends string>(raw: string, allowed: readonly T[]): T | null {
  const n = normMatch(raw)
  for (const candidate of allowed) {
    if (normMatch(candidate) === n) return candidate
  }
  return null
}

const CHART_NATURE_BY_TYPE: Record<ChartAccountType, ChartAccountNature> = {
  'Activo circulante': 'Deudora',
  'Activo no circulante': 'Deudora',
  'Pasivo a corto plazo': 'Acreedora',
  'Pasivo a largo plazo': 'Acreedora',
  'Capital contable': 'Acreedora',
  Ingresos: 'Acreedora',
  Costos: 'Deudora',
  'Gastos de operación': 'Deudora',
  'Gastos financieros': 'Deudora',
  'Otros ingresos': 'Acreedora',
}

const CHART_PREFIX_BY_TYPE: Record<ChartAccountType, string> = {
  'Activo circulante': '1',
  'Activo no circulante': '1',
  'Pasivo a corto plazo': '2',
  'Pasivo a largo plazo': '2',
  'Capital contable': '3',
  Ingresos: '4',
  Costos: '5',
  'Gastos de operación': '6',
  'Gastos financieros': '7',
  'Otros ingresos': '8',
}

interface TenantLookups {
  subsidiaries: SubsidiaryEntity[]
  subByCode: Map<string, SubsidiaryEntity>
  departments: DepartmentEntity[]
  deptByCode: Map<string, DepartmentEntity>
  locations: LocationEntity[]
  locByCode: Map<string, LocationEntity>
  clients: ClientEntity[]
  clientByCode: Map<string, ClientEntity>
  clientByEmail: Map<string, ClientEntity>
  vendors: VendorEntity[]
  vendorByCode: Map<string, VendorEntity>
  vendorByEmail: Map<string, VendorEntity>
  employees: EmployeeEntity[]
  empByCode: Map<string, EmployeeEntity>
  products: CatalogItemEntity[]
  productBySku: Map<string, CatalogItemEntity>
  warehouses: WarehouseEntity[]
  warehouseByKey: Map<string, WarehouseEntity>
  inventory: InventoryItemEntity[]
  invByProdWh: Map<string, InventoryItemEntity>
  chartAccounts: ChartAccountEntity[]
  chartByCode: Map<string, ChartAccountEntity>
}

interface EvaluatedImportRow {
  rowNumber: number
  action: 'create' | 'update' | 'skip' | 'error'
  existingId?: string
  identifier: string
  displayTitle: string
  errors: string[]
  normalizedValues: Record<string, string>
  payload?: Record<string, unknown>
}

export class CsvImportService {
  private readonly authRepo = new AuthRepository()
  private readonly auditRepo = new AuditRepository()
  private readonly empresaRepo = new EmpresaRepository()
  private readonly adminRepo = new AdminRepository()
  private readonly clientsRepo = new ClientsRepository()
  private readonly vendorsRepo = new VendorsRepository()
  private readonly empleadoRepo = new EmpleadoRepository()
  private readonly productoRepo = new ProductoRepository()
  private readonly opsRepo = new OperacionesRepository()
  private readonly finanzasRepo = new FinanzasRepository()

  private readonly empresaService = new EmpresaService()
  private readonly adminService = new AdminService()
  private readonly crmService = new CrmService()
  private readonly empleadoService = new EmpleadoService()
  private readonly productoService = new ProductoService()
  private readonly opsService = new OperacionesService()
  private readonly finanzasService = new FinanzasService()

  private async getMaxLevelForSection(
    ctx: TenantContext,
    moduleName: string,
    sectionName: string
  ): Promise<SectionAccessLevel> {
    if (ctx.isFullAdmin) return 'full'
    const roles = await this.authRepo.listRolesForOrgByIds(ctx.organizationId, ctx.roleIds)
    let best: SectionAccessLevel = 'none'
    for (const role of roles) {
      const lvl = role.sectionPermissions?.[moduleName]?.[sectionName] || 'none'
      if (LEVEL_RANK[lvl] > LEVEL_RANK[best]) best = lvl
    }
    return best
  }

  private async assertCanImportEntity(
    ctx: TenantContext,
    schema: CsvImportSchemaDefinition,
    conflictMode: CsvConflictMode
  ): Promise<void> {
    const required: SectionAccessLevel = conflictMode === 'upsert' ? 'edit' : 'create'
    const actual = await this.getMaxLevelForSection(ctx, schema.moduleName, schema.sectionName)
    if (LEVEL_RANK[actual] < LEVEL_RANK[required]) {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        `Tu rol no tiene permiso '${required}' en ${schema.moduleName} · ${schema.sectionName} para ejecutar esta importación.`
      )
    }
  }

  async listSchemas(ctx: TenantContext) {
    const results = await Promise.all(
      CSV_IMPORT_SCHEMAS.map(async (schema) => {
        const level = await this.getMaxLevelForSection(ctx, schema.moduleName, schema.sectionName)
        return {
          ...schema,
          accessLevel: level,
          canImport: LEVEL_RANK[level] >= LEVEL_RANK.create,
          canUpsert: LEVEL_RANK[level] >= LEVEL_RANK.edit,
        }
      })
    )
    return {
      encoding: 'UTF-8' as const,
      delimiters: Object.values(CSV_DELIMITERS),
      schemas: results,
    }
  }

  async generateTemplate(
    ctx: TenantContext,
    entityKey: string,
    rawDelimiter: unknown
  ): Promise<{ fileName: string; content: string; delimiterKey: CsvDelimiterKey }> {
    const schema = findCsvImportSchema(entityKey)
    if (!schema) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `Tipo de registro CSV '${entityKey}' no encontrado.`)
    }
    const level = await this.getMaxLevelForSection(ctx, schema.moduleName, schema.sectionName)
    if (LEVEL_RANK[level] < LEVEL_RANK.view) {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        `No tienes permiso de visualización en ${schema.moduleName} · ${schema.sectionName}.`
      )
    }

    const delimiterKey = resolveDelimiterKey(rawDelimiter || 'comma')
    const headers = schema.columns.map((c) => c.key)
    const rows = schema.sampleRows.map((sample) => schema.columns.map((col) => sample[col.key] ?? ''))
    const content = stringifyCsvUtf8(headers, rows, delimiterKey, true)
    return {
      fileName: `${schema.templateFileBase}_${delimiterKey}.csv`,
      content,
      delimiterKey,
    }
  }

  async listHistory(ctx: TenantContext, query: PaginationQuery) {
    return this.auditRepo.list(ctx.organizationId, query, ctx.requestId, {
      category: 'settings',
      entityType: 'Importación CSV',
    })
  }

  private detectColumnMapping(
    schema: CsvImportSchemaDefinition,
    headers: string[],
    explicitMapping?: Record<string, string>
  ): Record<string, string> {
    const headerByNorm = new Map<string, string>()
    for (const h of headers) {
      const nk = normKey(h)
      if (!headerByNorm.has(nk)) {
        headerByNorm.set(nk, h)
      }
    }

    const mapping: Record<string, string> = {}
    for (const col of schema.columns) {
      const explicit = explicitMapping?.[col.key]
      if (explicit && headers.includes(explicit)) {
        mapping[col.key] = explicit
        continue
      }

      const candidates = [col.key, col.label, ...col.aliases].map(normKey)
      let matchedHeader = ''
      for (const cand of candidates) {
        const hit = headerByNorm.get(cand)
        if (hit) {
          matchedHeader = hit
          break
        }
      }
      if (matchedHeader) {
        mapping[col.key] = matchedHeader
      }
    }
    return mapping
  }

  private async loadTenantLookups(
    ctx: TenantContext,
    entityKey: CsvImportEntityKey
  ): Promise<TenantLookups> {
    const lookups: TenantLookups = {
      subsidiaries: [],
      subByCode: new Map(),
      departments: [],
      deptByCode: new Map(),
      locations: [],
      locByCode: new Map(),
      clients: [],
      clientByCode: new Map(),
      clientByEmail: new Map(),
      vendors: [],
      vendorByCode: new Map(),
      vendorByEmail: new Map(),
      employees: [],
      empByCode: new Map(),
      products: [],
      productBySku: new Map(),
      warehouses: [],
      warehouseByKey: new Map(),
      inventory: [],
      invByProdWh: new Map(),
      chartAccounts: [],
      chartByCode: new Map(),
    }

    const needSubs =
      entityKey === 'subsidiaries' ||
      entityKey === 'departments' ||
      entityKey === 'locations' ||
      entityKey === 'vendors' ||
      entityKey === 'employees'
    const needDepts = entityKey === 'departments' || entityKey === 'employees'
    const needLocs = entityKey === 'locations' || entityKey === 'employees'
    const needClients = entityKey === 'clients'
    const needVendors = entityKey === 'vendors'
    const needEmployees = entityKey === 'employees'
    const needProducts = entityKey === 'products' || entityKey === 'inventory'
    const needInventory = entityKey === 'inventory'
    const needChart = entityKey === 'chart_accounts'

    await Promise.all([
      needSubs
        ? this.empresaRepo.listAllActive(ctx.organizationId).then((rows) => {
            lookups.subsidiaries = rows
            for (const s of rows) {
              lookups.subByCode.set(normMatch(s.code), s)
              if (s.tradeName) lookups.subByCode.set(normMatch(s.tradeName), s)
            }
          })
        : Promise.resolve(),
      needDepts
        ? this.adminRepo.listDepartments(ctx.organizationId, FULL_LIST_QUERY, ctx.requestId).then((res) => {
            const rows = res.data as unknown as DepartmentEntity[]
            lookups.departments = rows
            for (const d of rows) {
              lookups.deptByCode.set(normMatch(d.code), d)
              lookups.deptByCode.set(normMatch(d.name), d)
            }
          })
        : Promise.resolve(),
      needLocs
        ? this.adminRepo.listLocations(ctx.organizationId, FULL_LIST_QUERY, ctx.requestId).then((res) => {
            const rows = res.data as unknown as LocationEntity[]
            lookups.locations = rows
            for (const l of rows) {
              lookups.locByCode.set(normMatch(l.code), l)
              lookups.locByCode.set(normMatch(l.name), l)
            }
          })
        : Promise.resolve(),
      needClients
        ? this.clientsRepo.list(ctx.organizationId, FULL_LIST_QUERY, ctx.requestId).then((res) => {
            const rows = res.data as unknown as ClientEntity[]
            lookups.clients = rows
            for (const c of rows) {
              if (c.clientCode) lookups.clientByCode.set(normMatch(c.clientCode), c)
              if (c.email) lookups.clientByEmail.set(normMatch(c.email), c)
            }
          })
        : Promise.resolve(),
      needVendors
        ? this.vendorsRepo.list(ctx.organizationId, FULL_LIST_QUERY, ctx.requestId).then((res) => {
            const rows = res.data as unknown as VendorEntity[]
            lookups.vendors = rows
            for (const v of rows) {
              if (v.vendorCode) lookups.vendorByCode.set(normMatch(v.vendorCode), v)
              if (v.email) lookups.vendorByEmail.set(normMatch(v.email), v)
            }
          })
        : Promise.resolve(),
      needEmployees
        ? this.empleadoRepo.list(ctx.organizationId, FULL_LIST_QUERY, ctx.requestId).then((res) => {
            const rows = res.data as unknown as EmployeeEntity[]
            lookups.employees = rows
            for (const e of rows) {
              lookups.empByCode.set(normMatch(e.employeeCode), e)
            }
          })
        : Promise.resolve(),
      needProducts
        ? this.productoRepo.list(ctx.organizationId, FULL_LIST_QUERY, ctx.requestId).then((res) => {
            const rows = res.data as unknown as CatalogItemEntity[]
            lookups.products = rows
            for (const p of rows) {
              lookups.productBySku.set(normMatch(p.sku), p)
            }
          })
        : Promise.resolve(),
      needInventory
        ? Promise.all([
            this.opsRepo.listWarehouses(ctx.organizationId, FULL_LIST_QUERY, ctx.requestId),
            this.opsRepo.listInventory(ctx.organizationId, FULL_LIST_QUERY, ctx.requestId),
          ]).then(([whRes, invRes]) => {
            lookups.warehouses = whRes.data
            for (const w of whRes.data) {
              lookups.warehouseByKey.set(normMatch(w.code), w)
              lookups.warehouseByKey.set(normMatch(w.name), w)
            }
            lookups.inventory = invRes.data
            for (const item of invRes.data) {
              lookups.invByProdWh.set(`${item.productId}::${item.warehouseId}`, item)
            }
          })
        : Promise.resolve(),
      needChart
        ? this.finanzasRepo.findAllChartAccounts(ctx.organizationId).then((rows) => {
            lookups.chartAccounts = rows
            for (const acc of rows) {
              lookups.chartByCode.set(normMatch(acc.code), acc)
            }
          })
        : Promise.resolve(),
    ])

    return lookups
  }

  private evaluateRows(
    schema: CsvImportSchemaDefinition,
    headers: string[],
    rawRows: Array<{ rowNumber: number; values: string[] }>,
    mapping: Record<string, string>,
    conflictMode: CsvConflictMode,
    lookups: TenantLookups
  ): EvaluatedImportRow[] {
    const headerIdx = new Map<string, number>()
    headers.forEach((h, idx) => headerByIndex(headerIdx, h, idx))

    const seenInFile = new Set<string>()
    const seenSubCodesInFile = new Set<string>()
    const results: EvaluatedImportRow[] = []

    for (const row of rawRows) {
      const rawMap: Record<string, string> = {}
      for (const col of schema.columns) {
        const mappedHeader = mapping[col.key]
        const colIndex = mappedHeader ? headerIdx.get(mappedHeader) : undefined
        rawMap[col.key] = colIndex !== undefined ? (row.values[colIndex] ?? '').trim() : ''
      }

      const errors: string[] = []
      for (const col of schema.columns) {
        if (col.required && !rawMap[col.key]) {
          errors.push(`Falta el campo obligatorio "${col.label}" (${col.key}).`)
        }
      }

      const evalRow = this.validateAndBuildEntityRow(
        schema,
        row.rowNumber,
        rawMap,
        errors,
        conflictMode,
        lookups,
        seenInFile,
        seenSubCodesInFile
      )
      results.push(evalRow)
    }

    return results
  }

  private validateAndBuildEntityRow(
    schema: CsvImportSchemaDefinition,
    rowNumber: number,
    raw: Record<string, string>,
    errors: string[],
    conflictMode: CsvConflictMode,
    lookups: TenantLookups,
    seenInFile: Set<string>,
    seenSubCodesInFile: Set<string>
  ): EvaluatedImportRow {
    let existingId: string | undefined
    let fileConflictKey = ''
    let identifier = ''
    let displayTitle = ''
    let payload: Record<string, unknown> = {}

    if (schema.key === 'subsidiaries') {
      const code = raw.code.toUpperCase()
      const legalName = raw.legalName
      const tradeName = raw.tradeName
      const taxId = raw.taxId.toUpperCase()
      const country = raw.country || 'México'
      const currency = (raw.currency || 'MXN').toUpperCase()
      const parentCode = raw.parentCode
      let status: 'Activa' | 'Inactiva' = 'Activa'
      if (raw.status) {
        const matched = matchEnumFlexible(raw.status, ['Activa', 'Inactiva'])
        if (!matched) errors.push(`Estatus inválido "${raw.status}" (usa Activa o Inactiva).`)
        else status = matched
      }

      if (currency && !/^[A-Z]{3}$/.test(currency)) {
        errors.push(`Moneda "${currency}" debe ser código ISO de 3 letras (ej. MXN, USD).`)
      }

      let parentSubsidiaryId: string | null = null
      if (parentCode) {
        const parentSub = lookups.subByCode.get(normMatch(parentCode))
        if (parentSub) {
          parentSubsidiaryId = parentSub.id
        } else if (seenSubCodesInFile.has(normMatch(parentCode))) {
          parentSubsidiaryId = `__DEFERRED_CODE__:${parentCode.toUpperCase()}`
        } else {
          errors.push(`Subsidiaria superior "${parentCode}" no encontrada en la empresa ni en filas previas.`)
        }
      }

      const existing = code ? lookups.subByCode.get(normMatch(code)) : undefined
      existingId = existing?.id
      fileConflictKey = code ? normMatch(code) : ''
      if (code) seenSubCodesInFile.add(normMatch(code))
      identifier = code || `Fila ${rowNumber}`
      displayTitle = tradeName || legalName || code
      payload = {
        code,
        legalName,
        tradeName,
        taxId,
        country,
        currency,
        status,
        isHeadquarters: false,
        parentSubsidiaryId,
        parentCode: parentCode ? parentCode.toUpperCase() : null,
      }
    } else if (schema.key === 'departments') {
      const code = raw.code.toUpperCase()
      const name = raw.name
      const costCenter = (raw.costCenter || code).toUpperCase()
      const leader = raw.leader || 'Por asignar'
      let status: 'Activo' | 'Inactivo' = 'Activo'
      if (raw.status) {
        const matched = matchEnumFlexible(raw.status, ['Activo', 'Inactivo'])
        if (!matched) errors.push(`Estatus inválido "${raw.status}" (usa Activo o Inactivo).`)
        else status = matched
      }

      let subsidiaryId: string | null = null
      if (raw.subsidiaryCode) {
        const sub = lookups.subByCode.get(normMatch(raw.subsidiaryCode))
        if (!sub) errors.push(`Subsidiaria "${raw.subsidiaryCode}" no encontrada.`)
        else subsidiaryId = sub.id
      }

      const existing = code ? lookups.deptByCode.get(normMatch(code)) : undefined
      existingId = existing?.id
      fileConflictKey = code ? normMatch(code) : ''
      identifier = code || `Fila ${rowNumber}`
      displayTitle = name || code
      payload = { code, name, costCenter, leader, subsidiaryId, status }
    } else if (schema.key === 'locations') {
      const code = raw.code.toUpperCase()
      const name = raw.name
      let type: 'Oficina' | 'Sucursal' | 'Almacén' | 'Centro de distribución' = 'Oficina'
      if (raw.type) {
        const matched = matchEnumFlexible(raw.type, [
          'Oficina',
          'Sucursal',
          'Almacén',
          'Centro de distribución',
        ])
        if (!matched) {
          errors.push(`Tipo inválido "${raw.type}" (Oficina, Sucursal, Almacén o Centro de distribución).`)
        } else type = matched
      }

      let status: 'Activa' | 'Inactiva' = 'Activa'
      if (raw.status) {
        const matched = matchEnumFlexible(raw.status, ['Activa', 'Inactiva'])
        if (!matched) errors.push(`Estatus inválido "${raw.status}" (usa Activa o Inactiva).`)
        else status = matched
      }

      let subsidiaryId: string | null = null
      if (raw.subsidiaryCode) {
        const sub = lookups.subByCode.get(normMatch(raw.subsidiaryCode))
        if (!sub) errors.push(`Subsidiaria "${raw.subsidiaryCode}" no encontrada.`)
        else subsidiaryId = sub.id
      }

      const existing = code ? lookups.locByCode.get(normMatch(code)) : undefined
      existingId = existing?.id
      fileConflictKey = code ? normMatch(code) : ''
      identifier = code || `Fila ${rowNumber}`
      displayTitle = name || code
      payload = {
        code,
        name,
        type,
        city: raw.city,
        state: raw.state,
        address: raw.address || `${raw.city}, ${raw.state}`,
        subsidiaryId,
        status,
      }
    } else if (schema.key === 'clients') {
      const email = raw.email.toLowerCase()
      if (email && !EMAIL_RE.test(email)) {
        errors.push(`Correo electrónico inválido "${raw.email}".`)
      }

      let entityType: 'company' | 'individual' = 'company'
      if (raw.entityType) {
        const n = normMatch(raw.entityType)
        if (n === 'company' || n === 'empresa') entityType = 'company'
        else if (n === 'individual' || n === 'persona' || n === 'persona fisica') entityType = 'individual'
        else errors.push(`Tipo de entidad inválido "${raw.entityType}" (usa company o individual).`)
      }

      let status: 'Activo' | 'Prospecto' | 'Inactivo' = 'Activo'
      if (raw.status) {
        const matched = matchEnumFlexible(raw.status, ['Activo', 'Prospecto', 'Inactivo'])
        if (!matched) errors.push(`Estatus inválido "${raw.status}" (Activo, Prospecto o Inactivo).`)
        else status = matched
      }

      let paymentTerms: 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días' = 'Contado'
      if (raw.paymentTerms) {
        const matched = matchEnumFlexible(raw.paymentTerms, [
          'Contado',
          'Crédito 15 días',
          'Crédito 30 días',
          'Crédito 60 días',
        ])
        if (!matched) {
          errors.push(`Condición de pago inválida "${raw.paymentTerms}".`)
        } else paymentTerms = matched
      }

      const clientCode = raw.clientCode ? raw.clientCode.toUpperCase() : null
      const currency = (raw.currency || 'MXN').toUpperCase()
      if (!/^[A-Z]{3}$/.test(currency)) {
        errors.push(`Moneda "${currency}" inválida (usa código ISO de 3 letras).`)
      }

      const existing =
        (clientCode && lookups.clientByCode.get(normMatch(clientCode))) ||
        (email && lookups.clientByEmail.get(normMatch(email))) ||
        undefined
      existingId = existing?.id
      fileConflictKey = clientCode ? `code:${normMatch(clientCode)}` : email ? `email:${normMatch(email)}` : ''
      identifier = clientCode || email || `Fila ${rowNumber}`
      displayTitle = raw.company || raw.name
      payload = {
        clientCode,
        entityType,
        company: raw.company,
        name: raw.name,
        email,
        phone: raw.phone || '',
        rfc: raw.rfc ? raw.rfc.toUpperCase() : null,
        status,
        country: raw.country || 'MX',
        currency,
        paymentTerms,
        city: raw.city || null,
        state: raw.state || null,
        notes: raw.notes || null,
      }
    } else if (schema.key === 'vendors') {
      const email = raw.email.toLowerCase()
      if (email && !EMAIL_RE.test(email)) {
        errors.push(`Correo electrónico inválido "${raw.email}".`)
      }

      let entityType: 'company' | 'individual' = 'company'
      if (raw.entityType) {
        const n = normMatch(raw.entityType)
        if (n === 'company' || n === 'empresa') entityType = 'company'
        else if (n === 'individual' || n === 'persona' || n === 'persona fisica') entityType = 'individual'
        else errors.push(`Tipo de entidad inválido "${raw.entityType}".`)
      }

      let status: 'Activo' | 'Inactivo' = 'Activo'
      if (raw.status) {
        const matched = matchEnumFlexible(raw.status, ['Activo', 'Inactivo'])
        if (!matched) errors.push(`Estatus inválido "${raw.status}" (Activo o Inactivo).`)
        else status = matched
      }

      let paymentTerms: 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días' = 'Crédito 30 días'
      if (raw.paymentTerms) {
        const matched = matchEnumFlexible(raw.paymentTerms, [
          'Contado',
          'Crédito 15 días',
          'Crédito 30 días',
          'Crédito 60 días',
        ])
        if (!matched) errors.push(`Condición de pago inválida "${raw.paymentTerms}".`)
        else paymentTerms = matched
      }

      let subsidiaryId: string | null = null
      if (raw.primarySubsidiaryCode) {
        const sub = lookups.subByCode.get(normMatch(raw.primarySubsidiaryCode))
        if (!sub) errors.push(`Subsidiaria "${raw.primarySubsidiaryCode}" no encontrada.`)
        else subsidiaryId = sub.id
      }

      const vendorCode = raw.vendorCode ? raw.vendorCode.toUpperCase() : null
      const currency = (raw.currency || 'MXN').toUpperCase()
      if (!/^[A-Z]{3}$/.test(currency)) {
        errors.push(`Moneda "${currency}" inválida.`)
      }

      const existing =
        (vendorCode && lookups.vendorByCode.get(normMatch(vendorCode))) ||
        (email && lookups.vendorByEmail.get(normMatch(email))) ||
        undefined
      existingId = existing?.id
      fileConflictKey = vendorCode ? `code:${normMatch(vendorCode)}` : email ? `email:${normMatch(email)}` : ''
      identifier = vendorCode || email || `Fila ${rowNumber}`
      displayTitle = raw.company || raw.name
      payload = {
        vendorCode,
        entityType,
        company: raw.company,
        name: raw.name,
        email,
        phone: raw.phone || '',
        rfc: raw.rfc ? raw.rfc.toUpperCase() : null,
        category: raw.category || null,
        status,
        country: raw.country || 'MX',
        currency,
        paymentTerms,
        subsidiaryId,
        notes: raw.notes || null,
      }
    } else if (schema.key === 'employees') {
      const employeeCode = raw.employeeCode.toUpperCase()
      const email = raw.email.toLowerCase()
      if (email && !EMAIL_RE.test(email)) {
        errors.push(`Correo electrónico inválido "${raw.email}".`)
      }

      const salary = raw.grossMonthlySalary
        ? parseNumberStrict(raw.grossMonthlySalary, 'Salario mensual bruto', errors, { min: 0 })
        : undefined

      let status: 'Activo' | 'Inactivo' | 'Vacaciones' = 'Activo'
      if (raw.status) {
        const matched = matchEnumFlexible(raw.status, ['Activo', 'Inactivo', 'Vacaciones'])
        if (!matched) errors.push(`Estatus inválido "${raw.status}" (Activo, Inactivo o Vacaciones).`)
        else status = matched
      }

      let subsidiaryId: string | null = null
      if (raw.primarySubsidiaryCode) {
        const sub = lookups.subByCode.get(normMatch(raw.primarySubsidiaryCode))
        if (!sub) errors.push(`Subsidiaria principal "${raw.primarySubsidiaryCode}" no encontrada.`)
        else subsidiaryId = sub.id
      }

      let departmentId: string | null = null
      if (raw.departmentCode) {
        const dept = lookups.deptByCode.get(normMatch(raw.departmentCode))
        if (!dept) errors.push(`Departamento "${raw.departmentCode}" no encontrado.`)
        else departmentId = dept.id
      }

      let locationId: string | null = null
      if (raw.locationCode) {
        const loc = lookups.locByCode.get(normMatch(raw.locationCode))
        if (!loc) errors.push(`Ubicación "${raw.locationCode}" no encontrada.`)
        else locationId = loc.id
      }

      const existing = employeeCode ? lookups.empByCode.get(normMatch(employeeCode)) : undefined
      existingId = existing?.id
      fileConflictKey = employeeCode ? normMatch(employeeCode) : ''
      identifier = employeeCode || `Fila ${rowNumber}`
      displayTitle = raw.fullName || employeeCode
      payload = {
        employeeCode,
        fullName: raw.fullName,
        email,
        phone: raw.phone || null,
        position: raw.position,
        departmentId,
        locationId,
        subsidiaryId,
        status,
        contractType: raw.contractType || 'Tiempo indeterminado',
        paymentFrequency: raw.paymentFrequency || 'Quincenal',
        grossMonthlySalary: salary ?? 0,
        rfc: raw.rfc ? raw.rfc.toUpperCase() : null,
        curp: raw.curp ? raw.curp.toUpperCase() : null,
        nss: raw.nss || null,
      }
    } else if (schema.key === 'products') {
      const sku = raw.sku.toUpperCase()
      let itemType: 'Producto' | 'Servicio' = 'Producto'
      if (raw.itemType) {
        const matched = matchEnumFlexible(raw.itemType, ['Producto', 'Servicio'])
        if (!matched) errors.push(`Tipo inválido "${raw.itemType}" (usa Producto o Servicio).`)
        else itemType = matched
      }

      let billingModel: 'Único' | 'Recurrente' = 'Único'
      if (raw.billingModel) {
        const matched = matchEnumFlexible(raw.billingModel, ['Único', 'Recurrente'])
        if (!matched) errors.push(`Modelo de cobro inválido "${raw.billingModel}".`)
        else billingModel = matched
      }

      let status: 'Activo' | 'Inactivo' = 'Activo'
      if (raw.status) {
        const matched = matchEnumFlexible(raw.status, ['Activo', 'Inactivo'])
        if (!matched) errors.push(`Estatus inválido "${raw.status}".`)
        else status = matched
      }

      const unitPrice = raw.unitPrice
        ? parseNumberStrict(raw.unitPrice, 'Precio de venta', errors, { min: 0 })
        : undefined
      const costPrice = raw.costPrice
        ? parseNumberStrict(raw.costPrice, 'Costo unitario', errors, { min: 0 })
        : 0
      const taxRate = raw.taxRate
        ? parseNumberStrict(raw.taxRate, 'Tasa IVA', errors, { min: 0, max: 100 })
        : 16

      const trackInventory = parseBooleanFlexible(raw.trackInventory, itemType !== 'Servicio')
      if (trackInventory === null) {
        errors.push(`Controla inventario inválido "${raw.trackInventory}" (usa si/no o true/false).`)
      }

      const currency = (raw.currency || 'MXN').toUpperCase()
      if (!/^[A-Z]{3}$/.test(currency)) {
        errors.push(`Moneda "${currency}" inválida.`)
      }

      const existing = sku ? lookups.productBySku.get(normMatch(sku)) : undefined
      existingId = existing?.id
      fileConflictKey = sku ? normMatch(sku) : ''
      identifier = sku || `Fila ${rowNumber}`
      displayTitle = raw.name || sku
      payload = {
        sku,
        name: raw.name,
        itemType,
        category: raw.category,
        unit: raw.unit || 'Pza',
        unitPrice: unitPrice ?? 0,
        costPrice: costPrice ?? 0,
        taxRate: taxRate ?? 16,
        currency,
        billingModel,
        status,
        trackInventory: trackInventory ?? itemType !== 'Servicio',
        description: raw.description || null,
      }
    } else if (schema.key === 'inventory') {
      const sku = raw.sku.toUpperCase()
      const product = sku ? lookups.productBySku.get(normMatch(sku)) : undefined
      if (sku && !product) {
        errors.push(`El SKU "${sku}" no existe en el catálogo de Productos y Servicios.`)
      }

      const wh = raw.warehouseCode ? lookups.warehouseByKey.get(normMatch(raw.warehouseCode)) : undefined
      if (raw.warehouseCode && !wh) {
        errors.push(`El almacén "${raw.warehouseCode}" no existe en Operaciones.`)
      }

      const stockQuantity = raw.stockQuantity
        ? parseNumberStrict(raw.stockQuantity, 'Existencia física', errors, { min: 0 })
        : undefined
      const reservedQuantity = raw.reservedQuantity
        ? parseNumberStrict(raw.reservedQuantity, 'Cantidad reservada', errors, { min: 0 })
        : 0
      const minStock = raw.minStock
        ? parseNumberStrict(raw.minStock, 'Stock mínimo', errors, { min: 0 })
        : 5
      const unitCost = raw.unitCost
        ? parseNumberStrict(raw.unitCost, 'Costo unitario', errors, { min: 0 })
        : product?.costPrice ?? 0

      if (
        stockQuantity !== undefined &&
        reservedQuantity !== undefined &&
        reservedQuantity > stockQuantity
      ) {
        errors.push('La cantidad reservada no puede superar la existencia física.')
      }

      const pairKey = product && wh ? `${product.id}::${wh.id}` : ''
      const existing = pairKey ? lookups.invByProdWh.get(pairKey) : undefined
      existingId = existing?.id
      fileConflictKey = sku && raw.warehouseCode ? `${normMatch(sku)}::${normMatch(raw.warehouseCode)}` : ''
      identifier = `${sku || '?'} · ${wh?.code || raw.warehouseCode || '?'}`
      displayTitle = product?.name || sku
      payload = {
        productId: product?.id,
        sku: product?.sku || sku,
        productName: product?.name || null,
        category: product?.category || null,
        warehouseId: wh?.id,
        warehouseName: wh?.name || null,
        stockQuantity: stockQuantity ?? 0,
        reservedQuantity: reservedQuantity ?? 0,
        minStock: minStock ?? 5,
        unitCost: unitCost ?? 0,
        unitOfMeasure: product?.unit || 'Pza',
        locationBin: raw.locationBin || null,
      }
    } else if (schema.key === 'chart_accounts') {
      const code = raw.code.trim()
      const ACCOUNT_TYPES: ChartAccountType[] = [
        'Activo circulante',
        'Activo no circulante',
        'Pasivo a corto plazo',
        'Pasivo a largo plazo',
        'Capital contable',
        'Ingresos',
        'Costos',
        'Gastos de operación',
        'Gastos financieros',
        'Otros ingresos',
      ]

      let accType: ChartAccountType | null = null
      if (raw.type) {
        accType = matchEnumFlexible(raw.type, ACCOUNT_TYPES)
        if (!accType) {
          errors.push(`Tipo contable inválido "${raw.type}".`)
        }
      }

      if (code && !/^[1-8]\d{3}(?:-\d{1,4})?$/.test(code)) {
        errors.push('El código contable debe iniciar con dígito 1-8 seguido de 3 dígitos (ej. 1105-001).')
      } else if (code && accType && code[0] !== CHART_PREFIX_BY_TYPE[accType]) {
        errors.push(
          `El código ${code} debe iniciar con ${CHART_PREFIX_BY_TYPE[accType]}xxx para el tipo '${accType}'.`
        )
      }

      let nature: ChartAccountNature = accType ? CHART_NATURE_BY_TYPE[accType] : 'Deudora'
      if (raw.nature) {
        const matched = matchEnumFlexible(raw.nature, ['Deudora', 'Acreedora'])
        if (!matched) errors.push(`Naturaleza inválida "${raw.nature}" (Deudora o Acreedora).`)
        else nature = matched
      }

      let status: 'Activa' | 'Inactiva' = 'Activa'
      if (raw.status) {
        const matched = matchEnumFlexible(raw.status, ['Activa', 'Inactiva'])
        if (!matched) errors.push(`Estatus inválido "${raw.status}" (Activa o Inactiva).`)
        else status = matched
      }

      const balance = raw.balance
        ? parseNumberStrict(raw.balance, 'Saldo inicial', errors)
        : 0

      const existing = code ? lookups.chartByCode.get(normMatch(code)) : undefined
      existingId = existing?.id
      fileConflictKey = code ? normMatch(code) : ''
      identifier = code || `Fila ${rowNumber}`
      displayTitle = raw.name || code
      payload = {
        code,
        name: raw.name,
        type: accType || 'Activo circulante',
        nature,
        balance: balance ?? 0,
        status,
        description: raw.description || null,
      }
    }

    if (fileConflictKey) {
      if (seenInFile.has(fileConflictKey)) {
        errors.push(`Clave duplicada dentro del mismo archivo CSV (${identifier}).`)
      } else {
        seenInFile.add(fileConflictKey)
      }
    }

    if (errors.length > 0) {
      return {
        rowNumber,
        action: 'error',
        existingId,
        identifier,
        displayTitle,
        errors,
        normalizedValues: raw,
      }
    }

    if (existingId) {
      return {
        rowNumber,
        action: conflictMode === 'upsert' ? 'update' : 'skip',
        existingId,
        identifier,
        displayTitle,
        errors: [],
        normalizedValues: raw,
        payload,
      }
    }

    return {
      rowNumber,
      action: 'create',
      identifier,
      displayTitle,
      errors: [],
      normalizedValues: raw,
      payload,
    }
  }

  async previewImport(ctx: TenantContext, input: CsvImportRunInput): Promise<CsvImportPreviewResponse> {
    const schema = findCsvImportSchema(input.entityKey)
    if (!schema) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `Tipo de registro CSV '${input.entityKey}' no encontrado.`)
    }

    const conflictMode: CsvConflictMode = input.conflictMode === 'upsert' ? 'upsert' : 'skip'
    await this.assertCanImportEntity(ctx, schema, conflictMode)

    const delimiterKey = resolveDelimiterKey(input.delimiter || 'comma')
    const parsed = parseCsvUtf8(input.csvText, delimiterKey)
    const mapping = this.detectColumnMapping(schema, parsed.headers, input.columnMapping)
    const lookups = await this.loadTenantLookups(ctx, schema.key)
    const evaluated = this.evaluateRows(schema, parsed.headers, parsed.rows, mapping, conflictMode, lookups)

    const validNew = evaluated.filter((r) => r.action === 'create').length
    const validUpdate = evaluated.filter((r) => r.action === 'update').length
    const skippedDuplicates = evaluated.filter((r) => r.action === 'skip').length
    const errorCount = evaluated.filter((r) => r.action === 'error').length

    return {
      entityKey: schema.key,
      entityLabel: schema.label,
      delimiterKey,
      delimiterLabel: CSV_DELIMITERS[delimiterKey].label,
      encoding: 'UTF-8',
      conflictMode,
      headers: parsed.headers,
      detectedMapping: mapping,
      summary: {
        totalRows: evaluated.length,
        validNew,
        validUpdate,
        skippedDuplicates,
        errorCount,
      },
      rows: evaluated.map((r) => ({
        rowNumber: r.rowNumber,
        action: r.action,
        identifier: r.identifier,
        displayTitle: r.displayTitle,
        errors: r.errors,
        normalizedValues: r.normalizedValues,
      })),
    }
  }

  async executeImport(ctx: TenantContext, input: CsvImportRunInput): Promise<CsvImportExecuteResponse> {
    const schema = findCsvImportSchema(input.entityKey)
    if (!schema) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `Tipo de registro CSV '${input.entityKey}' no encontrado.`)
    }

    const conflictMode: CsvConflictMode = input.conflictMode === 'upsert' ? 'upsert' : 'skip'
    await this.assertCanImportEntity(ctx, schema, conflictMode)

    const delimiterKey = resolveDelimiterKey(input.delimiter || 'comma')
    const parsed = parseCsvUtf8(input.csvText, delimiterKey)
    const mapping = this.detectColumnMapping(schema, parsed.headers, input.columnMapping)
    const lookups = await this.loadTenantLookups(ctx, schema.key)
    const evaluated = this.evaluateRows(schema, parsed.headers, parsed.rows, mapping, conflictMode, lookups)

    let createdCount = 0
    let updatedCount = 0
    let skippedCount = 0
    const failedRows: CsvImportExecuteResponse['failedRows'] = []

    const deferredSubCodeToId = new Map<string, string>()

    for (const row of evaluated) {
      if (row.action === 'skip') {
        skippedCount += 1
        continue
      }
      if (row.action === 'error' || !row.payload) {
        failedRows.push({
          rowNumber: row.rowNumber,
          identifier: row.identifier,
          errors: row.errors,
          rawValues: row.normalizedValues,
        })
        continue
      }

      try {
        await this.persistSingleRow(ctx, schema.key, row, deferredSubCodeToId)
        if (row.action === 'update') updatedCount += 1
        else createdCount += 1
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Error inesperado al guardar el registro en base de datos.'
        failedRows.push({
          rowNumber: row.rowNumber,
          identifier: row.identifier,
          errors: [msg],
          rawValues: row.normalizedValues,
        })
      }
    }

    const batchId = crypto.randomUUID()
    const cleanFileName = (input.fileName || `${schema.key}.csv`).trim().slice(0, 140) || `${schema.key}.csv`
    const summaryText = `Importación CSV (${schema.shortLabel} · ${cleanFileName} · UTF-8 · ${CSV_DELIMITERS[delimiterKey].shortLabel}): ${createdCount} creados, ${updatedCount} actualizados, ${skippedCount} omitidos, ${failedRows.length} errores.`
    const compactExtId = `${schema.key}|${delimiterKey}|c${createdCount}-u${updatedCount}-s${skippedCount}-e${failedRows.length}`.slice(0, 120)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Importación CSV',
      entityId: batchId,
      summary: summaryText,
      externalId: compactExtId,
      externalSource: 'csv_import',
      externalSyncedAt: new Date().toISOString(),
    })

    let errorCsvUtf8: string | null = null
    if (failedRows.length > 0) {
      const colKeys = schema.columns.map((c) => c.key)
      const headers = ['fila_csv', 'identificador', 'errores', ...colKeys]
      const dataRows = failedRows.map((fr) => [
        fr.rowNumber,
        fr.identifier,
        fr.errors.join(' | '),
        ...colKeys.map((k) => fr.rawValues[k] ?? ''),
      ])
      errorCsvUtf8 = stringifyCsvUtf8(headers, dataRows, delimiterKey, true)
    }

    return {
      batchId,
      entityKey: schema.key,
      entityLabel: schema.label,
      fileName: cleanFileName,
      delimiterKey,
      encoding: 'UTF-8',
      conflictMode,
      summary: {
        totalRows: evaluated.length,
        created: createdCount,
        updated: updatedCount,
        skipped: skippedCount,
        errors: failedRows.length,
      },
      failedRows,
      errorCsvUtf8,
      executedAtIso: new Date().toISOString(),
    }
  }

  private async persistSingleRow(
    ctx: TenantContext,
    entityKey: CsvImportEntityKey,
    row: EvaluatedImportRow,
    deferredSubCodeToId: Map<string, string>
  ): Promise<void> {
    const p = row.payload as Record<string, unknown>

    if (entityKey === 'subsidiaries') {
      let resolvedParentId = p.parentSubsidiaryId as string | null
      if (typeof resolvedParentId === 'string' && resolvedParentId.startsWith('__DEFERRED_CODE__:')) {
        const parentCode = resolvedParentId.replace('__DEFERRED_CODE__:', '')
        resolvedParentId = deferredSubCodeToId.get(parentCode) || null
        if (!resolvedParentId) {
          throw new AppError(422, 'VALIDATION_ERROR', `No se pudo resolver la subsidiaria padre '${parentCode}'.`)
        }
      }

      if (row.action === 'update' && row.existingId) {
        const updated = await this.empresaService.updateEmpresa(ctx, row.existingId, {
          legalName: p.legalName as string,
          tradeName: p.tradeName as string,
          taxId: p.taxId as string,
          country: p.country as string,
          currency: p.currency as string,
          status: p.status as 'Activa' | 'Inactiva',
          parentSubsidiaryId: resolvedParentId ?? undefined,
        })
        deferredSubCodeToId.set(updated.code.toUpperCase(), updated.id)
      } else {
        const created = await this.empresaService.createEmpresa(ctx, {
          code: p.code as string,
          legalName: p.legalName as string,
          tradeName: p.tradeName as string,
          taxId: p.taxId as string,
          country: p.country as string,
          currency: p.currency as string,
          status: p.status as 'Activa' | 'Inactiva',
          isHeadquarters: false,
          parentSubsidiaryId: resolvedParentId,
          externalSource: 'csv_import',
        })
        deferredSubCodeToId.set(created.code.toUpperCase(), created.id)
      }
      return
    }

    if (entityKey === 'departments') {
      if (row.action === 'update' && row.existingId) {
        await this.adminService.updateDepartment(ctx, row.existingId, {
          name: p.name as string,
          costCenter: p.costCenter as string,
          leader: p.leader as string,
          subsidiaryId: (p.subsidiaryId as string | null) ?? null,
          status: p.status as 'Activo' | 'Inactivo',
        })
      } else {
        await this.adminService.createDepartment(ctx, {
          code: p.code as string,
          name: p.name as string,
          costCenter: p.costCenter as string,
          leader: p.leader as string,
          subsidiaryId: (p.subsidiaryId as string | null) ?? null,
          status: p.status as 'Activo' | 'Inactivo',
          externalSource: 'csv_import',
        })
      }
      return
    }

    if (entityKey === 'locations') {
      if (row.action === 'update' && row.existingId) {
        await this.adminService.updateLocation(ctx, row.existingId, {
          name: p.name as string,
          type: p.type as 'Oficina' | 'Sucursal' | 'Almacén' | 'Centro de distribución',
          city: p.city as string,
          state: p.state as string,
          address: p.address as string,
          subsidiaryId: (p.subsidiaryId as string | null) ?? null,
          status: p.status as 'Activa' | 'Inactiva',
        })
      } else {
        await this.adminService.createLocation(ctx, {
          code: p.code as string,
          name: p.name as string,
          type: p.type as 'Oficina' | 'Sucursal' | 'Almacén' | 'Centro de distribución',
          city: p.city as string,
          state: p.state as string,
          address: p.address as string,
          subsidiaryId: (p.subsidiaryId as string | null) ?? null,
          status: p.status as 'Activa' | 'Inactiva',
          externalSource: 'csv_import',
        })
      }
      return
    }

    if (entityKey === 'clients') {
      if (row.action === 'update' && row.existingId) {
        await this.crmService.updateClient(ctx, row.existingId, p)
      } else {
        await this.crmService.createClient(ctx, {
          clientCode: (p.clientCode as string | null) ?? null,
          entityType: p.entityType as 'company' | 'individual',
          company: p.company as string,
          name: p.name as string,
          email: p.email as string,
          phone: p.phone as string,
          rfc: (p.rfc as string | null) ?? null,
          status: p.status as 'Activo' | 'Prospecto' | 'Inactivo',
          country: p.country as string,
          currency: p.currency as string,
          paymentTerms: p.paymentTerms as 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días',
          city: (p.city as string | null) ?? null,
          state: (p.state as string | null) ?? null,
          notes: (p.notes as string | null) ?? null,
          externalSource: 'csv_import',
        })
      }
      return
    }

    if (entityKey === 'vendors') {
      if (row.action === 'update' && row.existingId) {
        await this.crmService.updateVendor(ctx, row.existingId, p)
      } else {
        await this.crmService.createVendor(ctx, {
          vendorCode: (p.vendorCode as string | null) ?? null,
          entityType: p.entityType as 'company' | 'individual',
          company: p.company as string,
          name: p.name as string,
          email: p.email as string,
          phone: p.phone as string,
          rfc: (p.rfc as string | null) ?? null,
          category: (p.category as string | null) ?? null,
          status: p.status as 'Activo' | 'Inactivo',
          country: p.country as string,
          currency: p.currency as string,
          paymentTerms: p.paymentTerms as 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días',
          subsidiaryId: (p.subsidiaryId as string | null) ?? null,
          notes: (p.notes as string | null) ?? null,
          externalSource: 'csv_import',
        })
      }
      return
    }

    if (entityKey === 'employees') {
      if (row.action === 'update' && row.existingId) {
        await this.empleadoService.updateEmpleado(ctx, row.existingId, {
          fullName: p.fullName as string,
          email: p.email as string,
          phone: (p.phone as string | null) ?? null,
          position: p.position as string,
          departmentId: (p.departmentId as string | null) ?? null,
          locationId: (p.locationId as string | null) ?? null,
          subsidiaryId: (p.subsidiaryId as string | null) ?? null,
          status: p.status as 'Activo' | 'Inactivo' | 'Vacaciones',
          contractType: p.contractType as string,
          paymentFrequency: p.paymentFrequency as string,
          grossMonthlySalary: p.grossMonthlySalary as number,
          rfc: (p.rfc as string | null) ?? null,
          curp: (p.curp as string | null) ?? null,
          nss: (p.nss as string | null) ?? null,
        })
      } else {
        await this.empleadoService.createEmpleado(ctx, {
          employeeCode: p.employeeCode as string,
          fullName: p.fullName as string,
          email: p.email as string,
          phone: (p.phone as string | null) ?? null,
          position: p.position as string,
          departmentId: (p.departmentId as string | null) ?? null,
          locationId: (p.locationId as string | null) ?? null,
          subsidiaryId: (p.subsidiaryId as string | null) ?? null,
          status: p.status as 'Activo' | 'Inactivo' | 'Vacaciones',
          contractType: p.contractType as string,
          paymentFrequency: p.paymentFrequency as string,
          grossMonthlySalary: p.grossMonthlySalary as number,
          rfc: (p.rfc as string | null) ?? null,
          curp: (p.curp as string | null) ?? null,
          nss: (p.nss as string | null) ?? null,
          externalSource: 'csv_import',
        })
      }
      return
    }

    if (entityKey === 'products') {
      if (row.action === 'update' && row.existingId) {
        await this.productoService.updateProducto(ctx, row.existingId, {
          name: p.name as string,
          itemType: p.itemType as 'Producto' | 'Servicio',
          category: p.category as string,
          unit: p.unit as string,
          unitPrice: p.unitPrice as number,
          costPrice: p.costPrice as number,
          taxRate: p.taxRate as number,
          currency: p.currency as string,
          billingModel: p.billingModel as 'Único' | 'Recurrente',
          status: p.status as 'Activo' | 'Inactivo',
          trackInventory: p.trackInventory as boolean,
          description: (p.description as string | null) ?? null,
        })
      } else {
        await this.productoService.createProducto(ctx, {
          sku: p.sku as string,
          name: p.name as string,
          itemType: p.itemType as 'Producto' | 'Servicio',
          category: p.category as string,
          unit: p.unit as string,
          unitPrice: p.unitPrice as number,
          costPrice: p.costPrice as number,
          taxRate: p.taxRate as number,
          currency: p.currency as string,
          billingModel: p.billingModel as 'Único' | 'Recurrente',
          status: p.status as 'Activo' | 'Inactivo',
          trackInventory: p.trackInventory as boolean,
          description: (p.description as string | null) ?? null,
          externalSource: 'csv_import',
        })
      }
      return
    }

    if (entityKey === 'inventory') {
      if (row.action === 'update' && row.existingId) {
        await this.opsService.updateInventoryItem(ctx, row.existingId, {
          stockQuantity: p.stockQuantity as number,
          reservedQuantity: p.reservedQuantity as number,
          minStock: p.minStock as number,
          unitCost: p.unitCost as number,
          locationBin: (p.locationBin as string | null) ?? null,
        })
      } else {
        await this.opsService.createInventoryItem(ctx, {
          productId: p.productId as string,
          sku: p.sku as string,
          productName: (p.productName as string | null) ?? undefined,
          category: (p.category as string | null) ?? undefined,
          warehouseId: p.warehouseId as string,
          warehouseName: (p.warehouseName as string | null) ?? undefined,
          stockQuantity: p.stockQuantity as number,
          reservedQuantity: p.reservedQuantity as number,
          minStock: p.minStock as number,
          unitCost: p.unitCost as number,
          unitOfMeasure: p.unitOfMeasure as string,
          locationBin: (p.locationBin as string | null) ?? null,
          initialMovementReason: 'Carga inicial desde Importación CSV (UTF-8)',
          externalSource: 'csv_import',
        })
      }
      return
    }

    if (entityKey === 'chart_accounts') {
      if (row.action === 'update' && row.existingId) {
        await this.finanzasService.updateChartAccount(ctx, row.existingId, {
          name: p.name as string,
          type: p.type as ChartAccountType,
          nature: p.nature as ChartAccountNature,
          balance: p.balance as number,
          status: p.status as 'Activa' | 'Inactiva',
          description: (p.description as string | null) ?? null,
        })
      } else {
        await this.finanzasService.createChartAccount(ctx, {
          code: p.code as string,
          name: p.name as string,
          type: p.type as ChartAccountType,
          nature: p.nature as ChartAccountNature,
          balance: p.balance as number,
          status: p.status as 'Activa' | 'Inactiva',
          description: (p.description as string | null) ?? null,
          externalSource: 'csv_import',
        })
      }
    }
  }
}

function headerByIndex(map: Map<string, number>, header: string, idx: number) {
  if (!map.has(header)) {
    map.set(header, idx)
  }
}
