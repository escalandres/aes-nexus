import { apiRequest, createIdempotencyKey } from './apiClient'
import { getInMemoryAuthToken } from './authService'
import { generateClientAvatar, type ClientAddress } from './clientService'
import type { CrmActivity, CrmActivityStatus, Opportunity } from '../data/dashboard'
import type { EmployeeRecord, EmployeeStatus } from '../data/employees'
import type { PayrollRunRecord } from '../data/payroll'
import type { ItemCategory, ProductServiceItem, TaxRate, UnitOfMeasure } from '../data/products'
import type { OrderStatus, Quote, QuoteStatus, SalesLineItem, SalesOrder } from '../data/sales'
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
import type { PurchaseRequisition, RequisitionPriority, RequisitionStatus } from '../data/purchases'
import type {
  CustomerReturn,
  CustomerReturnResolution,
  CustomerReturnStatus,
  ReturnDisposition,
  ReturnItemCondition,
  ReturnLineItem,
  ReturnReason,
  ReturnWorkflowsSettings,
  SupplierReturn,
  SupplierReturnResolution,
  SupplierReturnStatus,
} from '../data/returns'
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
  BankFormatPack,
  EbpCurrency,
  ElectronicPaymentBatch,
  SupplierBankAccount,
} from '../data/ebp'
import type {
  DepartmentRecord,
  LocationType,
  PhysicalLocationRecord,
  SubsidiaryRecord,
} from '../components/AdministrationSection'
import {
  deriveCapabilitiesFromSectionPermissions,
  ensureStandardRolesPresent,
  getSectionApiEndpoint,
  levelAllowsHttpMethod,
  type CommercialCategory,
  type CommercialIntegrationRecord,
  type CommercialSyncInterval,
  type ExternalApiAction,
  type ExternalApiResource,
  type ExternalIntegrationLog,
  type ExternalIntegrationRecord,
  type ExternalSystemType,
  type RoleBuiltInKey,
  type RoleDefinition,
  type RoleSectionPermissions,
  type WorkspaceUserRecord,
} from '../data/settings'

export interface SupplierSubsidiaryAssignment {
  subsidiaryId: string
  isPrimary: boolean
  localTaxId?: string | null
  currency?: string | null
  paymentTerms?: string | null
  notes?: string | null
}

export interface DirectoryApiRecord {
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
  currency?: string
  paymentTerms?: string
  city?: string
  state?: string
  country?: string
  notes?: string
  subsidiaryId?: string
  subsidiaryName?: string
  additionalSubsidiaryIds?: string[]
  subsidiaryAssignments?: SupplierSubsidiaryAssignment[]
  addresses?: ClientAddress[]
  bankName?: string
  clabe?: string
  accountNumber?: string
  defaultReference?: string
  bankPackValues?: Record<string, Record<string, string>>
  bankAccounts?: SupplierBankAccount[]
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SHORT_MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function parseIsoCurrency(raw: unknown, fallback = 'MXN'): string {
  const code = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
  return /^[A-Z]{3}$/.test(code) ? code : fallback
}

export function isApiAuthenticated(): boolean {
  return Boolean(getInMemoryAuthToken())
}

export function isUuid(value?: string | null): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim())
}

export function uuidOrUndefined(value?: string | null): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return UUID_RE.test(trimmed) ? trimmed : undefined
}

export function uuidArray(values?: Array<string | null | undefined>): string[] | undefined {
  if (!Array.isArray(values)) return undefined
  const valid = values.map((v) => uuidOrUndefined(v)).filter((v): v is string => Boolean(v))
  return valid
}

function formatLocalIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function toIsoDate(raw?: string | null, fallbackToday = true): string {
  const now = new Date()
  const todayIso = formatLocalIsoDate(now)
  if (!raw || !raw.trim()) return fallbackToday ? todayIso : ''
  const v = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)

  const dmyMatch = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0')
    const month = dmyMatch[2].padStart(2, '0')
    return `${dmyMatch[3]}-${month}-${day}`
  }

  const lower = v.toLowerCase()
  if (lower === 'hoy' || lower === 'ahora') return todayIso
  if (lower === 'ayer') {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
    return formatLocalIsoDate(d)
  }

  // Matches "05 nov 2026" or "12 nov"
  const esMatch = lower.match(/^(\d{1,2})\s+([a-záéíóú]{3})(?:\s+(\d{4}))?/)
  if (esMatch) {
    const day = esMatch[1].padStart(2, '0')
    const monthIdx = SHORT_MONTHS_ES.indexOf(esMatch[2])
    const year = esMatch[3] || String(now.getFullYear())
    if (monthIdx >= 0) {
      return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${day}`
    }
  }

  const parsed = new Date(v)
  if (!Number.isNaN(parsed.getTime())) {
    return formatLocalIsoDate(parsed)
  }
  return fallbackToday ? todayIso : ''
}

export function fromIsoToShortDate(raw?: string | null): string {
  if (!raw || !raw.trim()) return ''
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return raw.trim()
  const monthIdx = Number(m[2]) - 1
  const monthLabel = SHORT_MONTHS_ES[monthIdx] || m[2]
  return `${m[3]} ${monthLabel} ${m[1]}`
}

export function parseTaxRateNum(rate?: TaxRate | number | string | null): number {
  if (typeof rate === 'number' && Number.isFinite(rate)) return rate
  if (!rate) return 16
  const s = String(rate).trim()
  if (s === 'Exento' || s === '0%' || s === '0') return 0
  if (s === '8%' || s === '8') return 8
  const parsed = Number.parseFloat(s.replace('%', ''))
  return Number.isFinite(parsed) ? parsed : 16
}

export function formatTaxRateStr(rate?: number | string | null): '16%' | '8%' | '0%' {
  const num = parseTaxRateNum(rate)
  if (num === 8) return '8%'
  if (num === 0) return '0%'
  return '16%'
}

export function formatFullTaxRateStr(rate?: number | string | null): TaxRate {
  const num = parseTaxRateNum(rate)
  if (num === 8) return '8%'
  if (num === 0) return '0%'
  return '16%'
}

function unwrapList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[]
  if (res && typeof res === 'object' && Array.isArray((res as { data?: unknown }).data)) {
    return (res as { data: T[] }).data
  }
  return []
}

function unwrapEntity<T>(res: unknown): T {
  if (res && typeof res === 'object' && 'data' in (res as Record<string, unknown>)) {
    const inner = (res as { data?: unknown }).data
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      return inner as T
    }
  }
  return res as T
}

function makeInitials(name?: string, fallback = 'NX'): string {
  const clean = (name || '').trim()
  if (!clean) return fallback
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  return clean.slice(0, 2).toUpperCase()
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
  return 'Hardware'
}

const VALID_UNITS: UnitOfMeasure[] = ['Pza', 'Hrs', 'Servicio', 'Mes', 'Licencia', 'Paquete']
function normalizeUnit(unit?: string | null): UnitOfMeasure {
  if (unit && (VALID_UNITS as string[]).includes(unit)) return unit as UnitOfMeasure
  return 'Pza'
}

function mapBackendLineItems(items: unknown): SalesLineItem[] {
  if (!Array.isArray(items)) return []
  return items.map((raw, idx) => {
    const r = raw as Record<string, unknown>
    const qty = Number(r.quantity) || 1
    const unitPrice = Number(r.unitPrice) || 0
    const taxNum = typeof r.taxRate === 'number' ? r.taxRate : parseTaxRateNum(r.taxRate as string)
    const sub = typeof r.lineSubtotal === 'number' ? r.lineSubtotal : qty * unitPrice
    const tax = typeof r.lineTax === 'number' ? r.lineTax : sub * (taxNum / 100)
    const tot = typeof r.lineTotal === 'number' ? r.lineTotal : sub + tax
    return {
      id: typeof r.id === 'string' ? r.id : `li_${idx}_${Date.now()}`,
      itemId: typeof r.productId === 'string' ? r.productId : undefined,
      sku: typeof r.sku === 'string' ? r.sku : '',
      name: String(r.name || 'Partida'),
      type: 'product',
      quantity: qty,
      unitPrice,
      taxRate: formatFullTaxRateStr(taxNum),
      unitOfMeasure: typeof r.unitOfMeasure === 'string' ? r.unitOfMeasure : 'Pza',
      subtotal: sub,
      taxAmount: tax,
      total: tot,
    }
  })
}

function toBackendLineItems(items: SalesLineItem[]) {
  return items.map((li) => ({
    productId: uuidOrUndefined(li.itemId),
    sku: li.sku?.trim() || undefined,
    name: li.name.trim() || 'Concepto',
    quantity: Math.max(0.01, Number(li.quantity) || 1),
    unitPrice: Math.max(0, Number(li.unitPrice) || 0),
    discountPct: 0,
    taxRate: parseTaxRateNum(li.taxRate),
  }))
}

function mapPoStatusFromBackend(status?: string | null): PurchaseOrderStatus {
  if (status === 'Parcial') return 'Recepción parcial'
  if (status === 'Borrador' || status === 'Emitida' || status === 'Recibida' || status === 'Cancelada') {
    return status
  }
  return 'Emitida'
}

function mapPoStatusToBackend(status?: string | null): 'Borrador' | 'Emitida' | 'Aprobada' | 'Parcial' | 'Recibida' | 'Cancelada' {
  if (status === 'Recepción parcial' || status === 'Parcial') return 'Parcial'
  if (status === 'Borrador' || status === 'Emitida' || status === 'Aprobada' || status === 'Recibida' || status === 'Cancelada') {
    return status
  }
  return 'Emitida'
}

function mapLocationTypeFromBackend(type?: string | null): LocationType {
  if (type === 'Oficina') return 'Oficina corporativa'
  if (type === 'Almacén') return 'Almacén / Bodega'
  if (type === 'Centro de distribución') return 'Taller / Operación'
  if (type === 'Sucursal') return 'Sucursal'
  return 'Oficina corporativa'
}

function mapLocationTypeToBackend(
  type?: LocationType | string | null
): 'Oficina' | 'Sucursal' | 'Almacén' | 'Centro de distribución' {
  if (type === 'Oficina corporativa' || type === 'Oficina') return 'Oficina'
  if (type === 'Almacén / Bodega' || type === 'Almacén') return 'Almacén'
  if (type === 'Taller / Operación' || type === 'Centro de distribución') return 'Centro de distribución'
  return 'Sucursal'
}

function mapEmployeeStatusFromBackend(status?: string | null): EmployeeStatus {
  if (status === 'Vacaciones' || status === 'En licencia') return 'En licencia'
  if (status === 'Inactivo') return 'Inactivo'
  return 'Activo'
}

function mapEmployeeStatusToBackend(status?: string | null): 'Activo' | 'Inactivo' | 'Vacaciones' {
  if (status === 'En licencia' || status === 'Vacaciones') return 'Vacaciones'
  if (status === 'Inactivo') return 'Inactivo'
  return 'Activo'
}

export interface HydratedWorkspaceData {
  clients?: DirectoryApiRecord[]
  suppliers?: DirectoryApiRecord[]
  opportunities?: Opportunity[]
  activities?: CrmActivity[]
  employees?: EmployeeRecord[]
  payrollRuns?: PayrollRunRecord[]
  products?: ProductServiceItem[]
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
  receivables?: InvoiceReceivable[]
  payables?: BillPayable[]
  transactions?: PaymentTransaction[]
  chartAccounts?: ChartAccount[]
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

export interface HydrationContext {
  existingSuppliers?: DirectoryApiRecord[]
  existingEmployees?: EmployeeRecord[]
  existingSubsidiaries?: SubsidiaryRecord[]
  existingDepartments?: DepartmentRecord[]
  existingLocations?: PhysicalLocationRecord[]
}

export async function hydrateErpWorkspaceFromApi(
  ctx: HydrationContext = {}
): Promise<HydratedWorkspaceData> {
  if (!isApiAuthenticated()) return {}

  const requests = [
    apiRequest<unknown>('/crm/customers?page=1&pageSize=200'),
    apiRequest<unknown>('/crm/vendors?page=1&pageSize=200'),
    apiRequest<unknown>('/crm/supplier-bank-accounts?page=1&pageSize=200'),
    apiRequest<unknown>('/crm/opportunities?page=1&pageSize=200'),
    apiRequest<unknown>('/crm/activities?page=1&pageSize=200'),
    apiRequest<unknown>('/empleados?page=1&pageSize=200'),
    apiRequest<unknown>('/crm/payroll?page=1&pageSize=200'),
    apiRequest<unknown>('/sales/catalog?page=1&pageSize=200'),
    apiRequest<unknown>('/sales/quotes?page=1&pageSize=200'),
    apiRequest<unknown>('/sales/orders?page=1&pageSize=200'),
    apiRequest<unknown>('/sales/returns?page=1&pageSize=200'),
    apiRequest<unknown>('/compras/requisitions?page=1&pageSize=200'),
    apiRequest<unknown>('/compras/orders?page=1&pageSize=200'),
    apiRequest<unknown>('/compras/returns?page=1&pageSize=200'),
    apiRequest<unknown>('/operaciones/warehouses?page=1&pageSize=200'),
    apiRequest<unknown>('/operaciones/inventory?page=1&pageSize=200'),
    apiRequest<unknown>('/operaciones/movements?page=1&pageSize=200'),
    apiRequest<unknown>('/operaciones/transfers?page=1&pageSize=200'),
    apiRequest<unknown>('/operaciones/shipments?page=1&pageSize=200'),
    apiRequest<unknown>('/finanzas/bank-accounts?page=1&pageSize=200'),
    apiRequest<unknown>('/finanzas/receivables?page=1&pageSize=200'),
    apiRequest<unknown>('/finanzas/payables?page=1&pageSize=200'),
    apiRequest<unknown>('/finanzas/transactions?page=1&pageSize=200'),
    apiRequest<unknown>('/finanzas/chart-accounts?page=1&pageSize=200'),
    apiRequest<unknown>('/finanzas/ebp/packs?page=1&pageSize=200'),
    apiRequest<unknown>('/finanzas/ebp/batches?page=1&pageSize=200'),
    apiRequest<unknown>('/gastos/expenses?page=1&pageSize=200'),
    apiRequest<unknown>('/gastos/budgets?page=1&pageSize=200'),
    apiRequest<unknown>('/gastos/recurring?page=1&pageSize=200'),
    apiRequest<unknown>('/empresas?page=1&pageSize=200'),
    apiRequest<unknown>('/admin/departments?page=1&pageSize=200'),
    apiRequest<unknown>('/admin/locations?page=1&pageSize=200'),
    apiRequest<unknown>('/admin/return-workflows'),
  ] as const

  const results = await Promise.allSettled(requests)
  const val = <T>(idx: number): T[] | null => {
    const r = results[idx]
    if (!r || r.status !== 'fulfilled') return null
    return unwrapList<T>(r.value)
  }

  const out: HydratedWorkspaceData = {}

  // Subsidiaries, Departments, Locations (resolve names for cross-links first)
  const rawSubs = val<Record<string, unknown>>(29)
  const existingSubByCode = new Map((ctx.existingSubsidiaries || []).map((s) => [s.code, s]))
  const subNameById = new Map<string, string>()
  ;(ctx.existingSubsidiaries || []).forEach((s) => {
    subNameById.set(s.id, s.name)
  })
  if (rawSubs && rawSubs.length > 0) {
    const mappedSubs: SubsidiaryRecord[] = rawSubs.map((s) => {
      const id = String(s.id)
      const code = String(s.code || '')
      const name = String(s.tradeName || s.legalName || '')
      subNameById.set(id, name)
      const prev = existingSubByCode.get(code)
      return {
        id,
        code,
        name,
        legalName: String(s.legalName || s.tradeName || ''),
        taxId: String(s.taxId || ''),
        country: String(s.country || 'México'),
        currency: String(s.currency || 'MXN'),
        legalRep: prev?.legalRep,
        fiscalAddress: prev?.fiscalAddress,
        isHolding: Boolean(s.isHeadquarters),
        parentSubsidiaryId:
          typeof s.parentSubsidiaryId === 'string' && s.parentSubsidiaryId
            ? s.parentSubsidiaryId
            : null,
        active: s.status !== 'Inactiva',
      }
    })
    const matrizSub =
      mappedSubs.find((s) => s.code.trim().toUpperCase() === 'MATRIZ') ||
      mappedSubs.find((s) => s.isHolding) ||
      mappedSubs[0]
    out.subsidiaries = mappedSubs
      .map((s) => {
        const isHq = Boolean(matrizSub && s.id === matrizSub.id)
        return {
          ...s,
          isHolding: isHq,
          parentSubsidiaryId: isHq ? null : s.parentSubsidiaryId || matrizSub?.id || null,
        }
      })
      .sort((a, b) => (a.isHolding === b.isHolding ? 0 : a.isHolding ? -1 : 1))
  }

  const rawDeps = val<Record<string, unknown>>(30)
  const existingDepByCode = new Map((ctx.existingDepartments || []).map((d) => [d.code, d]))
  const depNameById = new Map<string, string>()
  if (rawDeps && rawDeps.length > 0) {
    out.departments = rawDeps.map((d) => {
      const id = String(d.id)
      const name = String(d.name || '')
      const code = String(d.code || '')
      depNameById.set(id, name)
      const prev = existingDepByCode.get(code)
      const linkedFromSubs = (rawSubs || [])
        .filter((s) => Array.isArray(s.linkedDepartmentIds) && s.linkedDepartmentIds.includes(id))
        .map((s) => String(s.id))
      const subId = typeof d.subsidiaryId === 'string' && d.subsidiaryId ? d.subsidiaryId : undefined
      const subsidiaryIds = Array.from(new Set([...(subId ? [subId] : []), ...linkedFromSubs]))
      return {
        id,
        code,
        name,
        leader: String(d.leader || ''),
        costCenter: typeof d.costCenter === 'string' ? d.costCenter : undefined,
        description: prev?.description,
        subsidiaryIds,
        active: d.status !== 'Inactivo',
      }
    })
  }

  const rawLocs = val<Record<string, unknown>>(31)
  const existingLocByCode = new Map((ctx.existingLocations || []).map((l) => [l.code, l]))
  const locNameById = new Map<string, string>()
  if (rawLocs && rawLocs.length > 0) {
    out.locations = rawLocs.map((l) => {
      const id = String(l.id)
      const name = String(l.name || '')
      const code = String(l.code || '')
      locNameById.set(id, name)
      const prev = existingLocByCode.get(code)
      const linkedFromSubs = (rawSubs || [])
        .filter((s) => Array.isArray(s.linkedLocationIds) && s.linkedLocationIds.includes(id))
        .map((s) => String(s.id))
      const subId = typeof l.subsidiaryId === 'string' && l.subsidiaryId ? l.subsidiaryId : undefined
      const subsidiaryIds = Array.from(new Set([...(subId ? [subId] : []), ...linkedFromSubs]))
      return {
        id,
        code,
        name,
        type: mapLocationTypeFromBackend(l.type as string),
        address: String(l.address || ''),
        city: String(l.city || ''),
        state: String(l.state || ''),
        country: prev?.country || 'México',
        manager: prev?.manager,
        subsidiaryIds,
        active: l.status !== 'Inactiva',
      }
    })
  }

  // Return workflows
  const wfRes = results[32]
  if (wfRes && wfRes.status === 'fulfilled' && wfRes.value && typeof wfRes.value === 'object') {
    const body = unwrapEntity<Record<string, unknown>>(wfRes.value)
    if (body.customer && body.supplier) {
      out.returnWorkflows = body as unknown as ReturnWorkflowsSettings
    }
  }

  // CRM Clients
  const rawClients = val<Record<string, unknown>>(0)
  if (rawClients && rawClients.length > 0) {
    out.clients = rawClients.map((c) => {
      const name = String(c.name || '')
      const company = String(c.company || name)
      const { initials, color } = generateClientAvatar(name, company)
      const addresses = Array.isArray(c.addresses) ? (c.addresses as ClientAddress[]) : []
      return {
        id: String(c.id),
        clientCode: typeof c.clientCode === 'string' ? c.clientCode : undefined,
        name,
        company,
        email: String(c.email || ''),
        phone: String(c.phone || 'Sin teléfono'),
        status: String(c.status || 'Activo'),
        lastActivity: 'Sincronizado',
        initials,
        color,
        rfc: typeof c.rfc === 'string' ? c.rfc : undefined,
        entityType: c.entityType === 'individual' ? 'individual' : 'company',
        currency: parseIsoCurrency(c.currency),
        paymentTerms: typeof c.paymentTerms === 'string' ? c.paymentTerms : 'Contado',
        city: (typeof c.city === 'string' ? c.city : addresses[0]?.city) || undefined,
        state: (typeof c.state === 'string' ? c.state : addresses[0]?.state) || undefined,
        country: (typeof c.country === 'string' ? c.country : addresses[0]?.country) || 'MX',
        notes: typeof c.notes === 'string' ? c.notes : undefined,
        addresses,
      }
    })
  }

  // CRM Vendors + Supplier Bank Accounts
  const rawVendors = val<Record<string, unknown>>(1)
  const rawSbas = val<Record<string, unknown>>(2) || []
  const sbasByVendor = new Map<string, SupplierBankAccount[]>()
  rawSbas.forEach((b) => {
    const sid = String(b.supplierId || '')
    if (!sid) return
    const list = sbasByVendor.get(sid) || []
    list.push({
      id: String(b.id),
      alias: String(b.alias || b.bankName || 'Cuenta'),
      bankName: String(b.bankName || ''),
      clabe: String(b.clabe || ''),
      accountNumber: typeof b.accountNumber === 'string' ? b.accountNumber : undefined,
      currency: parseIsoCurrency(b.currency) as EbpCurrency,
      defaultReference: typeof b.defaultReference === 'string' ? b.defaultReference : undefined,
      isDefault: Boolean(b.isDefault),
      active: true,
      bankPackValues:
        b.bankPackValues && typeof b.bankPackValues === 'object'
          ? (b.bankPackValues as Record<string, Record<string, string>>)
          : {},
    })
    sbasByVendor.set(sid, list)
  })
  const existingSupplierByKey = new Map(
    (ctx.existingSuppliers || []).map((s) => [s.company.trim().toLowerCase(), s])
  )
  if (rawVendors && rawVendors.length > 0) {
    out.suppliers = rawVendors.map((v) => {
      const id = String(v.id)
      const name = String(v.name || '')
      const company = String(v.company || name)
      const prev = existingSupplierByKey.get(company.trim().toLowerCase())
      const { initials, color } = generateClientAvatar(name, company)
      const addresses = Array.isArray(v.addresses) ? (v.addresses as ClientAddress[]) : []
      const bankAccounts = sbasByVendor.get(id)
      const effectiveAccounts = bankAccounts && bankAccounts.length > 0 ? bankAccounts : prev?.bankAccounts
      const primary =
        effectiveAccounts?.find((a) => a.isDefault) || effectiveAccounts?.[0]
      const subId =
        typeof v.subsidiaryId === 'string' && v.subsidiaryId
          ? v.subsidiaryId
          : prev?.subsidiaryId || undefined
      const rawAssignments: SupplierSubsidiaryAssignment[] | undefined = Array.isArray(
        v.subsidiaryAssignments
      )
        ? (v.subsidiaryAssignments as Array<Record<string, unknown>>)
            .filter((a) => typeof a?.subsidiaryId === 'string' && a.subsidiaryId)
            .map((a) => ({
              subsidiaryId: String(a.subsidiaryId),
              isPrimary: Boolean(a.isPrimary),
              localTaxId:
                typeof a.localTaxId === 'string' && a.localTaxId.trim()
                  ? a.localTaxId.trim().toUpperCase()
                  : null,
              currency:
                typeof a.currency === 'string' && /^[A-Za-z]{3}$/.test(a.currency.trim())
                  ? a.currency.trim().toUpperCase()
                  : null,
              paymentTerms:
                typeof a.paymentTerms === 'string' && a.paymentTerms.trim()
                  ? a.paymentTerms.trim()
                  : null,
              notes:
                typeof a.notes === 'string' && a.notes.trim() ? a.notes.trim() : null,
            }))
        : prev?.subsidiaryAssignments
      const rawAdditionalIds = Array.isArray(v.additionalSubsidiaryIds)
        ? (v.additionalSubsidiaryIds as unknown[]).filter(
            (sid): sid is string => typeof sid === 'string' && Boolean(sid) && sid !== subId
          )
        : rawAssignments
          ? rawAssignments
              .filter((a) => !a.isPrimary && a.subsidiaryId !== subId)
              .map((a) => a.subsidiaryId)
          : prev?.additionalSubsidiaryIds || []

      return {
        id,
        supplierCode: typeof v.vendorCode === 'string' ? v.vendorCode : undefined,
        name,
        company,
        email: String(v.email || ''),
        phone: String(v.phone || ''),
        status: String(v.status || 'Activo'),
        lastActivity: 'Sincronizado',
        initials,
        color: prev?.color || color,
        rfc: typeof v.rfc === 'string' ? v.rfc : undefined,
        entityType: v.entityType === 'individual' ? 'individual' : 'company',
        currency: parseIsoCurrency(v.currency),
        paymentTerms: typeof v.paymentTerms === 'string' ? v.paymentTerms : 'Contado',
        city: addresses[0]?.city,
        state: addresses[0]?.state,
        country: typeof v.country === 'string' ? v.country : 'MX',
        notes: typeof v.notes === 'string' ? v.notes : undefined,
        subsidiaryId: subId,
        subsidiaryName: (subId ? subNameById.get(subId) : undefined) || prev?.subsidiaryName,
        additionalSubsidiaryIds: Array.from(new Set(rawAdditionalIds)),
        subsidiaryAssignments: rawAssignments,
        addresses,
        bankName: primary?.bankName || prev?.bankName,
        clabe: primary?.clabe || prev?.clabe,
        accountNumber: primary?.accountNumber || prev?.accountNumber,
        defaultReference: primary?.defaultReference || prev?.defaultReference,
        bankPackValues: primary?.bankPackValues || prev?.bankPackValues,
        bankAccounts: effectiveAccounts,
      }
    })
  }

  // CRM Opportunities
  const rawOpps = val<Record<string, unknown>>(3)
  if (rawOpps && rawOpps.length > 0) {
    out.opportunities = rawOpps.map((o) => {
      const company = String(o.company || o.title || 'Empresa')
      const stage = String(o.stage || 'Propuesta')
      const stageTone: 'blue' | 'amber' | 'green' =
        stage === 'Negociación'
          ? 'amber'
          : stage === 'Calificada' || stage === 'Ganada'
            ? 'green'
            : 'blue'
      const { color } = generateClientAvatar(company, company)
      return {
        id: String(o.id),
        company,
        person: String(o.ownerName || 'Sin contacto'),
        initials: makeInitials(company, 'OP'),
        color,
        value: Number(o.value) || 0,
        stage,
        stageTone,
        date: o.expectedCloseDate ? fromIsoToShortDate(String(o.expectedCloseDate)) : 'Ahora',
      }
    })
  }

  // CRM Activities
  const rawActs = val<Record<string, unknown>>(4)
  if (rawActs && rawActs.length > 0) {
    out.activities = rawActs.map((a) => {
      const dueRaw = String(a.dueDate || '')
      const [datePart, timePart] = dueRaw.split(/[T\s]/)
      const icon = typeof a.icon === 'string' && a.icon ? a.icon : 'check'
      const toneRaw = typeof a.tone === 'string' ? a.tone : 'green'
      const tone: 'blue' | 'amber' | 'green' =
        toneRaw === 'blue' || toneRaw === 'amber' ? toneRaw : 'green'
      return {
        id: String(a.id),
        title: String(a.title || ''),
        company: String(a.relatedEntity || 'Sin empresa'),
        date: toIsoDate(datePart, true),
        time: (timePart || '10:00').slice(0, 5),
        icon,
        tone,
        status: (a.status as CrmActivityStatus) || 'Pendiente',
        owner: typeof a.assignee === 'string' ? a.assignee : undefined,
        notes: typeof a.notes === 'string' ? a.notes : undefined,
      }
    })
  }

  // Employees
  const rawEmps = val<Record<string, unknown>>(5)
  const existingEmpByCode = new Map(
    (ctx.existingEmployees || []).map((e) => [e.employeeCode.trim().toUpperCase(), e])
  )
  const existingEmpByEmail = new Map(
    (ctx.existingEmployees || []).map((e) => [e.email.trim().toLowerCase(), e])
  )
  if (rawEmps && rawEmps.length > 0) {
    out.employees = rawEmps.map((e) => {
      const fullName = String(e.fullName || '')
      const code = String(e.employeeCode || '')
      const email = String(e.email || '')
      const prev =
        existingEmpByCode.get(code.trim().toUpperCase()) ||
        existingEmpByEmail.get(email.trim().toLowerCase())
      const depId = typeof e.departmentId === 'string' ? e.departmentId : prev?.departmentId || 'dep_1'
      const locId = typeof e.locationId === 'string' ? e.locationId : prev?.locationId || 'loc_1'
      const subId =
        typeof e.subsidiaryId === 'string' && e.subsidiaryId
          ? e.subsidiaryId
          : prev?.subsidiaryId || undefined
      const rawAssignments = Array.isArray(e.subsidiaryAssignments)
        ? (e.subsidiaryAssignments as Array<Record<string, unknown>>)
            .filter((a) => typeof a?.subsidiaryId === 'string' && a.subsidiaryId)
            .map((a) => ({
              subsidiaryId: String(a.subsidiaryId),
              isPrimary: Boolean(a.isPrimary),
              assignmentReason:
                typeof a.assignmentReason === 'string' && a.assignmentReason.trim()
                  ? a.assignmentReason.trim()
                  : null,
            }))
        : prev?.subsidiaryAssignments
      const rawAdditionalIds = Array.isArray(e.additionalSubsidiaryIds)
        ? (e.additionalSubsidiaryIds as unknown[])
            .filter((id): id is string => typeof id === 'string' && Boolean(id) && id !== subId)
        : rawAssignments
        ? rawAssignments.filter((a) => !a.isPrimary && a.subsidiaryId !== subId).map((a) => a.subsidiaryId)
        : prev?.additionalSubsidiaryIds || []

      return {
        id: String(e.id),
        employeeCode: code,
        fullName,
        initials: prev?.initials || makeInitials(fullName, 'EM'),
        avatarColor: prev?.avatarColor || 'sage',
        email,
        phone: String(e.phone || prev?.phone || ''),
        roleTitle: String(e.position || prev?.roleTitle || ''),
        hasSystemAccess: prev?.hasSystemAccess ?? true,
        roles: prev?.roles || ['Operaciones'],
        departmentId: depId,
        departmentName: depNameById.get(depId) || prev?.departmentName || 'General',
        locationId: locId,
        locationName: locNameById.get(locId) || prev?.locationName || 'Sede Principal',
        subsidiaryId: subId,
        subsidiaryName: (subId ? subNameById.get(subId) : undefined) || prev?.subsidiaryName,
        additionalSubsidiaryIds: Array.from(new Set(rawAdditionalIds)),
        subsidiaryAssignments: rawAssignments,
        contractType: (e.contractType as EmployeeRecord['contractType']) || 'Tiempo completo',
        hireDate: prev?.hireDate || String(e.createdAt || '').slice(0, 10) || '2026-01-01',
        status: mapEmployeeStatusFromBackend(e.status as string),
        rfc: typeof e.rfc === 'string' ? e.rfc : prev?.rfc,
        curp: typeof e.curp === 'string' ? e.curp : prev?.curp,
        nss: typeof e.nss === 'string' ? e.nss : prev?.nss,
        baseSalaryMonthly: Number(e.grossMonthlySalary) || 0,
        paymentFrequency: (e.paymentFrequency as EmployeeRecord['paymentFrequency']) || 'Quincenal',
        bankName: prev?.bankName,
        clabe: prev?.clabe,
        accountNumber: prev?.accountNumber,
        bankPackValues: prev?.bankPackValues,
        emergencyContact: prev?.emergencyContact,
        notes: prev?.notes,
      }
    })
  }

  // Payroll runs
  const rawPayroll = val<Record<string, unknown>>(6)
  if (rawPayroll && rawPayroll.length > 0) {
    out.payrollRuns = rawPayroll.map((p) => ({
      id: String(p.id),
      folio: String(p.folio || ''),
      periodLabel: String(p.periodLabel || ''),
      frequency: (p.frequency as PayrollRunRecord['frequency']) || 'Quincenal',
      startDate: String(p.startDate || p.paymentDate || ''),
      endDate: String(p.endDate || p.paymentDate || ''),
      paymentDate: String(p.paymentDate || ''),
      status: (p.status as PayrollRunRecord['status']) || 'Borrador',
      paymentMethod: String(p.paymentMethod || 'Transferencia SPEI'),
      subsidiaryId: typeof p.subsidiaryId === 'string' ? p.subsidiaryId : undefined,
      subsidiaryName: typeof p.subsidiaryName === 'string' ? p.subsidiaryName : undefined,
      bankAccountId: typeof p.bankAccountId === 'string' ? p.bankAccountId : undefined,
      employeesCount: Number(p.employeesCount) || 0,
      totalGross: Number(p.totalGross) || 0,
      totalBonuses: Number(p.totalBonuses) || 0,
      totalDeductions: Number(p.totalDeductions) || 0,
      totalNet: Number(p.totalNet) || 0,
      notes: typeof p.notes === 'string' ? p.notes : undefined,
      receipts: Array.isArray(p.receipts) ? (p.receipts as PayrollRunRecord['receipts']) : [],
    }))
  }

  // Catalog Items
  const rawCatalog = val<Record<string, unknown>>(7)
  if (rawCatalog && rawCatalog.length > 0) {
    out.products = rawCatalog.map((c) => {
      const isService = c.itemType === 'Servicio'
      const billingModel =
        c.billingModel === 'Recurrente' ? 'Recurrente' : isService ? 'Precio fijo' : undefined
      return {
        id: String(c.id),
        sku: String(c.sku || ''),
        name: String(c.name || ''),
        type: isService ? 'service' : 'product',
        category: normalizeItemCategory(c.category as string),
        description: String(c.description || ''),
        unitPrice: Number(c.unitPrice) || 0,
        currency: parseIsoCurrency(c.currency),
        taxRate: formatFullTaxRateStr(c.taxRate as number),
        unitOfMeasure: normalizeUnit(c.unit as string),
        status: c.status === 'Inactivo' ? 'Inactivo' : 'Activo',
        cost: Number(c.costPrice) || 0,
        billingModel,
        lastUpdated: c.updatedAt ? fromIsoToShortDate(String(c.updatedAt)) : 'Sincronizado',
      }
    })
  }

  // Quotes
  const rawQuotes = val<Record<string, unknown>>(8)
  if (rawQuotes && rawQuotes.length > 0) {
    out.quotes = rawQuotes.map((q) => {
      const statusRaw = String(q.status || 'Borrador')
      const status: QuoteStatus =
        statusRaw === 'Convertida' ? 'Aprobada' : (statusRaw as QuoteStatus)
      const clientName = String(q.clientName || '')
      return {
        id: String(q.id),
        folio: String(q.folio || ''),
        clientId: typeof q.clientId === 'string' ? q.clientId : '',
        clientName,
        clientCompany: clientName,
        clientEmail: '',
        date: fromIsoToShortDate(String(q.issueDate || '')),
        expiryDate: fromIsoToShortDate(String(q.validUntil || '')),
        items: mapBackendLineItems(q.items),
        subtotal: Number(q.subtotal) || 0,
        taxTotal: Number(q.taxAmount) || 0,
        total: Number(q.total) || 0,
        currency: parseIsoCurrency(q.currency),
        status,
        notes: typeof q.notes === 'string' ? q.notes : undefined,
      }
    })
  }

  // Orders
  const rawOrders = val<Record<string, unknown>>(9)
  if (rawOrders && rawOrders.length > 0) {
    out.orders = rawOrders.map((o) => {
      const clientName = String(o.clientName || '')
      const rawStatus = String(o.status || 'Confirmado')
      const status: OrderStatus =
        rawStatus === 'Pendiente' ? 'Confirmado' : (rawStatus as OrderStatus)
      return {
        id: String(o.id),
        folio: String(o.folio || ''),
        quoteId: typeof o.quoteId === 'string' ? o.quoteId : undefined,
        clientId: typeof o.clientId === 'string' ? o.clientId : '',
        clientName,
        clientCompany: clientName,
        date: fromIsoToShortDate(String(o.orderDate || '')),
        deliveryDate: o.deliveryDate ? fromIsoToShortDate(String(o.deliveryDate)) : '',
        items: mapBackendLineItems(o.items),
        subtotal: Number(o.subtotal) || 0,
        taxTotal: Number(o.taxAmount) || 0,
        total: Number(o.total) || 0,
        currency: parseIsoCurrency(o.currency),
        status,
        notes: typeof o.notes === 'string' ? o.notes : undefined,
      }
    })
  }

  // Warehouses
  const rawWarehouses = val<Record<string, unknown>>(14)
  const warehouseNameById = new Map<string, string>()
  if (rawWarehouses && rawWarehouses.length > 0) {
    out.warehouses = rawWarehouses.map((w) => {
      const id = String(w.id)
      const name = String(w.name || '')
      warehouseNameById.set(id, name)
      return {
        id,
        code: String(w.code || ''),
        name,
        city: String(w.city || ''),
        state: String(w.state || ''),
        address: String(w.address || ''),
        capacityPercentage: Number(w.capacityPercentage) || 0,
        isDefault: Boolean(w.isDefault),
        active: w.active !== false,
        locationId: typeof w.locationId === 'string' ? w.locationId : undefined,
        locationType: typeof w.locationType === 'string' ? w.locationType : undefined,
      }
    })
  }

  // Customer Returns
  const rawCustReturns = val<Record<string, unknown>>(10)
  if (rawCustReturns && rawCustReturns.length > 0) {
    out.customerReturns = rawCustReturns.map((r) => ({
      id: String(r.id),
      folio: String(r.folio || ''),
      date: fromIsoToShortDate(String(r.returnDate || '')),
      orderId: typeof r.orderId === 'string' ? r.orderId : undefined,
      orderFolio: String(r.orderFolio || ''),
      invoiceId: typeof r.invoiceId === 'string' ? r.invoiceId : undefined,
      invoiceFolio: typeof r.invoiceFolio === 'string' ? r.invoiceFolio : undefined,
      clientCompany: String(r.clientName || ''),
      clientName: String(r.clientName || ''),
      warehouseId: String(r.warehouseId || ''),
      warehouseName: String(r.warehouseName || warehouseNameById.get(String(r.warehouseId || '')) || 'Almacén'),
      reason: String(r.reason || 'Defecto de fábrica') as ReturnReason,
      resolution: String(r.resolution || 'Nota de crédito (CxC)') as CustomerReturnResolution,
      status: String(r.status || 'Solicitada') as CustomerReturnStatus,
      items: mapReturnItems(r.items),
      subtotal: Number(r.subtotal) || 0,
      taxTotal: Number(r.taxTotal) || 0,
      total: Number(r.totalRefund) || 0,
      currency: parseIsoCurrency(r.currency),
      creditNoteFolio: typeof r.creditNoteFolio === 'string' ? r.creditNoteFolio : undefined,
      notes: typeof r.notes === 'string' ? r.notes : undefined,
      createdBy: String(r.createdBy || 'Sistema'),
      updatedAtIso: String(r.updatedAt || r.updatedAtIso || r.returnDate || new Date().toISOString()),
      inventoryApplied: Boolean(r.inventoryApplied),
      financeApplied: Boolean(r.financeApplied),
      approvalStatus: (r.approvalStatus as CustomerReturn['approvalStatus']) || 'not_required',
      pendingTargetStatus: (r.pendingTargetStatus as CustomerReturnStatus) || undefined,
      workflowHistory: Array.isArray(r.workflowHistory)
        ? (r.workflowHistory as CustomerReturn['workflowHistory'])
        : [],
    }))
  }

  // Requisitions
  const rawReqs = val<Record<string, unknown>>(11)
  if (rawReqs && rawReqs.length > 0) {
    out.requisitions = rawReqs.map((r) => ({
      id: String(r.id),
      folio: String(r.folio || ''),
      date: fromIsoToShortDate(String(r.requestDate || '')),
      neededByDate: fromIsoToShortDate(String(r.neededBy || r.requestDate || '')),
      requestedBy: String(r.requesterName || ''),
      department: String(r.departmentName || 'General'),
      warehouseId: String(r.warehouseId || ''),
      warehouseName: String(r.warehouseName || warehouseNameById.get(String(r.warehouseId || '')) || ''),
      priority: ((r.priority === 'Baja' || r.priority === 'Media' ? 'Normal' : r.priority) ||
        'Normal') as RequisitionPriority,
      status: String(r.status || 'Pendiente') as RequisitionStatus,
      notes: typeof r.notes === 'string' ? r.notes : undefined,
      items: Array.isArray(r.items)
        ? r.items.map((it, idx) => {
            const x = it as Record<string, unknown>
            const qty = Number(x.quantity) || 1
            const cost = Number(x.unitPrice) || 0
            return {
              id: typeof x.id === 'string' ? x.id : `req_li_${idx}`,
              sku: String(x.sku || ''),
              name: String(x.name || ''),
              quantity: qty,
              estimatedUnitCost: cost,
              subtotal: Number(x.lineSubtotal) || qty * cost,
            }
          })
        : [],
      estimatedTotal: Number(r.estimatedTotal) || 0,
      linkedPoFolio: typeof r.linkedPoFolio === 'string' ? r.linkedPoFolio : undefined,
      approvedBy: typeof r.approvedBy === 'string' ? r.approvedBy : undefined,
      approvedAt: typeof r.approvedAt === 'string' ? r.approvedAt : undefined,
    }))
  }

  // Purchase Orders
  const rawPos = val<Record<string, unknown>>(12)
  if (rawPos && rawPos.length > 0) {
    out.purchaseOrders = rawPos.map((po) => ({
      id: String(po.id),
      folio: String(po.folio || ''),
      supplierCompany: String(po.supplierName || ''),
      supplierContact: String(po.supplierName || ''),
      supplierEmail: '',
      date: fromIsoToShortDate(String(po.orderDate || '')),
      expectedDeliveryDate: fromIsoToShortDate(String(po.expectedDate || po.orderDate || '')),
      warehouseId: String(po.warehouseId || ''),
      warehouseName: String(po.warehouseName || warehouseNameById.get(String(po.warehouseId || '')) || ''),
      items: Array.isArray(po.items)
        ? po.items.map((it, idx) => {
            const x = it as Record<string, unknown>
            const qty = Number(x.quantity) || 1
            const unitCost = Number(x.unitPrice) || 0
            const taxNum = parseTaxRateNum(x.taxRate as number)
            const subtotal = Number(x.lineSubtotal) || qty * unitCost
            const taxAmount = Number(x.lineTax) || subtotal * (taxNum / 100)
            const total = Number(x.lineTotal) || subtotal + taxAmount
            return {
              id: typeof x.id === 'string' ? x.id : `po_li_${idx}`,
              sku: String(x.sku || ''),
              name: String(x.name || ''),
              quantity: qty,
              receivedQty: Number(x.receivedQty) || 0,
              unitCost,
              taxRate: formatTaxRateStr(taxNum),
              subtotal,
              taxAmount,
              total,
            }
          })
        : [],
      subtotal: Number(po.subtotal) || 0,
      taxTotal: Number(po.taxAmount) || 0,
      total: Number(po.total) || 0,
      currency: parseIsoCurrency(po.currency),
      status: mapPoStatusFromBackend(po.status as string),
      notes: typeof po.notes === 'string' ? po.notes : undefined,
    }))
  }

  // Supplier Returns
  const rawSupReturns = val<Record<string, unknown>>(13)
  if (rawSupReturns && rawSupReturns.length > 0) {
    out.supplierReturns = rawSupReturns.map((r) => ({
      id: String(r.id),
      folio: String(r.folio || ''),
      date: fromIsoToShortDate(String(r.returnDate || '')),
      purchaseOrderId: typeof r.purchaseOrderId === 'string' ? r.purchaseOrderId : undefined,
      purchaseOrderFolio: String(r.purchaseOrderFolio || ''),
      billId: typeof r.billId === 'string' ? r.billId : undefined,
      billFolio: typeof r.billFolio === 'string' ? r.billFolio : undefined,
      supplierCompany: String(r.supplierName || ''),
      supplierContact: String(r.supplierContact || r.supplierName || ''),
      warehouseId: String(r.warehouseId || ''),
      warehouseName: String(r.warehouseName || warehouseNameById.get(String(r.warehouseId || '')) || ''),
      reason: String(r.reason || 'Defecto de fábrica') as ReturnReason,
      resolution: String(r.resolution || 'Nota de crédito (CxP)') as SupplierReturnResolution,
      status: (r.status === 'Solicitada' ? 'Borrador' : String(r.status || 'Borrador')) as SupplierReturnStatus,
      items: mapReturnItems(r.items),
      subtotal: Number(r.subtotal) || 0,
      taxTotal: Number(r.taxTotal) || 0,
      total: Number(r.totalCredit) || 0,
      currency: parseIsoCurrency(r.currency),
      creditNoteFolio: typeof r.creditNoteFolio === 'string' ? r.creditNoteFolio : undefined,
      rmaSupplierCode: typeof r.rmaSupplierCode === 'string' ? r.rmaSupplierCode : undefined,
      notes: typeof r.notes === 'string' ? r.notes : undefined,
      createdBy: String(r.createdBy || 'Sistema'),
      updatedAtIso: String(r.updatedAt || r.updatedAtIso || r.returnDate || new Date().toISOString()),
      inventoryApplied: Boolean(r.inventoryApplied),
      financeApplied: Boolean(r.financeApplied),
      approvalStatus: (r.approvalStatus as SupplierReturn['approvalStatus']) || 'not_required',
      pendingTargetStatus: (r.pendingTargetStatus as SupplierReturnStatus) || undefined,
      workflowHistory: Array.isArray(r.workflowHistory)
        ? (r.workflowHistory as SupplierReturn['workflowHistory'])
        : [],
    }))
  }

  // Inventory
  const rawInventory = val<Record<string, unknown>>(15)
  if (rawInventory && rawInventory.length > 0) {
    out.inventory = rawInventory.map((inv) => ({
      id: String(inv.id),
      productId: String(inv.productId || ''),
      sku: String(inv.sku || ''),
      name: String(inv.productName || inv.sku || ''),
      category: typeof inv.category === 'string' ? inv.category : undefined,
      warehouseId: String(inv.warehouseId || ''),
      warehouseName: String(
        inv.warehouseName || warehouseNameById.get(String(inv.warehouseId || '')) || 'Almacén'
      ),
      stock: Number(inv.stockQuantity) || 0,
      reserved: Number(inv.reservedQuantity) || 0,
      inTransit: Number(inv.inTransitQuantity) || 0,
      minStock: Number(inv.minStock) || 0,
      thresholdSource: inv.thresholdSource === 'category' ? 'category' : 'sku',
      cost: Number(inv.unitCost) || 0,
      unitOfMeasure: String(inv.unitOfMeasure || 'Pza'),
      locationBin: String(inv.locationBin || 'General'),
    }))
  }

  // Movements
  const rawMovements = val<Record<string, unknown>>(16)
  if (rawMovements && rawMovements.length > 0) {
    out.movements = rawMovements.map((m) => ({
      id: String(m.id),
      folio: String(m.folio || ''),
      date: fromIsoToShortDate(String(m.movementDate || '')),
      type: (m.movementType as MovementType) || 'Ajuste',
      sku: String(m.sku || ''),
      productName: String(m.productName || ''),
      quantity: Number(m.quantity) || 0,
      sourceWarehouse: typeof m.sourceWarehouseName === 'string' ? m.sourceWarehouseName : undefined,
      targetWarehouse: typeof m.targetWarehouseName === 'string' ? m.targetWarehouseName : undefined,
      referenceDoc: typeof m.referenceDoc === 'string' ? m.referenceDoc : undefined,
      reason: String(m.reason || ''),
      user: String(m.actorName || 'Sistema'),
    }))
  }

  // Transfers
  const rawTransfers = val<Record<string, unknown>>(17)
  if (rawTransfers && rawTransfers.length > 0) {
    out.transfers = rawTransfers.map((tr) => ({
      id: String(tr.id),
      folio: String(tr.folio || ''),
      date: fromIsoToShortDate(String(tr.transferDate || '')),
      expectedArrival: tr.expectedArrival ? fromIsoToShortDate(String(tr.expectedArrival)) : undefined,
      completedDate: tr.completedDate ? fromIsoToShortDate(String(tr.completedDate)) : undefined,
      sourceWarehouseId: String(tr.fromWarehouseId || ''),
      sourceWarehouseName: String(tr.sourceWarehouseName || ''),
      targetWarehouseId: String(tr.toWarehouseId || ''),
      targetWarehouseName: String(tr.targetWarehouseName || ''),
      items: Array.isArray(tr.items)
        ? tr.items.map((it, idx) => {
            const x = it as Record<string, unknown>
            return {
              id: typeof x.id === 'string' ? x.id : `tr_it_${idx}`,
              inventoryItemId: typeof x.inventoryItemId === 'string' ? x.inventoryItemId : '',
              productId: String(x.productId || ''),
              sku: String(x.sku || ''),
              name: String(x.name || ''),
              unitOfMeasure: String(x.unitOfMeasure || 'Pza'),
              quantity: Number(x.quantity) || 0,
              unitCost: Number(x.unitCost) || 0,
              sourceBin: String(x.sourceBin || ''),
              targetBin: String(x.targetBin || ''),
            }
          })
        : [],
      totalUnits: Number(tr.totalUnits) || 0,
      totalValue: Number(tr.totalValue) || 0,
      status: (tr.status === 'Solicitado' ? 'En tránsito' : tr.status || 'En tránsito') as InventoryTransfer['status'],
      carrierOrMethod: String(tr.carrierOrMethod || ''),
      responsibleUser: String(tr.responsibleUser || ''),
      notes: typeof tr.notes === 'string' ? tr.notes : undefined,
    }))
  }

  // Shipments
  const rawShipments = val<Record<string, unknown>>(18)
  if (rawShipments && rawShipments.length > 0) {
    out.shipments = rawShipments.map((s) => ({
      id: String(s.id),
      folio: String(s.folio || ''),
      orderFolio: String(s.orderFolio || ''),
      clientCompany: String(s.clientCompany || s.clientName || ''),
      clientName: String(s.clientName || s.clientCompany || ''),
      carrier: String(s.carrier || ''),
      trackingNumber: String(s.trackingNumber || ''),
      shippingDate: fromIsoToShortDate(String(s.shippingDate || '')),
      estimatedDelivery: fromIsoToShortDate(String(s.estimatedDelivery || '')),
      actualDeliveryDate: s.actualDeliveryDate ? fromIsoToShortDate(String(s.actualDeliveryDate)) : undefined,
      address: String(s.address || ''),
      status: (s.status as DeliveryStatus) || 'Preparando',
      packages: Number(s.packages) || 1,
      notes: typeof s.notes === 'string' ? s.notes : undefined,
    }))
  }

  // Bank Accounts
  const rawBanks = val<Record<string, unknown>>(19)
  if (rawBanks && rawBanks.length > 0) {
    out.bankAccounts = rawBanks.map((b) => ({
      id: String(b.id),
      bankName: String(b.bankName || ''),
      accountNumber: String(b.accountNumber || ''),
      clabe: String(b.clabe || ''),
      balance: Number(b.balance) || 0,
      currency: parseIsoCurrency(b.currency),
      type: (b.type as BankAccount['type']) || 'Cheques / Operativa',
      bankPackValues:
        b.bankPackValues && typeof b.bankPackValues === 'object'
          ? (b.bankPackValues as Record<string, Record<string, string>>)
          : {},
    }))
  }

  // Receivables
  const rawRecs = val<Record<string, unknown>>(20)
  if (rawRecs && rawRecs.length > 0) {
    out.receivables = rawRecs.map((r) => ({
      id: String(r.id),
      folio: String(r.folio || ''),
      orderId: typeof r.orderId === 'string' ? r.orderId : undefined,
      orderFolio: String(r.orderFolio || ''),
      clientCompany: String(r.clientCompany || ''),
      clientName: String(r.clientName || ''),
      clientRfc: typeof r.clientRfc === 'string' ? r.clientRfc : undefined,
      issueDate: fromIsoToShortDate(String(r.issueDate || '')),
      dueDate: fromIsoToShortDate(String(r.dueDate || '')),
      subtotal: Number(r.subtotal) || 0,
      tax: Number(r.tax) || 0,
      total: Number(r.total) || 0,
      paidAmount: Number(r.paidAmount) || 0,
      balance: Number(r.balance) || 0,
      status: (r.status === 'Cancelada' ? 'Pendiente' : r.status || 'Pendiente') as InvoiceReceivable['status'],
      currency: parseIsoCurrency(r.currency),
      paymentMethod: typeof r.paymentMethod === 'string' ? r.paymentMethod : undefined,
      paymentTerms: typeof r.paymentTerms === 'string' ? r.paymentTerms : undefined,
      cfdiUse: typeof r.cfdiUse === 'string' ? r.cfdiUse : undefined,
      billingPercentage: typeof r.billingPercentage === 'number' ? r.billingPercentage : undefined,
      notes: typeof r.notes === 'string' ? r.notes : undefined,
      items: Array.isArray(r.items) ? mapBackendLineItems(r.items) : undefined,
    }))
  }

  // Payables
  const rawPays = val<Record<string, unknown>>(21)
  if (rawPays && rawPays.length > 0) {
    out.payables = rawPays.map((p) => ({
      id: String(p.id),
      folio: String(p.folio || ''),
      purchaseOrderFolio: typeof p.purchaseOrderFolio === 'string' ? p.purchaseOrderFolio : undefined,
      supplierCompany: String(p.supplierCompany || ''),
      supplierContact: String(p.supplierContact || ''),
      issueDate: fromIsoToShortDate(String(p.issueDate || '')),
      dueDate: fromIsoToShortDate(String(p.dueDate || '')),
      subtotal: Number(p.subtotal) || 0,
      tax: Number(p.tax) || 0,
      total: Number(p.total) || 0,
      paidAmount: Number(p.paidAmount) || 0,
      balance: Number(p.balance) || 0,
      status: (p.status === 'Cancelada' ? 'Pendiente' : p.status || 'Pendiente') as BillPayable['status'],
      currency: parseIsoCurrency(p.currency),
      paymentMethod: typeof p.paymentMethod === 'string' ? p.paymentMethod : undefined,
    }))
  }

  // Transactions
  const rawTxns = val<Record<string, unknown>>(22)
  if (rawTxns && rawTxns.length > 0) {
    out.transactions = rawTxns.map((t) => ({
      id: String(t.id),
      folio: String(t.folio || ''),
      date: fromIsoToShortDate(String(t.transactionDate || '')),
      type: (t.type === 'Transferencia' || t.type === 'Ajuste' ? 'Gasto operativo' : t.type || 'Gasto operativo') as TransactionType,
      entityName: String(t.entityName || ''),
      reference: String(t.reference || ''),
      amount: Number(t.amount) || 0,
      method: String(t.method || 'SPEI'),
      account: String(t.accountName || ''),
    }))
  }

  // Chart Accounts
  const rawAccs = val<Record<string, unknown>>(23)
  if (rawAccs && rawAccs.length > 0) {
    out.chartAccounts = rawAccs.map((a) => ({
      id: String(a.id),
      code: String(a.code || ''),
      name: String(a.name || ''),
      type: a.type as AccountType,
      nature: a.nature === 'Acreedora' ? 'Acreedora' : 'Deudora',
      balance: Number(a.balance) || 0,
      description: typeof a.description === 'string' ? a.description : undefined,
      status: a.status === 'Inactiva' ? 'Inactiva' : 'Activa',
    }))
  }

  // EBP Packs & Batches
  const rawPacks = val<Record<string, unknown>>(24)
  if (rawPacks && rawPacks.length > 0) {
    out.ebpPacks = rawPacks as unknown as BankFormatPack[]
  }
  const rawBatches = val<Record<string, unknown>>(25)
  if (rawBatches && rawBatches.length > 0) {
    out.ebpBatches = rawBatches.map((b) => ({
      ...(b as unknown as ElectronicPaymentBatch),
      executionDate: fromIsoToShortDate(String(b.executionDate || '')),
    }))
  }

  // Expenses
  const rawExpenses = val<Record<string, unknown>>(26)
  if (rawExpenses && rawExpenses.length > 0) {
    out.expenses = rawExpenses.map((ex) => ({
      id: String(ex.id),
      folio: String(ex.folio || ''),
      date: fromIsoToShortDate(String(ex.expenseDate || '')),
      category: ex.category as ExpenseCategory,
      companyCategory: ex.companyCategory as ExpenseRecord['companyCategory'],
      expenseNature: ex.expenseNature as ExpenseNature,
      status: ex.status as ExpenseStatus,
      costBehavior: ex.costBehavior === 'Variable' ? 'Variable' : 'Fijo',
      departmentId: typeof ex.departmentId === 'string' ? ex.departmentId : undefined,
      departmentName: typeof ex.departmentName === 'string' ? ex.departmentName : undefined,
      costCenter: typeof ex.costCenter === 'string' ? ex.costCenter : undefined,
      locationId: typeof ex.locationId === 'string' ? ex.locationId : undefined,
      locationName: typeof ex.locationName === 'string' ? ex.locationName : undefined,
      accountCode: typeof ex.accountCode === 'string' ? ex.accountCode : undefined,
      accountName: typeof ex.accountName === 'string' ? ex.accountName : undefined,
      bankAccountName: typeof ex.bankAccountName === 'string' ? ex.bankAccountName : undefined,
      description: String(ex.description || ''),
      beneficiary: String(ex.beneficiary || ''),
      amount: Number(ex.amount) || 0,
      tax: Number(ex.tax) || 0,
      total: Number(ex.total) || 0,
      paymentMethod: String(ex.paymentMethod || 'Transferencia SPEI'),
      referenceDoc: typeof ex.referenceDoc === 'string' ? ex.referenceDoc : undefined,
      issuerRfc: typeof ex.issuerRfc === 'string' ? ex.issuerRfc : undefined,
      user: String(ex.recordedBy || 'Sistema'),
      isRecurring: Boolean(ex.isRecurring),
      recurrenceId: typeof ex.recurrenceId === 'string' ? ex.recurrenceId : undefined,
    }))
  }

  // Budgets
  const rawBudgets = val<Record<string, unknown>>(27)
  if (rawBudgets && rawBudgets.length > 0) {
    out.expenseBudgets = rawBudgets.map((b) => ({
      id: String(b.id),
      nature: b.nature as ExpenseNature,
      category: typeof b.category === 'string' ? (b.category as ExpenseCategory) : undefined,
      departmentName: typeof b.departmentName === 'string' ? b.departmentName : undefined,
      monthlyLimit: Number(b.monthlyLimit) || 0,
      warningThresholdPct: Number(b.warningThresholdPct) || 80,
      criticalThresholdPct: Number(b.criticalThresholdPct) || 100,
      alertsEnabled: b.alertsEnabled !== false,
      active: b.active !== false,
    }))
  }

  // Recurring Expenses
  const rawRecurring = val<Record<string, unknown>>(28)
  if (rawRecurring && rawRecurring.length > 0) {
    out.recurringExpenses = rawRecurring.map((r) => ({
      id: String(r.id),
      title: String(r.title || ''),
      nature: r.nature as ExpenseNature,
      category: r.category as ExpenseCategory,
      costBehavior: r.costBehavior === 'Variable' ? 'Variable' : 'Fijo',
      beneficiary: String(r.beneficiary || ''),
      description: String(r.description || ''),
      amount: Number(r.amount) || 0,
      hasTax: Boolean(r.hasTax),
      paymentMethod: String(r.paymentMethod || 'Transferencia SPEI'),
      bankAccountId: typeof r.bankAccountId === 'string' ? r.bankAccountId : '',
      bankAccountName: String(r.bankAccountName || ''),
      departmentId: typeof r.departmentId === 'string' ? r.departmentId : undefined,
      departmentName: String(r.departmentName || ''),
      costCenter: typeof r.costCenter === 'string' ? r.costCenter : undefined,
      locationId: typeof r.locationId === 'string' ? r.locationId : undefined,
      locationName: typeof r.locationName === 'string' ? r.locationName : undefined,
      accountCode: typeof r.accountCode === 'string' ? r.accountCode : undefined,
      accountName: typeof r.accountName === 'string' ? r.accountName : undefined,
      frequency: (r.frequency as ExpenseRecurrenceFrequency) || 'Mensual',
      nextRunDate: String(r.nextRunDate || ''),
      lastGeneratedDate: typeof r.lastGeneratedDate === 'string' ? r.lastGeneratedDate : undefined,
      active: r.active !== false,
    }))
  }

  return out
}

function mapReturnItems(rawItems: unknown): ReturnLineItem[] {
  if (!Array.isArray(rawItems)) return []
  return rawItems.map((it, idx) => {
    const x = it as Record<string, unknown>
    return {
      id: typeof x.id === 'string' ? x.id : `ret_li_${idx}`,
      sku: String(x.sku || ''),
      name: String(x.name || ''),
      quantity: Number(x.quantity) || 1,
      unitAmount: Number(x.unitAmount) || 0,
      taxRate: formatFullTaxRateStr(x.taxRate as number),
      unitOfMeasure: String(x.unitOfMeasure || 'Pza'),
      subtotal: Number(x.subtotal) || 0,
      taxAmount: Number(x.taxAmount) || 0,
      total: Number(x.total) || 0,
      condition: (x.condition as ReturnItemCondition) || 'Sellado / intacto',
      disposition: (x.disposition as ReturnDisposition) || 'Reingreso a almacén',
    }
  })
}

function toBackendReturnItems(items: ReturnLineItem[]) {
  return items.map((it) => ({
    id: it.id,
    sku: it.sku || undefined,
    name: it.name,
    quantity: Math.max(1, Number(it.quantity) || 1),
    unitAmount: Math.max(0, Number(it.unitAmount) || 0),
    taxRate: parseTaxRateNum(it.taxRate),
    unitOfMeasure: it.unitOfMeasure || 'Pza',
    condition: it.condition,
    disposition: it.disposition,
  }))
}

// ============================================================================
// CRM CRUD
// ============================================================================

export async function updateClientRecordApi(record: DirectoryApiRecord) {
  if (!isApiAuthenticated() || !record.id) return null
  const res = await apiRequest<unknown>(`/crm/customers/${encodeURIComponent(record.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      clientCode: record.clientCode || undefined,
      entityType: record.entityType || 'company',
      company: record.company,
      name: record.name,
      email: record.email,
      phone: record.phone || '',
      rfc: record.rfc || undefined,
      status: (record.status === 'Activo' || record.status === 'Prospecto' || record.status === 'Inactivo'
        ? record.status
        : 'Activo'),
      country: record.country || undefined,
      currency: record.currency || 'MXN',
      paymentTerms: (record.paymentTerms || 'Contado') as
        | 'Contado'
        | 'Crédito 15 días'
        | 'Crédito 30 días'
        | 'Crédito 60 días',
      city: record.city || undefined,
      state: record.state || undefined,
      notes: record.notes || undefined,
      addresses: record.addresses || [],
    }),
  })
  return unwrapEntity<Record<string, unknown>>(res)
}

