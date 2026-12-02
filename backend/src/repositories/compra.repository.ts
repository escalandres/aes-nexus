import crypto from 'node:crypto'
import type {
  Prisma,
  PurchaseOrder,
  PurchaseReception,
  PurchaseRequisition,
  SupplierBill,
  SupplierReturn,
} from '@prisma/client'
import { getPrismaClientReady } from '../db/prisma.ts'
import {
  DEFAULT_ORG_ID,
  nextFolio,
  paginateArray,
  persistDb,
  readDb,
  type CustomerReturnLineItemEntity,
  type CustomerReturnWorkflowHistoryEntryEntity,
  type PurchaseOrderEntity,
  type PurchaseOrderLineItemEntity,
  type PurchaseReceptionEntity,
  type PurchaseReceptionLineEntity,
  type PurchaseRequisitionEntity,
  type RequisitionPriority,
  type RequisitionStatus,
  type SalesLineItemEntity,
  type SupplierBillEntity,
  type SupplierBillStatus,
  type SupplierReturnEntity,
  type SupplierReturnStatus,
} from '../db/storage.ts'
import type { PaginatedResult, PaginationQuery } from '../types/common.ts'

async function allocatePrismaFolio(
  tx: Prisma.TransactionClient,
  organizationId: string,
  prefix: string,
  year = new Date().getUTCFullYear()
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ current_value: number }>>`
    INSERT INTO sys_folio_sequences (organization_id, prefix, fiscal_year, current_value)
    VALUES (${organizationId}::uuid, ${prefix}, ${year}, 1)
    ON CONFLICT (organization_id, prefix, fiscal_year)
    DO UPDATE SET current_value = sys_folio_sequences.current_value + 1
    RETURNING current_value
  `
  const seq = rows[0]?.current_value ?? 1
  return `${prefix}-${year}-${String(seq).padStart(3, '0')}`
}

