import { apiRequest, createIdempotencyKey } from './apiClient'
import { getInMemoryAuthToken } from './authService'
import {
  generateClientAvatar,
  type ClientAddress,
  type ClientRecord,
} from './clientService'
import type { CrmActivity, CrmActivityStatus, Opportunity } from '../data/dashboard'
import type { EmployeeRecord, EmployeeStatus } from '../data/employees'
import type { PayrollRunRecord, PayrollStatus } from '../data/payroll'
import type { ItemCategory, ProductServiceItem, TaxRate, UnitOfMeasure } from '../data/products'
import type { OrderStatus, Quote, QuoteStatus, SalesLineItem, SalesOrder } from '../data/sales'
import type { PurchaseRequisition, RequisitionPriority, RequisitionStatus } from '../data/purchases'
import type {
  DeliveryStatus,
  InventoryItemLocation,
  InventoryTransfer,
  MovementType,
  PurchaseOrder,
  PurchaseOrderStatus,
  ShipmentDelivery,
  StockMovement,
  Warehouse,
} from '../data/operations'
import type {
  BankFormatPack,
  ElectronicPaymentBatch,
  SupplierBankAccount,
} from '../data/ebp'
import type {
  AccountType,
  BankAccount,
  BillPayable,
  ChartAccount,
  ExpenseBudgetRule,
  ExpenseCategory,
  ExpenseNature,
  ExpenseRecord,
  ExpenseRecurrenceFrequency,
  ExpenseStatus,
  InvoiceReceivable,
  PaymentTransaction,
  RecurringExpenseTemplate,
  TransactionType,
} from '../data/finance'
import type {
  CustomerReturn,
  CustomerReturnResolution,
  CustomerReturnStatus,
  ReturnReason,
  ReturnWorkflowsSettings,
  SupplierReturn,
  SupplierReturnResolution,
  SupplierReturnStatus,
} from '../data/returns'
import type {
  DepartmentRecord,
  LocationType,
  PhysicalLocationRecord,
  SubsidiaryRecord,
} from '../components/AdministrationSection'

export type DirectoryEntityPayload = {
  id?: string
  clientCode?: string
  supplierCode?: string
  name: string
  company: string
  email: string
  phone: string
  status: string
  lastActivity: string
  initials: string
  color: string
  rfc?: string
  entityType?: 'company' | 'individual'
  currency?: 'MXN' | 'USD'
  paymentTerms?: string
  city?: string
  state?: string
  country?: string
  notes?: string
  addresses?: ClientAddress[]
  bankName?: string
  clabe?: string
  accountNumber?: string
  defaultReference?: string
  bankPackValues?: Record<string, Record<string, string>>
  bankAccounts?: SupplierBankAccount[]
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const SPANISH_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const

const MONTH_INDEX_MAP: Record<string, number> = {
  ene: 0,
  jan: 0,
  feb: 1,
  mar: 2,
  abr: 3,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  ago: 7,
  aug: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  nov: 10,
  dic: 11,
  dec: 11,
}

export function isApiSessionActive(): boolean {
  return Boolean(getInMemoryAuthToken())
}

export function isUuid(value?: string | null): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim())
}

export function uuidOrUndefined(value?: string | null): string | undefined {
  return isUuid(value) ? value.trim() : undefined
}

export function uuidArray(values?: string[]): string[] | undefined {
  if (!Array.isArray(values)) return undefined
  const filtered = values.map((v) => v.trim()).filter((v) => UUID_REGEX.test(v))
  return filtered
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export function toIsoDate(raw?: string | null, fallback = todayIso()): string {
  if (!raw || typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed) return fallback

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return trimmed.slice(0, 10)

  const lower = trimmed.toLowerCase()
  if (lower === 'hoy' || lower === 'ahora' || lower === 'sincronizado') return todayIso()
  if (lower === 'ayer') {
    const d = new Date()
    d.setDate(d.getDate() - 1)
    return d.toISOString().slice(0, 10)
  }

  // Matches "05 nov 2026" or "12 nov"
  const shortMatch = lower.match(/^(\d{1,2})\s+([a-záéíóú]+)(?:\s+(\d{4}))?$/)
  if (shortMatch) {
    const day = Number(shortMatch[1])
    const monthKey = shortMatch[2].slice(0, 4)
    const monthIdx =
      MONTH_INDEX_MAP[monthKey] ?? MONTH_INDEX_MAP[shortMatch[2].slice(0, 3)]
    const year = shortMatch[3] ? Number(shortMatch[3]) : new Date().getFullYear()
    if (typeof monthIdx === 'number' && day >= 1 && day <= 31) {
      const mm = String(monthIdx + 1).padStart(2, '0')
      const dd = String(day).padStart(2, '0')
      return `${year}-${mm}-${dd}`
    }
  }

  const parsed = new Date(trimmed)
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10)
  }
  return fallback
}

export function toShortSpanishDate(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '—'
  const iso = toIsoDate(raw, '')
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return raw
  const [y, m, d] = iso.split('-').map(Number)
  const monthLabel = SPANISH_MONTHS[(m - 1) % 12] || 'ene'
  return `${String(d).padStart(2, '0')} ${monthLabel} ${y}`
}

export function parseTaxRateNum(rate?: string | number | null): number {
  if (typeof rate === 'number' && Number.isFinite(rate)) return rate
  if (!rate) return 0
  if (rate === 'Exento') return 0
  const parsed = Number.parseFloat(String(rate).replace('%', '').trim())
  return Number.isFinite(parsed) ? parsed : 16
}

export function formatTaxRateStr(rate?: number | string | null): TaxRate {
  if (rate === 'Exento' || rate === '0%' || rate === '8%' || rate === '16%') return rate
  const num = typeof rate === 'number' ? rate : Number(rate || 0)
  if (num === 8) return '8%'
  if (num === 0) return '0%'
  return '16%'
}

const VALID_ITEM_CATEGORIES: ItemCategory[] = [
  'Hardware',
  'Software y Licencias',
  'Consultoría',
  'Diseño y Desarrollo',
  'Mantenimiento',
  'Capacitación',
]

function normalizeItemCategory(cat?: string | null): ItemCategory {
  if (cat && (VALID_ITEM_CATEGORIES as string[]).includes(cat)) {
    return cat as ItemCategory
  }
  return 'Consultoría'
}

const VALID_UOMS: UnitOfMeasure[] = [
  'Pza',
  'Hrs',
  'Servicio',
  'Mes',
  'Licencia',
  'Paquete',
]

function normalizeUom(uom?: string | null): UnitOfMeasure {
  if (uom && (VALID_UOMS as string[]).includes(uom)) return uom as UnitOfMeasure
  return 'Pza'
}

function unwrapItem<T>(res: T | { data: T }): T {
  if (res && typeof res === 'object' && 'data' in res && !Array.isArray((res as { data: unknown }).data)) {
    const inner = (res as { data: T }).data
    if (inner !== undefined) return inner
  }
  return res as T
}

function unwrapList<T>(res: T[] | { data?: T[] } | null | undefined): T[] {
  if (Array.isArray(res)) return res
  if (res && Array.isArray(res.data)) return res.data
  return []
}

async function fetchList<T>(path: string): Promise<T[]> {
  const sep = path.includes('?') ? '&' : '?'
  const res = await apiRequest<T[] | { data?: T[] }>(`${path}${sep}page=1&pageSize=200`, {
    method: 'GET',
  })
  return unwrapList<T>(res)
}

// ============================================================================
// Hydration (Hydrate ERP state slices on authenticated session mount)
// ============================================================================

export interface WorkspaceHydrationSnapshot {
  clients?: DirectoryEntityPayload[]
  suppliers?: DirectoryEntityPayload[]
  employees?: EmployeeRecord[]
  payrollRuns?: PayrollRunRecord[]
  opportunities?: Opportunity[]
  activities?: CrmActivity[]
  catalog?: ProductServiceItem[]
  quotes?: Quote[]
  orders?: SalesOrder[]
  customerReturns?: CustomerReturn[]
  requisitions?: PurchaseRequisition[]
  purchaseOrders?: PurchaseOrder[]
  supplierReturns?: SupplierReturn[]
  warehouses?: Warehouse[]
  inventory?: InventoryItemLocation[]
  movements?: StockMovement[]
  transfers?: InventoryTransfer[]
  shipments?: ShipmentDelivery[]
  bankAccounts?: BankAccount[]
  chartAccounts?: ChartAccount[]
  receivables?: InvoiceReceivable[]
  payables?: BillPayable[]
  transactions?: PaymentTransaction[]
  ebpPacks?: BankFormatPack[]
  ebpBatches?: ElectronicPaymentBatch[]
  expenses?: ExpenseRecord[]
  expenseBudgets?: ExpenseBudgetRule[]
  recurringExpenses?: RecurringExpenseTemplate[]
  subsidiaries?: SubsidiaryRecord[]
  departments?: DepartmentRecord[]
  locations?: PhysicalLocationRecord[]
  returnWorkflows?: ReturnWorkflowsSettings
}

export interface HydrationPreservedState {
  employees: EmployeeRecord[]
  subsidiaries: SubsidiaryRecord[]
  ebpPacks: BankFormatPack[]
  suppliers: DirectoryEntityPayload[]
}

function mapLocationTypeToFrontend(type?: string): LocationType {
  switch (type) {
    case 'Oficina':
      return 'Oficina corporativa'
    case 'Sucursal':
      return 'Sucursal'
    case 'Almacén':
    case 'Centro de distribución':
      return 'Almacén / Bodega'
    default:
      return 'Oficina corporativa'
  }
}

export function mapLocationTypeToBackend(
  type?: LocationType | string
): 'Oficina' | 'Sucursal' | 'Almacén' | 'Centro de distribución' {
  switch (type) {
    case 'Sucursal':
      return 'Sucursal'
    case 'Almacén / Bodega':
      return 'Almacén'
    case 'Taller / Operación':
      return 'Centro de distribución'
    case 'Punto de venta':
      return 'Sucursal'
    case 'Oficina corporativa':
    default:
      return 'Oficina'
  }
}

function mapPurchaseOrderStatusToFrontend(status?: string): PurchaseOrderStatus {
  if (status === 'Parcial') return 'Recepción parcial'
  if (status === 'Aprobada') return 'Emitida'
  if (
    status === 'Borrador' ||
    status === 'Emitida' ||
    status === 'Recibida' ||
    status === 'Cancelada'
  ) {
    return status
  }
  return 'Emitida'
}

export function mapPurchaseOrderStatusToBackend(
  status?: PurchaseOrderStatus | string
): 'Borrador' | 'Emitida' | 'Aprobada' | 'Parcial' | 'Recibida' | 'Cancelada' {
  if (status === 'Recepción parcial') return 'Parcial'
  if (
    status === 'Borrador' ||
    status === 'Emitida' ||
    status === 'Aprobada' ||
    status === 'Parcial' ||
    status === 'Recibida' ||
    status === 'Cancelada'
  ) {
    return status
  }
  return 'Emitida'
}

function computeSalesLineItem(raw: {
  id?: string
  productId?: string | null
  sku?: string | null
  name: string
  quantity: number
  unitPrice: number
  taxRate?: number
  lineSubtotal?: number
  lineTax?: number
  lineTotal?: number
}): SalesLineItem {
  const rateNum = Number(raw.taxRate ?? 16)
  const subtotal =
    typeof raw.lineSubtotal === 'number' ? raw.lineSubtotal : raw.quantity * raw.unitPrice
  const taxAmount =
    typeof raw.lineTax === 'number' ? raw.lineTax : Math.round(subtotal * (rateNum / 100))
  const total = typeof raw.lineTotal === 'number' ? raw.lineTotal : subtotal + taxAmount
  return {
    id: raw.id || `li_${Math.random().toString(36).slice(2, 8)}`,
    itemId: raw.productId || undefined,
    sku: raw.sku || 'GEN-001',
    name: raw.name,
    type: 'product',
    quantity: Number(raw.quantity || 1),
    unitPrice: Number(raw.unitPrice || 0),
    taxRate: formatTaxRateStr(rateNum),
    unitOfMeasure: 'Pza',
    subtotal,
    taxAmount,
    total,
  }
}

