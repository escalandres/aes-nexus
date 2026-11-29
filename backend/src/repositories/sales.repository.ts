import crypto from 'node:crypto'
import type { QueryResultRow } from 'pg'
import {
  DEFAULT_ORG_ID,
  executePaginatedPgQuery,
  isPostgresEnabled,
  nextPgFolio,
  queryPg,
  toDateOnlyString,
  toIsoString,
  toNullableDateOnlyString,
  toNullableIsoString,
  withPgTransaction,
} from '../db/postgres.ts'
import {
  nextFolio,
  paginateArray,
  persistDb,
  readDb,
  type CatalogItemEntity,
  type CustomerReturnEntity,
  type CustomerReturnLineItemEntity,
  type CustomerReturnStatus,
  type CustomerReturnWorkflowHistoryEntryEntity,
  type QuoteEntity,
  type SalesInvoiceBillingMode,
  type SalesInvoiceEntity,
  type SalesInvoiceStatus,
  type SalesLineItemEntity,
  type SalesOrderEntity,
} from '../db/storage.ts'
import type { PaginatedResult, PaginationQuery } from '../types/common.ts'

interface CatalogRow extends QueryResultRow {
  id: string
  organization_id: string
  sku: string
  name: string
  item_type: 'Producto' | 'Servicio'
  category: string
  unit: string
  unit_price: string | number
  cost_price: string | number
  tax_rate: string | number
  currency: string
  billing_model: 'Único' | 'Recurrente'
  status: 'Activo' | 'Inactivo'
  track_inventory: boolean
  description: string | null
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
}

interface QuoteRow extends QueryResultRow {
  id: string
  organization_id: string
  folio: string
  client_id: string | null
  client_name: string
  issue_date: Date | string
  valid_until: Date | string
  status: QuoteEntity['status']
  currency: string
  exchange_rate: string | number
  subtotal: string | number
  tax_amount: string | number
  total: string | number
  items: SalesLineItemEntity[] | null
  notes: string | null
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
}

interface OrderRow extends QueryResultRow {
  id: string
  organization_id: string
  folio: string
  quote_id: string | null
  client_id: string | null
  client_name: string
  order_date: Date | string
  delivery_date: Date | string | null
  status: SalesOrderEntity['status']
  currency: string
  exchange_rate: string | number
  subtotal: string | number
  tax_amount: string | number
  total: string | number
  items: SalesLineItemEntity[] | null
  notes: string | null
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
}

interface InvoiceRow extends QueryResultRow {
  id: string
  organization_id: string
  folio: string
  order_id: string | null
  order_folio: string | null
  client_id: string | null
  client_name: string
  issue_date: Date | string
  due_date: Date | string
  status: SalesInvoiceStatus
  billing_mode: SalesInvoiceBillingMode
  cfdi_uuid: string | null
  currency: string
  exchange_rate: string | number
  subtotal: string | number
  tax_amount: string | number
  total: string | number
  paid_amount: string | number
  payment_method: string
  items: SalesLineItemEntity[] | null
  notes: string | null
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
}

interface CustomerReturnRow extends QueryResultRow {
  id: string
  organization_id: string
  folio: string
  return_date: Date | string
  order_id: string | null
  order_folio: string | null
  invoice_id: string | null
  invoice_folio: string | null
  client_id: string | null
  client_name: string
  warehouse_id: string | null
  warehouse_name: string | null
  reason: string
  resolution: string
  status: CustomerReturnStatus
  currency: string
  subtotal: string | number
  tax_total: string | number
  total_refund: string | number
  credit_note_folio: string | null
  items: CustomerReturnLineItemEntity[] | null
  workflow_history: CustomerReturnWorkflowHistoryEntryEntity[] | null
  approval_status: CustomerReturnEntity['approvalStatus']
  pending_target_status: CustomerReturnStatus | null
  inventory_applied: boolean
  finance_applied: boolean
  notes: string | null
  created_by: string
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
}

const CATALOG_COLUMNS = `
  id, organization_id, sku, name, item_type, category, unit, unit_price, cost_price,
  tax_rate, currency, billing_model, status, track_inventory, description,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

const QUOTE_COLUMNS = `
  id, organization_id, folio, client_id, client_name, issue_date, valid_until, status,
  currency, exchange_rate, subtotal, tax_amount, total, items, notes,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

const ORDER_COLUMNS = `
  id, organization_id, folio, quote_id, client_id, client_name, order_date, delivery_date, status,
  currency, exchange_rate, subtotal, tax_amount, total, items, notes,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

const INVOICE_COLUMNS = `
  id, organization_id, folio, order_id, order_folio, client_id, client_name,
  issue_date, due_date, status, billing_mode, cfdi_uuid, currency, exchange_rate,
  subtotal, tax_amount, total, paid_amount, payment_method, items, notes,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