const ORDER_SORT_MAP: Record<string, keyof Prisma.PurchaseOrderOrderByWithRelationInput> = {
  folio: 'folio',
  supplierName: 'supplierName',
  orderDate: 'orderDate',
  expectedDate: 'expectedDate',
  status: 'status',
  total: 'total',
  externalId: 'externalId',
  external_id: 'externalId',
  externalSource: 'externalSource',
  externalSyncedAt: 'externalSyncedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const REQ_SORT_MAP: Record<string, keyof Prisma.PurchaseRequisitionOrderByWithRelationInput> = {
  folio: 'folio',
  requestDate: 'requestDate',
  requesterName: 'requesterName',
  priority: 'priority',
  status: 'status',
  neededBy: 'neededBy',
  estimatedTotal: 'estimatedTotal',
  externalId: 'externalId',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const REC_SORT_MAP: Record<string, keyof Prisma.PurchaseReceptionOrderByWithRelationInput> = {
  folio: 'folio',
  purchaseOrderFolio: 'purchaseOrderFolio',
  supplierName: 'supplierName',
  receivedAt: 'receivedAt',
  status: 'status',
  externalId: 'externalId',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const BILL_SORT_MAP: Record<string, keyof Prisma.SupplierBillOrderByWithRelationInput> = {
  folio: 'folio',
  supplierName: 'supplierName',
  issueDate: 'issueDate',
  dueDate: 'dueDate',
  status: 'status',
  total: 'total',
  paidAmount: 'paidAmount',
  externalId: 'externalId',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const SUPPLIER_RETURN_SORT_MAP: Record<string, keyof Prisma.SupplierReturnOrderByWithRelationInput> = {
  folio: 'folio',
  returnDate: 'returnDate',
  supplierName: 'supplierName',
  status: 'status',
  totalCredit: 'totalCredit',
  approvalStatus: 'approvalStatus',
  externalId: 'externalId',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

function mapPrismaPurchaseRequisition(row: PurchaseRequisition): PurchaseRequisitionEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    requestDate: row.requestDate.toISOString().slice(0, 10),
    requesterName: row.requesterName,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    warehouseId: row.warehouseId,
    warehouseName: row.warehouseName,
    priority: row.priority as RequisitionPriority,
    status: row.status as RequisitionStatus,
    neededBy: row.neededBy ? row.neededBy.toISOString().slice(0, 10) : null,
    estimatedTotal: Number(row.estimatedTotal),
    currency: row.currency,
    linkedPoFolio: row.linkedPoFolio,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    items: Array.isArray(row.items) ? (row.items as unknown as SalesLineItemEntity[]) : [],
    notes: row.notes,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaPurchaseOrder(row: PurchaseOrder): PurchaseOrderEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    requisitionId: row.requisitionId,
    supplierId: row.supplierId,
    supplierName: row.supplierName,
    warehouseId: row.warehouseId,
    warehouseName: row.warehouseName,
    orderDate: row.orderDate.toISOString().slice(0, 10),
    expectedDate: row.expectedDate ? row.expectedDate.toISOString().slice(0, 10) : null,
    status: row.status,
    currency: row.currency,
    exchangeRate: Number(row.exchangeRate),
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.taxAmount),
    total: Number(row.total),
    items: Array.isArray(row.items) ? (row.items as unknown as PurchaseOrderLineItemEntity[]) : [],
    notes: row.notes,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaPurchaseReception(row: PurchaseReception): PurchaseReceptionEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    purchaseOrderId: row.purchaseOrderId,
    purchaseOrderFolio: row.purchaseOrderFolio,
    supplierId: row.supplierId,
    supplierName: row.supplierName,
    warehouseId: row.warehouseId,
    warehouseName: row.warehouseName,
    receivedBy: row.receivedBy,
    receivedAt: row.receivedAt.toISOString(),
    status: row.status as PurchaseReceptionEntity['status'],
    lines: Array.isArray(row.lines) ? (row.lines as unknown as PurchaseReceptionLineEntity[]) : [],
    notes: row.notes,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaSupplierBill(row: SupplierBill): SupplierBillEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    supplierInvoiceRef: row.supplierInvoiceRef,
    purchaseOrderId: row.purchaseOrderId,
    purchaseOrderFolio: row.purchaseOrderFolio,
    supplierId: row.supplierId,
    supplierName: row.supplierName,
    issueDate: row.issueDate.toISOString().slice(0, 10),
    dueDate: row.dueDate.toISOString().slice(0, 10),
    status: row.status as SupplierBillStatus,
    currency: row.currency,
    exchangeRate: Number(row.exchangeRate),
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.taxAmount),
    total: Number(row.total),
    paidAmount: Number(row.paidAmount),
    paymentMethod: row.paymentMethod,
    items: Array.isArray(row.items) ? (row.items as unknown as SalesLineItemEntity[]) : [],
    notes: row.notes,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaSupplierReturn(row: SupplierReturn): SupplierReturnEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    returnDate: row.returnDate.toISOString().slice(0, 10),
    purchaseOrderId: row.purchaseOrderId,
    purchaseOrderFolio: row.purchaseOrderFolio,
    billId: row.billId,
    billFolio: row.billFolio,
    supplierId: row.supplierId,
    supplierName: row.supplierName,
    warehouseId: row.warehouseId,
    warehouseName: row.warehouseName,
    reason: row.reason,
    resolution: row.resolution,
    status: row.status as SupplierReturnStatus,
    currency: row.currency,
    subtotal: Number(row.subtotal),
    taxTotal: Number(row.taxTotal),
    totalCredit: Number(row.totalCredit),
    creditNoteFolio: row.creditNoteFolio,
    rmaSupplierCode: row.rmaSupplierCode,
    items: Array.isArray(row.items) ? (row.items as unknown as CustomerReturnLineItemEntity[]) : [],
    workflowHistory: Array.isArray(row.workflowHistory)
      ? (row.workflowHistory as unknown as CustomerReturnWorkflowHistoryEntryEntity[])
      : [],
    approvalStatus: (row.approvalStatus || 'not_required') as SupplierReturnEntity['approvalStatus'],
    pendingTargetStatus: (row.pendingTargetStatus || null) as SupplierReturnStatus | null,
    inventoryApplied: Boolean(row.inventoryApplied),
    financeApplied: Boolean(row.financeApplied),
    notes: row.notes,
    createdBy: row.createdBy || 'Sistema',
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

export interface PurchasesSummaryData {
  requisitions: {
    totalCount: number
    pendingCount: number
    approvedCount: number
    convertedCount: number
    estimatedAmount: number
  }
  purchaseOrders: {
    totalCount: number
    openCount: number
    receivedCount: number
    cancelledCount: number
    totalAmount: number
  }
  receptions: {
    totalCount: number
    completedCount: number
    partialCount: number
  }
  bills: {
    totalCount: number
    pendingCount: number
    paidCount: number
    overdueCount: number
    totalBilledAmount: number
    paidAmount: number
    pendingAmount: number
  }
  returns: {
    totalCount: number
    openCount: number
    pendingApprovalCount: number
    creditedCount: number
    totalCreditAmount: number
  }
}

export class CompraRepository {
  // --- Cross-entity lookups ---
  async findWarehouseById(
    organizationId: string,
    id: string
  ): Promise<{ id: string; name: string } | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.warehouse.findFirst({
        where: { id, organizationId, deletedAt: null },
        select: { id: true, name: true },
      })
      return row ?? undefined
    }

    const db = readDb()
    const loc = db.locations.find(
      (l) => l.organizationId === organizationId && l.id === id && !l.deletedAt
    )
    if (loc) return { id: loc.id, name: loc.name }
    if (organizationId === DEFAULT_ORG_ID && id === '1da00001-0000-4000-8000-000000000001') {
      return { id, name: 'Almacén Central Monterrey' }
    }
    return undefined
  }

  async findDepartmentById(
    organizationId: string,
    id: string
  ): Promise<{ id: string; name: string } | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.department.findFirst({
        where: { id, organizationId, deletedAt: null },
        select: { id: true, name: true },
      })
      return row ?? undefined
    }

    const db = readDb()
    const dep = db.departments.find(
      (d) => d.organizationId === organizationId && d.id === id && !d.deletedAt
    )
    return dep ? { id: dep.id, name: dep.name } : undefined
  }

  // --- Summary ---
  async getSummary(organizationId: string): Promise<PurchasesSummaryData> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const today = new Date()
      const [reqs, orders, receptions, bills, returns] = await Promise.all([
        prisma.purchaseRequisition.findMany({
          where: { organizationId, deletedAt: null },
          select: { status: true, estimatedTotal: true },
        }),
        prisma.purchaseOrder.findMany({
          where: { organizationId, deletedAt: null },
          select: { status: true, total: true },
        }),
        prisma.purchaseReception.findMany({
          where: { organizationId, deletedAt: null },
          select: { status: true },
        }),
        prisma.supplierBill.findMany({
          where: { organizationId, deletedAt: null },
          select: { status: true, total: true, paidAmount: true, dueDate: true },
        }),
        prisma.supplierReturn.findMany({
          where: { organizationId, deletedAt: null },
          select: { status: true, approvalStatus: true, totalCredit: true },
        }),
      ])

      return {
        requisitions: {
          totalCount: reqs.length,
          pendingCount: reqs.filter((r) => r.status === 'Pendiente').length,
          approvedCount: reqs.filter((r) => r.status === 'Aprobada').length,
          convertedCount: reqs.filter((r) => r.status === 'Convertida a OC').length,
          estimatedAmount: reqs
            .filter((r) => r.status !== 'Rechazada')
            .reduce((acc, r) => acc + Number(r.estimatedTotal), 0),
        },
        purchaseOrders: {
          totalCount: orders.length,
          openCount: orders.filter((o) =>
            ['Borrador', 'Emitida', 'Aprobada', 'Parcial'].includes(o.status)
          ).length,
          receivedCount: orders.filter((o) => o.status === 'Recibida').length,
          cancelledCount: orders.filter((o) => o.status === 'Cancelada').length,
          totalAmount: orders
            .filter((o) => o.status !== 'Cancelada')
            .reduce((acc, o) => acc + Number(o.total), 0),
        },
        receptions: {
          totalCount: receptions.length,
          completedCount: receptions.filter((r) => r.status === 'Completada').length,
          partialCount: receptions.filter((r) => r.status === 'Parcial').length,
        },
        bills: {
          totalCount: bills.length,
          pendingCount: bills.filter((b) => ['Pendiente', 'Parcial'].includes(b.status)).length,
          paidCount: bills.filter((b) => b.status === 'Pagada').length,
          overdueCount: bills.filter(
            (b) =>
              b.status === 'Vencida' ||
              (['Pendiente', 'Parcial'].includes(b.status) && b.dueDate < today)
          ).length,
          totalBilledAmount: bills
            .filter((b) => b.status !== 'Cancelada')
            .reduce((acc, b) => acc + Number(b.total), 0),
          paidAmount: bills
            .filter((b) => b.status !== 'Cancelada')
            .reduce((acc, b) => acc + Number(b.paidAmount), 0),
          pendingAmount: bills
            .filter((b) => ['Pendiente', 'Parcial', 'Vencida'].includes(b.status))
            .reduce((acc, b) => acc + Math.max(Number(b.total) - Number(b.paidAmount), 0), 0),
        },
        returns: {
          totalCount: returns.length,
          openCount: returns.filter(
            (r) => !['Acreditada / compensada', 'Cancelada'].includes(r.status)
          ).length,
          pendingApprovalCount: returns.filter((r) => r.approvalStatus === 'pending').length,
          creditedCount: returns.filter((r) => r.status === 'Acreditada / compensada').length,
          totalCreditAmount: returns
            .filter((r) => r.status !== 'Cancelada')
            .reduce((acc, r) => acc + Number(r.totalCredit), 0),
        },
      }
    }

    const db = readDb()
    const today = new Date().toISOString().slice(0, 10)
    const reqs = (db.purchaseRequisitions || []).filter(
      (r) => r.organizationId === organizationId && !r.deletedAt
    )
    const orders = (db.purchaseOrders || []).filter(
      (o) => o.organizationId === organizationId && !o.deletedAt
    )
    const receptions = (db.purchaseReceptions || []).filter(
      (r) => r.organizationId === organizationId && !r.deletedAt
    )
    const bills = (db.supplierBills || []).filter(
      (b) => b.organizationId === organizationId && !b.deletedAt
    )
    const returns = (db.supplierReturns || []).filter(
      (r) => r.organizationId === organizationId && !r.deletedAt
    )

    return {
      requisitions: {
        totalCount: reqs.length,
        pendingCount: reqs.filter((r) => r.status === 'Pendiente').length,
        approvedCount: reqs.filter((r) => r.status === 'Aprobada').length,
        convertedCount: reqs.filter((r) => r.status === 'Convertida a OC').length,
        estimatedAmount: reqs
          .filter((r) => r.status !== 'Rechazada')
          .reduce((acc, r) => acc + r.estimatedTotal, 0),
      },
      purchaseOrders: {
        totalCount: orders.length,
        openCount: orders.filter((o) =>
          ['Borrador', 'Emitida', 'Aprobada', 'Parcial'].includes(o.status)
        ).length,
        receivedCount: orders.filter((o) => o.status === 'Recibida').length,
        cancelledCount: orders.filter((o) => o.status === 'Cancelada').length,
        totalAmount: orders
          .filter((o) => o.status !== 'Cancelada')
          .reduce((acc, o) => acc + o.total, 0),
      },
      receptions: {
        totalCount: receptions.length,
        completedCount: receptions.filter((r) => r.status === 'Completada').length,
        partialCount: receptions.filter((r) => r.status === 'Parcial').length,
      },
      bills: {
        totalCount: bills.length,
        pendingCount: bills.filter((b) => ['Pendiente', 'Parcial'].includes(b.status)).length,
        paidCount: bills.filter((b) => b.status === 'Pagada').length,
        overdueCount: bills.filter(
          (b) =>
            b.status === 'Vencida' ||
            (['Pendiente', 'Parcial'].includes(b.status) && b.dueDate < today)
        ).length,
        totalBilledAmount: bills
          .filter((b) => b.status !== 'Cancelada')
          .reduce((acc, b) => acc + b.total, 0),
        paidAmount: bills
          .filter((b) => b.status !== 'Cancelada')
          .reduce((acc, b) => acc + b.paidAmount, 0),
        pendingAmount: bills
          .filter((b) => ['Pendiente', 'Parcial', 'Vencida'].includes(b.status))
          .reduce((acc, b) => acc + Math.max(b.total - b.paidAmount, 0), 0),
      },
      returns: {
        totalCount: returns.length,
        openCount: returns.filter(
          (r) => !['Acreditada / compensada', 'Cancelada'].includes(r.status)
        ).length,
        pendingApprovalCount: returns.filter((r) => r.approvalStatus === 'pending').length,
        creditedCount: returns.filter((r) => r.status === 'Acreditada / compensada').length,
        totalCreditAmount: returns
          .filter((r) => r.status !== 'Cancelada')
          .reduce((acc, r) => acc + r.totalCredit, 0),
      },
    }
  }

  // --- Requisitions ---
  async listRequisitions(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; priority?: string; departmentId?: string }
  ): Promise<PaginatedResult<PurchaseRequisitionEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.PurchaseRequisitionWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.priority ? { priority: filters.priority } : {}),
        ...(filters?.departmentId ? { departmentId: filters.departmentId } : {}),
        ...(search
          ? {
              OR: [
                { folio: { contains: search, mode: 'insensitive' } },
                { requesterName: { contains: search, mode: 'insensitive' } },
                { departmentName: { contains: search, mode: 'insensitive' } },
                { status: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.purchaseRequisition.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = REQ_SORT_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.purchaseRequisition.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaPurchaseRequisition),
        meta: {
          page: safePage,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = (db.purchaseRequisitions || []).filter((r) => {
      if (r.organizationId !== organizationId) return false
      if (filters?.status && r.status !== filters.status) return false
      if (filters?.priority && r.priority !== filters.priority) return false
      if (filters?.departmentId && r.departmentId !== filters.departmentId) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'requesterName', 'departmentName', 'status', 'externalId']
    ) as unknown as PaginatedResult<PurchaseRequisitionEntity>
  }

  async findRequisitionById(
    organizationId: string,
    id: string
  ): Promise<PurchaseRequisitionEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.purchaseRequisition.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaPurchaseRequisition(row) : undefined
    }

    const db = readDb()
    return (db.purchaseRequisitions || []).find(
      (r) => r.organizationId === organizationId && r.id === id && !r.deletedAt
    )
  }

  async findRequisitionByFolio(
    organizationId: string,
    folio: string
  ): Promise<PurchaseRequisitionEntity | undefined> {
    const norm = folio.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.purchaseRequisition.findFirst({
        where: { organizationId, folio: { equals: norm, mode: 'insensitive' }, deletedAt: null },
      })
      return row ? mapPrismaPurchaseRequisition(row) : undefined
    }

    const db = readDb()
    return (db.purchaseRequisitions || []).find(
      (r) =>
        r.organizationId === organizationId &&
        !r.deletedAt &&
        r.folio.trim().toLowerCase() === norm.toLowerCase()
    )
  }

  async findRequisitionByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<PurchaseRequisitionEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.purchaseRequisition.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaPurchaseRequisition(row) : undefined
    }

    const db = readDb()
    return (db.purchaseRequisitions || []).find(
      (r) =>
        r.organizationId === organizationId &&
        !r.deletedAt &&
        r.externalSource === src &&
        r.externalId === extId
    )
  }

  async createRequisition(
    organizationId: string,
    input: Omit<
      PurchaseRequisitionEntity,
      'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'
    > & { folio?: string }
  ): Promise<PurchaseRequisitionEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const folio = input.folio?.trim().toUpperCase() || (await allocatePrismaFolio(tx, organizationId, 'REQ'))
        const record = await tx.purchaseRequisition.create({
          data: {
            organizationId,
            folio,
            requestDate: new Date(input.requestDate),
            requesterName: input.requesterName,
            departmentId: input.departmentId,
            departmentName: input.departmentName,
            warehouseId: input.warehouseId,
            warehouseName: input.warehouseName,
            priority: input.priority,
            status: input.status,
            neededBy: input.neededBy ? new Date(input.neededBy) : null,
            estimatedTotal: input.estimatedTotal,
            currency: input.currency,
            linkedPoFolio: input.linkedPoFolio,
            approvedBy: input.approvedBy,
            approvedAt: input.approvedAt ? new Date(input.approvedAt) : null,
            items: input.items as unknown as Prisma.InputJsonValue,
            notes: input.notes,
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'purchase_requisition',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'purchase_requisition',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }
        return record
      })
      return mapPrismaPurchaseRequisition(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = input.folio?.trim().toUpperCase() || nextFolio(organizationId, 'REQ')
    const entity: PurchaseRequisitionEntity = {
      ...input,
      id: crypto.randomUUID(),
      folio,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.purchaseRequisitions = [entity, ...(db.purchaseRequisitions || [])]
    persistDb(db)
    return entity
  }

  async updateRequisition(
    organizationId: string,
    id: string,
    patch: Partial<PurchaseRequisitionEntity>
  ): Promise<PurchaseRequisitionEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.purchaseRequisition.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined

      const updated = await prisma.purchaseRequisition.update({
        where: { id },
        data: {
          ...(patch.requesterName !== undefined ? { requesterName: patch.requesterName } : {}),
          ...(patch.departmentId !== undefined ? { departmentId: patch.departmentId } : {}),
          ...(patch.departmentName !== undefined ? { departmentName: patch.departmentName } : {}),
          ...(patch.warehouseId !== undefined ? { warehouseId: patch.warehouseId } : {}),
          ...(patch.warehouseName !== undefined ? { warehouseName: patch.warehouseName } : {}),
          ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.neededBy !== undefined
            ? { neededBy: patch.neededBy ? new Date(patch.neededBy) : null }
            : {}),
          ...(patch.estimatedTotal !== undefined ? { estimatedTotal: patch.estimatedTotal } : {}),
          ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
          ...(patch.linkedPoFolio !== undefined ? { linkedPoFolio: patch.linkedPoFolio } : {}),
          ...(patch.approvedBy !== undefined ? { approvedBy: patch.approvedBy } : {}),
          ...(patch.approvedAt !== undefined
            ? { approvedAt: patch.approvedAt ? new Date(patch.approvedAt) : null }
            : {}),
          ...(patch.items !== undefined
            ? { items: patch.items as unknown as Prisma.InputJsonValue }
            : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaPurchaseRequisition(updated)
    }

    const db = readDb()
    const list = db.purchaseRequisitions || []
    const idx = list.findIndex((r) => r.organizationId === organizationId && r.id === id && !r.deletedAt)
    if (idx < 0) return undefined
    const updated: PurchaseRequisitionEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.purchaseRequisitions = list
    persistDb(db)
    return updated
  }

  async softDeleteRequisition(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.purchaseRequisition.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.purchaseRequisitions || []
    const idx = list.findIndex((r) => r.organizationId === organizationId && r.id === id && !r.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.purchaseRequisitions = list
    persistDb(db)
    return true
  }

  // --- Purchase Orders ---
  async list(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; supplierId?: string }
  ) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.PurchaseOrderWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.supplierId ? { supplierId: filters.supplierId } : {}),
        ...(search
          ? {
              OR: [
                { folio: { contains: search, mode: 'insensitive' } },
                { supplierName: { contains: search, mode: 'insensitive' } },
                { status: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.purchaseOrder.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = ORDER_SORT_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.purchaseOrder.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaPurchaseOrder),
        meta: {
          page: safePage,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = (db.purchaseOrders || []).filter((o) => {
      if (o.organizationId !== organizationId) return false
      if (filters?.status && o.status !== filters.status) return false
      if (filters?.supplierId && o.supplierId !== filters.supplierId) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'supplierName', 'status', 'externalId']
    ) as unknown as PaginatedResult<PurchaseOrderEntity>
  }

  async findById(organizationId: string, id: string): Promise<PurchaseOrderEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.purchaseOrder.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaPurchaseOrder(row) : undefined
    }

    const db = readDb()
    return (db.purchaseOrders || []).find(
      (o) => o.organizationId === organizationId && o.id === id && !o.deletedAt
    )
  }

  async findByFolio(organizationId: string, folio: string): Promise<PurchaseOrderEntity | undefined> {
    const normFolio = folio.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.purchaseOrder.findFirst({
        where: {
          organizationId,
          folio: { equals: normFolio, mode: 'insensitive' },
          deletedAt: null,
        },
      })
      return row ? mapPrismaPurchaseOrder(row) : undefined
    }

    const db = readDb()
    return (db.purchaseOrders || []).find(
      (o) =>
        o.organizationId === organizationId &&
        !o.deletedAt &&
        o.folio.trim().toLowerCase() === normFolio.toLowerCase()
    )
  }

  async findByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<PurchaseOrderEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.purchaseOrder.findFirst({
        where: {
          organizationId,
          externalSource: src,
          externalId: extId,
          deletedAt: null,
        },
      })
      return row ? mapPrismaPurchaseOrder(row) : undefined
    }

    const db = readDb()
    return (db.purchaseOrders || []).find(
      (o) =>
        o.organizationId === organizationId &&
        !o.deletedAt &&
        o.externalSource === src &&
        o.externalId === extId
    )
  }

  async create(
    organizationId: string,
    input: Omit<
      PurchaseOrderEntity,
      'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'
    > & { folio?: string }
  ): Promise<PurchaseOrderEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const folio = input.folio?.trim().toUpperCase() || (await allocatePrismaFolio(tx, organizationId, 'OC'))
        const record = await tx.purchaseOrder.create({
          data: {
            organizationId,
            folio,
            requisitionId: input.requisitionId,
            supplierId: input.supplierId,
            supplierName: input.supplierName,
            warehouseId: input.warehouseId,
            warehouseName: input.warehouseName,
            orderDate: new Date(input.orderDate),
            expectedDate: input.expectedDate ? new Date(input.expectedDate) : null,
            status: input.status,
            currency: input.currency,
            exchangeRate: input.exchangeRate,
            subtotal: input.subtotal,
            taxAmount: input.taxAmount,
            total: input.total,
            items: input.items as unknown as Prisma.InputJsonValue,
            notes: input.notes,
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'purchase_order',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'purchase_order',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })

      return mapPrismaPurchaseOrder(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = input.folio?.trim().toUpperCase() || nextFolio(organizationId, 'OC')
    const entity: PurchaseOrderEntity = {
      ...input,
      id: crypto.randomUUID(),
      folio,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.purchaseOrders = [entity, ...(db.purchaseOrders || [])]
    persistDb(db)
    return entity
  }

  async update(
    organizationId: string,
    id: string,
    patch: Partial<PurchaseOrderEntity>
  ): Promise<PurchaseOrderEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.purchaseOrder.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined

      const nextExternalId = patch.externalId !== undefined ? patch.externalId : existing.externalId
      const nextExternalSource =
        patch.externalSource !== undefined ? patch.externalSource : existing.externalSource
      const nextExternalSyncedAt =
        patch.externalSyncedAt !== undefined
          ? patch.externalSyncedAt
            ? new Date(patch.externalSyncedAt)
            : null
          : existing.externalSyncedAt

      const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const record = await tx.purchaseOrder.update({
          where: { id },
          data: {
            ...(patch.folio !== undefined ? { folio: patch.folio } : {}),
            ...(patch.requisitionId !== undefined ? { requisitionId: patch.requisitionId } : {}),
            ...(patch.supplierId !== undefined ? { supplierId: patch.supplierId } : {}),
            ...(patch.supplierName !== undefined ? { supplierName: patch.supplierName } : {}),
            ...(patch.warehouseId !== undefined ? { warehouseId: patch.warehouseId } : {}),
            ...(patch.warehouseName !== undefined ? { warehouseName: patch.warehouseName } : {}),
            ...(patch.orderDate !== undefined ? { orderDate: new Date(patch.orderDate) } : {}),
            ...(patch.expectedDate !== undefined
              ? { expectedDate: patch.expectedDate ? new Date(patch.expectedDate) : null }
              : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
            ...(patch.exchangeRate !== undefined ? { exchangeRate: patch.exchangeRate } : {}),
            ...(patch.subtotal !== undefined ? { subtotal: patch.subtotal } : {}),
            ...(patch.taxAmount !== undefined ? { taxAmount: patch.taxAmount } : {}),
            ...(patch.total !== undefined ? { total: patch.total } : {}),
            ...(patch.items !== undefined
              ? { items: patch.items as unknown as Prisma.InputJsonValue }
              : {}),
            ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
            externalId: nextExternalId ?? null,
            externalSource: nextExternalSource ?? null,
            externalSyncedAt: nextExternalSyncedAt,
          },
        })

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'purchase_order',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'purchase_order',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'bidirectional',
            },
          })
        }

        return record
      })

      return mapPrismaPurchaseOrder(updated)
    }

    const db = readDb()
    const list = db.purchaseOrders || []
    const idx = list.findIndex((o) => o.organizationId === organizationId && o.id === id && !o.deletedAt)
    if (idx < 0) return undefined
    const updated: PurchaseOrderEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.purchaseOrders = list
    persistDb(db)
    return updated
  }

  async softDelete(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.purchaseOrder.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.purchaseOrders || []
    const idx = list.findIndex((o) => o.organizationId === organizationId && o.id === id && !o.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.purchaseOrders = list
    persistDb(db)
    return true
  }

  // --- Receptions ---
  async listReceptions(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { purchaseOrderId?: string; warehouseId?: string; status?: string }
  ): Promise<PaginatedResult<PurchaseReceptionEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.PurchaseReceptionWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(filters?.purchaseOrderId ? { purchaseOrderId: filters.purchaseOrderId } : {}),
        ...(filters?.warehouseId ? { warehouseId: filters.warehouseId } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(search
          ? {
              OR: [
                { folio: { contains: search, mode: 'insensitive' } },
                { purchaseOrderFolio: { contains: search, mode: 'insensitive' } },
                { supplierName: { contains: search, mode: 'insensitive' } },
                { receivedBy: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.purchaseReception.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = REC_SORT_MAP[query.sortBy] || 'receivedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.purchaseReception.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaPurchaseReception),
        meta: {
          page: safePage,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = (db.purchaseReceptions || []).filter((r) => {
      if (r.organizationId !== organizationId) return false
      if (filters?.purchaseOrderId && r.purchaseOrderId !== filters.purchaseOrderId) return false
      if (filters?.warehouseId && r.warehouseId !== filters.warehouseId) return false
      if (filters?.status && r.status !== filters.status) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'purchaseOrderFolio', 'supplierName', 'receivedBy', 'externalId']
    ) as unknown as PaginatedResult<PurchaseReceptionEntity>
  }

  async findReceptionById(
    organizationId: string,
    id: string
  ): Promise<PurchaseReceptionEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.purchaseReception.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaPurchaseReception(row) : undefined
    }

    const db = readDb()
    return (db.purchaseReceptions || []).find(
      (r) => r.organizationId === organizationId && r.id === id && !r.deletedAt
    )
  }

  async findReceptionByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<PurchaseReceptionEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.purchaseReception.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaPurchaseReception(row) : undefined
    }

    const db = readDb()
    return (db.purchaseReceptions || []).find(
      (r) =>
        r.organizationId === organizationId &&
        !r.deletedAt &&
        r.externalSource === src &&
        r.externalId === extId
    )
  }

  async createReception(
    organizationId: string,
    input: Omit<
      PurchaseReceptionEntity,
      'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'
    > & {
      folio?: string
      updatedOrderItems?: PurchaseOrderLineItemEntity[]
      nextOrderStatus?: string
      actorName: string
      applyInventory?: boolean
    }
  ): Promise<PurchaseReceptionEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const folio =
          input.folio?.trim().toUpperCase() || (await allocatePrismaFolio(tx, organizationId, 'REC'))

        const record = await tx.purchaseReception.create({
          data: {
            organizationId,
            folio,
            purchaseOrderId: input.purchaseOrderId,
            purchaseOrderFolio: input.purchaseOrderFolio,
            supplierId: input.supplierId,
            supplierName: input.supplierName,
            warehouseId: input.warehouseId,
            warehouseName: input.warehouseName,
            receivedBy: input.receivedBy,
            receivedAt: new Date(input.receivedAt),
            status: input.status,
            lines: input.lines as unknown as Prisma.InputJsonValue,
            notes: input.notes,
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (input.updatedOrderItems || input.nextOrderStatus) {
          await tx.purchaseOrder.update({
            where: { id: input.purchaseOrderId },
            data: {
              ...(input.updatedOrderItems
                ? { items: input.updatedOrderItems as unknown as Prisma.InputJsonValue }
                : {}),
              ...(input.nextOrderStatus ? { status: input.nextOrderStatus } : {}),
            },
          })
        }

        if (input.applyInventory !== false) {
          for (const line of input.lines) {
            if (line.receivedQty <= 0) continue
            let productId = line.productId ?? null
            let sku = line.sku?.trim() || ''

            if (!productId && sku) {
              const cat = await tx.catalogItem.findFirst({
                where: { organizationId, sku: { equals: sku, mode: 'insensitive' }, deletedAt: null },
                select: { id: true, sku: true },
              })
              if (cat) {
                productId = cat.id
                sku = cat.sku
              }
            }

            if (productId) {
              const existingInv = await tx.inventoryItem.findFirst({
                where: { organizationId, productId, warehouseId: input.warehouseId, deletedAt: null },
              })

              if (existingInv) {
                await tx.inventoryItem.update({
                  where: { id: existingInv.id },
                  data: {
                    stockQuantity: Number(existingInv.stockQuantity) + line.receivedQty,
                    ...(line.unitCost > 0 ? { unitCost: line.unitCost } : {}),
                  },
                })
              } else {
                await tx.inventoryItem.create({
                  data: {
                    organizationId,
                    productId,
                    sku: sku || productId.slice(0, 12),
                    warehouseId: input.warehouseId,
                    stockQuantity: line.receivedQty,
                    reservedQuantity: 0,
                    minStock: 0,
                    thresholdSource: 'sku',
                    unitCost: line.unitCost,
                  },
                })
              }

              const movFolio = await allocatePrismaFolio(tx, organizationId, 'MOV')
              await tx.stockMovement.create({
                data: {
                  organizationId,
                  folio: movFolio,
                  productId,
                  warehouseId: input.warehouseId,
                  movementType: 'Entrada',
                  quantity: line.receivedQty,
                  referenceDoc: record.folio,
                  notes: `Recepción ${record.folio} (${input.purchaseOrderFolio || input.purchaseOrderId})`,
                  actorName: input.actorName,
                },
              })
            }
          }
        }

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'reception',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'reception',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })

      return mapPrismaPurchaseReception(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = input.folio?.trim().toUpperCase() || nextFolio(organizationId, 'REC')
    const entity: PurchaseReceptionEntity = {
      id: crypto.randomUUID(),
      organizationId,
      folio,
      purchaseOrderId: input.purchaseOrderId,
      purchaseOrderFolio: input.purchaseOrderFolio,
      supplierId: input.supplierId,
      supplierName: input.supplierName,
      warehouseId: input.warehouseId,
      warehouseName: input.warehouseName,
      receivedBy: input.receivedBy,
      receivedAt: input.receivedAt,
      status: input.status,
      lines: input.lines,
      notes: input.notes,
      externalId: input.externalId ?? null,
      externalSource: input.externalSource ?? null,
      externalSyncedAt: input.externalSyncedAt ?? null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.purchaseReceptions = [entity, ...(db.purchaseReceptions || [])]

    if (input.updatedOrderItems || input.nextOrderStatus) {
      const poIdx = (db.purchaseOrders || []).findIndex(
        (o) => o.organizationId === organizationId && o.id === input.purchaseOrderId && !o.deletedAt
      )
      if (poIdx >= 0) {
        db.purchaseOrders[poIdx] = {
          ...db.purchaseOrders[poIdx],
          ...(input.updatedOrderItems ? { items: input.updatedOrderItems } : {}),
          ...(input.nextOrderStatus ? { status: input.nextOrderStatus } : {}),
          updatedAt: now,
        }
      }
    }

    if (input.applyInventory !== false) {
      for (const line of input.lines) {
        if (line.receivedQty <= 0) continue
        const skuUpper = (line.sku || '').trim().toUpperCase()
        const prod =
          (line.productId
            ? db.catalogItems.find(
                (p) => p.organizationId === organizationId && p.id === line.productId && !p.deletedAt
              )
            : undefined) ||
          (skuUpper
            ? db.catalogItems.find(
                (p) =>
                  p.organizationId === organizationId &&
                  !p.deletedAt &&
                  p.sku.trim().toUpperCase() === skuUpper
              )
            : undefined)

        if (prod) {
          const invIdx = db.inventoryItems.findIndex(
            (i) =>
              i.organizationId === organizationId &&
              i.productId === prod.id &&
              i.warehouseId === input.warehouseId &&
              !i.deletedAt
          )
          if (invIdx >= 0) {
            db.inventoryItems[invIdx] = {
              ...db.inventoryItems[invIdx],
              stockQuantity: db.inventoryItems[invIdx].stockQuantity + line.receivedQty,
              ...(line.unitCost > 0 ? { unitCost: line.unitCost } : {}),
              updatedAt: now,
            }
          } else {
            db.inventoryItems.unshift({
              id: crypto.randomUUID(),
              organizationId,
              productId: prod.id,
              sku: prod.sku,
              productName: prod.name,
              category: prod.category,
              warehouseId: input.warehouseId,
              warehouseName: input.warehouseName,
              stockQuantity: line.receivedQty,
              reservedQuantity: 0,
              inTransitQuantity: 0,
              minStock: 0,
              thresholdSource: 'sku',
              unitCost: line.unitCost,
              unitOfMeasure: prod.unit || 'Pza',
              locationBin: null,
              externalId: null,
              externalSource: null,
              externalSyncedAt: null,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            })
          }
        }
      }
    }

    persistDb(db)
    return entity
  }

  async softDeleteReception(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.purchaseReception.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.purchaseReceptions || []
    const idx = list.findIndex((r) => r.organizationId === organizationId && r.id === id && !r.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.purchaseReceptions = list
    persistDb(db)
    return true
  }

  // --- Supplier Bills (Facturas de Proveedor) ---
  async listBills(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; supplierId?: string; purchaseOrderId?: string }
  ): Promise<PaginatedResult<SupplierBillEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.SupplierBillWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.supplierId ? { supplierId: filters.supplierId } : {}),
        ...(filters?.purchaseOrderId ? { purchaseOrderId: filters.purchaseOrderId } : {}),
        ...(search
          ? {
              OR: [
                { folio: { contains: search, mode: 'insensitive' } },
                { supplierInvoiceRef: { contains: search, mode: 'insensitive' } },
                { purchaseOrderFolio: { contains: search, mode: 'insensitive' } },
                { supplierName: { contains: search, mode: 'insensitive' } },
                { status: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.supplierBill.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = BILL_SORT_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.supplierBill.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaSupplierBill),
        meta: {
          page: safePage,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = (db.supplierBills || []).filter((b) => {
      if (b.organizationId !== organizationId) return false
      if (filters?.status && b.status !== filters.status) return false
      if (filters?.supplierId && b.supplierId !== filters.supplierId) return false
      if (filters?.purchaseOrderId && b.purchaseOrderId !== filters.purchaseOrderId) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'supplierInvoiceRef', 'purchaseOrderFolio', 'supplierName', 'status', 'externalId']
    ) as unknown as PaginatedResult<SupplierBillEntity>
  }

  async findBillById(organizationId: string, id: string): Promise<SupplierBillEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.supplierBill.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaSupplierBill(row) : undefined
    }

    const db = readDb()
    return (db.supplierBills || []).find(
      (b) => b.organizationId === organizationId && b.id === id && !b.deletedAt
    )
  }

  async findBillByFolio(organizationId: string, folio: string): Promise<SupplierBillEntity | undefined> {
    const norm = folio.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.supplierBill.findFirst({
        where: { organizationId, folio: { equals: norm, mode: 'insensitive' }, deletedAt: null },
      })
      return row ? mapPrismaSupplierBill(row) : undefined
    }

    const db = readDb()
    return (db.supplierBills || []).find(
      (b) =>
        b.organizationId === organizationId &&
        !b.deletedAt &&
        b.folio.trim().toLowerCase() === norm.toLowerCase()
    )
  }

  async findBillByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<SupplierBillEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.supplierBill.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaSupplierBill(row) : undefined
    }

    const db = readDb()
    return (db.supplierBills || []).find(
      (b) =>
        b.organizationId === organizationId &&
        !b.deletedAt &&
        b.externalSource === src &&
        b.externalId === extId
    )
  }

  async createBill(
    organizationId: string,
    input: Omit<
      SupplierBillEntity,
      'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'
    > & { folio?: string }
  ): Promise<SupplierBillEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const folio =
          input.folio?.trim().toUpperCase() || (await allocatePrismaFolio(tx, organizationId, 'FP'))
        const record = await tx.supplierBill.create({
          data: {
            organizationId,
            folio,
            supplierInvoiceRef: input.supplierInvoiceRef,
            purchaseOrderId: input.purchaseOrderId,
            purchaseOrderFolio: input.purchaseOrderFolio,
            supplierId: input.supplierId,
            supplierName: input.supplierName,
            issueDate: new Date(input.issueDate),
            dueDate: new Date(input.dueDate),
            status: input.status,
            currency: input.currency,
            exchangeRate: input.exchangeRate,
            subtotal: input.subtotal,
            taxAmount: input.taxAmount,
            total: input.total,
            paidAmount: input.paidAmount,
            paymentMethod: input.paymentMethod,
            items: input.items as unknown as Prisma.InputJsonValue,
            notes: input.notes,
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'supplier_bill',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'supplier_bill',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })
      return mapPrismaSupplierBill(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = input.folio?.trim().toUpperCase() || nextFolio(organizationId, 'FP')
    const entity: SupplierBillEntity = {
      ...input,
      id: crypto.randomUUID(),
      folio,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.supplierBills = [entity, ...(db.supplierBills || [])]
    persistDb(db)
    return entity
  }

  async updateBill(
    organizationId: string,
    id: string,
    patch: Partial<SupplierBillEntity>
  ): Promise<SupplierBillEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.supplierBill.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined

      const updated = await prisma.supplierBill.update({
        where: { id },
        data: {
          ...(patch.supplierInvoiceRef !== undefined
            ? { supplierInvoiceRef: patch.supplierInvoiceRef }
            : {}),
          ...(patch.dueDate !== undefined ? { dueDate: new Date(patch.dueDate) } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.paidAmount !== undefined ? { paidAmount: patch.paidAmount } : {}),
          ...(patch.paymentMethod !== undefined ? { paymentMethod: patch.paymentMethod } : {}),
          ...(patch.subtotal !== undefined ? { subtotal: patch.subtotal } : {}),
          ...(patch.taxAmount !== undefined ? { taxAmount: patch.taxAmount } : {}),
          ...(patch.total !== undefined ? { total: patch.total } : {}),
          ...(patch.items !== undefined
            ? { items: patch.items as unknown as Prisma.InputJsonValue }
            : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaSupplierBill(updated)
    }

    const db = readDb()
    const list = db.supplierBills || []
    const idx = list.findIndex((b) => b.organizationId === organizationId && b.id === id && !b.deletedAt)
    if (idx < 0) return undefined
    const updated: SupplierBillEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.supplierBills = list
    persistDb(db)
    return updated
  }

  async softDeleteBill(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.supplierBill.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.supplierBills || []
    const idx = list.findIndex((b) => b.organizationId === organizationId && b.id === id && !b.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.supplierBills = list
    persistDb(db)
    return true
  }

  // --- Supplier Returns (Devoluciones a Proveedor) ---
  async listSupplierReturns(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; supplierId?: string; approvalStatus?: string }
  ): Promise<PaginatedResult<SupplierReturnEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.SupplierReturnWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.supplierId ? { supplierId: filters.supplierId } : {}),
        ...(filters?.approvalStatus ? { approvalStatus: filters.approvalStatus } : {}),
        ...(search
          ? {
              OR: [
                { folio: { contains: search, mode: 'insensitive' } },
                { purchaseOrderFolio: { contains: search, mode: 'insensitive' } },
                { billFolio: { contains: search, mode: 'insensitive' } },
                { supplierName: { contains: search, mode: 'insensitive' } },
                { rmaSupplierCode: { contains: search, mode: 'insensitive' } },
                { reason: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.supplierReturn.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = SUPPLIER_RETURN_SORT_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.supplierReturn.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaSupplierReturn),
        meta: {
          page: safePage,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = (db.supplierReturns || []).filter((r) => {
      if (r.organizationId !== organizationId) return false
      if (filters?.status && r.status !== filters.status) return false
      if (filters?.supplierId && r.supplierId !== filters.supplierId) return false
      if (filters?.approvalStatus && r.approvalStatus !== filters.approvalStatus) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'purchaseOrderFolio', 'billFolio', 'supplierName', 'rmaSupplierCode', 'reason', 'externalId']
    ) as unknown as PaginatedResult<SupplierReturnEntity>
  }

  async findSupplierReturnById(
    organizationId: string,
    id: string
  ): Promise<SupplierReturnEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.supplierReturn.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaSupplierReturn(row) : undefined
    }

    const db = readDb()
    return (db.supplierReturns || []).find(
      (r) => r.organizationId === organizationId && r.id === id && !r.deletedAt
    )
  }

  async findSupplierReturnByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<SupplierReturnEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.supplierReturn.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaSupplierReturn(row) : undefined
    }

    const db = readDb()
    return (db.supplierReturns || []).find(
      (r) =>
        r.organizationId === organizationId &&
        !r.deletedAt &&
        r.externalSource === src &&
        r.externalId === extId
    )
  }

  async createSupplierReturn(
    organizationId: string,
    input: Omit<
      SupplierReturnEntity,
      'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'
    >
  ): Promise<SupplierReturnEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const folio = await allocatePrismaFolio(tx, organizationId, 'DEV-PRV')
        const record = await tx.supplierReturn.create({
          data: {
            organizationId,
            folio,
            returnDate: new Date(input.returnDate),
            purchaseOrderId: input.purchaseOrderId,
            purchaseOrderFolio: input.purchaseOrderFolio,
            billId: input.billId,
            billFolio: input.billFolio,
            supplierId: input.supplierId,
            supplierName: input.supplierName,
            warehouseId: input.warehouseId,
            warehouseName: input.warehouseName,
            reason: input.reason,
            resolution: input.resolution,
            status: input.status,
            currency: input.currency,
            subtotal: input.subtotal,
            taxTotal: input.taxTotal,
            totalCredit: input.totalCredit,
            creditNoteFolio: input.creditNoteFolio,
            rmaSupplierCode: input.rmaSupplierCode,
            items: input.items as unknown as Prisma.InputJsonValue,
            workflowHistory: input.workflowHistory as unknown as Prisma.InputJsonValue,
            approvalStatus: input.approvalStatus,
            pendingTargetStatus: input.pendingTargetStatus,
            inventoryApplied: input.inventoryApplied,
            financeApplied: input.financeApplied,
            notes: input.notes,
            createdBy: input.createdBy,
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'supplier_return',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'supplier_return',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })
      return mapPrismaSupplierReturn(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = nextFolio(organizationId, 'DEV-PRV')
    const entity: SupplierReturnEntity = {
      ...input,
      id: crypto.randomUUID(),
      folio,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.supplierReturns = [entity, ...(db.supplierReturns || [])]
    persistDb(db)
    return entity
  }

  async updateSupplierReturn(
    organizationId: string,
    id: string,
    patch: Partial<SupplierReturnEntity>
  ): Promise<SupplierReturnEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.supplierReturn.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined

      const updated = await prisma.supplierReturn.update({
        where: { id },
        data: {
          ...(patch.warehouseId !== undefined ? { warehouseId: patch.warehouseId } : {}),
          ...(patch.warehouseName !== undefined ? { warehouseName: patch.warehouseName } : {}),
          ...(patch.reason !== undefined ? { reason: patch.reason } : {}),
          ...(patch.resolution !== undefined ? { resolution: patch.resolution } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
          ...(patch.subtotal !== undefined ? { subtotal: patch.subtotal } : {}),
          ...(patch.taxTotal !== undefined ? { taxTotal: patch.taxTotal } : {}),
          ...(patch.totalCredit !== undefined ? { totalCredit: patch.totalCredit } : {}),
          ...(patch.creditNoteFolio !== undefined ? { creditNoteFolio: patch.creditNoteFolio } : {}),
          ...(patch.rmaSupplierCode !== undefined ? { rmaSupplierCode: patch.rmaSupplierCode } : {}),
          ...(patch.items !== undefined
            ? { items: patch.items as unknown as Prisma.InputJsonValue }
            : {}),
          ...(patch.workflowHistory !== undefined
            ? { workflowHistory: patch.workflowHistory as unknown as Prisma.InputJsonValue }
            : {}),
          ...(patch.approvalStatus !== undefined ? { approvalStatus: patch.approvalStatus } : {}),
          ...(patch.pendingTargetStatus !== undefined
            ? { pendingTargetStatus: patch.pendingTargetStatus }
            : {}),
          ...(patch.inventoryApplied !== undefined
            ? { inventoryApplied: patch.inventoryApplied }
            : {}),
          ...(patch.financeApplied !== undefined ? { financeApplied: patch.financeApplied } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaSupplierReturn(updated)
    }

    const db = readDb()
    const list = db.supplierReturns || []
    const idx = list.findIndex((r) => r.organizationId === organizationId && r.id === id && !r.deletedAt)
    if (idx < 0) return undefined
    const updated: SupplierReturnEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.supplierReturns = list
    persistDb(db)
    return updated
  }

  async softDeleteSupplierReturn(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.supplierReturn.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.supplierReturns || []
    const idx = list.findIndex((r) => r.organizationId === organizationId && r.id === id && !r.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.supplierReturns = list
    persistDb(db)
    return true
  }
}