export async function hydrateErpWorkspaceFromApi(
  preserved: HydrationPreservedState
): Promise<WorkspaceHydrationSnapshot> {
  if (!isApiSessionActive()) return {}

  const [
    clientsRes,
    vendorsRes,
    vendorBanksRes,
    employeesRes,
    payrollRes,
    oppsRes,
    activitiesRes,
    catalogRes,
    quotesRes,
    ordersRes,
    custReturnsRes,
    reqsRes,
    poRes,
    supReturnsRes,
    warehousesRes,
    inventoryRes,
    movementsRes,
    transfersRes,
    shipmentsRes,
    banksRes,
    chartRes,
    receivablesRes,
    payablesRes,
    txnsRes,
    packsRes,
    batchesRes,
    expensesRes,
    budgetsRes,
    recurringRes,
    subsRes,
    deptsRes,
    locsRes,
    workflowsRes,
  ] = await Promise.allSettled([
    fetchList<Record<string, unknown>>('/crm/customers'),
    fetchList<Record<string, unknown>>('/crm/vendors'),
    fetchList<Record<string, unknown>>('/crm/supplier-bank-accounts'),
    fetchList<Record<string, unknown>>('/empleados'),
    fetchList<Record<string, unknown>>('/crm/payroll'),
    fetchList<Record<string, unknown>>('/crm/opportunities'),
    fetchList<Record<string, unknown>>('/crm/activities'),
    fetchList<Record<string, unknown>>('/sales/catalog'),
    fetchList<Record<string, unknown>>('/sales/quotes'),
    fetchList<Record<string, unknown>>('/sales/orders'),
    fetchList<Record<string, unknown>>('/sales/returns'),
    fetchList<Record<string, unknown>>('/compras/requisitions'),
    fetchList<Record<string, unknown>>('/compras/orders'),
    fetchList<Record<string, unknown>>('/compras/returns'),
    fetchList<Record<string, unknown>>('/operaciones/warehouses'),
    fetchList<Record<string, unknown>>('/operaciones/inventory'),
    fetchList<Record<string, unknown>>('/operaciones/movements'),
    fetchList<Record<string, unknown>>('/operaciones/transfers'),
    fetchList<Record<string, unknown>>('/operaciones/shipments'),
    fetchList<Record<string, unknown>>('/finanzas/bank-accounts'),
    fetchList<Record<string, unknown>>('/finanzas/chart-accounts'),
    fetchList<Record<string, unknown>>('/finanzas/receivables'),
    fetchList<Record<string, unknown>>('/finanzas/payables'),
    fetchList<Record<string, unknown>>('/finanzas/transactions'),
    fetchList<Record<string, unknown>>('/finanzas/ebp/packs'),
    fetchList<Record<string, unknown>>('/finanzas/ebp/batches'),
    fetchList<Record<string, unknown>>('/gastos/expenses'),
    fetchList<Record<string, unknown>>('/gastos/budgets'),
    fetchList<Record<string, unknown>>('/gastos/recurring'),
    fetchList<Record<string, unknown>>('/empresas'),
    fetchList<Record<string, unknown>>('/admin/departments'),
    fetchList<Record<string, unknown>>('/admin/locations'),
    apiRequest<{ data?: unknown[] } | unknown[]>('/admin/return-workflows', { method: 'GET' }),
  ])

  const snapshot: WorkspaceHydrationSnapshot = {}

  const subsById = new Map<string, string>()
  const deptsById = new Map<string, string>()
  const locsById = new Map<string, string>()

  if (subsRes.status === 'fulfilled' && subsRes.value.length > 0) {
    const existingByCode = new Map(preserved.subsidiaries.map((s) => [s.code.toLowerCase(), s]))
    snapshot.subsidiaries = subsRes.value.map((row) => {
      const code = String(row.code || '')
      const prev = existingByCode.get(code.toLowerCase())
      const id = String(row.id)
      subsById.set(id, String(row.tradeName || row.legalName || ''))
      return {
        id,
        code,
        name: String(row.tradeName || row.legalName || code),
        legalName: String(row.legalName || row.tradeName || ''),
        taxId: String(row.taxId || ''),
        country: String(row.country || 'México'),
        currency: String(row.currency || 'MXN'),
        legalRep: prev?.legalRep,
        fiscalAddress: prev?.fiscalAddress,
        isHolding: Boolean(row.isHeadquarters),
        active: row.status !== 'Inactiva',
      }
    })
  }

  if (deptsRes.status === 'fulfilled' && deptsRes.value.length > 0) {
    snapshot.departments = deptsRes.value.map((row) => {
      const id = String(row.id)
      const name = String(row.name || '')
      deptsById.set(id, name)
      const subId = typeof row.subsidiaryId === 'string' && row.subsidiaryId ? row.subsidiaryId : undefined
      return {
        id,
        code: String(row.code || ''),
        name,
        leader: String(row.leader || ''),
        costCenter: row.costCenter ? String(row.costCenter) : undefined,
        subsidiaryIds: subId ? [subId] : [],
        active: row.status !== 'Inactivo',
      }
    })
  }

  if (locsRes.status === 'fulfilled' && locsRes.value.length > 0) {
    snapshot.locations = locsRes.value.map((row) => {
      const id = String(row.id)
      const name = String(row.name || '')
      locsById.set(id, name)
      const subId = typeof row.subsidiaryId === 'string' && row.subsidiaryId ? row.subsidiaryId : undefined
      return {
        id,
        code: String(row.code || ''),
        name,
        type: mapLocationTypeToFrontend(String(row.type || 'Oficina')),
        address: String(row.address || ''),
        city: String(row.city || ''),
        state: String(row.state || ''),
        country: 'México',
        subsidiaryIds: subId ? [subId] : [],
        active: row.status !== 'Inactiva',
      }
    })
  }

  if (clientsRes.status === 'fulfilled' && clientsRes.value.length > 0) {
    snapshot.clients = clientsRes.value.map((row) => {
      const name = String(row.name || '')
      const company = String(row.company || name)
      const { initials, color } = generateClientAvatar(name, company)
      const addresses = Array.isArray(row.addresses) ? (row.addresses as ClientAddress[]) : []
      return {
        id: String(row.id),
        clientCode: row.clientCode ? String(row.clientCode) : undefined,
        name,
        company,
        email: String(row.email || ''),
        phone: String(row.phone || 'Sin teléfono'),
        status: String(row.status || 'Activo'),
        lastActivity: toShortSpanishDate(String(row.updatedAt || row.createdAt || '')),
        initials,
        color,
        rfc: row.rfc ? String(row.rfc) : undefined,
        entityType: row.entityType === 'individual' ? 'individual' : 'company',
        currency: row.currency === 'USD' ? 'USD' : 'MXN',
        paymentTerms: row.paymentTerms ? String(row.paymentTerms) : 'Contado',
        city: row.city ? String(row.city) : addresses[0]?.city,
        state: row.state ? String(row.state) : addresses[0]?.state,
        country: row.country ? String(row.country) : addresses[0]?.country || 'MX',
        notes: row.notes ? String(row.notes) : undefined,
        addresses,
      }
    })
  }

  if (vendorsRes.status === 'fulfilled' && vendorsRes.value.length > 0) {
    const bankRows = vendorBanksRes.status === 'fulfilled' ? vendorBanksRes.value : []
    const banksBySupplier = new Map<string, SupplierBankAccount[]>()
    bankRows.forEach((b) => {
      const sid = String(b.supplierId || '')
      if (!sid) return
      const arr = banksBySupplier.get(sid) || []
      arr.push({
        id: String(b.id),
        alias: String(b.alias || b.bankName || 'Cuenta'),
        bankName: String(b.bankName || ''),
        clabe: String(b.clabe || ''),
        accountNumber: b.accountNumber ? String(b.accountNumber) : undefined,
        currency: b.currency === 'USD' ? 'USD' : b.currency === 'EUR' ? 'EUR' : 'MXN',
        defaultReference: b.defaultReference ? String(b.defaultReference) : undefined,
        isDefault: Boolean(b.isDefault),
        active: true,
        bankPackValues: (b.bankPackValues as Record<string, Record<string, string>>) || {},
      })
      banksBySupplier.set(sid, arr)
    })

    const preservedSupMap = new Map(
      preserved.suppliers.map((s) => [s.company.trim().toLowerCase(), s])
    )

    snapshot.suppliers = vendorsRes.value.map((row) => {
      const id = String(row.id)
      const name = String(row.name || '')
      const company = String(row.company || name)
      const { initials, color } = generateClientAvatar(name, company)
      const prev = preservedSupMap.get(company.trim().toLowerCase())
      const addresses = Array.isArray(row.addresses) ? (row.addresses as ClientAddress[]) : []
      const mappedBanks = banksBySupplier.get(id) || prev?.bankAccounts || []
      const primaryBank = mappedBanks.find((a) => a.isDefault) || mappedBanks[0]
      return {
        id,
        supplierCode: row.vendorCode ? String(row.vendorCode) : undefined,
        name,
        company,
        email: String(row.email || ''),
        phone: String(row.phone || 'Sin teléfono'),
        status: String(row.status || 'Activo'),
        lastActivity: toShortSpanishDate(String(row.updatedAt || row.createdAt || '')),
        initials,
        color,
        rfc: row.rfc ? String(row.rfc) : undefined,
        entityType: row.entityType === 'individual' ? 'individual' : 'company',
        currency: row.currency === 'USD' ? 'USD' : 'MXN',
        paymentTerms: row.paymentTerms ? String(row.paymentTerms) : 'Contado',
        city: addresses[0]?.city,
        state: addresses[0]?.state,
        country: row.country ? String(row.country) : addresses[0]?.country || 'MX',
        notes: row.notes ? String(row.notes) : undefined,
        addresses,
        bankAccounts: mappedBanks,
        bankName: primaryBank?.bankName || prev?.bankName,
        clabe: primaryBank?.clabe || prev?.clabe,
        accountNumber: primaryBank?.accountNumber || prev?.accountNumber,
        defaultReference: primaryBank?.defaultReference || prev?.defaultReference,
        bankPackValues: primaryBank?.bankPackValues || prev?.bankPackValues,
      }
    })
  }

  if (employeesRes.status === 'fulfilled' && employeesRes.value.length > 0) {
    const prevByCode = new Map(preserved.employees.map((e) => [e.employeeCode.toLowerCase(), e]))
    snapshot.employees = employeesRes.value.map((row) => {
      const code = String(row.employeeCode || '')
      const fullName = String(row.fullName || '')
      const prev = prevByCode.get(code.toLowerCase())
      const { initials } = generateClientAvatar(fullName, fullName)
      const rawStatus = String(row.status || 'Activo')
      const status: EmployeeStatus =
        rawStatus === 'Vacaciones'
          ? 'En licencia'
          : rawStatus === 'Inactivo'
            ? 'Inactivo'
            : 'Activo'
      const depId = row.departmentId ? String(row.departmentId) : prev?.departmentId || 'dep_1'
      const locId = row.locationId ? String(row.locationId) : prev?.locationId || 'loc_1'
      return {
        id: String(row.id),
        employeeCode: code,
        fullName,
        initials: prev?.initials || initials,
        avatarColor: prev?.avatarColor || 'sage',
        email: String(row.email || ''),
        phone: String(row.phone || prev?.phone || ''),
        roleTitle: String(row.position || prev?.roleTitle || ''),
        hasSystemAccess: prev?.hasSystemAccess ?? true,
        roles: prev?.roles || [],
        departmentId: depId,
        departmentName: deptsById.get(depId) || prev?.departmentName || 'General',
        locationId: locId,
        locationName: locsById.get(locId) || prev?.locationName || 'Sede principal',
        contractType: (row.contractType as EmployeeRecord['contractType']) || 'Tiempo completo',
        hireDate: prev?.hireDate || toIsoDate(String(row.createdAt || '')),
        status,
        rfc: row.rfc ? String(row.rfc) : prev?.rfc,
        curp: row.curp ? String(row.curp) : prev?.curp,
        nss: row.nss ? String(row.nss) : prev?.nss,
        baseSalaryMonthly: Number(row.grossMonthlySalary ?? 0),
        paymentFrequency:
          (row.paymentFrequency as EmployeeRecord['paymentFrequency']) || 'Quincenal',
        bankName: prev?.bankName,
        clabe: prev?.clabe,
        accountNumber: prev?.accountNumber,
        bankPackValues: prev?.bankPackValues,
        emergencyContact: prev?.emergencyContact,
        notes: prev?.notes,
      }
    })
  }

  if (payrollRes.status === 'fulfilled' && payrollRes.value.length > 0) {
    snapshot.payrollRuns = payrollRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      periodLabel: String(row.periodLabel || ''),
      frequency: (row.frequency as PayrollRunRecord['frequency']) || 'Quincenal',
      startDate: toIsoDate(row.startDate ? String(row.startDate) : ''),
      endDate: toIsoDate(row.endDate ? String(row.endDate) : ''),
      paymentDate: toIsoDate(row.paymentDate ? String(row.paymentDate) : ''),
      status: (row.status as PayrollStatus) || 'Borrador',
      paymentMethod: String(row.paymentMethod || 'Transferencia SPEI'),
      bankAccountId: row.bankAccountId ? String(row.bankAccountId) : undefined,
      employeesCount: Number(row.employeesCount ?? 0),
      totalGross: Number(row.totalGross ?? 0),
      totalBonuses: Number(row.totalBonuses ?? 0),
      totalDeductions: Number(row.totalDeductions ?? 0),
      totalNet: Number(row.totalNet ?? 0),
      notes: row.notes ? String(row.notes) : undefined,
      receipts: Array.isArray(row.receipts)
        ? (row.receipts as PayrollRunRecord['receipts'])
        : [],
    }))
  }

  if (oppsRes.status === 'fulfilled' && oppsRes.value.length > 0) {
    snapshot.opportunities = oppsRes.value.map((row) => {
      const company = String(row.company || row.title || 'Sin empresa')
      const stage = String(row.stage || 'Calificada')
      const stageTone: 'blue' | 'amber' | 'green' =
        stage === 'Negociación'
          ? 'amber'
          : stage === 'Calificada' || stage === 'Ganada'
            ? 'green'
            : 'blue'
      const { initials, color } = generateClientAvatar(company, company)
      return {
        id: String(row.id),
        company,
        person: String(row.ownerName || 'Sin contacto'),
        initials,
        color,
        value: Number(row.value ?? 0),
        stage,
        stageTone,
        date: row.expectedCloseDate
          ? toShortSpanishDate(String(row.expectedCloseDate))
          : 'Hoy',
      }
    })
  }

  if (activitiesRes.status === 'fulfilled' && activitiesRes.value.length > 0) {
    snapshot.activities = activitiesRes.value.map((row) => {
      const rawDue = String(row.dueDate || '')
      const [datePart, timePart] = rawDue.split(/\s+/)
      const icon = String(row.icon || 'check')
      const tone =
        row.tone === 'blue' || row.tone === 'amber' || row.tone === 'green'
          ? row.tone
          : icon === 'send'
            ? 'blue'
            : icon === 'phone'
              ? 'amber'
              : 'green'
      return {
        id: String(row.id),
        title: String(row.title || ''),
        company: String(row.relatedEntity || 'Sin empresa'),
        date: toIsoDate(datePart),
        time: timePart && /^\d{2}:\d{2}/.test(timePart) ? timePart.slice(0, 5) : '10:00',
        icon,
        tone,
        status: (row.status as CrmActivityStatus) || 'Pendiente',
        owner: row.assignee ? String(row.assignee) : undefined,
        notes: row.notes ? String(row.notes) : undefined,
      }
    })
  }

  if (catalogRes.status === 'fulfilled' && catalogRes.value.length > 0) {
    snapshot.catalog = catalogRes.value.map((row) => {
      const billing =
        row.billingModel === 'Recurrente' ? 'Recurrente' : 'Precio fijo'
      return {
        id: String(row.id),
        sku: String(row.sku || ''),
        name: String(row.name || ''),
        type: row.itemType === 'Servicio' ? 'service' : 'product',
        category: normalizeItemCategory(row.category ? String(row.category) : ''),
        description: String(row.description || ''),
        unitPrice: Number(row.unitPrice ?? 0),
        currency: row.currency === 'USD' ? 'USD' : 'MXN',
        taxRate: formatTaxRateStr(Number(row.taxRate ?? 16)),
        unitOfMeasure: normalizeUom(row.unit ? String(row.unit) : ''),
        status: row.status === 'Inactivo' ? 'Inactivo' : 'Activo',
        cost: Number(row.costPrice ?? 0),
        billingModel: row.itemType === 'Servicio' ? billing : undefined,
        lastUpdated: toShortSpanishDate(String(row.updatedAt || row.createdAt || '')),
      }
    })
  }

  if (quotesRes.status === 'fulfilled' && quotesRes.value.length > 0) {
    snapshot.quotes = quotesRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      clientId: String(row.clientId || ''),
      clientName: String(row.clientName || ''),
      clientCompany: String(row.clientName || ''),
      clientEmail: '',
      date: toShortSpanishDate(String(row.issueDate || '')),
      expiryDate: toShortSpanishDate(String(row.validUntil || '')),
      items: Array.isArray(row.items)
        ? (row.items as Record<string, unknown>[]).map((it) =>
            computeSalesLineItem({
              productId: it.productId ? String(it.productId) : null,
              sku: it.sku ? String(it.sku) : null,
              name: String(it.name || ''),
              quantity: Number(it.quantity ?? 1),
              unitPrice: Number(it.unitPrice ?? 0),
              taxRate: Number(it.taxRate ?? 16),
              lineSubtotal: Number(it.lineSubtotal ?? 0),
              lineTax: Number(it.lineTax ?? 0),
              lineTotal: Number(it.lineTotal ?? 0),
            })
          )
        : [],
      subtotal: Number(row.subtotal ?? 0),
      taxTotal: Number(row.taxAmount ?? 0),
      total: Number(row.total ?? 0),
      currency: row.currency === 'USD' ? 'USD' : 'MXN',
      status:
        row.status === 'Convertida'
          ? 'Aprobada'
          : ((row.status as QuoteStatus) || 'Borrador'),
      notes: row.notes ? String(row.notes) : undefined,
    }))
  }

  if (ordersRes.status === 'fulfilled' && ordersRes.value.length > 0) {
    snapshot.orders = ordersRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      quoteId: row.quoteId ? String(row.quoteId) : undefined,
      clientId: String(row.clientId || ''),
      clientName: String(row.clientName || ''),
      clientCompany: String(row.clientName || ''),
      date: toShortSpanishDate(String(row.orderDate || '')),
      deliveryDate: toShortSpanishDate(String(row.deliveryDate || row.orderDate || '')),
      items: Array.isArray(row.items)
        ? (row.items as Record<string, unknown>[]).map((it) =>
            computeSalesLineItem({
              productId: it.productId ? String(it.productId) : null,
              sku: it.sku ? String(it.sku) : null,
              name: String(it.name || ''),
              quantity: Number(it.quantity ?? 1),
              unitPrice: Number(it.unitPrice ?? 0),
              taxRate: Number(it.taxRate ?? 16),
              lineSubtotal: Number(it.lineSubtotal ?? 0),
              lineTax: Number(it.lineTax ?? 0),
              lineTotal: Number(it.lineTotal ?? 0),
            })
          )
        : [],
      subtotal: Number(row.subtotal ?? 0),
      taxTotal: Number(row.taxAmount ?? 0),
      total: Number(row.total ?? 0),
      currency: row.currency === 'USD' ? 'USD' : 'MXN',
      status:
        row.status === 'Pendiente'
          ? 'Confirmado'
          : ((row.status as OrderStatus) || 'Confirmado'),
      notes: row.notes ? String(row.notes) : undefined,
    }))
  }

  if (warehousesRes.status === 'fulfilled' && warehousesRes.value.length > 0) {
    snapshot.warehouses = warehousesRes.value.map((row) => ({
      id: String(row.id),
      code: String(row.code || ''),
      name: String(row.name || ''),
      city: String(row.city || ''),
      state: String(row.state || ''),
      address: String(row.address || ''),
      capacityPercentage: Number(row.capacityPercentage ?? 50),
      isDefault: Boolean(row.isDefault),
      active: row.active !== false,
      locationId: row.locationId ? String(row.locationId) : undefined,
      locationType: row.locationType ? String(row.locationType) : undefined,
    }))
  }

  if (inventoryRes.status === 'fulfilled' && inventoryRes.value.length > 0) {
    snapshot.inventory = inventoryRes.value.map((row) => ({
      id: String(row.id),
      productId: String(row.productId || ''),
      sku: String(row.sku || ''),
      name: String(row.productName || row.sku || ''),
      category: row.category ? String(row.category) : undefined,
      warehouseId: String(row.warehouseId || ''),
      warehouseName: String(row.warehouseName || ''),
      stock: Number(row.stockQuantity ?? 0),
      reserved: Number(row.reservedQuantity ?? 0),
      inTransit: Number(row.inTransitQuantity ?? 0),
      minStock: Number(row.minStock ?? 0),
      thresholdSource: row.thresholdSource === 'category' ? 'category' : 'sku',
      cost: Number(row.unitCost ?? 0),
      unitOfMeasure: String(row.unitOfMeasure || 'Pza'),
      locationBin: String(row.locationBin || 'General'),
    }))
  }

  if (movementsRes.status === 'fulfilled' && movementsRes.value.length > 0) {
    snapshot.movements = movementsRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      date: toShortSpanishDate(String(row.movementDate || '')),
      type: (row.movementType as MovementType) || 'Ajuste',
      sku: String(row.sku || ''),
      productName: String(row.productName || ''),
      quantity: Number(row.quantity ?? 0),
      sourceWarehouse: row.sourceWarehouseName ? String(row.sourceWarehouseName) : undefined,
      targetWarehouse: row.targetWarehouseName ? String(row.targetWarehouseName) : undefined,
      referenceDoc: row.referenceDoc ? String(row.referenceDoc) : undefined,
      reason: String(row.reason || ''),
      user: String(row.actorName || 'Sistema'),
    }))
  }

  if (transfersRes.status === 'fulfilled' && transfersRes.value.length > 0) {
    snapshot.transfers = transfersRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      date: toShortSpanishDate(String(row.transferDate || '')),
      expectedArrival: row.expectedArrival
        ? toShortSpanishDate(String(row.expectedArrival))
        : undefined,
      completedDate: row.completedDate
        ? toShortSpanishDate(String(row.completedDate))
        : undefined,
      sourceWarehouseId: String(row.fromWarehouseId || ''),
      sourceWarehouseName: String(row.sourceWarehouseName || ''),
      targetWarehouseId: String(row.toWarehouseId || ''),
      targetWarehouseName: String(row.targetWarehouseName || ''),
      items: Array.isArray(row.items)
        ? (row.items as Record<string, unknown>[]).map((it) => ({
            id: String(it.id || ''),
            inventoryItemId: String(it.inventoryItemId || ''),
            productId: String(it.productId || ''),
            sku: String(it.sku || ''),
            name: String(it.name || ''),
            unitOfMeasure: String(it.unitOfMeasure || 'Pza'),
            quantity: Number(it.quantity ?? 1),
            unitCost: Number(it.unitCost ?? 0),
            sourceBin: String(it.sourceBin || ''),
            targetBin: String(it.targetBin || ''),
          }))
        : [],
      totalUnits: Number(row.totalUnits ?? 0),
      totalValue: Number(row.totalValue ?? 0),
      status:
        row.status === 'Solicitado'
          ? 'En tránsito'
          : ((row.status as InventoryTransfer['status']) || 'En tránsito'),
      carrierOrMethod: String(row.carrierOrMethod || 'Unidad interna'),
      responsibleUser: String(row.responsibleUser || 'Logística'),
      notes: row.notes ? String(row.notes) : undefined,
    }))
  }

  if (shipmentsRes.status === 'fulfilled' && shipmentsRes.value.length > 0) {
    snapshot.shipments = shipmentsRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      orderFolio: String(row.orderFolio || ''),
      clientCompany: String(row.clientCompany || row.clientName || ''),
      clientName: String(row.clientName || row.clientCompany || ''),
      carrier: String(row.carrier || ''),
      trackingNumber: String(row.trackingNumber || ''),
      shippingDate: toShortSpanishDate(String(row.shippingDate || '')),
      estimatedDelivery: toShortSpanishDate(String(row.estimatedDelivery || '')),
      actualDeliveryDate: row.actualDeliveryDate
        ? toShortSpanishDate(String(row.actualDeliveryDate))
        : undefined,
      address: String(row.address || ''),
      status: (row.status as DeliveryStatus) || 'Preparando',
      packages: Number(row.packages ?? 1),
      notes: row.notes ? String(row.notes) : undefined,
    }))
  }

  if (reqsRes.status === 'fulfilled' && reqsRes.value.length > 0) {
    snapshot.requisitions = reqsRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      date: toShortSpanishDate(String(row.requestDate || '')),
      neededByDate: toShortSpanishDate(String(row.neededBy || row.requestDate || '')),
      requestedBy: String(row.requesterName || ''),
      department: String(row.departmentName || 'General'),
      warehouseId: String(row.warehouseId || ''),
      warehouseName: String(row.warehouseName || ''),
      priority:
        row.priority === 'Baja' || row.priority === 'Media'
          ? 'Normal'
          : ((row.priority as RequisitionPriority) || 'Normal'),
      status: (row.status as RequisitionStatus) || 'Pendiente',
      notes: row.notes ? String(row.notes) : undefined,
      items: Array.isArray(row.items)
        ? (row.items as Record<string, unknown>[]).map((it, idx) => ({
            id: String(it.id || `rli_${idx}`),
            sku: String(it.sku || ''),
            name: String(it.name || ''),
            quantity: Number(it.quantity ?? 1),
            estimatedUnitCost: Number(it.unitPrice ?? 0),
            subtotal: Number(it.lineSubtotal ?? Number(it.quantity ?? 1) * Number(it.unitPrice ?? 0)),
          }))
        : [],
      estimatedTotal: Number(row.estimatedTotal ?? 0),
      linkedPoFolio: row.linkedPoFolio ? String(row.linkedPoFolio) : undefined,
      approvedBy: row.approvedBy ? String(row.approvedBy) : undefined,
      approvedAt: row.approvedAt ? toShortSpanishDate(String(row.approvedAt)) : undefined,
    }))
  }

  if (poRes.status === 'fulfilled' && poRes.value.length > 0) {
    snapshot.purchaseOrders = poRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      supplierCompany: String(row.supplierName || ''),
      supplierContact: '',
      supplierEmail: '',
      date: toShortSpanishDate(String(row.orderDate || '')),
      expectedDeliveryDate: toShortSpanishDate(String(row.expectedDate || row.orderDate || '')),
      warehouseId: String(row.warehouseId || ''),
      warehouseName: String(row.warehouseName || ''),
      items: Array.isArray(row.items)
        ? (row.items as Record<string, unknown>[]).map((it, idx) => ({
            id: String(it.id || `poi_${idx}`),
            sku: String(it.sku || ''),
            name: String(it.name || ''),
            quantity: Number(it.quantity ?? 1),
            receivedQty: Number(it.receivedQty ?? 0),
            unitCost: Number(it.unitPrice ?? 0),
            taxRate:
              Number(it.taxRate ?? 16) === 8
                ? '8%'
                : Number(it.taxRate ?? 16) === 0
                  ? '0%'
                  : '16%',
            subtotal: Number(it.lineSubtotal ?? 0),
            taxAmount: Number(it.lineTax ?? 0),
            total: Number(it.lineTotal ?? 0),
          }))
        : [],
      subtotal: Number(row.subtotal ?? 0),
      taxTotal: Number(row.taxAmount ?? 0),
      total: Number(row.total ?? 0),
      currency: row.currency === 'USD' ? 'USD' : 'MXN',
      status: mapPurchaseOrderStatusToFrontend(String(row.status || 'Emitida')),
      notes: row.notes ? String(row.notes) : undefined,
    }))
  }

  if (custReturnsRes.status === 'fulfilled' && custReturnsRes.value.length > 0) {
    snapshot.customerReturns = custReturnsRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      date: toShortSpanishDate(String(row.returnDate || '')),
      orderId: row.orderId ? String(row.orderId) : undefined,
      orderFolio: String(row.orderFolio || ''),
      invoiceId: row.invoiceId ? String(row.invoiceId) : undefined,
      invoiceFolio: row.invoiceFolio ? String(row.invoiceFolio) : undefined,
      clientCompany: String(row.clientName || ''),
      clientName: String(row.clientName || ''),
      warehouseId: String(row.warehouseId || ''),
      warehouseName: String(row.warehouseName || ''),
      reason: (row.reason as ReturnReason) || 'Defecto de fábrica',
      resolution: (row.resolution as CustomerReturnResolution) || 'Nota de crédito (CxC)',
      status: (row.status as CustomerReturnStatus) || 'Solicitada',
      items: Array.isArray(row.items)
        ? (row.items as Record<string, unknown>[]).map((it, idx) => ({
            id: String(it.id || `cri_${idx}`),
            sku: String(it.sku || ''),
            name: String(it.name || ''),
            quantity: Number(it.quantity ?? 1),
            unitAmount: Number(it.unitAmount ?? 0),
            taxRate: formatTaxRateStr(Number(it.taxRate ?? 16)),
            unitOfMeasure: String(it.unitOfMeasure || 'Pza'),
            subtotal: Number(it.subtotal ?? 0),
            taxAmount: Number(it.taxAmount ?? 0),
            total: Number(it.total ?? 0),
            condition: (it.condition as CustomerReturn['items'][number]['condition']) || 'Empaque abierto',
            disposition:
              (it.disposition as CustomerReturn['items'][number]['disposition']) ||
              'Cuarentena / revisión',
          }))
        : [],
      subtotal: Number(row.subtotal ?? 0),
      taxTotal: Number(row.taxTotal ?? 0),
      total: Number(row.totalRefund ?? 0),
      currency: row.currency === 'USD' ? 'USD' : 'MXN',
      creditNoteFolio: row.creditNoteFolio ? String(row.creditNoteFolio) : undefined,
      inventoryRestocked: Boolean(row.inventoryApplied),
      financeAdjusted: Boolean(row.financeApplied),
      approvalStatus: (row.approvalStatus as CustomerReturn['approvalStatus']) || 'not_required',
      pendingApprovalForStatus: row.pendingTargetStatus
        ? (String(row.pendingTargetStatus) as CustomerReturnStatus)
        : undefined,
      workflowHistory: Array.isArray(row.workflowHistory)
        ? (row.workflowHistory as CustomerReturn['workflowHistory'])
        : [],
      notes: row.notes ? String(row.notes) : undefined,
      createdBy: String(row.createdBy || 'Sistema'),
    }))
  }

  if (supReturnsRes.status === 'fulfilled' && supReturnsRes.value.length > 0) {
    snapshot.supplierReturns = supReturnsRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      date: toShortSpanishDate(String(row.returnDate || '')),
      purchaseOrderId: row.purchaseOrderId ? String(row.purchaseOrderId) : undefined,
      purchaseOrderFolio: String(row.purchaseOrderFolio || ''),
      billId: row.billId ? String(row.billId) : undefined,
      billFolio: row.billFolio ? String(row.billFolio) : undefined,
      supplierCompany: String(row.supplierName || ''),
      supplierName: String(row.supplierName || ''),
      warehouseId: String(row.warehouseId || ''),
      warehouseName: String(row.warehouseName || ''),
      reason: (row.reason as ReturnReason) || 'Defecto de fábrica',
      resolution: (row.resolution as SupplierReturnResolution) || 'Nota de crédito (CxP)',
      status:
        row.status === 'Solicitada'
          ? 'Borrador'
          : ((row.status as SupplierReturnStatus) || 'Borrador'),
      items: Array.isArray(row.items)
        ? (row.items as Record<string, unknown>[]).map((it, idx) => ({
            id: String(it.id || `sri_${idx}`),
            sku: String(it.sku || ''),
            name: String(it.name || ''),
            quantity: Number(it.quantity ?? 1),
            unitAmount: Number(it.unitAmount ?? 0),
            taxRate: formatTaxRateStr(Number(it.taxRate ?? 16)),
            unitOfMeasure: String(it.unitOfMeasure || 'Pza'),
            subtotal: Number(it.subtotal ?? 0),
            taxAmount: Number(it.taxAmount ?? 0),
            total: Number(it.total ?? 0),
            condition: (it.condition as SupplierReturn['items'][number]['condition']) || 'Dañado / defectuoso',
            disposition:
              (it.disposition as SupplierReturn['items'][number]['disposition']) ||
              'Reposición con proveedor',
          }))
        : [],
      subtotal: Number(row.subtotal ?? 0),
      taxTotal: Number(row.taxTotal ?? 0),
      total: Number(row.totalCredit ?? 0),
      currency: row.currency === 'USD' ? 'USD' : 'MXN',
      rmaSupplierCode: row.rmaSupplierCode ? String(row.rmaSupplierCode) : undefined,
      creditNoteFolio: row.creditNoteFolio ? String(row.creditNoteFolio) : undefined,
      inventoryDeducted: Boolean(row.inventoryApplied),
      financeAdjusted: Boolean(row.financeApplied),
      approvalStatus: (row.approvalStatus as SupplierReturn['approvalStatus']) || 'not_required',
      pendingApprovalForStatus: row.pendingTargetStatus
        ? (String(row.pendingTargetStatus) as SupplierReturnStatus)
        : undefined,
      workflowHistory: Array.isArray(row.workflowHistory)
        ? (row.workflowHistory as SupplierReturn['workflowHistory'])
        : [],
      notes: row.notes ? String(row.notes) : undefined,
      createdBy: String(row.createdBy || 'Sistema'),
    }))
  }

  if (banksRes.status === 'fulfilled' && banksRes.value.length > 0) {
    snapshot.bankAccounts = banksRes.value.map((row) => ({
      id: String(row.id),
      bankName: String(row.bankName || ''),
      accountNumber: String(row.accountNumber || ''),
      clabe: String(row.clabe || ''),
      balance: Number(row.balance ?? 0),
      currency: row.currency === 'USD' ? 'USD' : 'MXN',
      type: (row.type as BankAccount['type']) || 'Cheques / Operativa',
      bankPackValues: (row.bankPackValues as BankAccount['bankPackValues']) || {},
    }))
  }

  if (chartRes.status === 'fulfilled' && chartRes.value.length > 0) {
    snapshot.chartAccounts = chartRes.value.map((row) => ({
      id: String(row.id),
      code: String(row.code || ''),
      name: String(row.name || ''),
      type: (row.type as AccountType) || 'Activo circulante',
      nature: row.nature === 'Acreedora' ? 'Acreedora' : 'Deudora',
      balance: Number(row.balance ?? 0),
      description: row.description ? String(row.description) : undefined,
      status: row.status === 'Inactiva' ? 'Inactiva' : 'Activa',
    }))
  }

  if (receivablesRes.status === 'fulfilled' && receivablesRes.value.length > 0) {
    snapshot.receivables = receivablesRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      orderId: row.orderId ? String(row.orderId) : undefined,
      orderFolio: String(row.orderFolio || ''),
      clientCompany: String(row.clientCompany || row.clientName || ''),
      clientName: String(row.clientName || ''),
      clientRfc: row.clientRfc ? String(row.clientRfc) : undefined,
      issueDate: toShortSpanishDate(String(row.issueDate || '')),
      dueDate: toShortSpanishDate(String(row.dueDate || '')),
      subtotal: Number(row.subtotal ?? 0),
      tax: Number(row.tax ?? 0),
      total: Number(row.total ?? 0),
      paidAmount: Number(row.paidAmount ?? 0),
      balance: Number(row.balance ?? 0),
      status:
        row.status === 'Cancelada'
          ? 'Pendiente'
          : ((row.status as InvoiceReceivable['status']) || 'Pendiente'),
      currency: row.currency === 'USD' ? 'USD' : 'MXN',
      paymentMethod: row.paymentMethod ? String(row.paymentMethod) : undefined,
      paymentTerms: row.paymentTerms ? String(row.paymentTerms) : undefined,
      cfdiUse: row.cfdiUse ? String(row.cfdiUse) : undefined,
      billingPercentage:
        typeof row.billingPercentage === 'number' ? row.billingPercentage : undefined,
      notes: row.notes ? String(row.notes) : undefined,
      items: Array.isArray(row.items)
        ? (row.items as Record<string, unknown>[]).map((it) =>
            computeSalesLineItem({
              productId: it.productId ? String(it.productId) : null,
              sku: it.sku ? String(it.sku) : null,
              name: String(it.name || ''),
              quantity: Number(it.quantity ?? 1),
              unitPrice: Number(it.unitPrice ?? 0),
              taxRate: Number(it.taxRate ?? 16),
              lineSubtotal: Number(it.lineSubtotal ?? 0),
              lineTax: Number(it.lineTax ?? 0),
              lineTotal: Number(it.lineTotal ?? 0),
            })
          )
        : undefined,
    }))
  }

  if (payablesRes.status === 'fulfilled' && payablesRes.value.length > 0) {
    snapshot.payables = payablesRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      purchaseOrderFolio: row.purchaseOrderFolio ? String(row.purchaseOrderFolio) : undefined,
      supplierCompany: String(row.supplierCompany || ''),
      supplierContact: String(row.supplierContact || ''),
      issueDate: toShortSpanishDate(String(row.issueDate || '')),
      dueDate: toShortSpanishDate(String(row.dueDate || '')),
      subtotal: Number(row.subtotal ?? 0),
      tax: Number(row.tax ?? 0),
      total: Number(row.total ?? 0),
      paidAmount: Number(row.paidAmount ?? 0),
      balance: Number(row.balance ?? 0),
      status:
        row.status === 'Cancelada'
          ? 'Pendiente'
          : ((row.status as BillPayable['status']) || 'Pendiente'),
      currency: row.currency === 'USD' ? 'USD' : 'MXN',
      paymentMethod: row.paymentMethod ? String(row.paymentMethod) : undefined,
    }))
  }

  if (txnsRes.status === 'fulfilled' && txnsRes.value.length > 0) {
    snapshot.transactions = txnsRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      date: toShortSpanishDate(String(row.transactionDate || '')),
      type:
        row.type === 'Transferencia' || row.type === 'Ajuste'
          ? 'Gasto operativo'
          : ((row.type as TransactionType) || 'Gasto operativo'),
      entityName: String(row.entityName || ''),
      reference: String(row.reference || ''),
      amount: Number(row.amount ?? 0),
      method: String(row.method || 'Transferencia SPEI'),
      account: String(row.accountName || ''),
    }))
  }

  if (packsRes.status === 'fulfilled' && packsRes.value.length > 0) {
    const prevByCode = new Map(preserved.ebpPacks.map((p) => [p.packCode.toLowerCase(), p]))
    snapshot.ebpPacks = packsRes.value.map((row) => {
      const code = String(row.packCode || '')
      const prev = prevByCode.get(code.toLowerCase())
      return {
        id: String(row.id),
        packCode: code,
        version: String(row.version || prev?.version || '1.0.0'),
        name: String(row.name || prev?.name || ''),
        bankName: String(row.bankName || prev?.bankName || ''),
        country: String(row.country || prev?.country || 'México'),
        operationType:
          (row.operationType as BankFormatPack['operationType']) ||
          prev?.operationType ||
          'both',
        channel: (row.channel as BankFormatPack['channel']) || prev?.channel || 'interbank_spei',
        description: String(row.description || prev?.description || ''),
        companyBankSchema:
          ((row.companyBankSchema as BankFormatPack['companyBankSchema']) ||
            prev?.companyBankSchema ||
            []) as BankFormatPack['companyBankSchema'],
        beneficiaryBankSchema:
          ((row.beneficiaryBankSchema as BankFormatPack['beneficiaryBankSchema']) ||
            prev?.beneficiaryBankSchema ||
            []) as BankFormatPack['beneficiaryBankSchema'],
        embeddedCatalogs:
          ((row.embeddedCatalogs as BankFormatPack['embeddedCatalogs']) ||
            prev?.embeddedCatalogs ||
            {}) as BankFormatPack['embeddedCatalogs'],
        templateBody: String(row.templateBody || prev?.templateBody || ''),
        encoding: (row.encoding as BankFormatPack['encoding']) || 'UTF-8',
        outputExtension: String(row.outputExtension || prev?.outputExtension || 'txt'),
        lineEnding: row.lineEnding === 'LF' ? 'LF' : 'CRLF',
        filenamePattern: String(row.filenamePattern || prev?.filenamePattern || '{FOLIO}.txt'),
        supportedCurrencies: Array.isArray(row.supportedCurrencies)
          ? (row.supportedCurrencies as BankFormatPack['supportedCurrencies'])
          : prev?.supportedCurrencies || ['MXN'],
        licenseTier: (row.licenseTier as BankFormatPack['licenseTier']) || 'included',
        promoBadge: row.promoBadge ? String(row.promoBadge) : prev?.promoBadge,
        priceLabel: String(row.priceLabel || prev?.priceLabel || 'Incluido'),
        installed: Boolean(row.installed),
        licenseActive: row.licenseActive !== false,
        changelog: row.changelog ? String(row.changelog) : prev?.changelog,
        isCustomPack: Boolean(row.isCustomPack),
      }
    })
  }

  if (batchesRes.status === 'fulfilled' && batchesRes.value.length > 0) {
    snapshot.ebpBatches = batchesRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      batchType: row.batchType === 'Nómina' ? 'Nómina' : 'Proveedores',
      aggregationMode:
        row.aggregationMode === 'consolidated' ? 'consolidated' : 'individual',
      packId: String(row.packId || ''),
      packName: String(row.packName || ''),
      packVersion: String(row.packVersion || '1.0.0'),
      bankAccountId: String(row.bankAccountId || ''),
      bankAccountName: String(row.bankAccountName || ''),
      currency:
        row.currency === 'USD' ? 'USD' : row.currency === 'EUR' ? 'EUR' : 'MXN',
      sourceRefId: row.sourceRefId ? String(row.sourceRefId) : undefined,
      sourceFolio: String(row.sourceFolio || ''),
      executionDate: toIsoDate(String(row.executionDate || '')),
      operationsCount: Number(row.operationsCount ?? 0),
      totalAmount: Number(row.totalAmount ?? 0),
      status: (row.status as ElectronicPaymentBatch['status']) || 'Archivo generado',
      generatedFilename: String(row.generatedFilename || ''),
      generatedContent: String(row.generatedContent || ''),
      encoding: (row.encoding as ElectronicPaymentBatch['encoding']) || 'UTF-8',
      lines: Array.isArray(row.lines)
        ? (row.lines as ElectronicPaymentBatch['lines'])
        : [],
      appliedAt: row.appliedAt ? String(row.appliedAt) : undefined,
    }))
  }

  if (expensesRes.status === 'fulfilled' && expensesRes.value.length > 0) {
    snapshot.expenses = expensesRes.value.map((row) => ({
      id: String(row.id),
      folio: String(row.folio || ''),
      date: toShortSpanishDate(String(row.expenseDate || '')),
      category: (row.category as ExpenseCategory) || 'Servicios',
      companyCategory: row.companyCategory
        ? (String(row.companyCategory) as ExpenseRecord['companyCategory'])
        : undefined,
      expenseNature: row.expenseNature
        ? (String(row.expenseNature) as ExpenseNature)
        : undefined,
      status: (row.status as ExpenseStatus) || 'Pendiente',
      costBehavior: row.costBehavior === 'Variable' ? 'Variable' : 'Fijo',
      departmentId: row.departmentId ? String(row.departmentId) : undefined,
      departmentName: row.departmentName ? String(row.departmentName) : undefined,
      costCenter: row.costCenter ? String(row.costCenter) : undefined,
      locationId: row.locationId ? String(row.locationId) : undefined,
      locationName: row.locationName ? String(row.locationName) : undefined,
      accountCode: row.accountCode ? String(row.accountCode) : undefined,
      accountName: row.accountName ? String(row.accountName) : undefined,
      bankAccountName: row.bankAccountName ? String(row.bankAccountName) : undefined,
      description: String(row.description || ''),
      beneficiary: String(row.beneficiary || ''),
      amount: Number(row.amount ?? 0),
      tax: Number(row.tax ?? 0),
      total: Number(row.total ?? 0),
      paymentMethod: String(row.paymentMethod || 'Transferencia SPEI'),
      referenceDoc: row.referenceDoc ? String(row.referenceDoc) : undefined,
      issuerRfc: row.issuerRfc ? String(row.issuerRfc) : undefined,
      user: String(row.recordedBy || 'Sistema'),
      isRecurring: Boolean(row.isRecurring),
      recurrenceId: row.recurrenceId ? String(row.recurrenceId) : undefined,
    }))
  }

  if (budgetsRes.status === 'fulfilled' && budgetsRes.value.length > 0) {
    snapshot.expenseBudgets = budgetsRes.value.map((row) => ({
      id: String(row.id),
      nature: (row.nature as ExpenseNature) || 'Operativo',
      category: row.category ? (String(row.category) as ExpenseCategory) : undefined,
      departmentName: row.departmentName ? String(row.departmentName) : undefined,
      monthlyLimit: Number(row.monthlyLimit ?? 0),
      warningThresholdPct: Number(row.warningThresholdPct ?? 80),
      criticalThresholdPct: Number(row.criticalThresholdPct ?? 100),
      alertsEnabled: row.alertsEnabled !== false,
      active: row.active !== false,
    }))
  }

  if (recurringRes.status === 'fulfilled' && recurringRes.value.length > 0) {
    snapshot.recurringExpenses = recurringRes.value.map((row) => ({
      id: String(row.id),
      title: String(row.title || ''),
      nature: (row.nature as ExpenseNature) || 'Operativo',
      category: (row.category as ExpenseCategory) || 'Servicios',
      costBehavior: row.costBehavior === 'Variable' ? 'Variable' : 'Fijo',
      beneficiary: String(row.beneficiary || ''),
      description: String(row.description || ''),
      amount: Number(row.amount ?? 0),
      hasTax: Boolean(row.hasTax),
      paymentMethod: String(row.paymentMethod || 'Transferencia SPEI'),
      bankAccountId: String(row.bankAccountId || ''),
      bankAccountName: String(row.bankAccountName || ''),
      departmentId: row.departmentId ? String(row.departmentId) : undefined,
      departmentName: String(row.departmentName || 'Operaciones'),
      costCenter: row.costCenter ? String(row.costCenter) : undefined,
      locationId: row.locationId ? String(row.locationId) : undefined,
      locationName: row.locationName ? String(row.locationName) : undefined,
      accountCode: row.accountCode ? String(row.accountCode) : undefined,
      accountName: row.accountName ? String(row.accountName) : undefined,
      frequency: (row.frequency as ExpenseRecurrenceFrequency) || 'Mensual',
      nextRunDate: toIsoDate(String(row.nextRunDate || '')),
      lastGeneratedDate: row.lastGeneratedDate
        ? toIsoDate(String(row.lastGeneratedDate))
        : undefined,
      active: row.active !== false,
    }))
  }

  if (workflowsRes.status === 'fulfilled') {
    const rawList = unwrapList<Record<string, unknown>>(
      workflowsRes.value as Record<string, unknown>[] | { data?: Record<string, unknown>[] }
    )
    const customerWf = rawList.find((w) => w.entityKind === 'customer')
    const supplierWf = rawList.find((w) => w.entityKind === 'supplier')
    if (customerWf && supplierWf) {
      snapshot.returnWorkflows = {
        customer: {
          initialStatus: String(customerWf.initialStatus || 'Solicitada') as CustomerReturnStatus,
          preventDeleteAfterSettlement: Boolean(customerWf.preventDeleteAfterSettlement),
          updatedAtIso: String(customerWf.updatedAt || new Date().toISOString()),
          updatedBy: String(customerWf.updatedBy || 'Sistema'),
          steps: Array.isArray(customerWf.steps)
            ? (customerWf.steps as ReturnWorkflowsSettings['customer']['steps'])
            : [],
        },
        supplier: {
          initialStatus: String(supplierWf.initialStatus || 'Borrador') as SupplierReturnStatus,
          preventDeleteAfterSettlement: Boolean(supplierWf.preventDeleteAfterSettlement),
          updatedAtIso: String(supplierWf.updatedAt || new Date().toISOString()),
          updatedBy: String(supplierWf.updatedBy || 'Sistema'),
          steps: Array.isArray(supplierWf.steps)
            ? (supplierWf.steps as ReturnWorkflowsSettings['supplier']['steps'])
            : [],
        },
      }
    }
  }

  return snapshot
}