const CUSTOMER_RETURN_COLUMNS = `
  id, organization_id, folio, return_date, order_id, order_folio, invoice_id, invoice_folio,
  client_id, client_name, warehouse_id, warehouse_name, reason, resolution, status,
  currency, subtotal, tax_total, total_refund, credit_note_folio,
  items, workflow_history, approval_status, pending_target_status,
  inventory_applied, finance_applied, notes, created_by,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

const CATALOG_SORT_MAP: Record<string, string> = {
  sku: 'sku',
  name: 'name',
  category: 'category',
  unitPrice: 'unit_price',
  status: 'status',
  externalId: 'external_id',
  externalSource: 'external_source',
  externalSyncedAt: 'external_synced_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
}

const QUOTE_SORT_MAP: Record<string, string> = {
  folio: 'folio',
  clientName: 'client_name',
  issueDate: 'issue_date',
  validUntil: 'valid_until',
  status: 'status',
  total: 'total',
  externalId: 'external_id',
  externalSource: 'external_source',
  externalSyncedAt: 'external_synced_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
}

const ORDER_SORT_MAP: Record<string, string> = {
  folio: 'folio',
  clientName: 'client_name',
  orderDate: 'order_date',
  status: 'status',
  total: 'total',
  externalId: 'external_id',
  externalSource: 'external_source',
  externalSyncedAt: 'external_synced_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
}

const INVOICE_SORT_MAP: Record<string, string> = {
  folio: 'folio',
  clientName: 'client_name',
  issueDate: 'issue_date',
  dueDate: 'due_date',
  status: 'status',
  total: 'total',
  paidAmount: 'paid_amount',
  externalId: 'external_id',
  externalSource: 'external_source',
  externalSyncedAt: 'external_synced_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
}

const CUSTOMER_RETURN_SORT_MAP: Record<string, string> = {
  folio: 'folio',
  returnDate: 'return_date',
  clientName: 'client_name',
  status: 'status',
  totalRefund: 'total_refund',
  approvalStatus: 'approval_status',
  externalId: 'external_id',
  externalSource: 'external_source',
  externalSyncedAt: 'external_synced_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
}

function mapCatalogRow(row: CatalogRow): CatalogItemEntity {
  return {
    id: row.id,
    organizationId: row.organization_id,
    sku: row.sku,
    name: row.name,
    itemType: row.item_type,
    category: row.category,
    unit: row.unit,
    unitPrice: Number(row.unit_price),
    costPrice: Number(row.cost_price),
    taxRate: Number(row.tax_rate),
    currency: row.currency,
    billingModel: row.billing_model,
    status: row.status,
    trackInventory: Boolean(row.track_inventory),
    description: row.description,
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    deletedAt: toNullableIsoString(row.deleted_at),
  }
}

function mapQuoteRow(row: QuoteRow): QuoteEntity {
  return {
    id: row.id,
    organizationId: row.organization_id,
    folio: row.folio,
    clientId: row.client_id,
    clientName: row.client_name,
    issueDate: toDateOnlyString(row.issue_date),
    validUntil: toDateOnlyString(row.valid_until),
    status: row.status,
    currency: row.currency,
    exchangeRate: Number(row.exchange_rate),
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.tax_amount),
    total: Number(row.total),
    items: Array.isArray(row.items) ? row.items : [],
    notes: row.notes,
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    deletedAt: toNullableIsoString(row.deleted_at),
  }
}

function mapOrderRow(row: OrderRow): SalesOrderEntity {
  return {
    id: row.id,
    organizationId: row.organization_id,
    folio: row.folio,
    quoteId: row.quote_id,
    clientId: row.client_id,
    clientName: row.client_name,
    orderDate: toDateOnlyString(row.order_date),
    deliveryDate: toNullableDateOnlyString(row.delivery_date),
    status: row.status,
    currency: row.currency,
    exchangeRate: Number(row.exchange_rate),
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.tax_amount),
    total: Number(row.total),
    items: Array.isArray(row.items) ? row.items : [],
    notes: row.notes,
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    deletedAt: toNullableIsoString(row.deleted_at),
  }
}

function mapInvoiceRow(row: InvoiceRow): SalesInvoiceEntity {
  return {
    id: row.id,
    organizationId: row.organization_id,
    folio: row.folio,
    orderId: row.order_id,
    orderFolio: row.order_folio,
    clientId: row.client_id,
    clientName: row.client_name,
    issueDate: toDateOnlyString(row.issue_date),
    dueDate: toDateOnlyString(row.due_date),
    status: row.status,
    billingMode: row.billing_mode,
    cfdiUuid: row.cfdi_uuid,
    currency: row.currency,
    exchangeRate: Number(row.exchange_rate),
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.tax_amount),
    total: Number(row.total),
    paidAmount: Number(row.paid_amount ?? 0),
    paymentMethod: row.payment_method || 'Transferencia SPEI',
    items: Array.isArray(row.items) ? row.items : [],
    notes: row.notes,
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    deletedAt: toNullableIsoString(row.deleted_at),
  }
}

function mapCustomerReturnRow(row: CustomerReturnRow): CustomerReturnEntity {
  return {
    id: row.id,
    organizationId: row.organization_id,
    folio: row.folio,
    returnDate: toDateOnlyString(row.return_date),
    orderId: row.order_id,
    orderFolio: row.order_folio,
    invoiceId: row.invoice_id,
    invoiceFolio: row.invoice_folio,
    clientId: row.client_id,
    clientName: row.client_name,
    warehouseId: row.warehouse_id,
    warehouseName: row.warehouse_name,
    reason: row.reason,
    resolution: row.resolution,
    status: row.status,
    currency: row.currency,
    subtotal: Number(row.subtotal ?? 0),
    taxTotal: Number(row.tax_total ?? 0),
    totalRefund: Number(row.total_refund ?? 0),
    creditNoteFolio: row.credit_note_folio,
    items: Array.isArray(row.items) ? row.items : [],
    workflowHistory: Array.isArray(row.workflow_history) ? row.workflow_history : [],
    approvalStatus: row.approval_status || 'not_required',
    pendingTargetStatus: row.pending_target_status,
    inventoryApplied: Boolean(row.inventory_applied),
    financeApplied: Boolean(row.finance_applied),
    notes: row.notes,
    createdBy: row.created_by || 'Sistema',
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    deletedAt: toNullableIsoString(row.deleted_at),
  }
}

async function queryFilteredPaginated<Row extends QueryResultRow, Mapped>(opts: {
  table: string
  organizationId: string
  query: PaginationQuery
  requestId: string
  selectColumns: string
  searchColumns: string[]
  sortColumnMap: Record<string, string>
  filters: Array<{ column: string; value: unknown }>
  mapRow: (row: Row) => Mapped
}): Promise<PaginatedResult<Mapped>> {
  const params: unknown[] = [opts.organizationId]
  const whereClauses: string[] = ['organization_id = $1']

  if (!opts.query.includeDeleted) {
    whereClauses.push('deleted_at IS NULL')
  }

  if (opts.query.externalSource) {
    params.push(opts.query.externalSource.trim().toLowerCase())
    whereClauses.push(`external_source = $${params.length}`)
  }

  if (opts.query.externalId) {
    params.push(opts.query.externalId.trim())
    whereClauses.push(`external_id = $${params.length}`)
  }

  for (const f of opts.filters) {
    if (f.value !== undefined && f.value !== null && f.value !== '') {
      params.push(f.value)
      whereClauses.push(`${f.column} = $${params.length}`)
    }
  }

  if (opts.query.search.trim() && opts.searchColumns.length > 0) {
    params.push(`%${opts.query.search.trim()}%`)
    const pIdx = params.length
    const searchExpr = opts.searchColumns
      .map((col) => `COALESCE(${col}::text, '') ILIKE $${pIdx}`)
      .join(' OR ')
    whereClauses.push(`(${searchExpr})`)
  }

  const whereSql = whereClauses.join(' AND ')
  const countRes = await queryPg<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM ${opts.table} WHERE ${whereSql}`,
    params
  )
  const totalItems = countRes.rows[0]?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(totalItems / opts.query.pageSize))
  const safePage = Math.min(Math.max(1, opts.query.page), totalPages)
  const offset = (safePage - 1) * opts.query.pageSize

  const sortCol = opts.sortColumnMap[opts.query.sortBy] || 'updated_at'
  const sortDir = opts.query.sortDir === 'asc' ? 'ASC' : 'DESC'

  const dataParams = [...params, opts.query.pageSize, offset]
  const dataRes = await queryPg<Row>(
    `
      SELECT ${opts.selectColumns}
      FROM ${opts.table}
      WHERE ${whereSql}
      ORDER BY ${sortCol} ${sortDir} NULLS LAST, id DESC
      LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
    `,
    dataParams
  )

  return {
    data: dataRes.rows.map(opts.mapRow),
    meta: {
      page: safePage,
      pageSize: opts.query.pageSize,
      totalItems,
      totalPages,
      hasNext: safePage < totalPages,
      hasPrev: safePage > 1,
      requestId: opts.requestId,
    },
  }
}

export interface SalesSummaryData {
  catalog: {
    totalItems: number
    activeItems: number
    productsCount: number
    servicesCount: number
  }
  quotes: {
    totalCount: number
    openCount: number
    approvedCount: number
    convertedCount: number
    openAmount: number
  }
  orders: {
    totalCount: number
    activeCount: number
    deliveredCount: number
    cancelledCount: number
    totalAmount: number
  }
  invoices: {
    totalCount: number
    issuedCount: number
    paidCount: number
    overdueCount: number
    cancelledCount: number
    totalInvoicedAmount: number
    collectedAmount: number
    pendingAmount: number
  }
  returns: {
    totalCount: number
    openCount: number
    pendingApprovalCount: number
    creditedCount: number
    rejectedCount: number
    totalRefundAmount: number
  }
}