export async function deleteClientRecordApi(id?: string) {
  if (!isApiAuthenticated() || !id) return
  await apiRequest<void>(`/crm/customers/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

function serializeVendorSubsidiaryPayload(record: DirectoryApiRecord) {
  const primarySubId = uuidOrUndefined(record.subsidiaryId)
  const additionalSubsidiaryIds = Array.from(
    new Set((record.additionalSubsidiaryIds || []).filter((id) => isUuid(id) && id !== primarySubId))
  )
  const subsidiaryAssignments = (record.subsidiaryAssignments || [])
    .filter((a) => isUuid(a.subsidiaryId))
    .map((a) => ({
      subsidiaryId: a.subsidiaryId,
      isPrimary: a.subsidiaryId === primarySubId ? true : Boolean(a.isPrimary),
      localTaxId: a.localTaxId?.trim() ? a.localTaxId.trim().toUpperCase().slice(0, 32) : null,
      currency:
        a.currency && /^[A-Za-z]{3}$/.test(a.currency.trim())
          ? a.currency.trim().toUpperCase()
          : null,
      paymentTerms: a.paymentTerms?.trim() ? a.paymentTerms.trim() : null,
      notes: a.notes?.trim() ? a.notes.trim().slice(0, 200) : null,
    }))
  const hasExplicitEmptySub = record.subsidiaryId === '' || record.subsidiaryId === undefined
  return {
    primarySubId,
    hasExplicitEmptySub,
    additionalSubsidiaryIds,
    subsidiaryAssignments,
  }
}

export async function createVendorRecordApi(record: DirectoryApiRecord): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const subPayload = serializeVendorSubsidiaryPayload(record)
  const res = await apiRequest<unknown>('/crm/vendors', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('vnd'),
    body: JSON.stringify({
      vendorCode: record.supplierCode || undefined,
      entityType: record.entityType || 'company',
      company: record.company,
      name: record.name,
      email: record.email,
      phone: record.phone || '',
      rfc: record.rfc || undefined,
      status: record.status === 'Inactivo' ? 'Inactivo' : 'Activo',
      country: record.country || 'MX',
      currency: record.currency || 'MXN',
      paymentTerms: record.paymentTerms || 'Contado',
      notes: record.notes || undefined,
      subsidiaryId: subPayload.primarySubId,
      additionalSubsidiaryIds: subPayload.additionalSubsidiaryIds,
      subsidiaryAssignments: subPayload.subsidiaryAssignments,
      addresses: record.addresses || [],
    }),
  })
  const vendor = unwrapEntity<{ id: string }>(res)
  if (vendor?.id && record.bankAccounts && record.bankAccounts.length > 0) {
    for (const acc of record.bankAccounts) {
      await apiRequest<unknown>(`/crm/vendors/${encodeURIComponent(vendor.id)}/bank-accounts`, {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('sba'),
        body: JSON.stringify({
          alias: acc.alias || acc.bankName || 'Cuenta Principal',
          bankName: acc.bankName || 'Banco',
          clabe: acc.clabe || undefined,
          accountNumber: acc.accountNumber || undefined,
          currency: acc.currency || 'MXN',
          defaultReference: acc.defaultReference || undefined,
          isDefault: Boolean(acc.isDefault),
          bankPackValues: acc.bankPackValues || undefined,
        }),
      })
    }
  }
  return vendor?.id
}

export async function updateVendorRecordApi(record: DirectoryApiRecord) {
  if (!isApiAuthenticated() || !record.id) return null
  const subPayload = serializeVendorSubsidiaryPayload(record)
  return apiRequest<unknown>(`/crm/vendors/${encodeURIComponent(record.id)}`, {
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
      paymentTerms: record.paymentTerms || undefined,
      notes: record.notes || undefined,
      subsidiaryId: subPayload.primarySubId ?? (subPayload.hasExplicitEmptySub ? null : undefined),
      additionalSubsidiaryIds: subPayload.additionalSubsidiaryIds,
      subsidiaryAssignments: subPayload.subsidiaryAssignments,
      addresses: record.addresses || [],
    }),
  })
}

export async function deleteVendorRecordApi(id?: string) {
  if (!isApiAuthenticated() || !id) return
  await apiRequest<void>(`/crm/vendors/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function syncSupplierBankAccountsApi(
  vendorId: string | undefined,
  nextAccounts: SupplierBankAccount[]
) {
  if (!isApiAuthenticated() || !vendorId) return
  const existing = unwrapList<Record<string, unknown>>(
    await apiRequest<unknown>(`/crm/vendors/${encodeURIComponent(vendorId)}/bank-accounts?page=1&pageSize=200`)
  )
  const existingIds = new Set(existing.map((e) => String(e.id)))
  const nextIds = new Set(nextAccounts.map((a) => a.id))

  for (const e of existing) {
    const eid = String(e.id)
    if (!nextIds.has(eid)) {
      await apiRequest<void>(`/crm/supplier-bank-accounts/${encodeURIComponent(eid)}`, { method: 'DELETE' })
    }
  }

  for (const acc of nextAccounts) {
    const payload = {
      supplierId: vendorId,
      alias: acc.alias || acc.bankName || 'Cuenta bancaria',
      bankName: acc.bankName || 'Banco',
      clabe: acc.clabe || undefined,
      accountNumber: acc.accountNumber || undefined,
      currency: acc.currency || 'MXN',
      defaultReference: acc.defaultReference || undefined,
      isDefault: Boolean(acc.isDefault),
      bankPackValues: acc.bankPackValues || undefined,
    }
    if (existingIds.has(acc.id)) {
      await apiRequest<unknown>(`/crm/supplier-bank-accounts/${encodeURIComponent(acc.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
    } else {
      await apiRequest<unknown>(`/crm/vendors/${encodeURIComponent(vendorId)}/bank-accounts`, {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('sba'),
        body: JSON.stringify(payload),
      })
    }
  }
}

export async function createOpportunityApi(opp: Opportunity): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/crm/opportunities', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('opp'),
    body: JSON.stringify({
      title: opp.company,
      company: opp.company,
      ownerName: opp.person || 'Sin contacto',
      stage: opp.stage as 'Prospecto' | 'Calificada' | 'Propuesta' | 'Negociación' | 'Ganada' | 'Perdida',
      value: Math.max(0, Number(opp.value) || 0),
      expectedCloseDate: toIsoDate(opp.date, true),
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function updateOpportunityApi(opp: Opportunity) {
  if (!isApiAuthenticated() || !opp.id) return
  await apiRequest<unknown>(`/crm/opportunities/${encodeURIComponent(opp.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      title: opp.company,
      company: opp.company,
      ownerName: opp.person || 'Sin contacto',
      stage: opp.stage as 'Prospecto' | 'Calificada' | 'Propuesta' | 'Negociación' | 'Ganada' | 'Perdida',
      value: Math.max(0, Number(opp.value) || 0),
      expectedCloseDate: toIsoDate(opp.date, true),
    }),
  })
}

export async function deleteOpportunityApi(id?: string) {
  if (!isApiAuthenticated() || !id) return
  await apiRequest<void>(`/crm/opportunities/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createActivityApi(act: CrmActivity): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/crm/activities', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('act'),
    body: JSON.stringify({
      title: act.title,
      relatedEntity: act.company || undefined,
      assignee: act.owner || undefined,
      dueDate: `${toIsoDate(act.date, true)} ${act.time || '10:00'}`.slice(0, 40),
      status: act.status || 'Pendiente',
      icon: act.icon || undefined,
      tone: act.tone || undefined,
      notes: act.notes || undefined,
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function updateActivityApi(act: CrmActivity) {
  if (!isApiAuthenticated() || !act.id || !isUuid(act.id)) return
  await apiRequest<unknown>(`/crm/activities/${encodeURIComponent(act.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      title: act.title,
      relatedEntity: act.company || undefined,
      assignee: act.owner || undefined,
      dueDate: `${toIsoDate(act.date, true)} ${act.time || '10:00'}`.slice(0, 40),
      status: act.status || 'Pendiente',
      icon: act.icon || undefined,
      tone: act.tone || undefined,
      notes: act.notes || undefined,
    }),
  })
}

export async function deleteActivityApi(id?: string) {
  if (!isApiAuthenticated() || !id || !isUuid(id)) return
  await apiRequest<void>(`/crm/activities/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createEmployeeApi(emp: EmployeeRecord): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const primarySubId = uuidOrUndefined(emp.subsidiaryId)
  const additionalSubsidiaryIds = Array.from(
    new Set((emp.additionalSubsidiaryIds || []).filter((id) => isUuid(id) && id !== primarySubId))
  )
  const subsidiaryAssignments = (emp.subsidiaryAssignments || [])
    .filter((a) => isUuid(a.subsidiaryId))
    .map((a) => ({
      subsidiaryId: a.subsidiaryId,
      isPrimary: a.subsidiaryId === primarySubId ? true : Boolean(a.isPrimary),
      assignmentReason: a.assignmentReason?.trim()
        ? a.assignmentReason.trim().slice(0, 120)
        : null,
    }))
  const res = await apiRequest<unknown>('/empleados', {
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
      subsidiaryId: primarySubId,
      additionalSubsidiaryIds,
      subsidiaryAssignments,
      status: mapEmployeeStatusToBackend(emp.status),
      contractType: emp.contractType,
      paymentFrequency: emp.paymentFrequency,
      grossMonthlySalary: Math.max(0, Number(emp.baseSalaryMonthly) || 0),
      rfc: emp.rfc || undefined,
      curp: emp.curp || undefined,
      nss: emp.nss || undefined,
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function updateEmployeeApi(emp: EmployeeRecord) {
  if (!isApiAuthenticated() || !isUuid(emp.id)) return
  const primarySubId = uuidOrUndefined(emp.subsidiaryId)
  const hasExplicitEmptySub = emp.subsidiaryId === '' || emp.subsidiaryId === undefined
  const additionalSubsidiaryIds = Array.from(
    new Set((emp.additionalSubsidiaryIds || []).filter((id) => isUuid(id) && id !== primarySubId))
  )
  const subsidiaryAssignments = (emp.subsidiaryAssignments || [])
    .filter((a) => isUuid(a.subsidiaryId))
    .map((a) => ({
      subsidiaryId: a.subsidiaryId,
      isPrimary: a.subsidiaryId === primarySubId ? true : Boolean(a.isPrimary),
      assignmentReason: a.assignmentReason?.trim()
        ? a.assignmentReason.trim().slice(0, 120)
        : null,
    }))
  await apiRequest<unknown>(`/empleados/${encodeURIComponent(emp.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      email: emp.email,
      phone: emp.phone || undefined,
      position: emp.roleTitle || 'Colaborador',
      departmentId: uuidOrUndefined(emp.departmentId),
      locationId: uuidOrUndefined(emp.locationId),
      subsidiaryId: primarySubId ?? (hasExplicitEmptySub ? null : undefined),
      additionalSubsidiaryIds,
      subsidiaryAssignments,
      status: mapEmployeeStatusToBackend(emp.status),
      contractType: emp.contractType,
      paymentFrequency: emp.paymentFrequency,
      grossMonthlySalary: Math.max(0, Number(emp.baseSalaryMonthly) || 0),
      rfc: emp.rfc || undefined,
      curp: emp.curp || undefined,
      nss: emp.nss || undefined,
    }),
  })
}

export async function deleteEmployeeApi(id?: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/empleados/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createPayrollRunApi(run: PayrollRunRecord): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/crm/payroll', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('nom'),
    body: JSON.stringify({
      folio: run.folio,
      periodLabel: run.periodLabel,
      frequency: run.frequency,
      startDate: toIsoDate(run.startDate, true),
      endDate: toIsoDate(run.endDate, true),
      paymentDate: toIsoDate(run.paymentDate, true),
      status: run.status,
      paymentMethod: run.paymentMethod || 'Transferencia SPEI',
      subsidiaryId: isUuid(run.subsidiaryId) ? run.subsidiaryId : undefined,
      subsidiaryName: run.subsidiaryName || undefined,
      employeesCount: run.employeesCount,
      totalGross: run.totalGross,
      totalBonuses: run.totalBonuses,
      totalDeductions: run.totalDeductions,
      totalNet: run.totalNet,
      notes: run.notes || undefined,
      bankAccountId: run.bankAccountId || undefined,
      receipts: run.receipts,
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function updatePayrollRunApi(run: PayrollRunRecord) {
  if (!isApiAuthenticated() || !isUuid(run.id)) return
  await apiRequest<unknown>(`/crm/payroll/${encodeURIComponent(run.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      periodLabel: run.periodLabel,
      frequency: run.frequency,
      startDate: toIsoDate(run.startDate, true),
      endDate: toIsoDate(run.endDate, true),
      paymentDate: toIsoDate(run.paymentDate, true),
      status: run.status,
      paymentMethod: run.paymentMethod,
      subsidiaryId: isUuid(run.subsidiaryId) ? run.subsidiaryId : run.subsidiaryId === undefined ? null : undefined,
      subsidiaryName: run.subsidiaryName || undefined,
      employeesCount: run.employeesCount,
      totalGross: run.totalGross,
      totalBonuses: run.totalBonuses,
      totalDeductions: run.totalDeductions,
      totalNet: run.totalNet,
      notes: run.notes || undefined,
      bankAccountId: run.bankAccountId || undefined,
      receipts: run.receipts,
    }),
  })
}

export async function payPayrollRunApi(run: PayrollRunRecord) {
  if (!isApiAuthenticated() || !isUuid(run.id)) return
  await apiRequest<unknown>(`/crm/payroll/${encodeURIComponent(run.id)}/pay`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('nom_pay'),
    body: JSON.stringify({
      bankAccountId: run.bankAccountId || undefined,
      paymentDate: toIsoDate(run.paymentDate, true),
      paymentMethod: run.paymentMethod || 'Transferencia SPEI',
    }),
  })
}

export async function deletePayrollRunApi(id?: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/crm/payroll/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ============================================================================
// VENTAS & CATÁLOGO
// ============================================================================

export async function createCatalogItemApi(item: ProductServiceItem): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/sales/catalog', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('cat'),
    body: JSON.stringify({
      sku: item.sku,
      name: item.name,
      itemType: item.type === 'service' ? 'Servicio' : 'Producto',
      category: item.category,
      unit: item.unitOfMeasure,
      unitPrice: Number(item.unitPrice) || 0,
      costPrice: Number(item.cost) || 0,
      taxRate: parseTaxRateNum(item.taxRate),
      currency: item.currency || 'MXN',
      billingModel: item.billingModel === 'Recurrente' ? 'Recurrente' : 'Único',
      status: item.status,
      trackInventory: item.type === 'product',
      description: item.description || undefined,
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function updateCatalogItemApi(item: ProductServiceItem) {
  if (!isApiAuthenticated() || !isUuid(item.id)) return
  await apiRequest<unknown>(`/sales/catalog/${encodeURIComponent(item.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      sku: item.sku,
      name: item.name,
      itemType: item.type === 'service' ? 'Servicio' : 'Producto',
      category: item.category,
      unit: item.unitOfMeasure,
      unitPrice: Number(item.unitPrice) || 0,
      costPrice: Number(item.cost) || 0,
      taxRate: parseTaxRateNum(item.taxRate),
      currency: item.currency || 'MXN',
      billingModel: item.billingModel === 'Recurrente' ? 'Recurrente' : 'Único',
      status: item.status,
      trackInventory: item.type === 'product',
      description: item.description || undefined,
    }),
  })
}

export async function deleteCatalogItemApi(id?: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/sales/catalog/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function syncQuotesDiffApi(prev: Quote[], next: Quote[]) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((q) => [q.id, q]))
  for (const q of next) {
    const old = prevMap.get(q.id)
    const payload = {
      clientId: uuidOrUndefined(q.clientId),
      clientName: q.clientCompany || q.clientName || 'Cliente',
      issueDate: toIsoDate(q.date, true),
      validUntil: toIsoDate(q.expiryDate, true),
      status: q.status,
      currency: q.currency || 'MXN',
      items: toBackendLineItems(q.items),
      notes: q.notes || undefined,
    }
    if (!old) {
      await apiRequest<unknown>('/sales/quotes', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('cot'),
        body: JSON.stringify(payload),
      })
    } else if (old !== q && isUuid(q.id)) {
      await apiRequest<unknown>(`/sales/quotes/${encodeURIComponent(q.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
    }
  }
}

export async function convertQuoteToOrderApi(quote: Quote) {
  if (!isApiAuthenticated() || !isUuid(quote.id)) return null
  const res = await apiRequest<unknown>(`/sales/quotes/${encodeURIComponent(quote.id)}/convert-to-order`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('conv_ord'),
    body: JSON.stringify({}),
  })
  return unwrapEntity<Record<string, unknown>>(res)
}

export async function deleteQuoteApi(id?: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/sales/quotes/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createSalesOrderApi(ord: SalesOrder) {
  if (!isApiAuthenticated()) return null
  const res = await apiRequest<unknown>('/sales/orders', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('ped'),
    body: JSON.stringify({
      quoteId: uuidOrUndefined(ord.quoteId),
      clientId: uuidOrUndefined(ord.clientId),
      clientName: ord.clientCompany || ord.clientName || 'Cliente',
      orderDate: toIsoDate(ord.date, true),
      deliveryDate: toIsoDate(ord.deliveryDate, false) || undefined,
      status: ord.status,
      currency: ord.currency || 'MXN',
      items: toBackendLineItems(ord.items),
      notes: ord.notes || undefined,
    }),
  })
  return unwrapEntity<Record<string, unknown>>(res)
}

export async function syncOrdersDiffApi(prev: SalesOrder[], next: SalesOrder[]) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((o) => [o.id, o]))
  for (const ord of next) {
    const old = prevMap.get(ord.id)
    if (!old) {
      await apiRequest<unknown>('/sales/orders', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('ped'),
        body: JSON.stringify({
          quoteId: uuidOrUndefined(ord.quoteId),
          clientId: uuidOrUndefined(ord.clientId),
          clientName: ord.clientCompany || ord.clientName || 'Cliente',
          orderDate: toIsoDate(ord.date, true),
          deliveryDate: toIsoDate(ord.deliveryDate, false) || undefined,
          status: ord.status,
          currency: ord.currency || 'MXN',
          items: toBackendLineItems(ord.items),
          notes: ord.notes || undefined,
        }),
      })
    } else if (old !== ord && isUuid(ord.id)) {
      await apiRequest<unknown>(`/sales/orders/${encodeURIComponent(ord.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          clientId: uuidOrUndefined(ord.clientId),
          clientName: ord.clientCompany || ord.clientName || 'Cliente',
          orderDate: toIsoDate(ord.date, true),
          deliveryDate: toIsoDate(ord.deliveryDate, false) || undefined,
          currency: ord.currency || 'MXN',
          items: toBackendLineItems(ord.items),
          notes: ord.notes || undefined,
        }),
      })
      if (old.status !== ord.status) {
        await apiRequest<unknown>(`/sales/orders/${encodeURIComponent(ord.id)}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: ord.status }),
        })
      }
    }
  }
}

export async function deleteOrderApi(id?: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/sales/orders/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createSalesInvoiceApi(inv: InvoiceReceivable) {
  if (!isApiAuthenticated()) return null
  const items =
    inv.items && inv.items.length > 0
      ? toBackendLineItems(inv.items)
      : [
          {
            name: `Facturación ${inv.folio} (${inv.orderFolio || 'Venta directa'})`,
            quantity: 1,
            unitPrice: Math.max(0, Number(inv.subtotal) || Number(inv.total) || 0),
            discountPct: 0,
            taxRate: inv.subtotal > 0 && inv.tax > 0 ? Math.round((inv.tax / inv.subtotal) * 100) : 0,
          },
        ]
  const res = await apiRequest<unknown>('/sales/invoices', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('fac'),
    body: JSON.stringify({
      orderId: uuidOrUndefined(inv.orderId),
      clientName: inv.clientCompany || inv.clientName || 'Cliente',
      issueDate: toIsoDate(inv.issueDate, true),
      dueDate: toIsoDate(inv.dueDate, true),
      status: inv.status,
      currency: inv.currency || 'MXN',
      paidAmount: Number(inv.paidAmount) || 0,
      paymentMethod: inv.paymentMethod || 'Transferencia SPEI',
      items,
      notes: inv.notes || undefined,
    }),
  })
  return unwrapEntity<Record<string, unknown>>(res)
}

export async function deleteSalesInvoiceApi(id?: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/sales/invoices/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ============================================================================
// DEVOLUCIONES (CLIENTES & PROVEEDORES)
// ============================================================================

export async function createCustomerReturnApi(ret: CustomerReturn): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/sales/returns', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('dvc'),
    body: JSON.stringify({
      returnDate: toIsoDate(ret.date, true),
      orderId: uuidOrUndefined(ret.orderId),
      orderFolio: ret.orderFolio || undefined,
      invoiceId: uuidOrUndefined(ret.invoiceId),
      invoiceFolio: ret.invoiceFolio || undefined,
      clientName: ret.clientCompany || ret.clientName,
      warehouseId: uuidOrUndefined(ret.warehouseId),
      warehouseName: ret.warehouseName || undefined,
      reason: ret.reason,
      resolution: ret.resolution,
      items: toBackendReturnItems(ret.items),
      notes: ret.notes || undefined,
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function transitionCustomerReturnApi(
  returnId: string,
  payload: {
    action: 'transition' | 'request_approval' | 'approve' | 'reject_approval'
    targetStatus?: CustomerReturnStatus
    note?: string
    creditNoteFolio?: string
  }
) {
  if (!isApiAuthenticated() || !isUuid(returnId)) return
  await apiRequest<unknown>(`/sales/returns/${encodeURIComponent(returnId)}/transition`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('dvc_tr'),
    body: JSON.stringify(payload),
  })
}

export async function updateCustomerReturnNotesApi(returnId: string, notes: string) {
  if (!isApiAuthenticated() || !isUuid(returnId)) return
  await apiRequest<unknown>(`/sales/returns/${encodeURIComponent(returnId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ notes }),
  })
}

export async function deleteCustomerReturnApi(returnId: string) {
  if (!isApiAuthenticated() || !isUuid(returnId)) return
  await apiRequest<void>(`/sales/returns/${encodeURIComponent(returnId)}`, { method: 'DELETE' })
}

export async function createSupplierReturnApi(ret: SupplierReturn): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/compras/returns', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('dvp'),
    body: JSON.stringify({
      returnDate: toIsoDate(ret.date, true),
      purchaseOrderId: uuidOrUndefined(ret.purchaseOrderId),
      billId: uuidOrUndefined(ret.billId),
      supplierName: ret.supplierCompany || ret.supplierContact,
      warehouseId: uuidOrUndefined(ret.warehouseId),
      reason: ret.reason,
      resolution: ret.resolution,
      status: ret.status,
      rmaSupplierCode: ret.rmaSupplierCode || undefined,
      creditNoteFolio: ret.creditNoteFolio || undefined,
      items: toBackendReturnItems(ret.items),
      notes: ret.notes || undefined,
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function transitionSupplierReturnApi(
  returnId: string,
  payload: {
    action: 'transition' | 'request_approval' | 'approve' | 'reject_approval'
    targetStatus?: SupplierReturnStatus
    note?: string
    creditNoteFolio?: string
    rmaSupplierCode?: string
  }
) {
  if (!isApiAuthenticated() || !isUuid(returnId)) return
  await apiRequest<unknown>(`/compras/returns/${encodeURIComponent(returnId)}/transition`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('dvp_tr'),
    body: JSON.stringify(payload),
  })
}

export async function updateSupplierReturnDetailsApi(
  returnId: string,
  updates: { notes?: string; rmaSupplierCode?: string }
) {
  if (!isApiAuthenticated() || !isUuid(returnId)) return
  await apiRequest<unknown>(`/compras/returns/${encodeURIComponent(returnId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  })
}

export async function deleteSupplierReturnApi(returnId: string) {
  if (!isApiAuthenticated() || !isUuid(returnId)) return
  await apiRequest<void>(`/compras/returns/${encodeURIComponent(returnId)}`, { method: 'DELETE' })
}

// ============================================================================
// COMPRAS (REQUISICIONES, ÓRDENES DE COMPRA, FACTURAS CXP)
// ============================================================================

export async function createRequisitionApi(req: PurchaseRequisition): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/compras/requisitions', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('req'),
    body: JSON.stringify({
      folio: req.folio,
      requestDate: toIsoDate(req.date, true),
      requesterName: req.requestedBy || 'Usuario',
      departmentName: req.department || undefined,
      warehouseId: uuidOrUndefined(req.warehouseId),
      warehouseName: req.warehouseName || undefined,
      priority: req.priority,
      status: req.status,
      neededBy: toIsoDate(req.neededByDate, false) || undefined,
      items: req.items.map((it) => ({
        sku: it.sku || undefined,
        name: it.name,
        quantity: Math.max(1, Number(it.quantity) || 1),
        unitPrice: Math.max(0, Number(it.estimatedUnitCost) || 0),
        taxRate: 16,
      })),
      notes: req.notes || undefined,
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function updateRequisitionStatusApi(reqId: string, status: 'Aprobada' | 'Rechazada') {
  if (!isApiAuthenticated() || !isUuid(reqId)) return
  await apiRequest<unknown>(`/compras/requisitions/${encodeURIComponent(reqId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
}

export async function convertRequisitionToOrderApi(
  reqId: string,
  supplierName: string,
  warehouseId?: string,
  expectedDate?: string,
  notes?: string
) {
  if (!isApiAuthenticated() || !isUuid(reqId)) return null
  return apiRequest<unknown>(`/compras/requisitions/${encodeURIComponent(reqId)}/convert-to-order`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('req_oc'),
    body: JSON.stringify({
      supplierName,
      warehouseId: uuidOrUndefined(warehouseId),
      expectedDate: toIsoDate(expectedDate, false) || undefined,
      notes: notes || undefined,
    }),
  })
}

export async function deleteRequisitionApi(reqId: string) {
  if (!isApiAuthenticated() || !isUuid(reqId)) return
  await apiRequest<void>(`/compras/requisitions/${encodeURIComponent(reqId)}`, { method: 'DELETE' })
}

export async function syncPurchaseOrdersDiffApi(prev: PurchaseOrder[], next: PurchaseOrder[]) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((p) => [p.id, p]))
  for (const po of next) {
    const old = prevMap.get(po.id)
    const items = po.items.map((it) => ({
      sku: it.sku || undefined,
      name: it.name,
      quantity: Math.max(1, Number(it.quantity) || 1),
      unitPrice: Math.max(0, Number(it.unitCost) || 0),
      taxRate: parseTaxRateNum(it.taxRate),
      receivedQty: Number(it.receivedQty) || 0,
    }))
    if (!old) {
      await apiRequest<unknown>('/compras/orders', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('oc'),
        body: JSON.stringify({
          folio: po.folio,
          supplierName: po.supplierCompany,
          warehouseId: uuidOrUndefined(po.warehouseId),
          warehouseName: po.warehouseName || undefined,
          orderDate: toIsoDate(po.date, true),
          expectedDate: toIsoDate(po.expectedDeliveryDate, false) || undefined,
          status: mapPoStatusToBackend(po.status),
          currency: po.currency || 'MXN',
          items,
          notes: po.notes || undefined,
        }),
      })
    } else if (old !== po && isUuid(po.id)) {
      await apiRequest<unknown>(`/compras/orders/${encodeURIComponent(po.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          supplierName: po.supplierCompany,
          warehouseId: uuidOrUndefined(po.warehouseId),
          warehouseName: po.warehouseName || undefined,
          expectedDate: toIsoDate(po.expectedDeliveryDate, false) || undefined,
          currency: po.currency || 'MXN',
          items,
          notes: po.notes || undefined,
        }),
      })
      if (old.status !== po.status) {
        await apiRequest<unknown>(`/compras/orders/${encodeURIComponent(po.id)}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: mapPoStatusToBackend(po.status) }),
        })
      }
    }
  }
}