// ============================================================================
// CRM Mutations
// ============================================================================

export async function updateClientApi(
  id: string,
  record: DirectoryEntityPayload
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/crm/customers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      clientCode: record.clientCode || undefined,
      entityType: record.entityType || 'company',
      company: record.company,
      name: record.name,
      email: record.email,
      phone: record.phone,
      rfc: record.rfc || undefined,
      status:
        record.status === 'Prospecto' || record.status === 'Inactivo'
          ? record.status
          : 'Activo',
      country: record.country || undefined,
      currency: record.currency || 'MXN',
      paymentTerms:
        record.paymentTerms === 'Crédito 15 días' ||
        record.paymentTerms === 'Crédito 30 días' ||
        record.paymentTerms === 'Crédito 60 días'
          ? record.paymentTerms
          : 'Contado',
      city: record.city || undefined,
      state: record.state || undefined,
      notes: record.notes || undefined,
      addresses: (record.addresses || []).map((a) => ({
        id: a.id,
        street: a.street || undefined,
        colony: a.colony || undefined,
        city: a.city || undefined,
        state: a.state || undefined,
        zipCode: a.zipCode || undefined,
        country: a.country || record.country || 'MX',
        isShipping: Boolean(a.isShipping),
        isBilling: Boolean(a.isBilling),
      })),
    }),
  })
}