export class SalesRepository {
  // --- Warehouse helper (for cross-tenant validation on customer returns) ---
  async findWarehouseById(
    organizationId: string,
    id: string
  ): Promise<{ id: string; name: string } | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<{ id: string; name: string }>(
        `SELECT id, name FROM ops_warehouses WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL LIMIT 1`,
        [organizationId, id]
      )
      return res.rows[0]
    }

    const db = readDb()
    const loc = db.locations.find(
      (l) => l.organizationId === organizationId && l.id === id && !l.deletedAt
    )
    if (loc) return { id: loc.id, name: loc.name }
    if (organizationId === DEFAULT_ORG_ID && id === 'w1a00001-0000-4000-8000-000000000001') {
      return { id, name: 'Almacén Central Monterrey' }
    }
    return undefined
  }

  // --- Summary ---
  async getSummary(organizationId: string): Promise<SalesSummaryData> {
    if (isPostgresEnabled()) {
      const [catRes, quoteRes, orderRes, invRes, retRes] = await Promise.all([
        queryPg<{
          total_items: number
          active_items: number
          products_count: number
          services_count: number
        }>(
          `
            SELECT
              COUNT(*)::int AS total_items,
              COUNT(*) FILTER (WHERE status = 'Activo')::int AS active_items,
              COUNT(*) FILTER (WHERE item_type = 'Producto')::int AS products_count,
              COUNT(*) FILTER (WHERE item_type = 'Servicio')::int AS services_count
            FROM sal_catalog_items
            WHERE organization_id = $1 AND deleted_at IS NULL
          `,
          [organizationId]
        ),
        queryPg<{
          total_count: number
          open_count: number
          approved_count: number
          converted_count: number
          open_amount: string | number
        }>(
          `
            SELECT
              COUNT(*)::int AS total_count,
              COUNT(*) FILTER (WHERE status IN ('Borrador', 'Enviada', 'Aprobada'))::int AS open_count,
              COUNT(*) FILTER (WHERE status = 'Aprobada')::int AS approved_count,
              COUNT(*) FILTER (WHERE status = 'Convertida')::int AS converted_count,
              COALESCE(SUM(total) FILTER (WHERE status IN ('Borrador', 'Enviada', 'Aprobada')), 0) AS open_amount
            FROM sal_quotes
            WHERE organization_id = $1 AND deleted_at IS NULL
          `,
          [organizationId]
        ),
        queryPg<{
          total_count: number
          active_count: number
          delivered_count: number
          cancelled_count: number
          total_amount: string | number
        }>(
          `
            SELECT
              COUNT(*)::int AS total_count,
              COUNT(*) FILTER (WHERE status IN ('Pendiente', 'Confirmado', 'En preparación', 'Enviado'))::int AS active_count,
              COUNT(*) FILTER (WHERE status = 'Entregado')::int AS delivered_count,
              COUNT(*) FILTER (WHERE status = 'Cancelado')::int AS cancelled_count,
              COALESCE(SUM(total) FILTER (WHERE status <> 'Cancelado'), 0) AS total_amount
            FROM sal_orders
            WHERE organization_id = $1 AND deleted_at IS NULL
          `,
          [organizationId]
        ),
        queryPg<{
          total_count: number
          issued_count: number
          paid_count: number
          overdue_count: number
          cancelled_count: number
          total_invoiced_amount: string | number
          collected_amount: string | number
          pending_amount: string | number
        }>(
          `
            SELECT
              COUNT(*)::int AS total_count,
              COUNT(*) FILTER (WHERE status IN ('Emitida', 'Pendiente', 'Parcial'))::int AS issued_count,
              COUNT(*) FILTER (WHERE status = 'Pagada')::int AS paid_count,
              COUNT(*) FILTER (WHERE status = 'Vencida' OR (status IN ('Emitida', 'Pendiente', 'Parcial') AND due_date < CURRENT_DATE))::int AS overdue_count,
              COUNT(*) FILTER (WHERE status = 'Cancelada')::int AS cancelled_count,
              COALESCE(SUM(total) FILTER (WHERE status <> 'Cancelada'), 0) AS total_invoiced_amount,
              COALESCE(SUM(paid_amount) FILTER (WHERE status <> 'Cancelada'), 0) AS collected_amount,
              COALESCE(SUM(GREATEST(total - paid_amount, 0)) FILTER (WHERE status IN ('Emitida', 'Pendiente', 'Parcial', 'Vencida')), 0) AS pending_amount
            FROM sal_invoices
            WHERE organization_id = $1 AND deleted_at IS NULL
          `,
          [organizationId]
        ),
        queryPg<{
          total_count: number
          open_count: number
          pending_approval_count: number
          credited_count: number
          rejected_count: number
          total_refund_amount: string | number
        }>(
          `
            SELECT
              COUNT(*)::int AS total_count,
              COUNT(*) FILTER (WHERE status NOT IN ('Nota de crédito emitida', 'Rechazada'))::int AS open_count,
              COUNT(*) FILTER (WHERE approval_status = 'pending')::int AS pending_approval_count,
              COUNT(*) FILTER (WHERE status = 'Nota de crédito emitida')::int AS credited_count,
              COUNT(*) FILTER (WHERE status = 'Rechazada')::int AS rejected_count,
              COALESCE(SUM(total_refund) FILTER (WHERE status <> 'Rechazada'), 0) AS total_refund_amount
            FROM sal_customer_returns
            WHERE organization_id = $1 AND deleted_at IS NULL
          `,
          [organizationId]
        ),
      ])

      const cat = catRes.rows[0]
      const q = quoteRes.rows[0]
      const o = orderRes.rows[0]
      const inv = invRes.rows[0]
      const ret = retRes.rows[0]

      return {
        catalog: {
          totalItems: cat?.total_items ?? 0,
          activeItems: cat?.active_items ?? 0,
          productsCount: cat?.products_count ?? 0,
          servicesCount: cat?.services_count ?? 0,
        },
        quotes: {
          totalCount: q?.total_count ?? 0,
          openCount: q?.open_count ?? 0,
          approvedCount: q?.approved_count ?? 0,
          convertedCount: q?.converted_count ?? 0,
          openAmount: Number(q?.open_amount ?? 0),
        },
        orders: {
          totalCount: o?.total_count ?? 0,
          activeCount: o?.active_count ?? 0,
          deliveredCount: o?.delivered_count ?? 0,
          cancelledCount: o?.cancelled_count ?? 0,
          totalAmount: Number(o?.total_amount ?? 0),
        },
        invoices: {
          totalCount: inv?.total_count ?? 0,
          issuedCount: inv?.issued_count ?? 0,
          paidCount: inv?.paid_count ?? 0,
          overdueCount: inv?.overdue_count ?? 0,
          cancelledCount: inv?.cancelled_count ?? 0,
          totalInvoicedAmount: Number(inv?.total_invoiced_amount ?? 0),
          collectedAmount: Number(inv?.collected_amount ?? 0),
          pendingAmount: Number(inv?.pending_amount ?? 0),
        },
        returns: {
          totalCount: ret?.total_count ?? 0,
          openCount: ret?.open_count ?? 0,
          pendingApprovalCount: ret?.pending_approval_count ?? 0,
          creditedCount: ret?.credited_count ?? 0,
          rejectedCount: ret?.rejected_count ?? 0,
          totalRefundAmount: Number(ret?.total_refund_amount ?? 0),
        },
      }
    }

    const db = readDb()
    const today = new Date().toISOString().slice(0, 10)
    const catalog = db.catalogItems.filter((c) => c.organizationId === organizationId && !c.deletedAt)
    const quotes = db.quotes.filter((q) => q.organizationId === organizationId && !q.deletedAt)
    const orders = db.orders.filter((o) => o.organizationId === organizationId && !o.deletedAt)
    const invoices = (db.salesInvoices || []).filter((i) => i.organizationId === organizationId && !i.deletedAt)
    const returns = (db.customerReturns || []).filter((r) => r.organizationId === organizationId && !r.deletedAt)

    return {
      catalog: {
        totalItems: catalog.length,
        activeItems: catalog.filter((c) => c.status === 'Activo').length,
        productsCount: catalog.filter((c) => c.itemType === 'Producto').length,
        servicesCount: catalog.filter((c) => c.itemType === 'Servicio').length,
      },
      quotes: {
        totalCount: quotes.length,
        openCount: quotes.filter((q) => ['Borrador', 'Enviada', 'Aprobada'].includes(q.status)).length,
        approvedCount: quotes.filter((q) => q.status === 'Aprobada').length,
        convertedCount: quotes.filter((q) => q.status === 'Convertida').length,
        openAmount: quotes
          .filter((q) => ['Borrador', 'Enviada', 'Aprobada'].includes(q.status))
          .reduce((acc, q) => acc + q.total, 0),
      },
      orders: {
        totalCount: orders.length,
        activeCount: orders.filter((o) => ['Pendiente', 'Confirmado', 'En preparación', 'Enviado'].includes(o.status)).length,
        deliveredCount: orders.filter((o) => o.status === 'Entregado').length,
        cancelledCount: orders.filter((o) => o.status === 'Cancelado').length,
        totalAmount: orders.filter((o) => o.status !== 'Cancelado').reduce((acc, o) => acc + o.total, 0),
      },
      invoices: {
        totalCount: invoices.length,
        issuedCount: invoices.filter((i) => ['Emitida', 'Pendiente', 'Parcial'].includes(i.status)).length,
        paidCount: invoices.filter((i) => i.status === 'Pagada').length,
        overdueCount: invoices.filter(
          (i) => i.status === 'Vencida' || (['Emitida', 'Pendiente', 'Parcial'].includes(i.status) && i.dueDate < today)
        ).length,
        cancelledCount: invoices.filter((i) => i.status === 'Cancelada').length,
        totalInvoicedAmount: invoices.filter((i) => i.status !== 'Cancelada').reduce((acc, i) => acc + i.total, 0),
        collectedAmount: invoices.filter((i) => i.status !== 'Cancelada').reduce((acc, i) => acc + i.paidAmount, 0),
        pendingAmount: invoices
          .filter((i) => ['Emitida', 'Pendiente', 'Parcial', 'Vencida'].includes(i.status))
          .reduce((acc, i) => acc + Math.max(i.total - i.paidAmount, 0), 0),
      },
      returns: {
        totalCount: returns.length,
        openCount: returns.filter((r) => !['Nota de crédito emitida', 'Rechazada'].includes(r.status)).length,
        pendingApprovalCount: returns.filter((r) => r.approvalStatus === 'pending').length,
        creditedCount: returns.filter((r) => r.status === 'Nota de crédito emitida').length,
        rejectedCount: returns.filter((r) => r.status === 'Rechazada').length,
        totalRefundAmount: returns.filter((r) => r.status !== 'Rechazada').reduce((acc, r) => acc + r.totalRefund, 0),
      },
    }
  }

  // --- Catalog ---
  async listCatalog(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; itemType?: string; category?: string }
  ) {
    if (isPostgresEnabled()) {
      if (filters && (filters.status || filters.itemType || filters.category)) {
        return queryFilteredPaginated<CatalogRow, CatalogItemEntity>({
          table: 'sal_catalog_items',
          organizationId,
          query,
          requestId,
          selectColumns: CATALOG_COLUMNS,
          searchColumns: ['sku', 'name', 'category', 'external_id'],
          sortColumnMap: CATALOG_SORT_MAP,
          filters: [
            { column: 'status', value: filters.status },
            { column: 'item_type', value: filters.itemType },
            { column: 'category', value: filters.category },
          ],
          mapRow: mapCatalogRow,
        })
      }

      return executePaginatedPgQuery<CatalogRow, CatalogItemEntity>(
        {
          table: 'sal_catalog_items',
          organizationId,
          query,
          requestId,
          selectColumns: CATALOG_COLUMNS,
          searchColumns: ['sku', 'name', 'category', 'external_id'],
          sortColumnMap: CATALOG_SORT_MAP,
        },
        mapCatalogRow
      )
    }

    const db = readDb()
    const rows = db.catalogItems.filter((p) => {
      if (p.organizationId !== organizationId) return false
      if (filters?.status && p.status !== filters.status) return false
      if (filters?.itemType && p.itemType !== filters.itemType) return false
      if (filters?.category && p.category !== filters.category) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['sku', 'name', 'category', 'externalId']
    ) as unknown as PaginatedResult<CatalogItemEntity>
  }

  async findCatalogById(organizationId: string, id: string): Promise<CatalogItemEntity | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<CatalogRow>(
        `SELECT ${CATALOG_COLUMNS} FROM sal_catalog_items WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL LIMIT 1`,
        [organizationId, id]
      )
      return res.rows[0] ? mapCatalogRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.catalogItems.find((p) => p.organizationId === organizationId && p.id === id && !p.deletedAt)
  }

  async findCatalogBySku(organizationId: string, sku: string): Promise<CatalogItemEntity | undefined> {
    const norm = sku.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const res = await queryPg<CatalogRow>(
        `
          SELECT ${CATALOG_COLUMNS}
          FROM sal_catalog_items
          WHERE organization_id = $1 AND deleted_at IS NULL AND LOWER(TRIM(sku)) = $2
          LIMIT 1
        `,
        [organizationId, norm]
      )
      return res.rows[0] ? mapCatalogRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.catalogItems.find(
      (p) => p.organizationId === organizationId && !p.deletedAt && p.sku.trim().toLowerCase() === norm
    )
  }

  async findCatalogByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<CatalogItemEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const res = await queryPg<CatalogRow>(
        `
          SELECT ${CATALOG_COLUMNS}
          FROM sal_catalog_items
          WHERE organization_id = $1
            AND deleted_at IS NULL
            AND external_source = $2
            AND external_id = $3
          LIMIT 1
        `,
        [organizationId, src, externalId]
      )
      return res.rows[0] ? mapCatalogRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.catalogItems.find(
      (p) =>
        p.organizationId === organizationId &&
        !p.deletedAt &&
        p.externalSource === src &&
        p.externalId === externalId
    )
  }

  async createCatalogItem(
    organizationId: string,
    input: Omit<CatalogItemEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<CatalogItemEntity> {
    if (isPostgresEnabled()) {
      const id = crypto.randomUUID()
      const res = await queryPg<CatalogRow>(
        `
          INSERT INTO sal_catalog_items (
            id, organization_id, sku, name, item_type, category, unit, unit_price, cost_price,
            tax_rate, currency, billing_model, status, track_inventory, description,
            external_id, external_source, external_synced_at
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            $10, $11, $12, $13, $14, $15,
            $16, $17, $18
          )
          RETURNING ${CATALOG_COLUMNS}
        `,
        [
          id,
          organizationId,
          input.sku,
          input.name,
          input.itemType,
          input.category,
          input.unit,
          input.unitPrice,
          input.costPrice,
          input.taxRate,
          input.currency,
          input.billingModel,
          input.status,
          input.trackInventory,
          input.description,
          input.externalId ?? null,
          input.externalSource ?? null,
          input.externalSyncedAt ?? null,
        ]
      )
      return mapCatalogRow(res.rows[0])
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: CatalogItemEntity = {
      ...input,
      id: crypto.randomUUID(),
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.catalogItems.unshift(entity)
    persistDb(db)
    return entity
  }

  async updateCatalogItem(
    organizationId: string,
    id: string,
    patch: Partial<CatalogItemEntity>
  ): Promise<CatalogItemEntity | undefined> {
    if (isPostgresEnabled()) {
      const existing = await this.findCatalogById(organizationId, id)
      if (!existing) return undefined
      const merged = { ...existing, ...patch }
      const res = await queryPg<CatalogRow>(
        `
          UPDATE sal_catalog_items
          SET
            sku = $3,
            name = $4,
            item_type = $5,
            category = $6,
            unit = $7,
            unit_price = $8,
            cost_price = $9,
            tax_rate = $10,
            currency = $11,
            billing_model = $12,
            status = $13,
            track_inventory = $14,
            description = $15,
            external_id = $16,
            external_source = $17,
            external_synced_at = $18,
            updated_at = NOW()
          WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
          RETURNING ${CATALOG_COLUMNS}
        `,
        [
          organizationId,
          id,
          merged.sku,
          merged.name,
          merged.itemType,
          merged.category,
          merged.unit,
          merged.unitPrice,
          merged.costPrice,
          merged.taxRate,
          merged.currency,
          merged.billingModel,
          merged.status,
          merged.trackInventory,
          merged.description,
          merged.externalId ?? null,
          merged.externalSource ?? null,
          merged.externalSyncedAt ?? null,
        ]
      )
      return res.rows[0] ? mapCatalogRow(res.rows[0]) : undefined
    }

    const db = readDb()
    const idx = db.catalogItems.findIndex(
      (p) => p.organizationId === organizationId && p.id === id && !p.deletedAt
    )
    if (idx < 0) return undefined
    const updated: CatalogItemEntity = {
      ...db.catalogItems[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    db.catalogItems[idx] = updated
    persistDb(db)
    return updated
  }

  async softDeleteCatalogItem(organizationId: string, id: string): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg(
        `UPDATE sal_catalog_items SET deleted_at = NOW(), updated_at = NOW() WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL`,
        [organizationId, id]
      )
      return (res.rowCount ?? 0) > 0
    }

    const db = readDb()
    const idx = db.catalogItems.findIndex(
      (p) => p.organizationId === organizationId && p.id === id && !p.deletedAt
    )
    if (idx < 0) return false
    const now = new Date().toISOString()
    db.catalogItems[idx] = { ...db.catalogItems[idx], deletedAt: now, updatedAt: now }
    persistDb(db)
    return true
  }

  // --- Quotes ---
  async listQuotes(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; clientId?: string }
  ) {
    if (isPostgresEnabled()) {
      if (filters && (filters.status || filters.clientId)) {
        return queryFilteredPaginated<QuoteRow, QuoteEntity>({
          table: 'sal_quotes',
          organizationId,
          query,
          requestId,
          selectColumns: QUOTE_COLUMNS,
          searchColumns: ['folio', 'client_name', 'status', 'external_id'],
          sortColumnMap: QUOTE_SORT_MAP,
          filters: [
            { column: 'status', value: filters.status },
            { column: 'client_id', value: filters.clientId },
          ],
          mapRow: mapQuoteRow,
        })
      }

      return executePaginatedPgQuery<QuoteRow, QuoteEntity>(
        {
          table: 'sal_quotes',
          organizationId,
          query,
          requestId,
          selectColumns: QUOTE_COLUMNS,
          searchColumns: ['folio', 'client_name', 'status', 'external_id'],
          sortColumnMap: QUOTE_SORT_MAP,
        },
        mapQuoteRow
      )
    }

    const db = readDb()
    const rows = db.quotes.filter((q) => {
      if (q.organizationId !== organizationId) return false
      if (filters?.status && q.status !== filters.status) return false
      if (filters?.clientId && q.clientId !== filters.clientId) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'clientName', 'status', 'externalId']
    ) as unknown as PaginatedResult<QuoteEntity>
  }

  async findQuoteById(organizationId: string, id: string): Promise<QuoteEntity | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<QuoteRow>(
        `SELECT ${QUOTE_COLUMNS} FROM sal_quotes WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL LIMIT 1`,
        [organizationId, id]
      )
      return res.rows[0] ? mapQuoteRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.quotes.find((q) => q.organizationId === organizationId && q.id === id && !q.deletedAt)
  }

  async findQuoteByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<QuoteEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const res = await queryPg<QuoteRow>(
        `
          SELECT ${QUOTE_COLUMNS}
          FROM sal_quotes
          WHERE organization_id = $1
            AND deleted_at IS NULL
            AND external_source = $2
            AND external_id = $3
          LIMIT 1
        `,
        [organizationId, src, externalId]
      )
      return res.rows[0] ? mapQuoteRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.quotes.find(
      (q) =>
        q.organizationId === organizationId &&
        !q.deletedAt &&
        q.externalSource === src &&
        q.externalId === externalId
    )
  }

  async createQuote(
    organizationId: string,
    input: Omit<QuoteEntity, 'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<QuoteEntity> {
    if (isPostgresEnabled()) {
      return withPgTransaction(organizationId, async (client) => {
        const folio = await nextPgFolio(client, organizationId, 'COT')
        const id = crypto.randomUUID()
        const res = await client.query<QuoteRow>(
          `
            INSERT INTO sal_quotes (
              id, organization_id, folio, client_id, client_name, issue_date, valid_until, status,
              currency, exchange_rate, subtotal, tax_amount, total, items, notes,
              external_id, external_source, external_synced_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8,
              $9, $10, $11, $12, $13, $14::jsonb, $15,
              $16, $17, $18
            )
            RETURNING ${QUOTE_COLUMNS}
          `,
          [
            id,
            organizationId,
            folio,
            input.clientId,
            input.clientName,
            input.issueDate,
            input.validUntil,
            input.status,
            input.currency,
            input.exchangeRate,
            input.subtotal,
            input.taxAmount,
            input.total,
            JSON.stringify(input.items || []),
            input.notes,
            input.externalId ?? null,
            input.externalSource ?? null,
            input.externalSyncedAt ?? null,
          ]
        )
        return mapQuoteRow(res.rows[0])
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = nextFolio(organizationId, 'COT')
    const entity: QuoteEntity = {
      ...input,
      id: crypto.randomUUID(),
      folio,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.quotes.unshift(entity)
    persistDb(db)
    return entity
  }

  async updateQuote(
    organizationId: string,
    id: string,
    patch: Partial<QuoteEntity>
  ): Promise<QuoteEntity | undefined> {
    if (isPostgresEnabled()) {
      const existing = await this.findQuoteById(organizationId, id)
      if (!existing) return undefined

      const merged = { ...existing, ...patch }
      const res = await queryPg<QuoteRow>(
        `
          UPDATE sal_quotes
          SET
            client_id = $3,
            client_name = $4,
            issue_date = $5,
            valid_until = $6,
            status = $7,
            currency = $8,
            exchange_rate = $9,
            subtotal = $10,
            tax_amount = $11,
            total = $12,
            items = $13::jsonb,
            notes = $14,
            external_id = $15,
            external_source = $16,
            external_synced_at = $17,
            updated_at = NOW()
          WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
          RETURNING ${QUOTE_COLUMNS}
        `,
        [
          organizationId,
          id,
          merged.clientId,
          merged.clientName,
          merged.issueDate,
          merged.validUntil,
          merged.status,
          merged.currency,
          merged.exchangeRate,
          merged.subtotal,
          merged.taxAmount,
          merged.total,
          JSON.stringify(merged.items || []),
          merged.notes,
          merged.externalId ?? null,
          merged.externalSource ?? null,
          merged.externalSyncedAt ?? null,
        ]
      )
      return res.rows[0] ? mapQuoteRow(res.rows[0]) : undefined
    }

    const db = readDb()
    const idx = db.quotes.findIndex((q) => q.organizationId === organizationId && q.id === id && !q.deletedAt)
    if (idx < 0) return undefined
    const updated: QuoteEntity = {
      ...db.quotes[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    db.quotes[idx] = updated
    persistDb(db)
    return updated
  }

  async softDeleteQuote(organizationId: string, id: string): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg(
        `UPDATE sal_quotes SET deleted_at = NOW(), updated_at = NOW() WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL`,
        [organizationId, id]
      )
      return (res.rowCount ?? 0) > 0
    }

    const db = readDb()
    const idx = db.quotes.findIndex((q) => q.organizationId === organizationId && q.id === id && !q.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    db.quotes[idx] = { ...db.quotes[idx], deletedAt: now, updatedAt: now }
    persistDb(db)
    return true
  }

  // --- Orders ---
  async listOrders(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; clientId?: string }
  ) {
    if (isPostgresEnabled()) {
      if (filters && (filters.status || filters.clientId)) {
        return queryFilteredPaginated<OrderRow, SalesOrderEntity>({
          table: 'sal_orders',
          organizationId,
          query,
          requestId,
          selectColumns: ORDER_COLUMNS,
          searchColumns: ['folio', 'client_name', 'status', 'external_id'],
          sortColumnMap: ORDER_SORT_MAP,
          filters: [
            { column: 'status', value: filters.status },
            { column: 'client_id', value: filters.clientId },
          ],
          mapRow: mapOrderRow,
        })
      }

      return executePaginatedPgQuery<OrderRow, SalesOrderEntity>(
        {
          table: 'sal_orders',
          organizationId,
          query,
          requestId,
          selectColumns: ORDER_COLUMNS,
          searchColumns: ['folio', 'client_name', 'status', 'external_id'],
          sortColumnMap: ORDER_SORT_MAP,
        },
        mapOrderRow
      )
    }

    const db = readDb()
    const rows = db.orders.filter((o) => {
      if (o.organizationId !== organizationId) return false
      if (filters?.status && o.status !== filters.status) return false
      if (filters?.clientId && o.clientId !== filters.clientId) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'clientName', 'status', 'externalId']
    ) as unknown as PaginatedResult<SalesOrderEntity>
  }

  async findOrderById(organizationId: string, id: string): Promise<SalesOrderEntity | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<OrderRow>(
        `SELECT ${ORDER_COLUMNS} FROM sal_orders WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL LIMIT 1`,
        [organizationId, id]
      )
      return res.rows[0] ? mapOrderRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.orders.find((o) => o.organizationId === organizationId && o.id === id && !o.deletedAt)
  }

  async findOrderByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<SalesOrderEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const res = await queryPg<OrderRow>(
        `
          SELECT ${ORDER_COLUMNS}
          FROM sal_orders
          WHERE organization_id = $1
            AND deleted_at IS NULL
            AND external_source = $2
            AND external_id = $3
          LIMIT 1
        `,
        [organizationId, src, externalId]
      )
      return res.rows[0] ? mapOrderRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.orders.find(
      (o) =>
        o.organizationId === organizationId &&
        !o.deletedAt &&
        o.externalSource === src &&
        o.externalId === externalId
    )
  }

  async createOrder(
    organizationId: string,
    input: Omit<SalesOrderEntity, 'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<SalesOrderEntity> {
    if (isPostgresEnabled()) {
      return withPgTransaction(organizationId, async (client) => {
        const folio = await nextPgFolio(client, organizationId, 'PED')
        const id = crypto.randomUUID()
        const res = await client.query<OrderRow>(
          `
            INSERT INTO sal_orders (
              id, organization_id, folio, quote_id, client_id, client_name, order_date, delivery_date,
              status, currency, exchange_rate, subtotal, tax_amount, total, items, notes,
              external_id, external_source, external_synced_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8,
              $9, $10, $11, $12, $13, $14, $15::jsonb, $16,
              $17, $18, $19
            )
            RETURNING ${ORDER_COLUMNS}
          `,
          [
            id,
            organizationId,
            folio,
            input.quoteId,
            input.clientId,
            input.clientName,
            input.orderDate,
            input.deliveryDate,
            input.status,
            input.currency,
            input.exchangeRate,
            input.subtotal,
            input.taxAmount,
            input.total,
            JSON.stringify(input.items || []),
            input.notes,
            input.externalId ?? null,
            input.externalSource ?? null,
            input.externalSyncedAt ?? null,
          ]
        )
        return mapOrderRow(res.rows[0])
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = nextFolio(organizationId, 'PED')
    const entity: SalesOrderEntity = {
      ...input,
      id: crypto.randomUUID(),
      folio,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.orders.unshift(entity)
    persistDb(db)
    return entity
  }

  async updateOrder(
    organizationId: string,
    id: string,
    patch: Partial<SalesOrderEntity>
  ): Promise<SalesOrderEntity | undefined> {
    if (isPostgresEnabled()) {
      const existing = await this.findOrderById(organizationId, id)
      if (!existing) return undefined
      const merged = { ...existing, ...patch }
      const res = await queryPg<OrderRow>(
        `
          UPDATE sal_orders
          SET
            quote_id = $3,
            client_id = $4,
            client_name = $5,
            order_date = $6,
            delivery_date = $7,
            status = $8,
            currency = $9,
            exchange_rate = $10,
            subtotal = $11,
            tax_amount = $12,
            total = $13,
            items = $14::jsonb,
            notes = $15,
            external_id = $16,
            external_source = $17,
            external_synced_at = $18,
            updated_at = NOW()
          WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
          RETURNING ${ORDER_COLUMNS}
        `,
        [
          organizationId,
          id,
          merged.quoteId,
          merged.clientId,
          merged.clientName,
          merged.orderDate,
          merged.deliveryDate,
          merged.status,
          merged.currency,
          merged.exchangeRate,
          merged.subtotal,
          merged.taxAmount,
          merged.total,
          JSON.stringify(merged.items || []),
          merged.notes,
          merged.externalId ?? null,
          merged.externalSource ?? null,
          merged.externalSyncedAt ?? null,
        ]
      )
      return res.rows[0] ? mapOrderRow(res.rows[0]) : undefined
    }

    const db = readDb()
    const idx = db.orders.findIndex((o) => o.organizationId === organizationId && o.id === id && !o.deletedAt)
    if (idx < 0) return undefined
    const updated: SalesOrderEntity = {
      ...db.orders[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    db.orders[idx] = updated
    persistDb(db)
    return updated
  }

  async softDeleteOrder(organizationId: string, id: string): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg(
        `UPDATE sal_orders SET deleted_at = NOW(), updated_at = NOW() WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL`,
        [organizationId, id]
      )
      return (res.rowCount ?? 0) > 0
    }

    const db = readDb()
    const idx = db.orders.findIndex((o) => o.organizationId === organizationId && o.id === id && !o.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    db.orders[idx] = { ...db.orders[idx], deletedAt: now, updatedAt: now }
    persistDb(db)
    return true
  }

  // --- Invoices ---
  async listInvoices(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; clientId?: string; orderId?: string; billingMode?: string }
  ) {
    if (isPostgresEnabled()) {
      if (filters && (filters.status || filters.clientId || filters.orderId || filters.billingMode)) {
        return queryFilteredPaginated<InvoiceRow, SalesInvoiceEntity>({
          table: 'sal_invoices',
          organizationId,
          query,
          requestId,
          selectColumns: INVOICE_COLUMNS,
          searchColumns: ['folio', 'order_folio', 'client_name', 'cfdi_uuid', 'status', 'external_id'],
          sortColumnMap: INVOICE_SORT_MAP,
          filters: [
            { column: 'status', value: filters.status },
            { column: 'client_id', value: filters.clientId },
            { column: 'order_id', value: filters.orderId },
            { column: 'billing_mode', value: filters.billingMode },
          ],
          mapRow: mapInvoiceRow,
        })
      }

      return executePaginatedPgQuery<InvoiceRow, SalesInvoiceEntity>(
        {
          table: 'sal_invoices',
          organizationId,
          query,
          requestId,
          selectColumns: INVOICE_COLUMNS,
          searchColumns: ['folio', 'order_folio', 'client_name', 'cfdi_uuid', 'status', 'external_id'],
          sortColumnMap: INVOICE_SORT_MAP,
        },
        mapInvoiceRow
      )
    }

    const db = readDb()
    const rows = (db.salesInvoices || []).filter((inv) => {
      if (inv.organizationId !== organizationId) return false
      if (filters?.status && inv.status !== filters.status) return false
      if (filters?.clientId && inv.clientId !== filters.clientId) return false
      if (filters?.orderId && inv.orderId !== filters.orderId) return false
      if (filters?.billingMode && inv.billingMode !== filters.billingMode) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'orderFolio', 'clientName', 'cfdiUuid', 'status', 'externalId']
    ) as unknown as PaginatedResult<SalesInvoiceEntity>
  }

  async findInvoiceById(organizationId: string, id: string): Promise<SalesInvoiceEntity | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<InvoiceRow>(
        `SELECT ${INVOICE_COLUMNS} FROM sal_invoices WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL LIMIT 1`,
        [organizationId, id]
      )
      return res.rows[0] ? mapInvoiceRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return (db.salesInvoices || []).find(
      (i) => i.organizationId === organizationId && i.id === id && !i.deletedAt
    )
  }

  async findInvoiceByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<SalesInvoiceEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const res = await queryPg<InvoiceRow>(
        `
          SELECT ${INVOICE_COLUMNS}
          FROM sal_invoices
          WHERE organization_id = $1
            AND deleted_at IS NULL
            AND external_source = $2
            AND external_id = $3
          LIMIT 1
        `,
        [organizationId, src, externalId]
      )
      return res.rows[0] ? mapInvoiceRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return (db.salesInvoices || []).find(
      (i) =>
        i.organizationId === organizationId &&
        !i.deletedAt &&
        i.externalSource === src &&
        i.externalId === externalId
    )
  }

  async createInvoice(
    organizationId: string,
    input: Omit<SalesInvoiceEntity, 'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<SalesInvoiceEntity> {
    if (isPostgresEnabled()) {
      return withPgTransaction(organizationId, async (client) => {
        const folio = await nextPgFolio(client, organizationId, 'FAC')
        const id = crypto.randomUUID()
        const res = await client.query<InvoiceRow>(
          `
            INSERT INTO sal_invoices (
              id, organization_id, folio, order_id, order_folio, client_id, client_name,
              issue_date, due_date, status, billing_mode, cfdi_uuid, currency, exchange_rate,
              subtotal, tax_amount, total, paid_amount, payment_method, items, notes,
              external_id, external_source, external_synced_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7,
              $8, $9, $10, $11, $12, $13, $14,
              $15, $16, $17, $18, $19, $20::jsonb, $21,
              $22, $23, $24
            )
            RETURNING ${INVOICE_COLUMNS}
          `,
          [
            id,
            organizationId,
            folio,
            input.orderId,
            input.orderFolio,
            input.clientId,
            input.clientName,
            input.issueDate,
            input.dueDate,
            input.status,
            input.billingMode,
            input.cfdiUuid,
            input.currency,
            input.exchangeRate,
            input.subtotal,
            input.taxAmount,
            input.total,
            input.paidAmount,
            input.paymentMethod,
            JSON.stringify(input.items || []),
            input.notes,
            input.externalId ?? null,
            input.externalSource ?? null,
            input.externalSyncedAt ?? null,
          ]
        )
        return mapInvoiceRow(res.rows[0])
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = nextFolio(organizationId, 'FAC')
    const entity: SalesInvoiceEntity = {
      ...input,
      id: crypto.randomUUID(),
      folio,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.salesInvoices = [entity, ...(db.salesInvoices || [])]
    persistDb(db)
    return entity
  }

  async updateInvoice(
    organizationId: string,
    id: string,
    patch: Partial<SalesInvoiceEntity>
  ): Promise<SalesInvoiceEntity | undefined> {
    if (isPostgresEnabled()) {
      const existing = await this.findInvoiceById(organizationId, id)
      if (!existing) return undefined
      const merged = { ...existing, ...patch }
      const res = await queryPg<InvoiceRow>(
        `
          UPDATE sal_invoices
          SET
            order_id = $3,
            order_folio = $4,
            client_id = $5,
            client_name = $6,
            issue_date = $7,
            due_date = $8,
            status = $9,
            billing_mode = $10,
            cfdi_uuid = $11,
            currency = $12,
            exchange_rate = $13,
            subtotal = $14,
            tax_amount = $15,
            total = $16,
            paid_amount = $17,
            payment_method = $18,
            items = $19::jsonb,
            notes = $20,
            external_id = $21,
            external_source = $22,
            external_synced_at = $23,
            updated_at = NOW()
          WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
          RETURNING ${INVOICE_COLUMNS}
        `,
        [
          organizationId,
          id,
          merged.orderId,
          merged.orderFolio,
          merged.clientId,
          merged.clientName,
          merged.issueDate,
          merged.dueDate,
          merged.status,
          merged.billingMode,
          merged.cfdiUuid,
          merged.currency,
          merged.exchangeRate,
          merged.subtotal,
          merged.taxAmount,
          merged.total,
          merged.paidAmount,
          merged.paymentMethod,
          JSON.stringify(merged.items || []),
          merged.notes,
          merged.externalId ?? null,
          merged.externalSource ?? null,
          merged.externalSyncedAt ?? null,
        ]
      )
      return res.rows[0] ? mapInvoiceRow(res.rows[0]) : undefined
    }

    const db = readDb()
    const list = db.salesInvoices || []
    const idx = list.findIndex((i) => i.organizationId === organizationId && i.id === id && !i.deletedAt)
    if (idx < 0) return undefined
    const updated: SalesInvoiceEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.salesInvoices = list
    persistDb(db)
    return updated
  }

  async softDeleteInvoice(organizationId: string, id: string): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg(
        `UPDATE sal_invoices SET deleted_at = NOW(), updated_at = NOW() WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL`,
        [organizationId, id]
      )
      return (res.rowCount ?? 0) > 0
    }

    const db = readDb()
    const list = db.salesInvoices || []
    const idx = list.findIndex((i) => i.organizationId === organizationId && i.id === id && !i.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.salesInvoices = list
    persistDb(db)
    return true
  }

  // --- Customer Returns ---
  async listCustomerReturns(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; clientId?: string; approvalStatus?: string }
  ) {
    if (isPostgresEnabled()) {
      if (filters && (filters.status || filters.clientId || filters.approvalStatus)) {
        return queryFilteredPaginated<CustomerReturnRow, CustomerReturnEntity>({
          table: 'sal_customer_returns',
          organizationId,
          query,
          requestId,
          selectColumns: CUSTOMER_RETURN_COLUMNS,
          searchColumns: [
            'folio',
            'order_folio',
            'invoice_folio',
            'client_name',
            'credit_note_folio',
            'reason',
            'external_id',
          ],
          sortColumnMap: CUSTOMER_RETURN_SORT_MAP,
          filters: [
            { column: 'status', value: filters.status },
            { column: 'client_id', value: filters.clientId },
            { column: 'approval_status', value: filters.approvalStatus },
          ],
          mapRow: mapCustomerReturnRow,
        })
      }

      return executePaginatedPgQuery<CustomerReturnRow, CustomerReturnEntity>(
        {
          table: 'sal_customer_returns',
          organizationId,
          query,
          requestId,
          selectColumns: CUSTOMER_RETURN_COLUMNS,
          searchColumns: [
            'folio',
            'order_folio',
            'invoice_folio',
            'client_name',
            'credit_note_folio',
            'reason',
            'external_id',
          ],
          sortColumnMap: CUSTOMER_RETURN_SORT_MAP,
        },
        mapCustomerReturnRow
      )
    }

    const db = readDb()
    const rows = (db.customerReturns || []).filter((r) => {
      if (r.organizationId !== organizationId) return false
      if (filters?.status && r.status !== filters.status) return false
      if (filters?.clientId && r.clientId !== filters.clientId) return false
      if (filters?.approvalStatus && r.approvalStatus !== filters.approvalStatus) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'orderFolio', 'invoiceFolio', 'clientName', 'creditNoteFolio', 'reason', 'externalId']
    ) as unknown as PaginatedResult<CustomerReturnEntity>
  }

  async findCustomerReturnById(organizationId: string, id: string): Promise<CustomerReturnEntity | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<CustomerReturnRow>(
        `SELECT ${CUSTOMER_RETURN_COLUMNS} FROM sal_customer_returns WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL LIMIT 1`,
        [organizationId, id]
      )
      return res.rows[0] ? mapCustomerReturnRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return (db.customerReturns || []).find(
      (r) => r.organizationId === organizationId && r.id === id && !r.deletedAt
    )
  }

  async findCustomerReturnByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<CustomerReturnEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const res = await queryPg<CustomerReturnRow>(
        `
          SELECT ${CUSTOMER_RETURN_COLUMNS}
          FROM sal_customer_returns
          WHERE organization_id = $1
            AND deleted_at IS NULL
            AND external_source = $2
            AND external_id = $3
          LIMIT 1
        `,
        [organizationId, src, externalId]
      )
      return res.rows[0] ? mapCustomerReturnRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return (db.customerReturns || []).find(
      (r) =>
        r.organizationId === organizationId &&
        !r.deletedAt &&
        r.externalSource === src &&
        r.externalId === externalId
    )
  }

  async createCustomerReturn(
    organizationId: string,
    input: Omit<CustomerReturnEntity, 'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<CustomerReturnEntity> {
    if (isPostgresEnabled()) {
      return withPgTransaction(organizationId, async (client) => {
        const folio = await nextPgFolio(client, organizationId, 'DEV-CLI')
        const id = crypto.randomUUID()
        const res = await client.query<CustomerReturnRow>(
          `
            INSERT INTO sal_customer_returns (
              id, organization_id, folio, return_date, order_id, order_folio, invoice_id, invoice_folio,
              client_id, client_name, warehouse_id, warehouse_name, reason, resolution, status,
              currency, subtotal, tax_total, total_refund, credit_note_folio,
              items, workflow_history, approval_status, pending_target_status,
              inventory_applied, finance_applied, notes, created_by,
              external_id, external_source, external_synced_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8,
              $9, $10, $11, $12, $13, $14, $15,
              $16, $17, $18, $19, $20,
              $21::jsonb, $22::jsonb, $23, $24,
              $25, $26, $27, $28,
              $29, $30, $31
            )
            RETURNING ${CUSTOMER_RETURN_COLUMNS}
          `,
          [
            id,
            organizationId,
            folio,
            input.returnDate,
            input.orderId,
            input.orderFolio,
            input.invoiceId,
            input.invoiceFolio,
            input.clientId,
            input.clientName,
            input.warehouseId,
            input.warehouseName,
            input.reason,
            input.resolution,
            input.status,
            input.currency,
            input.subtotal,
            input.taxTotal,
            input.totalRefund,
            input.creditNoteFolio,
            JSON.stringify(input.items || []),
            JSON.stringify(input.workflowHistory || []),
            input.approvalStatus,
            input.pendingTargetStatus,
            input.inventoryApplied,
            input.financeApplied,
            input.notes,
            input.createdBy,
            input.externalId ?? null,
            input.externalSource ?? null,
            input.externalSyncedAt ?? null,
          ]
        )
        return mapCustomerReturnRow(res.rows[0])
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = nextFolio(organizationId, 'DEV-CLI')
    const entity: CustomerReturnEntity = {
      ...input,
      id: crypto.randomUUID(),
      folio,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.customerReturns = [entity, ...(db.customerReturns || [])]
    persistDb(db)
    return entity
  }

  async updateCustomerReturn(
    organizationId: string,
    id: string,
    patch: Partial<CustomerReturnEntity>
  ): Promise<CustomerReturnEntity | undefined> {
    if (isPostgresEnabled()) {
      const existing = await this.findCustomerReturnById(organizationId, id)
      if (!existing) return undefined
      const merged = { ...existing, ...patch }
      const res = await queryPg<CustomerReturnRow>(
        `
          UPDATE sal_customer_returns
          SET
            return_date = $3,
            order_id = $4,
            order_folio = $5,
            invoice_id = $6,
            invoice_folio = $7,
            client_id = $8,
            client_name = $9,
            warehouse_id = $10,
            warehouse_name = $11,
            reason = $12,
            resolution = $13,
            status = $14,
            currency = $15,
            subtotal = $16,
            tax_total = $17,
            total_refund = $18,
            credit_note_folio = $19,
            items = $20::jsonb,
            workflow_history = $21::jsonb,
            approval_status = $22,
            pending_target_status = $23,
            inventory_applied = $24,
            finance_applied = $25,
            notes = $26,
            external_id = $27,
            external_source = $28,
            external_synced_at = $29,
            updated_at = NOW()
          WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
          RETURNING ${CUSTOMER_RETURN_COLUMNS}
        `,
        [
          organizationId,
          id,
          merged.returnDate,
          merged.orderId,
          merged.orderFolio,
          merged.invoiceId,
          merged.invoiceFolio,
          merged.clientId,
          merged.clientName,
          merged.warehouseId,
          merged.warehouseName,
          merged.reason,
          merged.resolution,
          merged.status,
          merged.currency,
          merged.subtotal,
          merged.taxTotal,
          merged.totalRefund,
          merged.creditNoteFolio,
          JSON.stringify(merged.items || []),
          JSON.stringify(merged.workflowHistory || []),
          merged.approvalStatus,
          merged.pendingTargetStatus,
          merged.inventoryApplied,
          merged.financeApplied,
          merged.notes,
          merged.externalId ?? null,
          merged.externalSource ?? null,
          merged.externalSyncedAt ?? null,
        ]
      )
      return res.rows[0] ? mapCustomerReturnRow(res.rows[0]) : undefined
    }

    const db = readDb()
    const list = db.customerReturns || []
    const idx = list.findIndex((r) => r.organizationId === organizationId && r.id === id && !r.deletedAt)
    if (idx < 0) return undefined
    const updated: CustomerReturnEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.customerReturns = list
    persistDb(db)
    return updated
  }

  async softDeleteCustomerReturn(organizationId: string, id: string): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg(
        `UPDATE sal_customer_returns SET deleted_at = NOW(), updated_at = NOW() WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL`,
        [organizationId, id]
      )
      return (res.rowCount ?? 0) > 0
    }

    const db = readDb()
    const list = db.customerReturns || []
    const idx = list.findIndex((r) => r.organizationId === organizationId && r.id === id && !r.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.customerReturns = list
    persistDb(db)
    return true
  }
}