export async function deletePurchaseOrderApi(poId: string) {
  if (!isApiAuthenticated() || !isUuid(poId)) return
  await apiRequest<void>(`/compras/orders/${encodeURIComponent(poId)}`, { method: 'DELETE' })
}

export async function createSupplierBillApi(bill: BillPayable): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const taxPct = bill.subtotal > 0 && bill.tax > 0 ? Math.round((bill.tax / bill.subtotal) * 100) : 0
  const res = await apiRequest<unknown>('/compras/bills', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('bill'),
    body: JSON.stringify({
      folio: bill.folio,
      supplierName: bill.supplierCompany,
      issueDate: toIsoDate(bill.issueDate, true),
      dueDate: toIsoDate(bill.dueDate, true),
      status: bill.status,
      currency: bill.currency || 'MXN',
      paidAmount: Number(bill.paidAmount) || 0,
      paymentMethod: bill.paymentMethod || 'Transferencia SPEI',
      items: [
        {
          name: `Factura ${bill.folio}${bill.purchaseOrderFolio ? ` (${bill.purchaseOrderFolio})` : ''}`,
          quantity: 1,
          unitPrice: Math.max(0, Number(bill.subtotal) || Number(bill.total) || 0),
          taxRate: taxPct,
        },
      ],
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function createBillFromPoApi(po: PurchaseOrder) {
  if (!isApiAuthenticated() || !isUuid(po.id)) return null
  return apiRequest<unknown>(`/compras/orders/${encodeURIComponent(po.id)}/convert-to-bill`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('po_bill'),
    body: JSON.stringify({}),
  })
}

export async function deleteSupplierBillApi(id: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/compras/bills/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ============================================================================
// OPERACIONES (INVENTARIO, MOVIMIENTOS, TRASLADOS, ENTREGAS)
// ============================================================================

export async function syncInventoryDiffApi(
  prev: InventoryItemLocation[],
  next: InventoryItemLocation[]
) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((i) => [i.id, i]))
  for (const item of next) {
    const old = prevMap.get(item.id)
    if (!old) {
      await apiRequest<unknown>('/operaciones/inventory', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('inv'),
        body: JSON.stringify({
          productId: item.productId || item.id,
          sku: item.sku,
          productName: item.name,
          category: item.category || undefined,
          warehouseId: item.warehouseId,
          warehouseName: item.warehouseName,
          stockQuantity: Number(item.stock) || 0,
          reservedQuantity: Number(item.reserved) || 0,
          inTransitQuantity: Number(item.inTransit) || 0,
          minStock: Number(item.minStock) || 0,
          thresholdSource: item.thresholdSource || 'sku',
          unitCost: Number(item.cost) || 0,
          unitOfMeasure: item.unitOfMeasure || 'Pza',
          locationBin: item.locationBin || 'General',
        }),
      })
    } else if (old !== item && isUuid(item.id)) {
      if (old.stock !== item.stock) {
        const delta = item.stock - old.stock
        await apiRequest<unknown>(`/operaciones/inventory/${encodeURIComponent(item.id)}/adjust`, {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('inv_adj'),
          body: JSON.stringify({
            type: delta >= 0 ? 'Ajuste positivo' : 'Ajuste negativo',
            quantity: Math.abs(delta),
            deltaQuantity: delta,
            reason: 'Actualización operativa desde interfaz',
          }),
        })
      }
      if (old.minStock !== item.minStock) {
        await apiRequest<unknown>(`/operaciones/inventory/${encodeURIComponent(item.id)}/threshold`, {
          method: 'PATCH',
          body: JSON.stringify({
            minStock: Math.max(0, Number(item.minStock) || 0),
            thresholdSource: item.thresholdSource || 'sku',
          }),
        })
      }
      if (
        old.name !== item.name ||
        old.cost !== item.cost ||
        old.locationBin !== item.locationBin ||
        old.reserved !== item.reserved ||
        old.inTransit !== item.inTransit
      ) {
        await apiRequest<unknown>(`/operaciones/inventory/${encodeURIComponent(item.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            productName: item.name,
            unitCost: Number(item.cost) || 0,
            locationBin: item.locationBin || undefined,
            reservedQuantity: Number(item.reserved) || 0,
            inTransitQuantity: Number(item.inTransit) || 0,
          }),
        })
      }
    }
  }
}

export async function deleteInventoryItemApi(id: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/operaciones/inventory/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createMovementApi(
  mov: StockMovement,
  warehouseIdFallback?: string
) {
  if (!isApiAuthenticated()) return
  await apiRequest<unknown>('/operaciones/movements', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('mov'),
    body: JSON.stringify({
      folio: mov.folio,
      movementDate: toIsoDate(mov.date, true),
      productId: mov.sku || mov.id,
      sku: mov.sku,
      productName: mov.productName,
      warehouseId: warehouseIdFallback || 'wh_central',
      movementType: mov.type,
      quantity: mov.quantity === 0 ? 1 : mov.quantity,
      referenceDoc: mov.referenceDoc || undefined,
      reason: mov.reason || 'Movimiento manual',
      applyInventory: false,
    }),
  })
}

export async function syncTransfersDiffApi(prev: InventoryTransfer[], next: InventoryTransfer[]) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((t) => [t.id, t]))
  for (const tr of next) {
    const old = prevMap.get(tr.id)
    if (!old) {
      await apiRequest<unknown>('/operaciones/transfers', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('trf'),
        body: JSON.stringify({
          folio: tr.folio,
          transferDate: toIsoDate(tr.date, true),
          expectedArrival: toIsoDate(tr.expectedArrival, false) || undefined,
          fromWarehouseId: tr.sourceWarehouseId,
          toWarehouseId: tr.targetWarehouseId,
          mode: tr.status === 'Completado' ? 'immediate' : 'in_transit',
          carrierOrMethod: tr.carrierOrMethod || 'Unidad interna',
          responsibleUser: tr.responsibleUser || 'Operaciones',
          items: tr.items.map((it) => ({
            inventoryItemId: it.inventoryItemId || undefined,
            productId: it.productId || it.sku,
            sku: it.sku,
            name: it.name,
            unitOfMeasure: it.unitOfMeasure || 'Pza',
            quantity: Math.max(1, Number(it.quantity) || 1),
            unitCost: Math.max(0, Number(it.unitCost) || 0),
            sourceBin: it.sourceBin || undefined,
            targetBin: it.targetBin || undefined,
          })),
          notes: tr.notes || undefined,
        }),
      })
    } else if (old.status !== tr.status && isUuid(tr.id)) {
      if (tr.status === 'Completado') {
        await apiRequest<unknown>(`/operaciones/transfers/${encodeURIComponent(tr.id)}/complete`, {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('trf_ok'),
          body: JSON.stringify({}),
        })
      } else if (tr.status === 'Cancelado') {
        await apiRequest<unknown>(`/operaciones/transfers/${encodeURIComponent(tr.id)}/cancel`, {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('trf_cx'),
          body: JSON.stringify({}),
        })
      }
    }
  }
}

export async function deleteTransferApi(id: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/operaciones/transfers/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function syncShipmentsDiffApi(prev: ShipmentDelivery[], next: ShipmentDelivery[]) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((s) => [s.id, s]))
  for (const sh of next) {
    const old = prevMap.get(sh.id)
    if (!old) {
      await apiRequest<unknown>('/operaciones/shipments', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('env'),
        body: JSON.stringify({
          folio: sh.folio,
          orderFolio: sh.orderFolio || undefined,
          clientCompany: sh.clientCompany || undefined,
          clientName: sh.clientName || undefined,
          carrier: sh.carrier || 'Mensajería local',
          trackingNumber: sh.trackingNumber || undefined,
          status: sh.status,
          shippingDate: toIsoDate(sh.shippingDate, true),
          estimatedDelivery: toIsoDate(sh.estimatedDelivery, false) || undefined,
          actualDeliveryDate: toIsoDate(sh.actualDeliveryDate, false) || undefined,
          address: sh.address || undefined,
          packages: Math.max(1, Number(sh.packages) || 1),
          notes: sh.notes || undefined,
        }),
      })
    } else if (old !== sh && isUuid(sh.id)) {
      await apiRequest<unknown>(`/operaciones/shipments/${encodeURIComponent(sh.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          carrier: sh.carrier,
          trackingNumber: sh.trackingNumber || undefined,
          estimatedDelivery: toIsoDate(sh.estimatedDelivery, false) || undefined,
          actualDeliveryDate: toIsoDate(sh.actualDeliveryDate, false) || undefined,
          address: sh.address || undefined,
          packages: Math.max(1, Number(sh.packages) || 1),
          notes: sh.notes || undefined,
        }),
      })
      if (old.status !== sh.status) {
        await apiRequest<unknown>(`/operaciones/shipments/${encodeURIComponent(sh.id)}/status`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: sh.status,
            trackingNumber: sh.trackingNumber || undefined,
            actualDeliveryDate: toIsoDate(sh.actualDeliveryDate, false) || undefined,
          }),
        })
      }
    }
  }
}