export async function deleteClientApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/crm/customers/${id}`, { method: 'DELETE' })
}

export async function createVendorApi(
  record: DirectoryEntityPayload
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = await apiRequest<{ id: string } | { data: { id: string } }>('/crm/vendors', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('prv'),
    body: JSON.stringify({
      vendorCode: record.supplierCode || undefined,
      entityType: record.entityType || 'company',
      company: record.company,
      name: record.name,
      email: record.email,
      phone: record.phone || '',
      rfc: record.rfc || undefined,
      status: record.status === 'Inactivo' ? 'Inactivo' : 'Activo',
      country: record.country || undefined,
      currency: record.currency || 'MXN',
      paymentTerms:
        record.paymentTerms === 'Crédito 15 días' ||
        record.paymentTerms === 'Crédito 30 días' ||
        record.paymentTerms === 'Crédito 60 días'
          ? record.paymentTerms
          : 'Contado',
      notes: record.notes || undefined,
      addresses: (record.addresses || []).map((a) => ({
        id: a.id,
        street: a.street || undefined,
        colony: a.colony || undefined,
        city: a.city || undefined,
        state: a.state || undefined,
        zipCode: a.zipCode || undefined,
        country: a.country || record.country || 'MX',
        isShipping: Boolean(a.isShipping),
        isBilling: Boolean(a.isBilling),
      })),
    }),
  })
  const vendor = unwrapItem(res)
  if (vendor?.id && Array.isArray(record.bankAccounts) && record.bankAccounts.length > 0) {
    await syncSupplierBankAccountsApi(vendor.id, record.bankAccounts)
  }
  return vendor?.id
}

export async function updateVendorApi(
  id: string,
  record: DirectoryEntityPayload
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/crm/vendors/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      vendorCode: record.supplierCode || undefined,
      entityType: record.entityType || 'company',
      company: record.company,
      name: record.name,
      email: record.email,
      phone: record.phone || '',
      rfc: record.rfc || undefined,
      status: record.status === 'Inactivo' ? 'Inactivo' : 'Activo',
      country: record.country || undefined,
      currency: record.currency || 'MXN',
      paymentTerms:
        record.paymentTerms === 'Crédito 15 días' ||
        record.paymentTerms === 'Crédito 30 días' ||
        record.paymentTerms === 'Crédito 60 días'
          ? record.paymentTerms
          : 'Contado',
      notes: record.notes || undefined,
      addresses: (record.addresses || []).map((a) => ({
        id: a.id,
        street: a.street || undefined,
        colony: a.colony || undefined,
        city: a.city || undefined,
        state: a.state || undefined,
        zipCode: a.zipCode || undefined,
        country: a.country || record.country || 'MX',
        isShipping: Boolean(a.isShipping),
        isBilling: Boolean(a.isBilling),
      })),
    }),
  })
}

export async function deleteVendorApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/crm/vendors/${id}`, { method: 'DELETE' })
}