export async function deleteShipmentApi(id: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/operaciones/shipments/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ============================================================================
// FINANZAS & EBP
// ============================================================================

export async function createReceivableApi(
  r: InvoiceReceivable,
  opts?: { invoiceId?: string }
) {
  if (!isApiAuthenticated()) return null
  const res = await apiRequest<unknown>('/finanzas/receivables', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('cxc'),
    body: JSON.stringify({
      folio: r.folio,
      invoiceId: uuidOrUndefined(opts?.invoiceId),
      orderId: uuidOrUndefined(r.orderId),
      orderFolio: r.orderFolio || undefined,
      clientCompany: r.clientCompany,
      clientName: r.clientName || r.clientCompany,
      clientRfc: r.clientRfc || undefined,
      issueDate: toIsoDate(r.issueDate, true),
      dueDate: toIsoDate(r.dueDate, true),
      subtotal: Math.max(0, Number(r.subtotal) || 0),
      tax: Math.max(0, Number(r.tax) || 0),
      total: Math.max(0, Number(r.total) || 0),
      paidAmount: Math.max(0, Number(r.paidAmount) || 0),
      status: r.status,
      currency: r.currency || 'MXN',
      paymentMethod: r.paymentMethod || 'Transferencia SPEI',
      paymentTerms: r.paymentTerms || undefined,
      cfdiUse: r.cfdiUse || undefined,
      billingPercentage: r.billingPercentage,
      notes: r.notes || undefined,
    }),
  })
  return unwrapEntity<Record<string, unknown>>(res)
}

export async function syncReceivablesDiffApi(
  prev: InvoiceReceivable[],
  next: InvoiceReceivable[]
) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((r) => [r.id, r]))
  for (const r of next) {
    const old = prevMap.get(r.id)
    if (!old) {
      await apiRequest<unknown>('/finanzas/receivables', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('cxc'),
        body: JSON.stringify({
          folio: r.folio,
          orderId: uuidOrUndefined(r.orderId),
          orderFolio: r.orderFolio || undefined,
          clientCompany: r.clientCompany,
          clientName: r.clientName || r.clientCompany,
          clientRfc: r.clientRfc || undefined,
          issueDate: toIsoDate(r.issueDate, true),
          dueDate: toIsoDate(r.dueDate, true),
          subtotal: Math.max(0, Number(r.subtotal) || 0),
          tax: Math.max(0, Number(r.tax) || 0),
          total: Math.max(0, Number(r.total) || 0),
          paidAmount: Math.max(0, Number(r.paidAmount) || 0),
          status: r.status,
          currency: r.currency || 'MXN',
          paymentMethod: r.paymentMethod || 'Transferencia SPEI',
          paymentTerms: r.paymentTerms || undefined,
          cfdiUse: r.cfdiUse || undefined,
          billingPercentage: r.billingPercentage,
          notes: r.notes || undefined,
        }),
      })
    } else if (old !== r && isUuid(r.id)) {
      await apiRequest<unknown>(`/finanzas/receivables/${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          paidAmount: Math.max(0, Number(r.paidAmount) || 0),
          status: r.status,
          paymentMethod: r.paymentMethod || undefined,
          notes: r.notes || undefined,
        }),
      })
    }
  }
}

export async function deleteReceivableApi(id: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/finanzas/receivables/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function syncPayablesDiffApi(prev: BillPayable[], next: BillPayable[]) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((p) => [p.id, p]))
  for (const p of next) {
    const old = prevMap.get(p.id)
    if (!old) {
      await apiRequest<unknown>('/finanzas/payables', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('cxp'),
        body: JSON.stringify({
          folio: p.folio,
          purchaseOrderFolio: p.purchaseOrderFolio || undefined,
          supplierCompany: p.supplierCompany,
          supplierContact: p.supplierContact || p.supplierCompany,
          issueDate: toIsoDate(p.issueDate, true),
          dueDate: toIsoDate(p.dueDate, true),
          subtotal: Math.max(0, Number(p.subtotal) || 0),
          tax: Math.max(0, Number(p.tax) || 0),
          total: Math.max(0, Number(p.total) || 0),
          paidAmount: Math.max(0, Number(p.paidAmount) || 0),
          status: p.status,
          currency: p.currency || 'MXN',
          paymentMethod: p.paymentMethod || 'Transferencia SPEI',
        }),
      })
    } else if (old !== p && isUuid(p.id)) {
      await apiRequest<unknown>(`/finanzas/payables/${encodeURIComponent(p.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          paidAmount: Math.max(0, Number(p.paidAmount) || 0),
          status: p.status,
          paymentMethod: p.paymentMethod || undefined,
        }),
      })
    }
  }
}

export async function deletePayableApi(id: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/finanzas/payables/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createTransactionApi(txn: PaymentTransaction) {
  if (!isApiAuthenticated()) return
  await apiRequest<unknown>('/finanzas/transactions', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('txn'),
    body: JSON.stringify({
      folio: txn.folio,
      transactionDate: toIsoDate(txn.date, true),
      type: txn.type,
      entityName: txn.entityName || 'Operación general',
      reference: txn.reference || txn.folio,
      amount: txn.amount === 0 ? 1 : txn.amount,
      method: txn.method || 'SPEI',
      accountName: txn.account || 'Cuenta operativa',
      applyToBankBalance: false,
    }),
  })
}

export async function updateBankAccountBalanceApi(accountId: string, balance: number) {
  if (!isApiAuthenticated() || !isUuid(accountId)) return
  await apiRequest<unknown>(`/finanzas/bank-accounts/${encodeURIComponent(accountId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ balance }),
  })
}

export async function updateBankAccountPackValuesApi(
  accountId: string,
  packCode: string,
  values: Record<string, string>
) {
  if (!isApiAuthenticated() || !isUuid(accountId)) return
  await apiRequest<unknown>(`/finanzas/bank-accounts/${encodeURIComponent(accountId)}/pack-values`, {
    method: 'PATCH',
    body: JSON.stringify({ packCode, values }),
  })
}

export async function syncChartAccountsDiffApi(prev: ChartAccount[], next: ChartAccount[]) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((a) => [a.id, a]))
  for (const acc of next) {
    const old = prevMap.get(acc.id)
    if (!old) {
      await apiRequest<unknown>('/finanzas/chart-accounts', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('cta'),
        body: JSON.stringify({
          code: acc.code,
          name: acc.name,
          type: acc.type,
          nature: acc.nature,
          balance: Number(acc.balance) || 0,
          description: acc.description || undefined,
          status: acc.status,
        }),
      })
    } else if (old !== acc && isUuid(acc.id)) {
      await apiRequest<unknown>(`/finanzas/chart-accounts/${encodeURIComponent(acc.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: acc.code,
          name: acc.name,
          type: acc.type,
          nature: acc.nature,
          balance: Number(acc.balance) || 0,
          description: acc.description || undefined,
          status: acc.status,
        }),
      })
    }
  }
}

export async function deleteChartAccountApi(id: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/finanzas/chart-accounts/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function syncEbpPacksDiffApi(prev: BankFormatPack[], next: BankFormatPack[]) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((p) => [p.id, p]))
  for (const pack of next) {
    const old = prevMap.get(pack.id)
    if (old && old.installed !== pack.installed && isUuid(pack.id)) {
      await apiRequest<unknown>(
        `/finanzas/ebp/packs/${encodeURIComponent(pack.id)}/${pack.installed ? 'install' : 'uninstall'}`,
        {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('ebp_pk'),
          body: JSON.stringify({}),
        }
      )
    }
  }
}