export async function syncSupplierBankAccountsApi(
  vendorId: string,
  nextAccounts: SupplierBankAccount[]
): Promise<SupplierBankAccount[]> {
  if (!isApiSessionActive() || !isUuid(vendorId)) return nextAccounts
  const existing = await fetchList<Record<string, unknown>>(
    `/crm/vendors/${vendorId}/bank-accounts`
  )
  const existingIds = new Set(existing.map((e) => String(e.id)))
  const nextIds = new Set(nextAccounts.map((a) => a.id))

  for (const old of existing) {
    const id = String(old.id)
    if (!nextIds.has(id)) {
      await apiRequest(`/crm/supplier-bank-accounts/${id}`, { method: 'DELETE' })
    }
  }

  const synced: SupplierBankAccount[] = []
  for (const acc of nextAccounts) {
    const body = {
      supplierId: vendorId,
      alias: acc.alias || acc.bankName || 'Cuenta principal',
      bankName: acc.bankName || 'Banco',
      clabe: acc.clabe || undefined,
      accountNumber: acc.accountNumber || undefined,
      currency: acc.currency || 'MXN',
      defaultReference: acc.defaultReference || undefined,
      isDefault: Boolean(acc.isDefault),
      bankPackValues: acc.bankPackValues || {},
    }
    if (existingIds.has(acc.id)) {
      await apiRequest(`/crm/supplier-bank-accounts/${acc.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      })
      synced.push(acc)
    } else {
      const created = unwrapItem(
        await apiRequest<{ id: string } | { data: { id: string } }>(
          `/crm/vendors/${vendorId}/bank-accounts`,
          {
            method: 'POST',
            body: JSON.stringify(body),
          }
        )
      )
      synced.push({ ...acc, id: created?.id || acc.id })
    }
  }
  return synced
}

export async function createOpportunityApi(
  opp: Opportunity
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/crm/opportunities', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('opp'),
      body: JSON.stringify({
        title: opp.company,
        company: opp.company,
        ownerName: opp.person || 'Sin contacto',
        stage: opp.stage || 'Calificada',
        value: Number(opp.value || 0),
        expectedCloseDate: toIsoDate(opp.date),
      }),
    })
  )
  return res?.id
}

export async function updateOpportunityApi(
  id: string,
  opp: Partial<Opportunity>
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/crm/opportunities/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      title: opp.company,
      company: opp.company,
      ownerName: opp.person,
      stage: opp.stage,
      value: opp.value,
      expectedCloseDate: opp.date ? toIsoDate(opp.date) : undefined,
    }),
  })
}

export async function deleteOpportunityApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/crm/opportunities/${id}`, { method: 'DELETE' })
}

export async function createActivityApi(
  act: CrmActivity
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/crm/activities', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('act'),
      body: JSON.stringify({
        title: act.title,
        relatedEntity: act.company,
        assignee: act.owner || 'Andrea Morales',
        dueDate: `${toIsoDate(act.date)} ${act.time || '10:00'}`,
        status: act.status || 'Pendiente',
        icon: act.icon || 'check',
        tone: act.tone || 'green',
        notes: act.notes || undefined,
      }),
    })
  )
  return res?.id
}

export async function updateActivityApi(
  id: string,
  act: Partial<CrmActivity>
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/crm/activities/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      title: act.title,
      relatedEntity: act.company,
      assignee: act.owner,
      dueDate:
        act.date !== undefined
          ? `${toIsoDate(act.date)} ${act.time || '10:00'}`
          : undefined,
      status: act.status,
      icon: act.icon,
      tone: act.tone,
      notes: act.notes,
    }),
  })
}

export async function deleteActivityApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/crm/activities/${id}`, { method: 'DELETE' })
}

export async function createEmployeeApi(
  emp: EmployeeRecord
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/empleados', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('emp'),
      body: JSON.stringify({
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        email: emp.email,
        phone: emp.phone || undefined,
        position: emp.roleTitle || 'Colaborador',
        departmentId: uuidOrUndefined(emp.departmentId),
        locationId: uuidOrUndefined(emp.locationId),
        status:
          emp.status === 'En licencia'
            ? 'Vacaciones'
            : emp.status === 'Inactivo'
              ? 'Inactivo'
              : 'Activo',
        contractType: emp.contractType || 'Tiempo completo',
        paymentFrequency: emp.paymentFrequency || 'Quincenal',
        grossMonthlySalary: Number(emp.baseSalaryMonthly || 0),
        rfc: emp.rfc || undefined,
        curp: emp.curp || undefined,
        nss: emp.nss || undefined,
      }),
    })
  )
  return res?.id
}

export async function updateEmployeeApi(emp: EmployeeRecord): Promise<void> {
  if (!isApiSessionActive() || !isUuid(emp.id)) return
  await apiRequest(`/empleados/${emp.id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      email: emp.email,
      phone: emp.phone || undefined,
      position: emp.roleTitle,
      departmentId: uuidOrUndefined(emp.departmentId),
      locationId: uuidOrUndefined(emp.locationId),
      status:
        emp.status === 'En licencia'
          ? 'Vacaciones'
          : emp.status === 'Inactivo'
            ? 'Inactivo'
            : 'Activo',
      contractType: emp.contractType,
      paymentFrequency: emp.paymentFrequency,
      grossMonthlySalary: Number(emp.baseSalaryMonthly || 0),
      rfc: emp.rfc || undefined,
      curp: emp.curp || undefined,
      nss: emp.nss || undefined,
    }),
  })
}

export async function deleteEmployeeApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/empleados/${id}`, { method: 'DELETE' })
}

export async function createPayrollRunApi(
  run: PayrollRunRecord
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/crm/payroll', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('nom'),
      body: JSON.stringify({
        folio: run.folio,
        periodLabel: run.periodLabel,
        frequency: run.frequency,
        startDate: toIsoDate(run.startDate),
        endDate: toIsoDate(run.endDate),
        paymentDate: toIsoDate(run.paymentDate),
        status: run.status,
        paymentMethod: run.paymentMethod,
        employeesCount: run.employeesCount,
        totalGross: run.totalGross,
        totalBonuses: run.totalBonuses,
        totalDeductions: run.totalDeductions,
        totalNet: run.totalNet,
        notes: run.notes || undefined,
        receipts: run.receipts,
        bankAccountId: uuidOrUndefined(run.bankAccountId),
      }),
    })
  )
  return res?.id
}

export async function updatePayrollRunApi(run: PayrollRunRecord): Promise<void> {
  if (!isApiSessionActive() || !isUuid(run.id)) return
  await apiRequest(`/crm/payroll/${run.id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      periodLabel: run.periodLabel,
      frequency: run.frequency,
      startDate: toIsoDate(run.startDate),
      endDate: toIsoDate(run.endDate),
      paymentDate: toIsoDate(run.paymentDate),
      status: run.status,
      paymentMethod: run.paymentMethod,
      employeesCount: run.employeesCount,
      totalGross: run.totalGross,
      totalBonuses: run.totalBonuses,
      totalDeductions: run.totalDeductions,
      totalNet: run.totalNet,
      notes: run.notes || undefined,
      receipts: run.receipts,
      bankAccountId: uuidOrUndefined(run.bankAccountId),
    }),
  })
}

export async function payPayrollRunApi(run: PayrollRunRecord): Promise<void> {
  if (!isApiSessionActive() || !isUuid(run.id)) return
  await apiRequest(`/crm/payroll/${run.id}/pay`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('paynom'),
    body: JSON.stringify({
      bankAccountId: uuidOrUndefined(run.bankAccountId),
      paymentDate: toIsoDate(run.paymentDate),
      paymentMethod: run.paymentMethod,
    }),
  })
}

export async function deletePayrollRunApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/crm/payroll/${id}`, { method: 'DELETE' })
}

// ============================================================================
// Ventas (Catálogo, Cotizaciones, Pedidos, Facturas, Devoluciones)
// ============================================================================

export async function createCatalogItemApi(
  item: ProductServiceItem
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/sales/catalog', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('cat'),
      body: JSON.stringify({
        sku: item.sku,
        name: item.name,
        itemType: item.type === 'service' ? 'Servicio' : 'Producto',
        category: item.category,
        unit: item.unitOfMeasure,
        unitPrice: item.unitPrice,
        costPrice: item.cost ?? 0,
        taxRate: parseTaxRateNum(item.taxRate),
        currency: item.currency,
        billingModel: item.billingModel === 'Recurrente' ? 'Recurrente' : 'Único',
        status: item.status,
        trackInventory: item.type === 'product',
        description: item.description || undefined,
      }),
    })
  )
  return res?.id
}

export async function updateCatalogItemApi(item: ProductServiceItem): Promise<void> {
  if (!isApiSessionActive() || !isUuid(item.id)) return
  await apiRequest(`/sales/catalog/${item.id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      sku: item.sku,
      name: item.name,
      itemType: item.type === 'service' ? 'Servicio' : 'Producto',
      category: item.category,
      unit: item.unitOfMeasure,
      unitPrice: item.unitPrice,
      costPrice: item.cost ?? 0,
      taxRate: parseTaxRateNum(item.taxRate),
      currency: item.currency,
      billingModel: item.billingModel === 'Recurrente' ? 'Recurrente' : 'Único',
      status: item.status,
      trackInventory: item.type === 'product',
      description: item.description || undefined,
    }),
  })
}