export async function createEbpBatchApi(batch: ElectronicPaymentBatch): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/finanzas/ebp/batches', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('ebp_batch'),
    body: JSON.stringify({
      folio: batch.folio,
      batchType: batch.batchType,
      aggregationMode: batch.aggregationMode || 'individual',
      packId: uuidOrUndefined(batch.packId),
      packName: batch.packName,
      packVersion: batch.packVersion,
      bankAccountId: batch.bankAccountId,
      currency: batch.currency || 'MXN',
      sourceRefId: batch.sourceRefId || undefined,
      sourceFolio: batch.sourceFolio || undefined,
      executionDate: toIsoDate(batch.executionDate, true),
      status: batch.status === 'Validado' ? 'Validado' : 'Archivo generado',
      generatedFilename: batch.generatedFilename,
      generatedContent: batch.generatedContent,
      encoding: batch.encoding || 'UTF-8',
      lines: batch.lines.map((l) => ({
        id: l.id,
        sourceLineId: l.sourceLineId,
        beneficiaryName: l.beneficiaryName,
        beneficiaryCode: l.beneficiaryCode || '',
        rfc: l.rfc || undefined,
        bankName: l.bankName || '',
        clabe: l.clabe || '',
        accountNumber: l.accountNumber || undefined,
        amount: Math.max(0, Number(l.amount) || 0),
        reference: l.reference || '',
        concept: l.concept || '',
        isSameBank: Boolean(l.isSameBank),
        customValues: l.customValues || {},
        validationErrors: l.validationErrors || [],
        included: l.included !== false,
        aggregationMode: l.aggregationMode,
        selectedBankAccountId: l.selectedBankAccountId || undefined,
        selectedBankAlias: l.selectedBankAlias || undefined,
        paymentReason: l.paymentReason || undefined,
        billAllocations: l.billAllocations,
      })),
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function applyEbpBatchApi(batchId: string) {
  if (!isApiAuthenticated() || !isUuid(batchId)) return
  await apiRequest<unknown>(`/finanzas/ebp/batches/${encodeURIComponent(batchId)}/apply`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('ebp_apply'),
    body: JSON.stringify({}),
  })
}

export async function deleteEbpBatchApi(batchId: string) {
  if (!isApiAuthenticated() || !isUuid(batchId)) return
  await apiRequest<void>(`/finanzas/ebp/batches/${encodeURIComponent(batchId)}`, { method: 'DELETE' })
}

// ============================================================================
// GASTOS
// ============================================================================

export async function createExpenseApi(exp: ExpenseRecord): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/gastos/expenses', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('gas'),
    body: JSON.stringify({
      folio: exp.folio,
      expenseDate: toIsoDate(exp.date, true),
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
      description: exp.description.trim().length >= 2 ? exp.description.trim() : `${exp.category} - gasto`,
      beneficiary: exp.beneficiary.trim().length >= 2 ? exp.beneficiary.trim() : 'Beneficiario',
      amount: Math.max(0.01, Number(exp.amount) || 0.01),
      tax: Math.max(0, Number(exp.tax) || 0),
      paymentMethod: exp.paymentMethod || 'Transferencia SPEI',
      referenceDoc: exp.referenceDoc || undefined,
      issuerRfc: exp.issuerRfc || undefined,
      isRecurring: Boolean(exp.isRecurring),
      recurrenceId: uuidOrUndefined(exp.recurrenceId),
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function updateExpenseApi(exp: ExpenseRecord) {
  if (!isApiAuthenticated() || !isUuid(exp.id)) return
  await apiRequest<unknown>(`/gastos/expenses/${encodeURIComponent(exp.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      expenseDate: toIsoDate(exp.date, true),
      category: exp.category,
      companyCategory: exp.companyCategory,
      expenseNature: exp.expenseNature,
      costBehavior: exp.costBehavior,
      departmentId: uuidOrUndefined(exp.departmentId),
      departmentName: exp.departmentName || undefined,
      locationId: uuidOrUndefined(exp.locationId),
      locationName: exp.locationName || undefined,
      description: exp.description,
      beneficiary: exp.beneficiary,
      amount: Math.max(0.01, Number(exp.amount) || 0.01),
      tax: Math.max(0, Number(exp.tax) || 0),
      paymentMethod: exp.paymentMethod,
      referenceDoc: exp.referenceDoc || undefined,
      issuerRfc: exp.issuerRfc || undefined,
    }),
  })
}

export async function updateExpenseStatusApi(expenseId: string, nextStatus: ExpenseStatus) {
  if (!isApiAuthenticated() || !isUuid(expenseId)) return
  const action =
    nextStatus === 'Aprobado' ? 'approve' : nextStatus === 'Pagado' ? 'pay' : nextStatus === 'Cancelado' ? 'cancel' : null
  if (!action) return
  await apiRequest<unknown>(`/gastos/expenses/${encodeURIComponent(expenseId)}/${action}`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey(`gas_${action}`),
    body: JSON.stringify({}),
  })
}

export async function deleteExpenseApi(expenseId: string) {
  if (!isApiAuthenticated() || !isUuid(expenseId)) return
  await apiRequest<void>(`/gastos/expenses/${encodeURIComponent(expenseId)}`, { method: 'DELETE' })
}

export async function saveBudgetApi(
  budget: ExpenseBudgetRule,
  isExisting: boolean
): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const payload = {
    nature: budget.nature,
    category: budget.category || undefined,
    departmentName: budget.departmentName || undefined,
    monthlyLimit: Math.max(1, Number(budget.monthlyLimit) || 1),
    warningThresholdPct: budget.warningThresholdPct || 80,
    criticalThresholdPct: budget.criticalThresholdPct || 100,
    alertsEnabled: budget.alertsEnabled !== false,
    active: budget.active !== false,
  }
  if (isExisting && isUuid(budget.id)) {
    await apiRequest<unknown>(`/gastos/budgets/${encodeURIComponent(budget.id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
    return budget.id
  }
  const res = await apiRequest<unknown>('/gastos/budgets', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('bdg'),
    body: JSON.stringify(payload),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function toggleBudgetApi(budget: ExpenseBudgetRule) {
  if (!isApiAuthenticated() || !isUuid(budget.id)) return
  await apiRequest<unknown>(`/gastos/budgets/${encodeURIComponent(budget.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ active: !budget.active }),
  })
}

export async function createRecurringExpenseApi(
  tpl: RecurringExpenseTemplate
): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/gastos/recurring', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('rec'),
    body: JSON.stringify({
      title: tpl.title.trim().length >= 2 ? tpl.title.trim() : 'Gasto recurrente',
      nature: tpl.nature,
      category: tpl.category,
      costBehavior: tpl.costBehavior,
      beneficiary: tpl.beneficiary.trim().length >= 2 ? tpl.beneficiary.trim() : 'Beneficiario',
      description: tpl.description.trim().length >= 2 ? tpl.description.trim() : tpl.title,
      amount: Math.max(0.01, Number(tpl.amount) || 0.01),
      hasTax: tpl.hasTax,
      paymentMethod: tpl.paymentMethod || 'Transferencia SPEI',
      bankAccountId: uuidOrUndefined(tpl.bankAccountId),
      bankAccountName: tpl.bankAccountName || undefined,
      departmentId: uuidOrUndefined(tpl.departmentId),
      departmentName: tpl.departmentName || undefined,
      locationId: uuidOrUndefined(tpl.locationId),
      locationName: tpl.locationName || undefined,
      frequency: tpl.frequency,
      nextRunDate: toIsoDate(tpl.nextRunDate, true),
      active: tpl.active !== false,
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function updateRecurringExpenseApi(tpl: RecurringExpenseTemplate) {
  if (!isApiAuthenticated() || !isUuid(tpl.id)) return
  await apiRequest<unknown>(`/gastos/recurring/${encodeURIComponent(tpl.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      title: tpl.title,
      nature: tpl.nature,
      category: tpl.category,
      costBehavior: tpl.costBehavior,
      beneficiary: tpl.beneficiary,
      description: tpl.description,
      amount: Math.max(0.01, Number(tpl.amount) || 0.01),
      hasTax: tpl.hasTax,
      paymentMethod: tpl.paymentMethod,
      bankAccountId: uuidOrUndefined(tpl.bankAccountId),
      bankAccountName: tpl.bankAccountName || undefined,
      departmentId: uuidOrUndefined(tpl.departmentId),
      departmentName: tpl.departmentName || undefined,
      frequency: tpl.frequency,
      nextRunDate: toIsoDate(tpl.nextRunDate, true),
      active: tpl.active,
    }),
  })
}

export async function toggleRecurringExpenseApi(tpl: RecurringExpenseTemplate) {
  if (!isApiAuthenticated() || !isUuid(tpl.id)) return
  await apiRequest<unknown>(`/gastos/recurring/${encodeURIComponent(tpl.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ active: !tpl.active }),
  })
}

export async function runRecurringExpenseApi(tplId: string) {
  if (!isApiAuthenticated() || !isUuid(tplId)) return
  await apiRequest<unknown>(`/gastos/recurring/${encodeURIComponent(tplId)}/run`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('rec_run'),
    body: JSON.stringify({ runDate: new Date().toISOString().slice(0, 10) }),
  })
}

export async function deleteRecurringExpenseApi(tplId: string) {
  if (!isApiAuthenticated() || !isUuid(tplId)) return
  await apiRequest<void>(`/gastos/recurring/${encodeURIComponent(tplId)}`, { method: 'DELETE' })
}

// ============================================================================
// ADMINISTRACIÓN (SUBSIDIARIAS, DEPARTAMENTOS, UBICACIONES, FLUJOS)
// ============================================================================

export async function createSubsidiaryApi(sub: SubsidiaryRecord): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/empresas', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('emp_sub'),
    body: JSON.stringify({
      code: sub.code,
      legalName: sub.legalName || sub.name,
      tradeName: sub.name,
      taxId: sub.taxId || 'XAXX010101000',
      country: sub.country || 'México',
      currency: sub.currency || 'MXN',
      status: sub.active ? 'Activa' : 'Inactiva',
      isHeadquarters: Boolean(sub.isHolding),
      parentSubsidiaryId: sub.isHolding ? null : uuidOrUndefined(sub.parentSubsidiaryId) ?? null,
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function syncSubsidiariesDiffApi(
  prev: SubsidiaryRecord[],
  next: SubsidiaryRecord[]
) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((s) => [s.id, s]))
  for (const sub of next) {
    const old = prevMap.get(sub.id)
    if (!old) {
      await createSubsidiaryApi(sub)
    } else if (old !== sub && isUuid(sub.id)) {
      await apiRequest<unknown>(`/empresas/${encodeURIComponent(sub.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: sub.code,
          legalName: sub.legalName || sub.name,
          tradeName: sub.name,
          taxId: sub.taxId,
          country: sub.country,
          currency: sub.currency,
          status: sub.active ? 'Activa' : 'Inactiva',
          isHeadquarters: Boolean(sub.isHolding),
          parentSubsidiaryId: sub.isHolding ? null : uuidOrUndefined(sub.parentSubsidiaryId) ?? null,
        }),
      })
    }
  }
}

export async function deleteSubsidiaryApi(id: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/empresas/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createDepartmentApi(dep: DepartmentRecord): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/admin/departments', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('dep'),
    body: JSON.stringify({
      code: dep.code,
      name: dep.name,
      costCenter: dep.costCenter || dep.code,
      leader: dep.leader || 'Sin líder',
      subsidiaryId: uuidOrUndefined(dep.subsidiaryIds?.[0]),
      status: dep.active ? 'Activo' : 'Inactivo',
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function syncDepartmentsDiffApi(
  prev: DepartmentRecord[],
  next: DepartmentRecord[]
) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((d) => [d.id, d]))
  for (const dep of next) {
    const old = prevMap.get(dep.id)
    if (!old) {
      await createDepartmentApi(dep)
    } else if (old !== dep && isUuid(dep.id)) {
      await apiRequest<unknown>(`/admin/departments/${encodeURIComponent(dep.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: dep.code,
          name: dep.name,
          costCenter: dep.costCenter || dep.code,
          leader: dep.leader || 'Sin líder',
          subsidiaryId: uuidOrUndefined(dep.subsidiaryIds?.[0]) ?? null,
          status: dep.active ? 'Activo' : 'Inactivo',
        }),
      })
    }
  }
}

export async function deleteDepartmentApi(id: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/admin/departments/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createLocationApi(loc: PhysicalLocationRecord): Promise<string | undefined> {
  if (!isApiAuthenticated()) return undefined
  const res = await apiRequest<unknown>('/admin/locations', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('loc'),
    body: JSON.stringify({
      code: loc.code,
      name: loc.name,
      type: mapLocationTypeToBackend(loc.type),
      city: loc.city || 'Ciudad',
      state: loc.state || 'Estado',
      address: loc.address || 'Sin dirección',
      subsidiaryId: uuidOrUndefined(loc.subsidiaryIds?.[0]),
      status: loc.active ? 'Activa' : 'Inactiva',
    }),
  })
  return unwrapEntity<{ id: string }>(res)?.id
}

export async function syncLocationsDiffApi(
  prev: PhysicalLocationRecord[],
  next: PhysicalLocationRecord[]
) {
  if (!isApiAuthenticated()) return
  const prevMap = new Map(prev.map((l) => [l.id, l]))
  for (const loc of next) {
    const old = prevMap.get(loc.id)
    if (!old) {
      await createLocationApi(loc)
    } else if (old !== loc && isUuid(loc.id)) {
      await apiRequest<unknown>(`/admin/locations/${encodeURIComponent(loc.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: loc.code,
          name: loc.name,
          type: mapLocationTypeToBackend(loc.type),
          city: loc.city || 'Ciudad',
          state: loc.state || 'Estado',
          address: loc.address || 'Sin dirección',
          subsidiaryId: uuidOrUndefined(loc.subsidiaryIds?.[0]) ?? null,
          status: loc.active ? 'Activa' : 'Inactiva',
        }),
      })
    }
  }
}

export async function deleteLocationApi(id: string) {
  if (!isApiAuthenticated() || !isUuid(id)) return
  await apiRequest<void>(`/admin/locations/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function updateReturnWorkflowsApi(next: ReturnWorkflowsSettings) {
  if (!isApiAuthenticated()) return
  await apiRequest<unknown>('/admin/return-workflows', {
    method: 'PUT',
    body: JSON.stringify({
      customer: {
        initialStatus: next.customer.initialStatus,
        preventDeleteAfterSettlement: next.customer.preventDeleteAfterSettlement,
        steps: next.customer.steps,
      },
      supplier: {
        initialStatus: next.supplier.initialStatus,
        preventDeleteAfterSettlement: next.supplier.preventDeleteAfterSettlement,
        steps: next.supplier.steps,
      },
    }),
  })
}

// ============================================================================
// CONFIGURACIÓN · ROLES E INTEGRACIONES (CUSTOM Y COMERCIALES)
// ============================================================================

interface BackendRoleRow {
  id: string
  name: string
  description: string
  sectionPermissions: RoleSectionPermissions
  builtInKey?: RoleBuiltInKey | null
  forApiIntegration?: boolean
}

interface BackendApiKeyRow {
  id: string
  organizationId: string
  name: string
  externalSystem?: string
  systemType?: string
  description?: string
  environment?: 'production' | 'sandbox'
  roleId: string
  keyPrefix: string
  apiKeySecret?: string
  status: 'active' | 'paused' | 'revoked'
  webhookCallbackUrl?: string
  ipAllowlist?: string
  rateLimitPerMin: number
  requestsCount?: number
  lastUsedAt?: string | null
  recentLogs?: Array<Record<string, unknown>>
  createdAt: string
  updatedAt?: string
}

interface BackendCommercialRow {
  id: string
  organizationId: string
  marketplaceId: string
  name: string
  vendor: string
  category: string
  description: string
  enabled: boolean
  environment: 'production' | 'sandbox'
  syncInterval: CommercialSyncInterval
  endpointLabel: string
  endpointUrl: string
  apiKeyLabel: string
  apiKeyMasked: string
  apiSecretLabel: string
  secretMask: string
  dataSyncedLabel: string
  lastSyncAt: string | null
  lastSyncStatus: 'idle' | 'success' | 'error'
  recentLogs: Array<Record<string, unknown>>
  createdAt: string
  updatedAt: string
}

const VALID_BUILTIN_KEYS = new Set<RoleBuiltInKey>([
  'admin',
  'ops',
  'sales',
  'fin',
  'purchasing',
  'warehouse',
  'hr',
  'auditor',
])

function normalizeBuiltInKey(
  raw?: RoleBuiltInKey | string | null
): RoleDefinition['builtInKey'] {
  if (raw && VALID_BUILTIN_KEYS.has(raw as RoleBuiltInKey)) {
    return raw as RoleBuiltInKey
  }
  return undefined
}

function mapModuleToExternalResource(moduleName: string): ExternalApiResource {
  if (moduleName === 'CRM') return 'clientes'
  if (moduleName === 'Operaciones') return 'productos'
  if (moduleName === 'Ventas') return 'ventas'
  if (moduleName === 'Compras') return 'compras'
  if (moduleName === 'Finanzas') return 'finanzas'
  return 'rrhh'
}

function deriveLegacyPermissionsFromRole(
  role: RoleDefinition | undefined
): Record<ExternalApiResource, ExternalApiAction[]> {
  const out: Record<ExternalApiResource, ExternalApiAction[]> = {
    clientes: [],
    productos: [],
    ventas: [],
    compras: [],
    finanzas: [],
    rrhh: [],
  }
  const perms = role?.sectionPermissions || {}
  for (const [modName, secs] of Object.entries(perms)) {
    const resKey = mapModuleToExternalResource(modName)
    const actions = new Set<ExternalApiAction>(out[resKey])
    for (const level of Object.values(secs || {})) {
      if (levelAllowsHttpMethod(level, 'GET')) actions.add('read')
      if (levelAllowsHttpMethod(level, 'POST')) actions.add('create')
      if (levelAllowsHttpMethod(level, 'PUT')) actions.add('update')
      if (levelAllowsHttpMethod(level, 'DELETE')) actions.add('delete')
    }
    out[resKey] = Array.from(actions)
  }
  return out
}

const VALID_SYSTEM_TYPES: ExternalSystemType[] = [
  'Ecommerce',
  'BI / Analítica',
  'Contabilidad Externa',
  'WMS / Logística',
  'Webhook / Middleware',
  'ERP / Legacy',
  'Otro',
]

function normalizeSystemType(raw?: string): ExternalSystemType {
  if (!raw) return 'Otro'
  const match = VALID_SYSTEM_TYPES.find((t) => t.toLowerCase() === raw.trim().toLowerCase())
  return match || 'Otro'
}

function mapBackendLogToFrontend(raw: Record<string, unknown>, idx: number): ExternalIntegrationLog {
  const methodRaw = String(raw.method || 'GET').toUpperCase()
  const method: 'GET' | 'POST' | 'PUT' | 'DELETE' =
    methodRaw === 'POST'
      ? 'POST'
      : methodRaw === 'PUT' || methodRaw === 'PATCH'
      ? 'PUT'
      : methodRaw === 'DELETE'
      ? 'DELETE'
      : 'GET'
  const moduleName = typeof raw.module === 'string' ? raw.module : typeof raw.moduleName === 'string' ? raw.moduleName : undefined
  const sectionName = typeof raw.section === 'string' ? raw.section : typeof raw.sectionName === 'string' ? raw.sectionName : undefined
  const statusCode = (Number(raw.statusCode) || 200) as ExternalIntegrationLog['statusCode']
  const endpoint =
    typeof raw.endpoint === 'string' && raw.endpoint
      ? raw.endpoint
      : moduleName && sectionName
      ? getSectionApiEndpoint(moduleName, sectionName)
      : '/api/v1'
  const summary = String(raw.summary || `${method} ${endpoint}`)
  const timestampIso = String(raw.timestamp || raw.timestampIso || new Date().toISOString())
  const responsePayload =
    typeof raw.responsePayload === 'string'
      ? raw.responsePayload
      : JSON.stringify(
          {
            ok: statusCode < 400,
            statusCode,
            method,
            endpoint,
            summary,
            timestamp: timestampIso,
          },
          null,
          2
        )

  return {
    id: typeof raw.id === 'string' ? raw.id : `extlog_be_${idx}_${Date.now()}`,
    method,
    resource: mapModuleToExternalResource(moduleName || ''),
    moduleName,
    sectionName,
    endpoint,
    statusCode,
    latencyMs: Number(raw.latencyMs) || (statusCode >= 400 ? 22 : 36),
    summary,
    responsePayload,
    timestampIso,
  }
}

export function mapBackendRoleToDefinition(row: BackendRoleRow): RoleDefinition {
  const sectionPermissions = row.sectionPermissions || {}
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    builtInKey: normalizeBuiltInKey(row.builtInKey),
    forApiIntegration: Boolean(row.forApiIntegration),
    capabilities: deriveCapabilitiesFromSectionPermissions(sectionPermissions),
    sectionPermissions,
  }
}

export function mapBackendApiKeyToRecord(
  row: BackendApiKeyRow,
  roles: RoleDefinition[]
): ExternalIntegrationRecord {
  const linkedRole = roles.find((r) => r.id === row.roleId)
  return {
    id: row.id,
    name: row.name,
    systemType: normalizeSystemType(row.systemType || row.externalSystem),
    origin: 'custom',
    description: row.description || '',
    environment: row.environment === 'sandbox' ? 'sandbox' : 'production',
    status: row.status,
    roleId: row.roleId,
    apiKeyPrefix: row.keyPrefix,
    // Plaintext secret is ONLY provided transiently at create/rotate time
    apiKeySecret: typeof row.apiKeySecret === 'string' ? row.apiKeySecret : '',
    webhookCallbackUrl: row.webhookCallbackUrl || '',
    ipAllowlist: row.ipAllowlist || '',
    rateLimitPerMin: Number(row.rateLimitPerMin) || 120,
    permissions: deriveLegacyPermissionsFromRole(linkedRole),
    createdAtIso: row.createdAt,
    lastUsedAtIso: row.lastUsedAt || '',
    requestsCount: Number(row.requestsCount) || 0,
    recentLogs: Array.isArray(row.recentLogs)
      ? row.recentLogs.map((l, idx) => mapBackendLogToFrontend(l, idx))
      : [],
  }
}

export function mapBackendCommercialToRecord(row: BackendCommercialRow): CommercialIntegrationRecord {
  return {
    id: row.id,
    marketplaceId: row.marketplaceId,
    name: row.name,
    vendor: row.vendor,
    category: (row.category || 'Ecommerce') as CommercialCategory,
    description: row.description || '',
    enabled: Boolean(row.enabled),
    environment: row.environment === 'sandbox' ? 'sandbox' : 'production',
    syncInterval: row.syncInterval || '15m',
    endpointLabel: row.endpointLabel || 'Endpoint API',
    endpointUrl: row.endpointUrl || '',
    apiKeyLabel: row.apiKeyLabel || 'API Key',
    apiKey: row.apiKeyMasked || '',
    apiSecretLabel: row.apiSecretLabel || 'API Secret',
    apiSecret: row.secretMask || '',
    dataSyncedLabel: row.dataSyncedLabel || '',
    lastSyncAtIso: row.lastSyncAt || '',
    lastSyncStatus: row.lastSyncStatus || 'idle',
    installedAtIso: row.createdAt,
    recentLogs: Array.isArray(row.recentLogs)
      ? row.recentLogs.map((l, idx) => mapBackendLogToFrontend(l, idx))
      : [],
  }
}

export async function fetchRolesApi(): Promise<RoleDefinition[]> {
  if (!isApiAuthenticated()) return []
  const res = await apiRequest<{ data: BackendRoleRow[] }>('/configuracion/roles', { method: 'GET' })
  return ensureStandardRolesPresent(unwrapList<BackendRoleRow>(res).map(mapBackendRoleToDefinition))
}

export async function saveRoleApi(
  role: RoleDefinition,
  isExisting: boolean
): Promise<RoleDefinition> {
  if (isExisting) {
    const res = await apiRequest<BackendRoleRow>(
      `/configuracion/roles/${encodeURIComponent(role.id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          name: role.name,
          description: role.description,
          sectionPermissions: role.sectionPermissions,
          forApiIntegration: Boolean(role.forApiIntegration),
        }),
      }
    )
    return mapBackendRoleToDefinition(unwrapEntity<BackendRoleRow>(res))
  }

  const res = await apiRequest<BackendRoleRow>('/configuracion/roles', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('cfg_role'),
    body: JSON.stringify({
      id: role.id,
      name: role.name,
      description: role.description,
      sectionPermissions: role.sectionPermissions,
      forApiIntegration: Boolean(role.forApiIntegration),
    }),
  })
  return mapBackendRoleToDefinition(unwrapEntity<BackendRoleRow>(res))
}

export async function deleteRoleApi(roleId: string): Promise<void> {
  if (!isApiAuthenticated()) return
  await apiRequest<void>(`/configuracion/roles/${encodeURIComponent(roleId)}`, {
    method: 'DELETE',
  })
}

export async function fetchIntegrationsApi(roles: RoleDefinition[]): Promise<{
  commercialIntegrations: CommercialIntegrationRecord[]
  customIntegrations: ExternalIntegrationRecord[]
}> {
  const res = await apiRequest<{
    commercialIntegrations: BackendCommercialRow[]
    apiKeys: BackendApiKeyRow[]
  }>('/configuracion/integrations', { method: 'GET' })

  return {
    commercialIntegrations: Array.isArray(res?.commercialIntegrations)
      ? res.commercialIntegrations.map(mapBackendCommercialToRecord)
      : [],
    customIntegrations: Array.isArray(res?.apiKeys)
      ? res.apiKeys.map((row) => mapBackendApiKeyToRecord(row, roles))
      : [],
  }
}