export async function deleteCatalogItemApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/sales/catalog/${id}`, { method: 'DELETE' })
}

function mapQuoteItemsToBackend(items: SalesLineItem[]) {
  return items.map((it) => ({
    productId: uuidOrUndefined(it.itemId) || undefined,
    sku: it.sku,
    name: it.name,
    quantity: it.quantity,
    unitPrice: it.unitPrice,
    discountPct: 0,
    taxRate: parseTaxRateNum(it.taxRate),
  }))
}

export async function syncQuotesDiffApi(
  prevQuotes: Quote[],
  nextQuotes: Quote[]
): Promise<Map<string, string>> {
  const createdIds = new Map<string, string>()
  if (!isApiSessionActive()) return createdIds

  const prevMap = new Map(prevQuotes.map((q) => [q.id, q]))
  const nextIds = new Set(nextQuotes.map((q) => q.id))

  for (const oldQ of prevQuotes) {
    if (!nextIds.has(oldQ.id) && isUuid(oldQ.id)) {
      await apiRequest(`/sales/quotes/${oldQ.id}`, { method: 'DELETE' })
    }
  }

  for (const nextQ of nextQuotes) {
    const prevQ = prevMap.get(nextQ.id)
    if (!prevQ) {
      const created = unwrapItem(
        await apiRequest<{ id: string } | { data: { id: string } }>('/sales/quotes', {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('quo'),
          body: JSON.stringify({
            clientId: uuidOrUndefined(nextQ.clientId),
            clientName: nextQ.clientCompany || nextQ.clientName,
            issueDate: toIsoDate(nextQ.date),
            validUntil: toIsoDate(nextQ.expiryDate),
            status: nextQ.status,
            currency: nextQ.currency,
            items: mapQuoteItemsToBackend(nextQ.items),
            notes: nextQ.notes || undefined,
          }),
        })
      )
      if (created?.id) createdIds.set(nextQ.id, created.id)
    } else if (isUuid(nextQ.id) && JSON.stringify(prevQ) !== JSON.stringify(nextQ)) {
      if (prevQ.status !== nextQ.status) {
        await apiRequest(`/sales/quotes/${nextQ.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextQ.status }),
        })
      }
      await apiRequest(`/sales/quotes/${nextQ.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          clientName: nextQ.clientCompany || nextQ.clientName,
          validUntil: toIsoDate(nextQ.expiryDate),
          currency: nextQ.currency,
          items: mapQuoteItemsToBackend(nextQ.items),
          notes: nextQ.notes || undefined,
        }),
      })
    }
  }
  return createdIds
}

export async function convertQuoteToOrderApi(quote: Quote): Promise<string | undefined> {
  if (!isApiSessionActive() || !isUuid(quote.id)) return undefined
  const res = unwrapItem(
    await apiRequest<{ id?: string; order?: { id?: string } } | { data: { id?: string } }>(
      `/sales/quotes/${quote.id}/convert-to-order`,
      {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('q2o'),
        body: JSON.stringify({}),
      }
    )
  )
  return (res as { order?: { id?: string } })?.order?.id || (res as { id?: string })?.id
}

export async function deleteQuoteApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/sales/quotes/${id}`, { method: 'DELETE' })
}

export async function syncOrdersDiffApi(
  prevOrders: SalesOrder[],
  nextOrders: SalesOrder[]
): Promise<Map<string, string>> {
  const createdIds = new Map<string, string>()
  if (!isApiSessionActive()) return createdIds

  const prevMap = new Map(prevOrders.map((o) => [o.id, o]))
  const nextIds = new Set(nextOrders.map((o) => o.id))

  for (const oldO of prevOrders) {
    if (!nextIds.has(oldO.id) && isUuid(oldO.id)) {
      await apiRequest(`/sales/orders/${oldO.id}`, { method: 'DELETE' })
    }
  }

  for (const nextO of nextOrders) {
    const prevO = prevMap.get(nextO.id)
    if (!prevO) {
      const created = unwrapItem(
        await apiRequest<{ id: string } | { data: { id: string } }>('/sales/orders', {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('ord'),
          body: JSON.stringify({
            quoteId: uuidOrUndefined(nextO.quoteId),
            clientId: uuidOrUndefined(nextO.clientId),
            clientName: nextO.clientCompany || nextO.clientName,
            orderDate: toIsoDate(nextO.date),
            deliveryDate: toIsoDate(nextO.deliveryDate),
            status: nextO.status,
            currency: nextO.currency,
            items: mapQuoteItemsToBackend(nextO.items),
            notes: nextO.notes || undefined,
          }),
        })
      )
      if (created?.id) createdIds.set(nextO.id, created.id)
    } else if (isUuid(nextO.id) && JSON.stringify(prevO) !== JSON.stringify(nextO)) {
      if (prevO.status !== nextO.status) {
        await apiRequest(`/sales/orders/${nextO.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextO.status }),
        })
      }
      await apiRequest(`/sales/orders/${nextO.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          clientName: nextO.clientCompany || nextO.clientName,
          deliveryDate: toIsoDate(nextO.deliveryDate),
          currency: nextO.currency,
          items: mapQuoteItemsToBackend(nextO.items),
          notes: nextO.notes || undefined,
        }),
      })
    }
  }
  return createdIds
}

export async function deleteOrderApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/sales/orders/${id}`, { method: 'DELETE' })
}

export async function createSalesInvoiceApi(
  inv: InvoiceReceivable
): Promise<{ receivableId?: string; invoiceId?: string }> {
  if (!isApiSessionActive()) return {}
  const items =
    inv.items && inv.items.length > 0
      ? inv.items.map((it) => ({
          productId: uuidOrUndefined(it.itemId),
          sku: it.sku,
          name: it.name,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          discountPct: 0,
          taxRate: parseTaxRateNum(it.taxRate),
        }))
      : [
          {
            name: `Facturación ${inv.orderFolio || inv.folio}`,
            quantity: 1,
            unitPrice: inv.subtotal,
            discountPct: 0,
            taxRate: inv.subtotal > 0 ? Math.round((inv.tax / inv.subtotal) * 100) : 16,
          },
        ]
  const res = unwrapItem(
    await apiRequest<{ id?: string } | { data: { id?: string } }>('/sales/invoices', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('fac'),
      body: JSON.stringify({
        orderId: uuidOrUndefined(inv.orderId),
        clientName: inv.clientCompany || inv.clientName,
        issueDate: toIsoDate(inv.issueDate),
        dueDate: toIsoDate(inv.dueDate),
        status: inv.status,
        currency: inv.currency,
        paidAmount: inv.paidAmount,
        paymentMethod: inv.paymentMethod || 'Transferencia SPEI',
        items,
        notes: inv.notes || undefined,
      }),
    })
  )
  return { invoiceId: res?.id }
}

export async function deleteSalesInvoiceApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  // Intenta eliminar CxC en finanzas o factura en ventas según origen del ID
  try {
    await apiRequest(`/finanzas/receivables/${id}`, { method: 'DELETE' })
  } catch {
    await apiRequest(`/sales/invoices/${id}`, { method: 'DELETE' })
  }
}

export async function createCustomerReturnApi(
  ret: CustomerReturn
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/sales/returns', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('retc'),
      body: JSON.stringify({
        returnDate: toIsoDate(ret.date),
        orderId: uuidOrUndefined(ret.orderId),
        orderFolio: ret.orderFolio,
        invoiceId: uuidOrUndefined(ret.invoiceId),
        invoiceFolio: ret.invoiceFolio,
        clientName: ret.clientCompany || ret.clientName,
        warehouseId: uuidOrUndefined(ret.warehouseId),
        warehouseName: ret.warehouseName,
        reason: ret.reason,
        resolution: ret.resolution,
        currency: ret.currency,
        items: ret.items.map((it) => ({
          id: it.id,
          sku: it.sku,
          name: it.name,
          quantity: it.quantity,
          unitAmount: it.unitAmount,
          taxRate: parseTaxRateNum(it.taxRate),
          unitOfMeasure: it.unitOfMeasure,
          condition: it.condition,
          disposition: it.disposition,
        })),
        notes: ret.notes || undefined,
      }),
    })
  )
  return res?.id
}

export async function transitionCustomerReturnApi(
  id: string,
  payload: {
    action?: 'transition' | 'request_approval' | 'approve' | 'reject_approval'
    targetStatus?: CustomerReturnStatus
    note?: string
    creditNoteFolio?: string
  }
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/sales/returns/${id}/transition`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateCustomerReturnApi(
  id: string,
  notes: string
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/sales/returns/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ notes }),
  })
}

export async function deleteCustomerReturnApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/sales/returns/${id}`, { method: 'DELETE' })
}

// ============================================================================
// Compras (Requisiciones, Órdenes de Compra, Recepciones, CxP, Devoluciones)
// ============================================================================

export async function createRequisitionApi(
  reqItem: PurchaseRequisition
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/compras/requisitions', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('req'),
      body: JSON.stringify({
        folio: reqItem.folio,
        requestDate: toIsoDate(reqItem.date),
        requesterName: reqItem.requestedBy,
        departmentName: reqItem.department,
        warehouseId: uuidOrUndefined(reqItem.warehouseId),
        warehouseName: reqItem.warehouseName,
        priority: reqItem.priority,
        status: reqItem.status,
        neededBy: toIsoDate(reqItem.neededByDate),
        items: reqItem.items.map((it) => ({
          sku: it.sku,
          name: it.name,
          quantity: it.quantity,
          unitPrice: it.estimatedUnitCost,
        })),
        notes: reqItem.notes || undefined,
      }),
    })
  )
  return res?.id
}

export async function updateRequisitionStatusApi(
  id: string,
  status: 'Aprobada' | 'Rechazada'
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/compras/requisitions/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
}

export async function convertRequisitionToPoApi(
  reqId: string,
  params: { supplierName: string; warehouseId?: string; notes?: string }
): Promise<string | undefined> {
  if (!isApiSessionActive() || !isUuid(reqId)) return undefined
  const res = unwrapItem(
    await apiRequest<{ id?: string; purchaseOrder?: { id?: string } }>(
      `/compras/requisitions/${reqId}/convert-to-order`,
      {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('req2po'),
        body: JSON.stringify({
          supplierName: params.supplierName,
          warehouseId: uuidOrUndefined(params.warehouseId),
          notes: params.notes || undefined,
        }),
      }
    )
  )
  return res?.purchaseOrder?.id || res?.id
}

export async function deleteRequisitionApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/compras/requisitions/${id}`, { method: 'DELETE' })
}

function mapPurchaseOrderItemsToBackend(items: PurchaseOrder['items']) {
  return items.map((it) => ({
    sku: it.sku,
    name: it.name,
    quantity: it.quantity,
    unitPrice: it.unitCost,
    discountPct: 0,
    taxRate: parseTaxRateNum(it.taxRate),
    receivedQty: it.receivedQty,
  }))
}

export async function syncPurchaseOrdersDiffApi(
  prevPos: PurchaseOrder[],
  nextPos: PurchaseOrder[]
): Promise<Map<string, string>> {
  const createdIds = new Map<string, string>()
  if (!isApiSessionActive()) return createdIds

  const prevMap = new Map(prevPos.map((p) => [p.id, p]))
  const nextIds = new Set(nextPos.map((p) => p.id))

  for (const oldPo of prevPos) {
    if (!nextIds.has(oldPo.id) && isUuid(oldPo.id)) {
      await apiRequest(`/compras/orders/${oldPo.id}`, { method: 'DELETE' })
    }
  }

  for (const nextPo of nextPos) {
    const prevPo = prevMap.get(nextPo.id)
    if (!prevPo) {
      const created = unwrapItem(
        await apiRequest<{ id: string } | { data: { id: string } }>('/compras/orders', {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('oc'),
          body: JSON.stringify({
            folio: nextPo.folio,
            supplierName: nextPo.supplierCompany,
            warehouseId: uuidOrUndefined(nextPo.warehouseId),
            warehouseName: nextPo.warehouseName,
            orderDate: toIsoDate(nextPo.date),
            expectedDate: toIsoDate(nextPo.expectedDeliveryDate),
            status: mapPurchaseOrderStatusToBackend(nextPo.status),
            currency: nextPo.currency,
            items: mapPurchaseOrderItemsToBackend(nextPo.items),
            notes: nextPo.notes || undefined,
          }),
        })
      )
      if (created?.id) createdIds.set(nextPo.id, created.id)
    } else if (isUuid(nextPo.id) && JSON.stringify(prevPo) !== JSON.stringify(nextPo)) {
      if (prevPo.status !== nextPo.status) {
        await apiRequest(`/compras/orders/${nextPo.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: mapPurchaseOrderStatusToBackend(nextPo.status) }),
        })
      }
      await apiRequest(`/compras/orders/${nextPo.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          supplierName: nextPo.supplierCompany,
          warehouseId: uuidOrUndefined(nextPo.warehouseId),
          warehouseName: nextPo.warehouseName,
          expectedDate: toIsoDate(nextPo.expectedDeliveryDate),
          currency: nextPo.currency,
          items: mapPurchaseOrderItemsToBackend(nextPo.items),
          notes: nextPo.notes || undefined,
        }),
      })
    }
  }
  return createdIds
}