export async function createCustomIntegrationApi(
  input: {
    name: string
    systemType: ExternalSystemType
    description?: string
    environment: 'production' | 'sandbox'
    status: 'active' | 'paused' | 'revoked'
    roleId: string
    webhookCallbackUrl?: string
    ipAllowlist?: string
    rateLimitPerMin: number
  },
  roles: RoleDefinition[]
): Promise<{ record: ExternalIntegrationRecord; apiKeySecret: string }> {
  const res = await apiRequest<BackendApiKeyRow>('/configuracion/api-keys', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('cfg_apikey'),
    body: JSON.stringify({
      name: input.name,
      systemType: input.systemType,
      description: input.description || '',
      environment: input.environment,
      status: input.status,
      roleId: input.roleId,
      webhookCallbackUrl: input.webhookCallbackUrl || '',
      ipAllowlist: input.ipAllowlist || '',
      rateLimitPerMin: input.rateLimitPerMin,
    }),
  })
  const entity = unwrapEntity<BackendApiKeyRow>(res)
  const record = mapBackendApiKeyToRecord(entity, roles)
  return {
    record,
    apiKeySecret: entity.apiKeySecret || record.apiKeySecret,
  }
}

export async function updateCustomIntegrationApi(
  id: string,
  patch: {
    name?: string
    systemType?: ExternalSystemType
    description?: string
    environment?: 'production' | 'sandbox'
    status?: 'active' | 'paused' | 'revoked'
    roleId?: string
    webhookCallbackUrl?: string
    ipAllowlist?: string
    rateLimitPerMin?: number
  },
  roles: RoleDefinition[]
): Promise<ExternalIntegrationRecord> {
  const res = await apiRequest<BackendApiKeyRow>(
    `/configuracion/api-keys/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  )
  return mapBackendApiKeyToRecord(unwrapEntity<BackendApiKeyRow>(res), roles)
}

export async function updateCustomIntegrationStatusApi(
  id: string,
  status: 'active' | 'paused' | 'revoked',
  roles: RoleDefinition[]
): Promise<ExternalIntegrationRecord> {
  const res = await apiRequest<BackendApiKeyRow>(
    `/configuracion/api-keys/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  )
  return mapBackendApiKeyToRecord(unwrapEntity<BackendApiKeyRow>(res), roles)
}

export async function rotateCustomIntegrationKeyApi(
  id: string,
  roles: RoleDefinition[]
): Promise<{ record: ExternalIntegrationRecord; apiKeySecret: string }> {
  const res = await apiRequest<BackendApiKeyRow>(
    `/configuracion/api-keys/${encodeURIComponent(id)}/rotate`,
    {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('cfg_apikey_rot'),
      body: JSON.stringify({}),
    }
  )
  const entity = unwrapEntity<BackendApiKeyRow>(res)
  const record = mapBackendApiKeyToRecord(entity, roles)
  return {
    record,
    apiKeySecret: entity.apiKeySecret || record.apiKeySecret,
  }
}

export async function deleteCustomIntegrationApi(id: string): Promise<void> {
  await apiRequest<void>(`/configuracion/api-keys/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function testCustomIntegrationApi(
  id: string,
  input: {
    moduleName: string
    sectionName: string
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    payload?: unknown
  },
  roles: RoleDefinition[]
): Promise<{
  statusCode: number
  latencyMs: number
  body: Record<string, unknown>
  log: ExternalIntegrationLog
  integration: ExternalIntegrationRecord
}> {
  const res = await apiRequest<{
    statusCode: number
    latencyMs: number
    body: Record<string, unknown>
    log: Record<string, unknown>
    integration: BackendApiKeyRow
  }>(`/configuracion/api-keys/${encodeURIComponent(id)}/test`, {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('cfg_apikey_test'),
    body: JSON.stringify(input),
  })
  return {
    statusCode: res.statusCode,
    latencyMs: res.latencyMs,
    body: res.body,
    log: {
      ...mapBackendLogToFrontend(res.log, 0),
      responsePayload: JSON.stringify(res.body, null, 2),
    },
    integration: mapBackendApiKeyToRecord(res.integration, roles),
  }
}

export async function clearIntegrationLogsApi(integrationId: string | 'all'): Promise<void> {
  await apiRequest<void>(
    `/configuracion/integration-logs?integrationId=${encodeURIComponent(integrationId)}`,
    { method: 'DELETE' }
  )
}

export async function createCommercialIntegrationApi(input: {
  marketplaceId: string
  name: string
  vendor: string
  category: string
  description?: string
  enabled?: boolean
  environment?: 'production' | 'sandbox'
  syncInterval?: CommercialSyncInterval
  endpointLabel?: string
  endpointUrl?: string
  apiKeyLabel?: string
  apiKey?: string
  apiSecretLabel?: string
  apiSecret?: string
  dataSyncedLabel?: string
}): Promise<CommercialIntegrationRecord> {
  const res = await apiRequest<BackendCommercialRow>('/configuracion/commercial-integrations', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('cfg_comm'),
    body: JSON.stringify(input),
  })
  return mapBackendCommercialToRecord(unwrapEntity<BackendCommercialRow>(res))
}

export async function updateCommercialIntegrationApi(
  id: string,
  patch: {
    enabled?: boolean
    environment?: 'production' | 'sandbox'
    syncInterval?: CommercialSyncInterval
    endpointUrl?: string
    apiKey?: string
    apiSecret?: string
  }
): Promise<CommercialIntegrationRecord> {
  const cleanPatch: Record<string, unknown> = {
    ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    ...(patch.environment !== undefined ? { environment: patch.environment } : {}),
    ...(patch.syncInterval !== undefined ? { syncInterval: patch.syncInterval } : {}),
    ...(patch.endpointUrl !== undefined ? { endpointUrl: patch.endpointUrl } : {}),
  }
  if (patch.apiKey !== undefined && !patch.apiKey.includes('••••')) {
    cleanPatch.apiKey = patch.apiKey
  }
  if (patch.apiSecret !== undefined && !patch.apiSecret.includes('••••')) {
    cleanPatch.apiSecret = patch.apiSecret
  }
  const res = await apiRequest<BackendCommercialRow>(
    `/configuracion/commercial-integrations/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(cleanPatch),
    }
  )
  return mapBackendCommercialToRecord(unwrapEntity<BackendCommercialRow>(res))
}

export async function syncCommercialIntegrationApi(
  id: string
): Promise<CommercialIntegrationRecord> {
  const res = await apiRequest<BackendCommercialRow>(
    `/configuracion/commercial-integrations/${encodeURIComponent(id)}/sync`,
    {
      method: 'POST',
      idempotencyKey: createIdempotencyKey('cfg_comm_sync'),
      body: JSON.stringify({}),
    }
  )
  return mapBackendCommercialToRecord(unwrapEntity<BackendCommercialRow>(res))
}

export async function deleteCommercialIntegrationApi(id: string): Promise<void> {
  await apiRequest<void>(`/configuracion/commercial-integrations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

// ============================================================================
// NOTIFICATIONS (RESEND EMAIL & WEB PUSH VAPID)
// ============================================================================

export interface NotificationDeliveryLogItem {
  id: string
  channel: 'email' | 'web_push'
  provider: 'resend' | 'web-push'
  eventType: string
  recipient: string
  subject: string
  status: 'sent' | 'failed' | 'unconfigured' | 'skipped'
  providerMessageId: string | null
  errorMessage: string | null
  createdAt: string
}

export interface NotificationProviderStatus {
  email: {
    provider: 'resend'
    configured: boolean
    fromEmail: string
  }
  webPush: {
    provider: 'web-push'
    configured: boolean
    vapidPublicKey: string
    vapidSource: 'env' | 'ephemeral-dev'
    activeSubscriptionsCount: number
    subscriptions: Array<{
      id: string
      userId: string | null
      endpointHost: string
      userAgent: string
      active: boolean
      lastNotifiedAt: string | null
      createdAt: string
    }>
  }
  notificationSettings: Record<string, unknown>
  recentDeliveries: NotificationDeliveryLogItem[]
}

export interface StockAlertItemInput {
  sku: string
  name: string
  stock: number
  minStock: number
  unitOfMeasure?: string
  warehouseName?: string
}

export async function fetchVapidPublicKeyApi(): Promise<{
  publicKey: string
  source: 'env' | 'ephemeral-dev'
}> {
  return apiRequest('/notificaciones/vapid-public-key', { method: 'GET' })
}

export async function fetchNotificationStatusApi(): Promise<NotificationProviderStatus> {
  return apiRequest('/notificaciones/status', { method: 'GET' })
}

export async function subscribeWebPushApi(input: {
  endpoint: string
  keys: { p256dh: string; auth: string }
  userAgent?: string
}) {
  return apiRequest('/notificaciones/push/subscribe', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function unsubscribeWebPushApi(
  endpoint: string
): Promise<{ unsubscribed: boolean }> {
  return apiRequest('/notificaciones/push/unsubscribe', {
    method: 'DELETE',
    body: JSON.stringify({ endpoint }),
  })
}

export async function sendTestWebPushApi(input?: {
  title?: string
  body?: string
  vibrate?: boolean
  highPriority?: boolean
  items?: StockAlertItemInput[]
}): Promise<{
  sentCount: number
  failedCount: number
  totalSubscriptions: number
  status: 'sent' | 'failed' | 'skipped'
  log: NotificationDeliveryLogItem
}> {
  return apiRequest('/notificaciones/push/test', {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  })
}

export async function sendTestEmailAlertApi(input?: {
  recipients?: string[]
  includePurchaseLink?: boolean
  items?: StockAlertItemInput[]
}): Promise<{
  sent: boolean
  status: 'sent' | 'failed' | 'unconfigured' | 'skipped'
  provider: 'resend'
  messageId: string | null
  error: string | null
  log: NotificationDeliveryLogItem
}> {
  return apiRequest('/notificaciones/email/test', {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  })
}

export async function saveNotificationPreferencesApi(
  patch: Record<string, unknown>
): Promise<Record<string, unknown>> {
  return apiRequest('/configuracion/notificaciones', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export interface StorageAttachmentRecord {
  id: string
  organizationId: string
  entityType: string
  entityId: string
  storageBucket: string
  storageKey: string
  fileName: string
  mimeType: string
  sizeBytes: number
  sha256Checksum: string
  createdBy: string | null
  createdAt: string
}

export async function uploadStorageAttachmentApi(input: {
  fileName: string
  mimeType: string
  contentBase64: string
  entityType?: string
  entityId?: string
}): Promise<{
  attachment: StorageAttachmentRecord
  presignedUrl: string
  provider: string
}> {
  return apiRequest('/storage/upload', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function listStorageAttachmentsApi(filters?: {
  entityType?: string
  entityId?: string
  limit?: number
}): Promise<{ items: StorageAttachmentRecord[] }> {
  const params = new URLSearchParams()
  if (filters?.entityType) params.set('entityType', filters.entityType)
  if (filters?.entityId) params.set('entityId', filters.entityId)
  if (filters?.limit) params.set('limit', String(filters.limit))
  const qs = params.toString()
  return apiRequest(`/storage/objects${qs ? `?${qs}` : ''}`)
}

export async function getStorageAttachmentUrlApi(
  id: string,
  expiresIn = 900
): Promise<{
  attachment: StorageAttachmentRecord
  presignedUrl: string
  expiresIn: number
  provider: string
}> {
  return apiRequest(`/storage/objects/${encodeURIComponent(id)}?expiresIn=${expiresIn}`)
}

export async function deleteStorageAttachmentApi(
  id: string
): Promise<{ deleted: true; id: string }> {
  return apiRequest(`/storage/objects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export interface BackendWorkspaceUserRow {
  id: string
  email: string
  fullName: string
  avatarInitials: string
  status: 'active' | 'suspended'
  mfaEnrolled?: boolean
  role: string
  roles?: string[]
  createdAt: string
  updatedAt: string
}

function mapBackendWorkspaceUser(row: BackendWorkspaceUserRow): WorkspaceUserRecord {
  const roles =
    Array.isArray(row.roles) && row.roles.length > 0
      ? row.roles
      : row.role
      ? [row.role]
      : ['Operaciones']
  return {
    id: row.id,
    name: row.fullName,
    email: row.email,
    role: roles[0] || 'Operaciones',
    roles,
    status: row.status === 'suspended' ? 'suspended' : 'active',
    mfaEnrolled: typeof row.mfaEnrolled === 'boolean' ? row.mfaEnrolled : undefined,
    lastLogin: row.mfaEnrolled ? '2FA activo' : 'Pendiente de vincular 2FA',
    avatarInitials: row.avatarInitials || 'US',
  }
}

export async function fetchWorkspaceUsersApi(): Promise<{
  users: WorkspaceUserRecord[]
  defaultNewUserRole: string
}> {
  if (!isApiAuthenticated()) {
    return { users: [], defaultNewUserRole: 'Operaciones' }
  }
  const res = await apiRequest<{
    data: BackendWorkspaceUserRow[]
    defaultNewUserRole?: string
  }>('/configuracion/users', { method: 'GET' })
  const rows = Array.isArray(res?.data) ? res.data : []
  return {
    users: rows.map(mapBackendWorkspaceUser),
    defaultNewUserRole: res?.defaultNewUserRole || 'Operaciones',
  }
}

export async function createWorkspaceUserApi(input: {
  fullName: string
  email: string
  password: string
  roles: string[]
}): Promise<WorkspaceUserRecord> {
  const created = await apiRequest<BackendWorkspaceUserRow>('/configuracion/users', {
    method: 'POST',
    idempotencyKey: createIdempotencyKey('cfg_usr'),
    body: JSON.stringify({
      fullName: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      password: input.password,
      roles: input.roles,
    }),
  })
  return mapBackendWorkspaceUser(created)
}

export async function updateWorkspaceUserStatusApi(
  userId: string,
  status: 'active' | 'suspended'
): Promise<WorkspaceUserRecord> {
  const updated = await apiRequest<BackendWorkspaceUserRow>(
    `/configuracion/users/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  )
  return mapBackendWorkspaceUser(updated)
}

export async function resetWorkspaceUserMfaApi(
  userId: string,
  adminPassword: string
): Promise<{ ok: boolean; user: WorkspaceUserRecord; message: string }> {
  const res = await apiRequest<{
    ok: boolean
    user: BackendWorkspaceUserRow
    message: string
  }>(`/configuracion/users/${encodeURIComponent(userId)}/reset-2fa`, {
    method: 'POST',
    body: JSON.stringify({ adminPassword }),
  })
  return {
    ok: Boolean(res.ok),
    user: mapBackendWorkspaceUser(res.user),
    message: res.message,
  }
}

export interface BackendOperatingCurrenciesResponse {
  organizationId: string
  reportingCurrency: string
  allowMultiCurrency: boolean
  autoConvertReports: boolean
  currencies: Array<{
    code: string
    name: string
    symbol: string
    rateToMxn: number
    decimals: 0 | 2 | 4
    enabled: boolean
    isCustom?: boolean
    notes?: string
  }>
  updatedAt: string
}

export async function fetchOperatingCurrenciesApi(): Promise<BackendOperatingCurrenciesResponse> {
  return apiRequest<BackendOperatingCurrenciesResponse>('/configuracion/monedas', {
    method: 'GET',
  })
}

export async function saveOperatingCurrenciesApi(payload: {
  allowMultiCurrency: boolean
  autoConvertReports: boolean
  currencies: Array<{
    code: string
    name: string
    symbol: string
    rateToMxn: number
    decimals: 0 | 2 | 4
    enabled: boolean
    isCustom?: boolean
    notes?: string
  }>
}): Promise<BackendOperatingCurrenciesResponse> {
  return apiRequest<BackendOperatingCurrenciesResponse>('/configuracion/monedas', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function updateGeneralSettingsApi(
  patch: Record<string, unknown>
): Promise<{ organizationId: string; section: string; data: Record<string, unknown>; updatedAt: string }> {
  return apiRequest('/configuracion/general', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export async function updateOrganizationSettingsApi(
  patch: Record<string, unknown>
): Promise<{ organizationId: string; section: string; data: Record<string, unknown>; updatedAt: string }> {
  return apiRequest('/configuracion/organizacion', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export async function fetchRegionalSettingsApi(): Promise<{
  organizationId: string
  section: string
  data: Record<string, unknown>
  updatedAt: string
}> {
  return apiRequest('/configuracion/idioma-y-region', {
    method: 'GET',
  })
}

export async function updateRegionalSettingsApi(
  patch: Record<string, unknown>
): Promise<{ organizationId: string; section: string; data: Record<string, unknown>; updatedAt: string }> {
  return apiRequest('/configuracion/idioma-y-region', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export async function fetchSecuritySettingsApi(): Promise<{
  organizationId: string
  section: string
  data: Record<string, unknown>
  updatedAt: string
}> {
  return apiRequest('/configuracion/seguridad', {
    method: 'GET',
  })
}

export async function updateSecuritySettingsApi(
  patch: Record<string, unknown>
): Promise<{ organizationId: string; section: string; data: Record<string, unknown>; updatedAt: string }> {
  return apiRequest('/configuracion/seguridad', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export interface AccountRefreshRecordTypeCount {
  id: string
  label: string
  count: number
}

export interface AccountRefreshSectionItem {
  key: string
  label: string
  description: string
  totalCount: number
  recordTypes: AccountRefreshRecordTypeCount[]
}

export interface AccountRefreshProposalStep {
  step: number
  title: string
  description: string
}

export interface AccountRefreshPreview {
  isAccountGeneralAdmin: boolean
  generalAdminHolder: {
    fullName: string | null
    emailHint: string | null
  }
  securityRequirements: {
    requiresPasswordConsent: boolean
    requiresSecondFactor: boolean
    hasTotp: boolean
    fido2KeysCount: number
  }
  proposalFlow: AccountRefreshProposalStep[]
  wipedSections: AccountRefreshSectionItem[]
  preservedMasterSections: AccountRefreshSectionItem[]
  totalTransactionalRecords: number
  totalMasterRecords: number
}

export interface AccountRefreshExecuteResult {
  ok: boolean
  executedBy: {
    id: string
    fullName: string
    email: string
  }
  verifiedFactors: string[]
  wipedAt: string
  totalDeletedRecords: number
  deletedByTable: Record<string, number>
  resetMasterBalances: {
    bankAccounts: number
    chartAccounts: number
  }
}

export async function getAccountRefreshPreviewApi(): Promise<AccountRefreshPreview> {
  return apiRequest<AccountRefreshPreview>('/configuracion/account-refresh/preview', {
    method: 'GET',
  })
}

export async function executeAccountRefreshApi(payload: {
  password: string
  confirmPhrase: string
  totpCode?: string
  fido2Credential?: Record<string, unknown>
}): Promise<AccountRefreshExecuteResult> {
  return apiRequest<AccountRefreshExecuteResult>('/configuracion/account-refresh/execute', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