export async function deletePurchaseOrderApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/compras/orders/${id}`, { method: 'DELETE' })
}

export async function createSupplierBillApi(
  bill: BillPayable
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/compras/bills', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('bill'),
      body: JSON.stringify({
        folio: bill.folio,
        supplierName: bill.supplierCompany,
        issueDate: toIsoDate(bill.issueDate),
        dueDate: toIsoDate(bill.dueDate),
        status: bill.status,
        currency: bill.currency,
        paidAmount: bill.paidAmount,
        paymentMethod: bill.paymentMethod || 'Transferencia SPEI',
        items: [
          {
            name: `Factura proveedor ${bill.folio}`,
            quantity: 1,
            unitPrice: bill.subtotal,
            discountPct: 0,
            taxRate: bill.subtotal > 0 ? Math.round((bill.tax / bill.subtotal) * 100) : 16,
          },
        ],
      }),
    })
  )
  return res?.id
}

export async function createSupplierBillFromPoApi(
  po: PurchaseOrder
): Promise<string | undefined> {
  if (!isApiSessionActive() || !isUuid(po.id)) return undefined
  const res = unwrapItem(
    await apiRequest<{ id?: string; bill?: { id?: string } }>(
      `/compras/orders/${po.id}/convert-to-bill`,
      {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('po2bill'),
        body: JSON.stringify({}),
      }
    )
  )
  return res?.bill?.id || res?.id
}

export async function deleteSupplierBillApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  try {
    await apiRequest(`/finanzas/payables/${id}`, { method: 'DELETE' })
  } catch {
    await apiRequest(`/compras/bills/${id}`, { method: 'DELETE' })
  }
}

export async function createSupplierReturnApi(
  ret: SupplierReturn
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/compras/returns', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('retp'),
      body: JSON.stringify({
        returnDate: toIsoDate(ret.date),
        purchaseOrderId: uuidOrUndefined(ret.purchaseOrderId),
        billId: uuidOrUndefined(ret.billId),
        supplierName: ret.supplierCompany || ret.supplierName,
        warehouseId: uuidOrUndefined(ret.warehouseId),
        reason: ret.reason,
        resolution: ret.resolution,
        status: ret.status,
        currency: ret.currency,
        rmaSupplierCode: ret.rmaSupplierCode || undefined,
        creditNoteFolio: ret.creditNoteFolio || undefined,
        items: ret.items.map((it) => ({
          id: it.id,
          sku: it.sku,
          name: it.name,
          quantity: it.quantity,
          unitAmount: it.unitAmount,
          taxRate: parseTaxRateNum(it.taxRate),
          unitOfMeasure: it.unitOfMeasure,
          condition: it.condition,
          disposition: it.disposition,
        })),
        notes: ret.notes || undefined,
      }),
    })
  )
  return res?.id
}

export async function transitionSupplierReturnApi(
  id: string,
  payload: {
    action?: 'transition' | 'request_approval' | 'approve' | 'reject_approval'
    targetStatus?: SupplierReturnStatus
    note?: string
    creditNoteFolio?: string
    rmaSupplierCode?: string
  }
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/compras/returns/${id}/transition`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateSupplierReturnApi(
  id: string,
  payload: { notes?: string; rmaSupplierCode?: string }
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/compras/returns/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function deleteSupplierReturnApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/compras/returns/${id}`, { method: 'DELETE' })
}

// ============================================================================
// Operaciones (Inventario, Movimientos, Traslados, Entregas)
// ============================================================================

export async function createMovementApi(mov: StockMovement): Promise<void> {
  if (!isApiSessionActive()) return
  const warehouses = await fetchList<Record<string, unknown>>('/operaciones/warehouses')
  const products = await fetchList<Record<string, unknown>>('/sales/catalog')
  const matchedProd = products.find(
    (p) => String(p.sku || '').toLowerCase() === mov.sku.toLowerCase()
  )
  const matchedWh =
    warehouses.find(
      (w) =>
        String(w.name || '').toLowerCase() ===
        (mov.sourceWarehouse || mov.targetWarehouse || '').toLowerCase()
    ) || warehouses[0]
  if (!matchedProd?.id || !matchedWh?.id) return
  await apiRequest('/operaciones/movements', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('mov'),
    body: JSON.stringify({
      folio: mov.folio,
      movementDate: toIsoDate(mov.date),
      productId: String(matchedProd.id),
      sku: mov.sku,
      productName: mov.productName,
      warehouseId: String(matchedWh.id),
      movementType: mov.type,
      quantity: mov.quantity,
      referenceDoc: mov.referenceDoc || undefined,
      reason: mov.reason,
      applyInventory: false,
    }),
  })
}

export async function syncInventoryDiffApi(
  prevInv: InventoryItemLocation[],
  nextInv: InventoryItemLocation[]
): Promise<Map<string, string>> {
  const createdIds = new Map<string, string>()
  if (!isApiSessionActive()) return createdIds

  const prevMap = new Map(prevInv.map((i) => [i.id, i]))
  const nextIds = new Set(nextInv.map((i) => i.id))

  for (const oldItem of prevInv) {
    if (!nextIds.has(oldItem.id) && isUuid(oldItem.id)) {
      await apiRequest(`/operaciones/inventory/${oldItem.id}`, { method: 'DELETE' })
    }
  }

  for (const nextItem of nextInv) {
    const prevItem = prevMap.get(nextItem.id)
    if (!prevItem) {
      const created = unwrapItem(
        await apiRequest<{ id: string } | { data: { id: string } }>('/operaciones/inventory', {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('inv'),
          body: JSON.stringify({
            productId: nextItem.productId,
            sku: nextItem.sku,
            productName: nextItem.name,
            category: nextItem.category,
            warehouseId: nextItem.warehouseId,
            warehouseName: nextItem.warehouseName,
            stockQuantity: nextItem.stock,
            reservedQuantity: nextItem.reserved,
            inTransitQuantity: nextItem.inTransit,
            minStock: nextItem.minStock,
            thresholdSource: nextItem.thresholdSource || 'sku',
            unitCost: nextItem.cost,
            unitOfMeasure: nextItem.unitOfMeasure,
            locationBin: nextItem.locationBin,
          }),
        })
      )
      if (created?.id) createdIds.set(nextItem.id, created.id)
    } else if (isUuid(nextItem.id) && JSON.stringify(prevItem) !== JSON.stringify(nextItem)) {
      if (prevItem.minStock !== nextItem.minStock) {
        await apiRequest(`/operaciones/inventory/${nextItem.id}/threshold`, {
          method: 'PATCH',
          body: JSON.stringify({
            minStock: nextItem.minStock,
            thresholdSource: nextItem.thresholdSource || 'sku',
          }),
        })
      }
      await apiRequest(`/operaciones/inventory/${nextItem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          sku: nextItem.sku,
          productName: nextItem.name,
          category: nextItem.category,
          stockQuantity: nextItem.stock,
          reservedQuantity: nextItem.reserved,
          inTransitQuantity: nextItem.inTransit,
          unitCost: nextItem.cost,
          unitOfMeasure: nextItem.unitOfMeasure,
          locationBin: nextItem.locationBin,
        }),
      })
    }
  }
  return createdIds
}

export async function deleteInventoryItemApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/operaciones/inventory/${id}`, { method: 'DELETE' })
}

export async function syncTransfersDiffApi(
  prevList: InventoryTransfer[],
  nextList: InventoryTransfer[]
): Promise<Map<string, string>> {
  const createdIds = new Map<string, string>()
  if (!isApiSessionActive()) return createdIds

  const prevMap = new Map(prevList.map((t) => [t.id, t]))
  const nextIds = new Set(nextList.map((t) => t.id))

  for (const oldT of prevList) {
    if (!nextIds.has(oldT.id) && isUuid(oldT.id)) {
      await apiRequest(`/operaciones/transfers/${oldT.id}`, { method: 'DELETE' })
    }
  }

  for (const nextT of nextList) {
    const prevT = prevMap.get(nextT.id)
    if (!prevT) {
      const created = unwrapItem(
        await apiRequest<{ id: string } | { data: { id: string } }>('/operaciones/transfers', {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('trf'),
          body: JSON.stringify({
            folio: nextT.folio,
            transferDate: toIsoDate(nextT.date),
            expectedArrival: nextT.expectedArrival
              ? toIsoDate(nextT.expectedArrival)
              : undefined,
            fromWarehouseId: nextT.sourceWarehouseId,
            toWarehouseId: nextT.targetWarehouseId,
            mode: nextT.status === 'Completado' ? 'immediate' : 'in_transit',
            carrierOrMethod: nextT.carrierOrMethod,
            responsibleUser: nextT.responsibleUser,
            items: nextT.items.map((it) => ({
              inventoryItemId: it.inventoryItemId || undefined,
              productId: it.productId,
              sku: it.sku,
              name: it.name,
              unitOfMeasure: it.unitOfMeasure,
              quantity: it.quantity,
              unitCost: it.unitCost,
              sourceBin: it.sourceBin || undefined,
              targetBin: it.targetBin || undefined,
            })),
            notes: nextT.notes || undefined,
          }),
        })
      )
      if (created?.id) createdIds.set(nextT.id, created.id)
    } else if (isUuid(nextT.id) && prevT.status !== nextT.status) {
      if (nextT.status === 'Completado') {
        await apiRequest(`/operaciones/transfers/${nextT.id}/complete`, {
          method: 'POST',
          body: JSON.stringify({ note: nextT.notes || undefined }),
        })
      } else if (nextT.status === 'Cancelado') {
        await apiRequest(`/operaciones/transfers/${nextT.id}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ note: nextT.notes || undefined }),
        })
      }
    }
  }
  return createdIds
}

export async function deleteTransferApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/operaciones/transfers/${id}`, { method: 'DELETE' })
}

export async function syncShipmentsDiffApi(
  prevList: ShipmentDelivery[],
  nextList: ShipmentDelivery[]
): Promise<Map<string, string>> {
  const createdIds = new Map<string, string>()
  if (!isApiSessionActive()) return createdIds

  const prevMap = new Map(prevList.map((s) => [s.id, s]))
  const nextIds = new Set(nextList.map((s) => s.id))

  for (const oldS of prevList) {
    if (!nextIds.has(oldS.id) && isUuid(oldS.id)) {
      await apiRequest(`/operaciones/shipments/${oldS.id}`, { method: 'DELETE' })
    }
  }

  for (const nextS of nextList) {
    const prevS = prevMap.get(nextS.id)
    if (!prevS) {
      const created = unwrapItem(
        await apiRequest<{ id: string } | { data: { id: string } }>('/operaciones/shipments', {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('shp'),
          body: JSON.stringify({
            folio: nextS.folio,
            orderFolio: nextS.orderFolio,
            clientCompany: nextS.clientCompany,
            clientName: nextS.clientName,
            carrier: nextS.carrier,
            trackingNumber: nextS.trackingNumber || undefined,
            status: nextS.status,
            shippingDate: toIsoDate(nextS.shippingDate),
            estimatedDelivery: toIsoDate(nextS.estimatedDelivery),
            actualDeliveryDate: nextS.actualDeliveryDate
              ? toIsoDate(nextS.actualDeliveryDate)
              : undefined,
            address: nextS.address,
            packages: nextS.packages,
            notes: nextS.notes || undefined,
          }),
        })
      )
      if (created?.id) createdIds.set(nextS.id, created.id)
    } else if (isUuid(nextS.id) && JSON.stringify(prevS) !== JSON.stringify(nextS)) {
      if (prevS.status !== nextS.status) {
        await apiRequest(`/operaciones/shipments/${nextS.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: nextS.status,
            trackingNumber: nextS.trackingNumber || undefined,
            actualDeliveryDate: nextS.actualDeliveryDate
              ? toIsoDate(nextS.actualDeliveryDate)
              : undefined,
          }),
        })
      }
      await apiRequest(`/operaciones/shipments/${nextS.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          carrier: nextS.carrier,
          trackingNumber: nextS.trackingNumber || undefined,
          estimatedDelivery: toIsoDate(nextS.estimatedDelivery),
          address: nextS.address,
          packages: nextS.packages,
          notes: nextS.notes || undefined,
        }),
      })
    }
  }
  return createdIds
}

export async function deleteShipmentApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/operaciones/shipments/${id}`, { method: 'DELETE' })
}

// ============================================================================
// Finanzas & Gastos
// ============================================================================

export async function syncReceivablesDiffApi(
  prevList: InvoiceReceivable[],
  nextList: InvoiceReceivable[]
): Promise<Map<string, string>> {
  const createdIds = new Map<string, string>()
  if (!isApiSessionActive()) return createdIds

  const prevMap = new Map(prevList.map((r) => [r.id, r]))
  const nextIds = new Set(nextList.map((r) => r.id))

  for (const oldR of prevList) {
    if (!nextIds.has(oldR.id) && isUuid(oldR.id)) {
      await apiRequest(`/finanzas/receivables/${oldR.id}`, { method: 'DELETE' })
    }
  }

  for (const nextR of nextList) {
    const prevR = prevMap.get(nextR.id)
    if (!prevR) {
      const created = unwrapItem(
        await apiRequest<{ id: string } | { data: { id: string } }>('/finanzas/receivables', {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('cxc'),
          body: JSON.stringify({
            folio: nextR.folio,
            orderId: uuidOrUndefined(nextR.orderId),
            orderFolio: nextR.orderFolio,
            clientCompany: nextR.clientCompany,
            clientName: nextR.clientName,
            clientRfc: nextR.clientRfc || undefined,
            issueDate: toIsoDate(nextR.issueDate),
            dueDate: toIsoDate(nextR.dueDate),
            subtotal: nextR.subtotal,
            tax: nextR.tax,
            total: nextR.total,
            paidAmount: nextR.paidAmount,
            status: nextR.status,
            currency: nextR.currency,
            paymentMethod: nextR.paymentMethod || 'Transferencia SPEI',
            paymentTerms: nextR.paymentTerms || undefined,
            cfdiUse: nextR.cfdiUse || undefined,
            notes: nextR.notes || undefined,
          }),
        })
      )
      if (created?.id) createdIds.set(nextR.id, created.id)
    } else if (isUuid(nextR.id) && JSON.stringify(prevR) !== JSON.stringify(nextR)) {
      await apiRequest(`/finanzas/receivables/${nextR.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          dueDate: toIsoDate(nextR.dueDate),
          paidAmount: nextR.paidAmount,
          status: nextR.status,
          paymentMethod: nextR.paymentMethod,
          notes: nextR.notes || undefined,
        }),
      })
    }
  }
  return createdIds
}

export async function syncPayablesDiffApi(
  prevList: BillPayable[],
  nextList: BillPayable[]
): Promise<Map<string, string>> {
  const createdIds = new Map<string, string>()
  if (!isApiSessionActive()) return createdIds

  const prevMap = new Map(prevList.map((p) => [p.id, p]))
  const nextIds = new Set(nextList.map((p) => p.id))

  for (const oldP of prevList) {
    if (!nextIds.has(oldP.id) && isUuid(oldP.id)) {
      await apiRequest(`/finanzas/payables/${oldP.id}`, { method: 'DELETE' })
    }
  }

  for (const nextP of nextList) {
    const prevP = prevMap.get(nextP.id)
    if (!prevP) {
      const created = unwrapItem(
        await apiRequest<{ id: string } | { data: { id: string } }>('/finanzas/payables', {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('cxp'),
          body: JSON.stringify({
            folio: nextP.folio,
            purchaseOrderFolio: nextP.purchaseOrderFolio || undefined,
            supplierCompany: nextP.supplierCompany,
            supplierContact: nextP.supplierContact,
            issueDate: toIsoDate(nextP.issueDate),
            dueDate: toIsoDate(nextP.dueDate),
            subtotal: nextP.subtotal,
            tax: nextP.tax,
            total: nextP.total,
            paidAmount: nextP.paidAmount,
            status: nextP.status,
            currency: nextP.currency,
            paymentMethod: nextP.paymentMethod || 'Transferencia SPEI',
          }),
        })
      )
      if (created?.id) createdIds.set(nextP.id, created.id)
    } else if (isUuid(nextP.id) && JSON.stringify(prevP) !== JSON.stringify(nextP)) {
      await apiRequest(`/finanzas/payables/${nextP.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          dueDate: toIsoDate(nextP.dueDate),
          paidAmount: nextP.paidAmount,
          status: nextP.status,
          paymentMethod: nextP.paymentMethod,
        }),
      })
    }
  }
  return createdIds
}

export async function createTransactionApi(txn: PaymentTransaction): Promise<void> {
  if (!isApiSessionActive()) return
  await apiRequest('/finanzas/transactions', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('txn'),
    body: JSON.stringify({
      folio: txn.folio,
      transactionDate: toIsoDate(txn.date),
      type: txn.type,
      entityName: txn.entityName,
      reference: txn.reference,
      amount: txn.amount,
      method: txn.method,
      accountName: txn.account,
      applyToBankBalance: false,
    }),
  })
}

export async function updateBankAccountBalanceApi(
  accountId: string,
  nextBalance: number
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(accountId)) return
  await apiRequest(`/finanzas/bank-accounts/${accountId}`, {
    method: 'PATCH',
    body: JSON.stringify({ balance: nextBalance }),
  })
}

export async function updateBankAccountPackValuesApi(
  accountId: string,
  packCode: string,
  values: Record<string, string>
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(accountId)) return
  await apiRequest(`/finanzas/bank-accounts/${accountId}/pack-values`, {
    method: 'PATCH',
    body: JSON.stringify({ packCode, values }),
  })
}

export async function syncChartAccountsDiffApi(
  prevList: ChartAccount[],
  nextList: ChartAccount[]
): Promise<Map<string, string>> {
  const createdIds = new Map<string, string>()
  if (!isApiSessionActive()) return createdIds

  const prevMap = new Map(prevList.map((a) => [a.id, a]))
  const nextIds = new Set(nextList.map((a) => a.id))

  for (const oldA of prevList) {
    if (!nextIds.has(oldA.id) && isUuid(oldA.id)) {
      await apiRequest(`/finanzas/chart-accounts/${oldA.id}`, { method: 'DELETE' })
    }
  }

  for (const nextA of nextList) {
    const prevA = prevMap.get(nextA.id)
    if (!prevA) {
      const created = unwrapItem(
        await apiRequest<{ id: string } | { data: { id: string } }>(
          '/finanzas/chart-accounts',
          {
            method: 'POST',
            idempotencyKey: createIdempotencyKey('acc'),
            body: JSON.stringify({
              code: nextA.code,
              name: nextA.name,
              type: nextA.type,
              nature: nextA.nature,
              balance: nextA.balance,
              description: nextA.description || undefined,
              status: nextA.status,
            }),
          }
        )
      )
      if (created?.id) createdIds.set(nextA.id, created.id)
    } else if (isUuid(nextA.id) && JSON.stringify(prevA) !== JSON.stringify(nextA)) {
      await apiRequest(`/finanzas/chart-accounts/${nextA.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: nextA.code,
          name: nextA.name,
          type: nextA.type,
          nature: nextA.nature,
          balance: nextA.balance,
          description: nextA.description || undefined,
          status: nextA.status,
        }),
      })
    }
  }
  return createdIds
}

export async function deleteChartAccountApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/finanzas/chart-accounts/${id}`, { method: 'DELETE' })
}

export async function syncEbpPacksInstallStateApi(
  prevPacks: BankFormatPack[],
  nextPacks: BankFormatPack[]
): Promise<void> {
  if (!isApiSessionActive()) return
  const prevById = new Map(prevPacks.map((p) => [p.id, p]))
  for (const nextP of nextPacks) {
    const prevP = prevById.get(nextP.id)
    if (prevP && prevP.installed !== nextP.installed && isUuid(nextP.id)) {
      await apiRequest(
        `/finanzas/ebp/packs/${nextP.id}/${nextP.installed ? 'install' : 'uninstall'}`,
        { method: 'POST', body: JSON.stringify({}) }
      )
    }
  }
}

export async function createEbpBatchApi(
  batch: ElectronicPaymentBatch
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/finanzas/ebp/batches', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('ebp'),
      body: JSON.stringify({
        folio: batch.folio,
        batchType: batch.batchType,
        aggregationMode: batch.aggregationMode,
        packId: batch.packId || undefined,
        packName: batch.packName,
        packVersion: batch.packVersion,
        bankAccountId: batch.bankAccountId,
        currency: batch.currency,
        sourceRefId: batch.sourceRefId || undefined,
        sourceFolio: batch.sourceFolio,
        executionDate: toIsoDate(batch.executionDate),
        status: batch.status === 'Aplicado en banco' ? 'Archivo generado' : 'Validado',
        generatedFilename: batch.generatedFilename,
        generatedContent: batch.generatedContent,
        encoding: batch.encoding,
        lines: batch.lines,
      }),
    })
  )
  return res?.id
}

export async function applyEbpBatchApi(batchId: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(batchId)) return
  await apiRequest(`/finanzas/ebp/batches/${batchId}/apply`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('ebpapply'),
    body: JSON.stringify({}),
  })
}

export async function deleteEbpBatchApi(batchId: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(batchId)) return
  await apiRequest(`/finanzas/ebp/batches/${batchId}`, { method: 'DELETE' })
}

export async function createExpenseApi(
  exp: ExpenseRecord
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const res = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/gastos/expenses', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('gas'),
      body: JSON.stringify({
        folio: exp.folio,
        expenseDate: toIsoDate(exp.date),
        category: exp.category,
        companyCategory: exp.companyCategory,
        expenseNature: exp.expenseNature,
        costBehavior: exp.costBehavior || 'Fijo',
        departmentId: uuidOrUndefined(exp.departmentId),
        departmentName: exp.departmentName || undefined,
        costCenter: exp.costCenter || undefined,
        locationId: uuidOrUndefined(exp.locationId),
        locationName: exp.locationName || undefined,
        accountCode: exp.accountCode || undefined,
        accountName: exp.accountName || undefined,
        bankAccountName: exp.bankAccountName || undefined,
        description: exp.description.length >= 2 ? exp.description : `${exp.category} registrado`,
        beneficiary: exp.beneficiary.length >= 2 ? exp.beneficiary : 'Beneficiario general',
        amount: Math.max(0.01, exp.amount),
        tax: Math.max(0, exp.tax),
        paymentMethod: exp.paymentMethod,
        referenceDoc: exp.referenceDoc || undefined,
        issuerRfc: exp.issuerRfc || undefined,
        isRecurring: exp.isRecurring,
        recurrenceId: uuidOrUndefined(exp.recurrenceId),
      }),
    })
  )
  return res?.id
}

export async function updateExpenseApi(exp: ExpenseRecord): Promise<void> {
  if (!isApiSessionActive() || !isUuid(exp.id)) return
  await apiRequest(`/gastos/expenses/${exp.id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      expenseDate: toIsoDate(exp.date),
      category: exp.category,
      companyCategory: exp.companyCategory,
      expenseNature: exp.expenseNature,
      costBehavior: exp.costBehavior,
      departmentId: uuidOrUndefined(exp.departmentId),
      departmentName: exp.departmentName || undefined,
      costCenter: exp.costCenter || undefined,
      locationId: uuidOrUndefined(exp.locationId),
      locationName: exp.locationName || undefined,
      accountCode: exp.accountCode || undefined,
      accountName: exp.accountName || undefined,
      bankAccountName: exp.bankAccountName || undefined,
      description: exp.description,
      beneficiary: exp.beneficiary,
      amount: exp.amount,
      tax: exp.tax,
      paymentMethod: exp.paymentMethod,
      referenceDoc: exp.referenceDoc || undefined,
      issuerRfc: exp.issuerRfc || undefined,
    }),
  })
}

export async function transitionExpenseStatusApi(
  id: string,
  status: ExpenseStatus,
  payMeta?: { paymentMethod?: string; referenceDoc?: string }
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  if (status === 'Aprobado') {
    await apiRequest(`/gastos/expenses/${id}/approve`, { method: 'POST', body: JSON.stringify({}) })
  } else if (status === 'Pagado') {
    await apiRequest(`/gastos/expenses/${id}/pay`, {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('gaspay'),
      body: JSON.stringify(payMeta || {}),
    })
  } else if (status === 'Cancelado') {
    await apiRequest(`/gastos/expenses/${id}/cancel`, { method: 'POST', body: JSON.stringify({}) })
  }
}

export async function deleteExpenseApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/gastos/expenses/${id}`, { method: 'DELETE' })
}

export async function saveExpenseBudgetApi(
  budget: ExpenseBudgetRule,
  isExisting: boolean
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  if (isExisting && isUuid(budget.id)) {
    await apiRequest(`/gastos/budgets/${budget.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        nature: budget.nature,
        category: budget.category || undefined,
        departmentName: budget.departmentName || undefined,
        monthlyLimit: budget.monthlyLimit,
        warningThresholdPct: budget.warningThresholdPct,
        criticalThresholdPct: budget.criticalThresholdPct,
        alertsEnabled: budget.alertsEnabled,
        active: budget.active,
      }),
    })
    return budget.id
  }
  const created = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/gastos/budgets', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('bgt'),
      body: JSON.stringify({
        nature: budget.nature,
        category: budget.category || undefined,
        departmentName: budget.departmentName || undefined,
        monthlyLimit: budget.monthlyLimit,
        warningThresholdPct: budget.warningThresholdPct,
        criticalThresholdPct: budget.criticalThresholdPct,
        alertsEnabled: budget.alertsEnabled,
        active: budget.active,
      }),
    })
  )
  return created?.id
}

export async function createRecurringExpenseApi(
  tpl: RecurringExpenseTemplate
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const created = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/gastos/recurring', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('rec'),
      body: JSON.stringify({
        title: tpl.title,
        nature: tpl.nature,
        category: tpl.category,
        costBehavior: tpl.costBehavior,
        beneficiary: tpl.beneficiary,
        description: tpl.description,
        amount: tpl.amount,
        hasTax: tpl.hasTax,
        paymentMethod: tpl.paymentMethod,
        bankAccountId: uuidOrUndefined(tpl.bankAccountId),
        bankAccountName: tpl.bankAccountName || undefined,
        departmentId: uuidOrUndefined(tpl.departmentId),
        departmentName: tpl.departmentName || undefined,
        costCenter: tpl.costCenter || undefined,
        locationId: uuidOrUndefined(tpl.locationId),
        locationName: tpl.locationName || undefined,
        accountCode: tpl.accountCode || undefined,
        accountName: tpl.accountName || undefined,
        frequency: tpl.frequency,
        nextRunDate: toIsoDate(tpl.nextRunDate),
        active: tpl.active,
      }),
    })
  )
  return created?.id
}

export async function updateRecurringExpenseApi(
  id: string,
  patch: Partial<RecurringExpenseTemplate>
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/gastos/recurring/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      title: patch.title,
      nature: patch.nature,
      category: patch.category,
      costBehavior: patch.costBehavior,
      beneficiary: patch.beneficiary,
      description: patch.description,
      amount: patch.amount,
      hasTax: patch.hasTax,
      paymentMethod: patch.paymentMethod,
      bankAccountId: uuidOrUndefined(patch.bankAccountId),
      bankAccountName: patch.bankAccountName,
      departmentId: uuidOrUndefined(patch.departmentId),
      departmentName: patch.departmentName,
      costCenter: patch.costCenter,
      locationId: uuidOrUndefined(patch.locationId),
      locationName: patch.locationName,
      accountCode: patch.accountCode,
      accountName: patch.accountName,
      frequency: patch.frequency,
      nextRunDate: patch.nextRunDate ? toIsoDate(patch.nextRunDate) : undefined,
      active: patch.active,
    }),
  })
}

export async function deleteRecurringExpenseApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/gastos/recurring/${id}`, { method: 'DELETE' })
}

export async function runRecurringExpenseApi(
  id: string,
  runDate?: string
): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/gastos/recurring/${id}/run`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('recrun'),
    body: JSON.stringify(runDate ? { runDate: toIsoDate(runDate) } : {}),
  })
}

// ============================================================================
// Administración (Subsidiarias, Departamentos, Ubicaciones, Flujos Devolución)
// ============================================================================

export async function createSubsidiaryApi(
  sub: SubsidiaryRecord
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const created = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/empresas', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('sub'),
      body: JSON.stringify({
        code: sub.code,
        legalName: sub.legalName,
        tradeName: sub.name,
        taxId: sub.taxId,
        country: sub.country,
        currency: sub.currency === 'USD' ? 'USD' : 'MXN',
        status: sub.active ? 'Activa' : 'Inactiva',
        isHeadquarters: Boolean(sub.isHolding),
      }),
    })
  )
  return created?.id
}

export async function syncSubsidiariesDiffApi(
  prevList: SubsidiaryRecord[],
  nextList: SubsidiaryRecord[]
): Promise<void> {
  if (!isApiSessionActive()) return
  const prevMap = new Map(prevList.map((s) => [s.id, s]))
  for (const nextS of nextList) {
    const prevS = prevMap.get(nextS.id)
    if (prevS && isUuid(nextS.id) && JSON.stringify(prevS) !== JSON.stringify(nextS)) {
      await apiRequest(`/empresas/${nextS.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: nextS.code,
          legalName: nextS.legalName,
          tradeName: nextS.name,
          taxId: nextS.taxId,
          country: nextS.country,
          currency: nextS.currency === 'USD' ? 'USD' : 'MXN',
          status: nextS.active ? 'Activa' : 'Inactiva',
          isHeadquarters: Boolean(nextS.isHolding),
        }),
      })
    }
  }
}

export async function deleteSubsidiaryApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/empresas/${id}`, { method: 'DELETE' })
}

export async function createDepartmentApi(
  dep: DepartmentRecord
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const created = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/admin/departments', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('dep'),
      body: JSON.stringify({
        code: dep.code,
        name: dep.name,
        costCenter: dep.costCenter || 'CC-100',
        leader: dep.leader || 'Sin asignar',
        subsidiaryId: uuidOrUndefined(dep.subsidiaryIds?.[0]),
        status: dep.active ? 'Activo' : 'Inactivo',
      }),
    })
  )
  return created?.id
}

export async function syncDepartmentsDiffApi(
  prevList: DepartmentRecord[],
  nextList: DepartmentRecord[]
): Promise<void> {
  if (!isApiSessionActive()) return
  const prevMap = new Map(prevList.map((d) => [d.id, d]))
  for (const nextD of nextList) {
    const prevD = prevMap.get(nextD.id)
    if (prevD && isUuid(nextD.id) && JSON.stringify(prevD) !== JSON.stringify(nextD)) {
      await apiRequest(`/admin/departments/${nextD.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: nextD.code,
          name: nextD.name,
          costCenter: nextD.costCenter || 'CC-100',
          leader: nextD.leader || 'Sin asignar',
          subsidiaryId: uuidOrUndefined(nextD.subsidiaryIds?.[0]),
          status: nextD.active ? 'Activo' : 'Inactivo',
        }),
      })
    }
  }
}

export async function deleteDepartmentApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/admin/departments/${id}`, { method: 'DELETE' })
}

export async function createLocationApi(
  loc: PhysicalLocationRecord
): Promise<string | undefined> {
  if (!isApiSessionActive()) return undefined
  const created = unwrapItem(
    await apiRequest<{ id: string } | { data: { id: string } }>('/admin/locations', {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('loc'),
      body: JSON.stringify({
        code: loc.code,
        name: loc.name,
        type: mapLocationTypeToBackend(loc.type),
        city: loc.city,
        state: loc.state,
        address: loc.address,
        subsidiaryId: uuidOrUndefined(loc.subsidiaryIds?.[0]),
        status: loc.active ? 'Activa' : 'Inactiva',
      }),
    })
  )
  return created?.id
}

export async function syncLocationsDiffApi(
  prevList: PhysicalLocationRecord[],
  nextList: PhysicalLocationRecord[]
): Promise<void> {
  if (!isApiSessionActive()) return
  const prevMap = new Map(prevList.map((l) => [l.id, l]))
  for (const nextL of nextList) {
    const prevL = prevMap.get(nextL.id)
    if (prevL && isUuid(nextL.id) && JSON.stringify(prevL) !== JSON.stringify(nextL)) {
      await apiRequest(`/admin/locations/${nextL.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: nextL.code,
          name: nextL.name,
          type: mapLocationTypeToBackend(nextL.type),
          city: nextL.city,
          state: nextL.state,
          address: nextL.address,
          subsidiaryId: uuidOrUndefined(nextL.subsidiaryIds?.[0]),
          status: nextL.active ? 'Activa' : 'Inactiva',
        }),
      })
    }
  }
}

export async function deleteLocationApi(id: string): Promise<void> {
  if (!isApiSessionActive() || !isUuid(id)) return
  await apiRequest(`/admin/locations/${id}`, { method: 'DELETE' })
}

export async function updateReturnWorkflowsApi(
  settings: ReturnWorkflowsSettings
): Promise<void> {
  if (!isApiSessionActive()) return
  await apiRequest('/admin/return-workflows', {
    method: 'PUT',
    body: JSON.stringify({
      customer: {
        initialStatus: settings.customer.initialStatus,
        preventDeleteAfterSettlement: settings.customer.preventDeleteAfterSettlement,
        steps: settings.customer.steps,
      },
      supplier: {
        initialStatus: settings.supplier.initialStatus,
        preventDeleteAfterSettlement: settings.supplier.preventDeleteAfterSettlement,
        steps: settings.supplier.steps,
      },
    }),
  })
}
