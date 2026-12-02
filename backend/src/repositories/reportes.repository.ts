import { getPrismaClientReady } from '../db/prisma.ts'
import { readDb } from '../db/storage.ts'

export interface ReportFilterInput {
  dateFrom?: string
  dateTo?: string
  currency?: string
  locationId?: string
  departmentId?: string
  status?: string
  compareYoY?: boolean
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function toDateStr(d: Date | string | null | undefined): string {
  if (!d) return ''
  if (d instanceof Date) return d.toISOString().slice(0, 10)
  return String(d).slice(0, 10)
}

function inDateRange(dateStr: string | null | undefined, dateFrom?: string, dateTo?: string): boolean {
  if (!dateFrom && !dateTo) return true
  if (!dateStr) return true
  const iso = dateStr.slice(0, 10)
  if (dateFrom && iso < dateFrom) return false
  if (dateTo && iso > dateTo) return false
  return true
}

function computeAgingBucket(dueDate: string, todayIso: string): 'vigente' | '1_30' | '31_60' | '60_plus' {
  if (!dueDate || dueDate >= todayIso) return 'vigente'
  const dueMs = new Date(`${dueDate.slice(0, 10)}T00:00:00Z`).getTime()
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime()
  if (Number.isNaN(dueMs) || Number.isNaN(todayMs)) return 'vigente'
  const diffDays = Math.floor((todayMs - dueMs) / 86_400_000)
  if (diffDays <= 0) return 'vigente'
  if (diffDays <= 30) return '1_30'
  if (diffDays <= 60) return '31_60'
  return '60_plus'
}

interface SnapshotData {
  clients: Array<{ id: string; company: string; name: string; status: string }>
  suppliers: Array<{ id: string; company: string; name: string; status: string }>
  opportunities: Array<{ id: string; title: string; stage: string; value: number; probability: number; currency: string }>
  quotes: Array<{ id: string; folio: string; clientId: string | null; clientName: string; issueDate: string; status: string; currency: string; subtotal: number; total: number }>
  orders: Array<{ id: string; folio: string; clientId: string | null; clientName: string; orderDate: string; status: string; currency: string; subtotal: number; total: number }>
  salesInvoices: Array<{ id: string; folio: string; clientId: string | null; clientName: string; issueDate: string; dueDate: string; status: string; currency: string; subtotal: number; taxAmount: number; total: number; paidAmount: number }>
  customerReturns: Array<{ id: string; folio: string; returnDate: string; status: string; currency: string; subtotal: number; taxTotal: number; totalRefund: number; financeApplied: boolean }>
  purchaseRequisitions: Array<{ id: string; folio: string; requestDate: string; status: string; priority: string; departmentId: string | null; estimatedTotal: number; currency: string }>
  purchaseOrders: Array<{ id: string; folio: string; supplierId: string | null; supplierName: string; warehouseId: string | null; orderDate: string; status: string; currency: string; subtotal: number; total: number }>
  supplierBills: Array<{ id: string; folio: string; supplierId: string | null; supplierName: string; issueDate: string; dueDate: string; status: string; currency: string; subtotal: number; total: number; paidAmount: number }>
  supplierReturns: Array<{ id: string; folio: string; returnDate: string; status: string; currency: string; totalCredit: number }>
  warehouses: Array<{ id: string; code: string; name: string; locationId: string | null; capacityPercentage: number; active: boolean }>
  inventoryItems: Array<{ id: string; productId: string; sku: string; productName: string | null; category: string | null; warehouseId: string; warehouseName: string | null; stockQuantity: number; reservedQuantity: number; inTransitQuantity: number; minStock: number; unitCost: number }>
  stockMovements: Array<{ id: string; folio: string; movementDate: string; warehouseId: string; movementType: string; quantity: number }>
  transfers: Array<{ id: string; folio: string; transferDate: string; status: string; fromWarehouseId: string; toWarehouseId: string; totalUnits: number; totalValue: number }>
  shipments: Array<{ id: string; folio: string; shippingDate: string; status: string; warehouseId: string | null; packages: number }>
  chartAccounts: Array<{ id: string; code: string; name: string; type: string; nature: string; balance: number; status: string }>
  bankAccounts: Array<{ id: string; code: string | null; bankName: string; accountNumber: string; currency: string; type: string; balance: number; active: boolean; isDefault: boolean }>
  receivables: Array<{ id: string; folio: string; clientId: string | null; clientCompany: string; issueDate: string; dueDate: string; total: number; paidAmount: number; balance: number; status: string; currency: string }>
  payables: Array<{ id: string; folio: string; supplierId: string | null; supplierCompany: string; issueDate: string; dueDate: string; total: number; paidAmount: number; balance: number; status: string; currency: string }>
  paymentTransactions: Array<{ id: string; folio: string; transactionDate: string; type: string; entityName: string; amount: number; currency: string; method: string; accountName: string }>
  ebpPacks: Array<{ id: string; packCode: string; name: string; installed: boolean; licenseActive: boolean }>
  ebpBatches: Array<{ id: string; folio: string; batchType: string; executionDate: string; operationsCount: number; totalAmount: number; status: string; currency: string }>
  expenses: Array<{ id: string; folio: string; expenseDate: string; category: string; companyCategory: string; expenseNature: string; status: string; costBehavior: string; departmentId: string | null; departmentName: string | null; costCenter: string | null; locationId: string | null; locationName: string | null; amount: number; tax: number; total: number }>
  expenseBudgets: Array<{ id: string; nature: string; category: string | null; monthlyLimit: number; warningThresholdPct: number; criticalThresholdPct: number; alertsEnabled: boolean; active: boolean }>
  employees: Array<{ id: string; employeeCode: string; fullName: string; departmentId: string | null; locationId: string | null; status: string; contractType: string; paymentFrequency: string; grossMonthlySalary: number }>
  payrollRuns: Array<{ id: string; folio: string; periodLabel: string; frequency: string; paymentDate: string; status: string; employeesCount: number; totalGross: number; totalBonuses: number; totalDeductions: number; totalNet: number }>
  departments: Array<{ id: string; code: string; name: string; costCenter: string; locationId: string | null }>
  locations: Array<{ id: string; code: string; name: string; type: string }>
  stockThresholds: Array<{ id: string; category: string; minStock: number; enabled: boolean; mode: string }>
  marginAlertSettings: Record<string, unknown>
}

export class ReportesRepository {
  private async loadOrgSnapshot(organizationId: string): Promise<SnapshotData> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const [
        clients,
        suppliers,
        opportunities,
        quotes,
        orders,
        salesInvoices,
        customerReturns,
        purchaseRequisitions,
        purchaseOrders,
        supplierBills,
        supplierReturns,
        warehouses,
        inventoryItems,
        stockMovements,
        transfers,
        shipments,
        chartAccounts,
        bankAccounts,
        receivables,
        payables,
        ebpPacks,
        ebpBatches,
        paymentTransactions,
        expenses,
        expenseBudgets,
        employees,
        payrollRuns,
        departments,
        locations,
        stockThresholds,
        workspaceSettings,
      ] = await Promise.all([
        prisma.client.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.supplier.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.opportunity.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.quote.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.salesOrder.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.salesInvoice.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.customerReturn.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.purchaseRequisition.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.purchaseOrder.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.supplierBill.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.supplierReturn.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.warehouse.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.inventoryItem.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.stockMovement.findMany({ where: { organizationId } }),
        prisma.inventoryTransfer.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.shipment.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.chartAccount.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.bankAccount.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.receivable.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.payable.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.ebpFormatPack.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.ebpBatch.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.paymentTransaction.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.expense.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.expenseBudget.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.employee.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.payrollRun.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.department.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.location.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.categoryStockThreshold.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.workspaceSettings.findFirst({ where: { organizationId, deletedAt: null } }),
      ])

      return {
        clients: clients.map((c) => ({ id: c.id, company: c.company, name: c.name, status: c.status })),
        suppliers: suppliers.map((s) => ({ id: s.id, company: s.company, name: s.name, status: s.status })),
        opportunities: opportunities.map((o) => ({
          id: o.id,
          title: o.title,
          stage: o.stage,
          value: Number(o.value),
          probability: o.probability,
          currency: o.currency,
        })),
        quotes: quotes.map((q) => ({
          id: q.id,
          folio: q.folio,
          clientId: q.clientId,
          clientName: q.clientName,
          issueDate: toDateStr(q.issueDate),
          status: q.status,
          currency: q.currency,
          subtotal: Number(q.subtotal),
          total: Number(q.total),
        })),
        orders: orders.map((o) => ({
          id: o.id,
          folio: o.folio,
          clientId: o.clientId,
          clientName: o.clientName,
          orderDate: toDateStr(o.orderDate),
          status: o.status,
          currency: o.currency,
          subtotal: Number(o.subtotal),
          total: Number(o.total),
        })),
        salesInvoices: salesInvoices.map((i) => ({
          id: i.id,
          folio: i.folio,
          clientId: i.clientId,
          clientName: i.clientName,
          issueDate: toDateStr(i.issueDate),
          dueDate: toDateStr(i.dueDate),
          status: i.status,
          currency: i.currency,
          subtotal: Number(i.subtotal),
          taxAmount: Number(i.taxAmount),
          total: Number(i.total),
          paidAmount: Number(i.paidAmount),
        })),
        customerReturns: customerReturns.map((r) => ({
          id: r.id,
          folio: r.folio,
          returnDate: toDateStr(r.returnDate),
          status: r.status,
          currency: r.currency,
          subtotal: Number(r.subtotal),
          taxTotal: Number(r.taxTotal),
          totalRefund: Number(r.totalRefund),
          financeApplied: r.financeApplied,
        })),
        purchaseRequisitions: purchaseRequisitions.map((r) => ({
          id: r.id,
          folio: r.folio,
          requestDate: toDateStr(r.requestDate),
          status: r.status,
          priority: r.priority,
          departmentId: r.departmentId,
          estimatedTotal: Number(r.estimatedTotal),
          currency: r.currency,
        })),
        purchaseOrders: purchaseOrders.map((p) => ({
          id: p.id,
          folio: p.folio,
          supplierId: p.supplierId,
          supplierName: p.supplierName,
          warehouseId: p.warehouseId,
          orderDate: toDateStr(p.orderDate),
          status: p.status,
          currency: p.currency,
          subtotal: Number(p.subtotal),
          total: Number(p.total),
        })),
        supplierBills: supplierBills.map((b) => ({
          id: b.id,
          folio: b.folio,
          supplierId: b.supplierId,
          supplierName: b.supplierName,
          issueDate: toDateStr(b.issueDate),
          dueDate: toDateStr(b.dueDate),
          status: b.status,
          currency: b.currency,
          subtotal: Number(b.subtotal),
          total: Number(b.total),
          paidAmount: Number(b.paidAmount),
        })),
        supplierReturns: supplierReturns.map((r) => ({
          id: r.id,
          folio: r.folio,
          returnDate: toDateStr(r.returnDate),
          status: r.status,
          currency: r.currency,
          totalCredit: Number(r.totalCredit),
        })),
        warehouses: warehouses.map((w) => ({
          id: w.id,
          code: w.code,
          name: w.name,
          locationId: w.locationId,
          capacityPercentage: w.capacityPercentage,
          active: w.active,
        })),
        inventoryItems: inventoryItems.map((it) => ({
          id: it.id,
          productId: it.productId,
          sku: it.sku,
          productName: it.productName,
          category: it.category,
          warehouseId: it.warehouseId,
          warehouseName: it.warehouseName,
          stockQuantity: Number(it.stockQuantity),
          reservedQuantity: Number(it.reservedQuantity),
          inTransitQuantity: Number(it.inTransitQuantity),
          minStock: Number(it.minStock),
          unitCost: Number(it.unitCost),
        })),
        stockMovements: stockMovements.map((m) => ({
          id: m.id,
          folio: m.folio,
          movementDate: toDateStr(m.movementDate),
          warehouseId: m.warehouseId,
          movementType: m.movementType,
          quantity: Number(m.quantity),
        })),
        transfers: transfers.map((t) => ({
          id: t.id,
          folio: t.folio,
          transferDate: toDateStr(t.transferDate),
          status: t.status,
          fromWarehouseId: t.fromWarehouseId,
          toWarehouseId: t.toWarehouseId,
          totalUnits: Number(t.totalUnits),
          totalValue: Number(t.totalValue),
        })),
        shipments: shipments.map((s) => ({
          id: s.id,
          folio: s.folio,
          shippingDate: toDateStr(s.shippingDate),
          status: s.status,
          warehouseId: s.warehouseId,
          packages: s.packages,
        })),
        chartAccounts: chartAccounts.map((a) => ({
          id: a.id,
          code: a.code,
          name: a.name,
          type: a.type,
          nature: a.nature,
          balance: Number(a.balance),
          status: a.status,
        })),
        bankAccounts: bankAccounts.map((b) => ({
          id: b.id,
          code: b.code,
          bankName: b.bankName,
          accountNumber: b.accountNumber,
          currency: b.currency,
          type: b.type,
          balance: Number(b.balance),
          active: b.active,
          isDefault: b.isDefault,
        })),
        receivables: receivables.map((r) => ({
          id: r.id,
          folio: r.folio,
          clientId: r.clientId,
          clientCompany: r.clientCompany,
          issueDate: toDateStr(r.issueDate),
          dueDate: toDateStr(r.dueDate),
          total: Number(r.total),
          paidAmount: Number(r.paidAmount),
          balance: Number(r.balance),
          status: r.status,
          currency: r.currency,
        })),
        payables: payables.map((p) => ({
          id: p.id,
          folio: p.folio,
          supplierId: p.supplierId,
          supplierCompany: p.supplierCompany,
          issueDate: toDateStr(p.issueDate),
          dueDate: toDateStr(p.dueDate),
          total: Number(p.total),
          paidAmount: Number(p.paidAmount),
          balance: Number(p.balance),
          status: p.status,
          currency: p.currency,
        })),
        paymentTransactions: paymentTransactions.map((t) => ({
          id: t.id,
          folio: t.folio,
          transactionDate: toDateStr(t.transactionDate),
          type: t.type,
          entityName: t.entityName,
          amount: Number(t.amount),
          currency: t.currency,
          method: t.method,
          accountName: t.accountName,
        })),
        ebpPacks: ebpPacks.map((p) => ({
          id: p.id,
          packCode: p.packCode,
          name: p.name,
          installed: p.installed,
          licenseActive: p.licenseActive,
        })),
        ebpBatches: ebpBatches.map((b) => ({
          id: b.id,
          folio: b.folio,
          batchType: b.batchType,
          executionDate: toDateStr(b.executionDate),
          operationsCount: b.operationsCount,
          totalAmount: Number(b.totalAmount),
          status: b.status,
          currency: b.currency,
        })),
        expenses: expenses.map((e) => ({
          id: e.id,
          folio: e.folio,
          expenseDate: toDateStr(e.expenseDate),
          category: e.category,
          companyCategory: e.companyCategory,
          expenseNature: e.expenseNature,
          status: e.status,
          costBehavior: e.costBehavior,
          departmentId: e.departmentId,
          departmentName: e.departmentName,
          costCenter: e.costCenter,
          locationId: e.locationId,
          locationName: e.locationName,
          amount: Number(e.amount),
          tax: Number(e.tax),
          total: Number(e.total),
        })),
        expenseBudgets: expenseBudgets.map((b) => ({
          id: b.id,
          nature: b.nature,
          category: b.category,
          monthlyLimit: Number(b.monthlyLimit),
          warningThresholdPct: Number(b.warningThresholdPct),
          criticalThresholdPct: Number(b.criticalThresholdPct),
          alertsEnabled: b.alertsEnabled,
          active: b.active,
        })),
        employees: employees.map((e) => ({
          id: e.id,
          employeeCode: e.employeeCode,
          fullName: e.fullName,
          departmentId: e.departmentId,
          locationId: e.locationId,
          status: e.status,
          contractType: e.contractType,
          paymentFrequency: e.paymentFrequency,
          grossMonthlySalary: Number(e.grossMonthlySalary),
        })),
        payrollRuns: payrollRuns.map((p) => ({
          id: p.id,
          folio: p.folio,
          periodLabel: p.periodLabel,
          frequency: p.frequency,
          paymentDate: toDateStr(p.paymentDate),
          status: p.status,
          employeesCount: p.employeesCount,
          totalGross: Number(p.totalGross),
          totalBonuses: Number(p.totalBonuses),
          totalDeductions: Number(p.totalDeductions),
          totalNet: Number(p.totalNet),
        })),
        departments: departments.map((d) => ({
          id: d.id,
          code: d.code,
          name: d.name,
          costCenter: d.costCenter,
          locationId: d.locationId,
        })),
        locations: locations.map((l) => ({
          id: l.id,
          code: l.code,
          name: l.name,
          type: l.type,
        })),
        stockThresholds: stockThresholds.map((t) => ({
          id: t.id,
          category: t.category,
          minStock: t.minStock,
          enabled: t.enabled,
          mode: t.mode,
        })),
        marginAlertSettings: (workspaceSettings?.marginAlertSettings as Record<string, unknown>) || {},
      }
    }

    const db = readDb()
    const ws = db.workspaceSettings.find((w) => w.organizationId === organizationId && !w.deletedAt)
    return {
      clients: db.clients
        .filter((c) => c.organizationId === organizationId && !c.deletedAt)
        .map((c) => ({ id: c.id, company: c.company, name: c.name, status: c.status })),
      suppliers: db.vendors
        .filter((v) => v.organizationId === organizationId && !v.deletedAt)
        .map((v) => ({ id: v.id, company: v.company, name: v.name, status: v.status })),
      opportunities: db.opportunities
        .filter((o) => o.organizationId === organizationId && !o.deletedAt)
        .map((o) => ({ id: o.id, title: o.title, stage: o.stage, value: o.value, probability: o.probability, currency: o.currency })),
      quotes: db.quotes
        .filter((q) => q.organizationId === organizationId && !q.deletedAt)
        .map((q) => ({ id: q.id, folio: q.folio, clientId: q.clientId, clientName: q.clientName, issueDate: q.issueDate, status: q.status, currency: q.currency, subtotal: q.subtotal, total: q.total })),
      orders: db.orders
        .filter((o) => o.organizationId === organizationId && !o.deletedAt)
        .map((o) => ({ id: o.id, folio: o.folio, clientId: o.clientId, clientName: o.clientName, orderDate: o.orderDate, status: o.status, currency: o.currency, subtotal: o.subtotal, total: o.total })),
      salesInvoices: db.salesInvoices
        .filter((i) => i.organizationId === organizationId && !i.deletedAt)
        .map((i) => ({ id: i.id, folio: i.folio, clientId: i.clientId, clientName: i.clientName, issueDate: i.issueDate, dueDate: i.dueDate, status: i.status, currency: i.currency, subtotal: i.subtotal, taxAmount: i.taxAmount, total: i.total, paidAmount: i.paidAmount })),
      customerReturns: db.customerReturns
        .filter((r) => r.organizationId === organizationId && !r.deletedAt)
        .map((r) => ({ id: r.id, folio: r.folio, returnDate: r.returnDate, status: r.status, currency: r.currency, subtotal: r.subtotal, taxTotal: r.taxTotal, totalRefund: r.totalRefund, financeApplied: r.financeApplied })),
      purchaseRequisitions: db.purchaseRequisitions
        .filter((r) => r.organizationId === organizationId && !r.deletedAt)
        .map((r) => ({ id: r.id, folio: r.folio, requestDate: r.requestDate, status: r.status, priority: r.priority, departmentId: r.departmentId, estimatedTotal: r.estimatedTotal, currency: r.currency })),
      purchaseOrders: db.purchaseOrders
        .filter((p) => p.organizationId === organizationId && !p.deletedAt)
        .map((p) => ({ id: p.id, folio: p.folio, supplierId: p.supplierId, supplierName: p.supplierName, warehouseId: p.warehouseId, orderDate: p.orderDate, status: p.status, currency: p.currency, subtotal: p.subtotal, total: p.total })),
      supplierBills: db.supplierBills
        .filter((b) => b.organizationId === organizationId && !b.deletedAt)
        .map((b) => ({ id: b.id, folio: b.folio, supplierId: b.supplierId, supplierName: b.supplierName, issueDate: b.issueDate, dueDate: b.dueDate, status: b.status, currency: b.currency, subtotal: b.subtotal, total: b.total, paidAmount: b.paidAmount })),
      supplierReturns: db.supplierReturns
        .filter((r) => r.organizationId === organizationId && !r.deletedAt)
        .map((r) => ({ id: r.id, folio: r.folio, returnDate: r.returnDate, status: r.status, currency: r.currency, totalCredit: r.totalCredit })),
      warehouses: db.warehouses
        .filter((w) => w.organizationId === organizationId && !w.deletedAt)
        .map((w) => ({ id: w.id, code: w.code, name: w.name, locationId: w.locationId, capacityPercentage: w.capacityPercentage, active: w.active })),
      inventoryItems: db.inventoryItems
        .filter((i) => i.organizationId === organizationId && !i.deletedAt)
        .map((i) => ({ id: i.id, productId: i.productId, sku: i.sku, productName: i.productName, category: i.category, warehouseId: i.warehouseId, warehouseName: i.warehouseName, stockQuantity: i.stockQuantity, reservedQuantity: i.reservedQuantity, inTransitQuantity: i.inTransitQuantity, minStock: i.minStock, unitCost: i.unitCost })),
      stockMovements: db.stockMovements
        .filter((m) => m.organizationId === organizationId && !m.deletedAt)
        .map((m) => ({ id: m.id, folio: m.folio, movementDate: m.movementDate, warehouseId: m.warehouseId, movementType: m.movementType, quantity: m.quantity })),
      transfers: db.transfers
        .filter((t) => t.organizationId === organizationId && !t.deletedAt)
        .map((t) => ({ id: t.id, folio: t.folio, transferDate: t.transferDate, status: t.status, fromWarehouseId: t.fromWarehouseId, toWarehouseId: t.toWarehouseId, totalUnits: t.totalUnits, totalValue: t.totalValue })),
      shipments: db.shipments
        .filter((s) => s.organizationId === organizationId && !s.deletedAt)
        .map((s) => ({ id: s.id, folio: s.folio, shippingDate: s.shippingDate, status: s.status, warehouseId: s.warehouseId, packages: s.packages })),
      chartAccounts: db.chartAccounts
        .filter((a) => a.organizationId === organizationId && !a.deletedAt)
        .map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type, nature: a.nature, balance: a.balance, status: a.status })),
      bankAccounts: db.bankAccounts
        .filter((b) => b.organizationId === organizationId && !b.deletedAt)
        .map((b) => ({ id: b.id, code: b.code, bankName: b.bankName, accountNumber: b.accountNumber, currency: b.currency, type: b.type, balance: b.balance, active: b.active, isDefault: b.isDefault })),
      receivables: db.receivables
        .filter((r) => r.organizationId === organizationId && !r.deletedAt)
        .map((r) => ({ id: r.id, folio: r.folio, clientId: r.clientId, clientCompany: r.clientCompany, issueDate: r.issueDate, dueDate: r.dueDate, total: r.total, paidAmount: r.paidAmount, balance: r.balance, status: r.status, currency: r.currency })),
      payables: db.payables
        .filter((p) => p.organizationId === organizationId && !p.deletedAt)
        .map((p) => ({ id: p.id, folio: p.folio, supplierId: p.supplierId, supplierCompany: p.supplierCompany, issueDate: p.issueDate, dueDate: p.dueDate, total: p.total, paidAmount: p.paidAmount, balance: p.balance, status: p.status, currency: p.currency })),
      paymentTransactions: db.paymentTransactions
        .filter((t) => t.organizationId === organizationId && !t.deletedAt)
        .map((t) => ({ id: t.id, folio: t.folio, transactionDate: t.transactionDate, type: t.type, entityName: t.entityName, amount: t.amount, currency: t.currency, method: t.method, accountName: t.accountName })),
      ebpPacks: db.ebpFormatPacks
        .filter((p) => p.organizationId === organizationId && !p.deletedAt)
        .map((p) => ({ id: p.id, packCode: p.packCode, name: p.name, installed: p.installed, licenseActive: p.licenseActive })),
      ebpBatches: db.ebpBatches
        .filter((b) => b.organizationId === organizationId && !b.deletedAt)
        .map((b) => ({ id: b.id, folio: b.folio, batchType: b.batchType, executionDate: b.executionDate, operationsCount: b.operationsCount, totalAmount: b.totalAmount, status: b.status, currency: b.currency })),
      expenses: db.expenses
        .filter((e) => e.organizationId === organizationId && !e.deletedAt)
        .map((e) => ({ id: e.id, folio: e.folio, expenseDate: e.expenseDate, category: e.category, companyCategory: e.companyCategory, expenseNature: e.expenseNature, status: e.status, costBehavior: e.costBehavior, departmentId: e.departmentId, departmentName: e.departmentName, costCenter: e.costCenter, locationId: e.locationId, locationName: e.locationName, amount: e.amount, tax: e.tax, total: e.total })),
      expenseBudgets: db.expenseBudgets
        .filter((b) => b.organizationId === organizationId && !b.deletedAt)
        .map((b) => ({ id: b.id, nature: b.nature, category: b.category, monthlyLimit: b.monthlyLimit, warningThresholdPct: b.warningThresholdPct, criticalThresholdPct: b.criticalThresholdPct, alertsEnabled: b.alertsEnabled, active: b.active })),
      employees: db.employees
        .filter((e) => e.organizationId === organizationId && !e.deletedAt)
        .map((e) => ({ id: e.id, employeeCode: e.employeeCode, fullName: e.fullName, departmentId: e.departmentId, locationId: e.locationId, status: e.status, contractType: e.contractType, paymentFrequency: e.paymentFrequency, grossMonthlySalary: e.grossMonthlySalary })),
      payrollRuns: db.payrollRuns
        .filter((p) => p.organizationId === organizationId && !p.deletedAt)
        .map((p) => ({ id: p.id, folio: p.folio, periodLabel: p.periodLabel, frequency: p.frequency, paymentDate: p.paymentDate, status: p.status, employeesCount: p.employeesCount, totalGross: p.totalGross, totalBonuses: p.totalBonuses, totalDeductions: p.totalDeductions, totalNet: p.totalNet })),
      departments: db.departments
        .filter((d) => d.organizationId === organizationId && !d.deletedAt)
        .map((d) => ({ id: d.id, code: d.code, name: d.name, costCenter: d.costCenter, locationId: d.locationId ?? null })),
      locations: db.locations
        .filter((l) => l.organizationId === organizationId && !l.deletedAt)
        .map((l) => ({ id: l.id, code: l.code, name: l.name, type: l.type })),
      stockThresholds: db.categoryStockThresholds
        .filter((t) => t.organizationId === organizationId && !t.deletedAt)
        .map((t) => ({ id: t.id, category: t.category, minStock: t.minStock, enabled: t.enabled, mode: t.mode })),
      marginAlertSettings: ws?.marginAlertSettings || {},
    }
  }

  private resolveEffectiveMinStock(
    item: { category: string | null; minStock: number },
    thresholdMap: Map<string, { minStock: number; enabled: boolean; mode: string }>
  ): number {
    const cat = (item.category || '').trim().toLowerCase()
    const rule = thresholdMap.get(cat)
    if (!rule || !rule.enabled) return item.minStock
    if (rule.mode === 'override_sku') return rule.minStock
    return item.minStock > 0 ? item.minStock : rule.minStock
  }

  async getExecutiveSummary(organizationId: string, filters: ReportFilterInput) {
    const s = await this.loadOrgSnapshot(organizationId)
    const currency = filters.currency && filters.currency !== 'Todas' ? filters.currency : undefined

    const activeBanks = s.bankAccounts.filter((b) => b.active && (!currency || b.currency === currency))
    const cashBalance = round2(activeBanks.reduce((acc, b) => acc + b.balance, 0))

    const openReceivables = s.receivables.filter(
      (r) =>
        r.status !== 'Cancelada' &&
        r.status !== 'Pagada' &&
        (!currency || r.currency === currency) &&
        inDateRange(r.issueDate, filters.dateFrom, filters.dateTo)
    )
    const openPayables = s.payables.filter(
      (p) =>
        p.status !== 'Cancelada' &&
        p.status !== 'Pagada' &&
        (!currency || p.currency === currency) &&
        inDateRange(p.issueDate, filters.dateFrom, filters.dateTo)
    )

    const invoices = s.salesInvoices.filter(
      (i) =>
        i.status !== 'Cancelada' &&
        (!currency || i.currency === currency) &&
        inDateRange(i.issueDate, filters.dateFrom, filters.dateTo)
    )
    const returnsRefund = s.customerReturns.filter(
      (r) =>
        r.status === 'Nota de crédito emitida' &&
        (!currency || r.currency === currency) &&
        inDateRange(r.returnDate, filters.dateFrom, filters.dateTo)
    )
    const expenses = s.expenses.filter(
      (e) =>
        e.status !== 'Cancelado' &&
        (!filters.locationId || e.locationId === filters.locationId) &&
        (!filters.departmentId || e.departmentId === filters.departmentId) &&
        inDateRange(e.expenseDate, filters.dateFrom, filters.dateTo)
    )
    const payrollRuns = s.payrollRuns.filter(
      (p) => p.status !== 'Borrador' && inDateRange(p.paymentDate, filters.dateFrom, filters.dateTo)
    )

    const invoicedRevenue = round2(
      Math.max(
        0,
        invoices.reduce((acc, i) => acc + i.subtotal, 0) -
          returnsRefund.reduce((acc, r) => acc + r.subtotal, 0)
      )
    )
    const expensesTotal = round2(expenses.reduce((acc, e) => acc + e.total, 0))
    const payrollTotal = round2(payrollRuns.reduce((acc, p) => acc + p.totalNet, 0))

    const thresholdMap = new Map(s.stockThresholds.map((t) => [t.category.trim().toLowerCase(), t]))
    const filteredInventory = s.inventoryItems.filter((it) => {
      if (!filters.locationId) return true
      const wh = s.warehouses.find((w) => w.id === it.warehouseId)
      return wh?.locationId === filters.locationId
    })
    const inventoryValuation = round2(filteredInventory.reduce((acc, i) => acc + i.stockQuantity * i.unitCost, 0))
    const lowStockSkus = filteredInventory.filter(
      (i) => i.stockQuantity <= this.resolveEffectiveMinStock(i, thresholdMap)
    ).length

    const openPipelineValue = round2(
      s.opportunities
        .filter((o) => o.stage !== 'Perdida' && (!currency || o.currency === currency))
        .reduce((acc, o) => acc + o.value, 0)
    )
    const weightedPipeline = round2(
      s.opportunities
        .filter((o) => o.stage !== 'Ganada' && o.stage !== 'Perdida' && (!currency || o.currency === currency))
        .reduce((acc, o) => acc + (o.value * o.probability) / 100, 0)
    )

    const txInflows = round2(
      s.paymentTransactions
        .filter((t) => t.type === 'Cobro de cliente' && (!currency || t.currency === currency) && inDateRange(t.transactionDate, filters.dateFrom, filters.dateTo))
        .reduce((acc, t) => acc + t.amount, 0)
    )
    const txOutflows = round2(
      s.paymentTransactions
        .filter((t) => t.type !== 'Cobro de cliente' && (!currency || t.currency === currency) && inDateRange(t.transactionDate, filters.dateFrom, filters.dateTo))
        .reduce((acc, t) => acc + t.amount, 0)
    )

    const activeHeadcount = s.employees.filter((e) => e.status === 'Activo').length

    return {
      generatedAt: new Date().toISOString(),
      filtersApplied: filters,
      kpis: {
        cashBalance,
        receivablesBalance: round2(openReceivables.reduce((acc, r) => acc + r.balance, 0)),
        overdueReceivablesBalance: round2(openReceivables.filter((r) => r.status === 'Vencida').reduce((acc, r) => acc + r.balance, 0)),
        payablesBalance: round2(openPayables.reduce((acc, p) => acc + p.balance, 0)),
        overduePayablesBalance: round2(openPayables.filter((p) => p.status === 'Vencida').reduce((acc, p) => acc + p.balance, 0)),
        invoicedRevenue,
        expensesTotal,
        payrollTotal,
        estimatedNetIndicator: round2(invoicedRevenue - expensesTotal - payrollTotal),
        inventoryValuation,
        lowStockSkus,
        activeClientsCount: s.clients.filter((c) => c.status === 'Activo').length,
        activeSuppliersCount: s.suppliers.filter((v) => v.status === 'Activo').length,
        activeHeadcount,
        openPipelineValue,
        weightedPipeline,
      },
      cashflow: {
        inflows: txInflows,
        outflows: txOutflows,
        netFlow: round2(txInflows - txOutflows),
      },
    }
  }

  async getIncomeStatement(organizationId: string, filters: ReportFilterInput) {
    const s = await this.loadOrgSnapshot(organizationId)
    const currency = filters.currency && filters.currency !== 'Todas' ? filters.currency : undefined

    const invoices = s.salesInvoices.filter(
      (i) =>
        i.status !== 'Cancelada' &&
        (!currency || i.currency === currency) &&
        inDateRange(i.issueDate, filters.dateFrom, filters.dateTo)
    )
    const returnsCredit = s.customerReturns.filter(
      (r) =>
        r.status === 'Nota de crédito emitida' &&
        (!currency || r.currency === currency) &&
        inDateRange(r.returnDate, filters.dateFrom, filters.dateTo)
    )
    const grossRevenue = round2(invoices.reduce((acc, i) => acc + i.subtotal, 0))
    const creditNotes = round2(returnsCredit.reduce((acc, r) => acc + r.subtotal, 0))
    const accountingRevAcc = round2(
      s.chartAccounts.filter((a) => a.type === 'Ingresos' && a.status === 'Activa').reduce((acc, a) => acc + a.balance, 0)
    )
    const totalRevenue = grossRevenue > 0 ? round2(Math.max(0, grossRevenue - creditNotes)) : accountingRevAcc

    const expenses = s.expenses.filter(
      (e) =>
        e.status !== 'Cancelado' &&
        (!filters.locationId || e.locationId === filters.locationId) &&
        (!filters.departmentId || e.departmentId === filters.departmentId) &&
        inDateRange(e.expenseDate, filters.dateFrom, filters.dateTo)
    )

    const cogsExpenses = round2(expenses.filter((e) => e.expenseNature === 'Costo de venta').reduce((acc, e) => acc + e.total, 0))
    const cogsChart = round2(s.chartAccounts.filter((a) => a.type === 'Costos' && a.status === 'Activa').reduce((acc, a) => acc + a.balance, 0))
    const purchasePoSpend = round2(
      s.purchaseOrders
        .filter((p) => p.status !== 'Cancelada' && (!currency || p.currency === currency) && inDateRange(p.orderDate, filters.dateFrom, filters.dateTo))
        .reduce((acc, p) => acc + p.subtotal, 0)
    )
    const cogs = round2(cogsExpenses + (cogsChart > 0 ? cogsChart : purchasePoSpend))

    const grossProfit = round2(totalRevenue - cogs)
    const grossMarginPct = totalRevenue > 0 ? round2((grossProfit / totalRevenue) * 100) : 0

    const adminExpenses = round2(expenses.filter((e) => e.expenseNature === 'Administrativo').reduce((acc, e) => acc + e.total, 0))
    const operatingExpenses = round2(expenses.filter((e) => e.expenseNature === 'Operativo').reduce((acc, e) => acc + e.total, 0))
    const payrollCost = round2(
      s.payrollRuns
        .filter((p) => p.status !== 'Borrador' && inDateRange(p.paymentDate, filters.dateFrom, filters.dateTo))
        .reduce((acc, p) => acc + p.totalGross + p.totalBonuses, 0)
    )
    const totalOperatingExpenses = round2(adminExpenses + operatingExpenses + payrollCost)

    const operatingIncome = round2(grossProfit - totalOperatingExpenses)
    const operatingMarginPct = totalRevenue > 0 ? round2((operatingIncome / totalRevenue) * 100) : 0

    const financialExpenses = round2(expenses.filter((e) => e.expenseNature === 'Financiero').reduce((acc, e) => acc + e.total, 0))
    const otherIncome = round2(
      s.chartAccounts.filter((a) => a.type === 'Otros ingresos' && a.status === 'Activa').reduce((acc, a) => acc + a.balance, 0)
    )
    const ebt = round2(operatingIncome - financialExpenses + otherIncome)
    const taxesRecorded = round2(expenses.filter((e) => e.expenseNature === 'Impuestos').reduce((acc, e) => acc + e.total, 0))
    const estimatedTaxes = taxesRecorded > 0 ? taxesRecorded : ebt > 0 ? round2(ebt * 0.3) : 0
    const netIncome = round2(ebt - estimatedTaxes)
    const netMarginPct = totalRevenue > 0 ? round2((netIncome / totalRevenue) * 100) : 0

    const fixedCosts = round2(
      expenses.filter((e) => e.costBehavior === 'Fijo').reduce((acc, e) => acc + e.total, 0) + payrollCost
    )
    const variableCosts = round2(
      cogs + expenses.filter((e) => e.costBehavior === 'Variable' && e.expenseNature !== 'Costo de venta').reduce((acc, e) => acc + e.total, 0)
    )
    const contributionMargin = round2(totalRevenue - variableCosts)
    const contributionMarginRatio = totalRevenue > 0 ? contributionMargin / totalRevenue : 0
    const breakEvenSales = contributionMarginRatio > 0 ? round2(fixedCosts / contributionMarginRatio) : 0

    // Breakdown por departamento / centro de costo
    const byDepartmentMap = new Map<string, { department: string; costCenter: string; count: number; total: number }>()
    for (const exp of expenses) {
      const key = exp.departmentName || 'Sin departamento'
      const cur = byDepartmentMap.get(key) || {
        department: key,
        costCenter: exp.costCenter || 'N/A',
        count: 0,
        total: 0,
      }
      cur.count += 1
      cur.total = round2(cur.total + exp.total)
      byDepartmentMap.set(key, cur)
    }

    // Margin threshold alert evaluation
    const minGrossMarginPct = Number(s.marginAlertSettings.minGrossMarginPct ?? 25)
    const minOperatingMarginPct = Number(s.marginAlertSettings.minOperatingMarginPct ?? 12)
    const minNetMarginPct = Number(s.marginAlertSettings.minNetMarginPct ?? 8)
    const marginAlerts: Array<{ metric: string; currentPct: number; thresholdPct: number; severity: 'ok' | 'warning' | 'critical' }> = [
      {
        metric: 'Margen Bruto',
        currentPct: grossMarginPct,
        thresholdPct: minGrossMarginPct,
        severity: grossMarginPct < minGrossMarginPct ? 'warning' : 'ok',
      },
      {
        metric: 'Margen Operativo (EBIT)',
        currentPct: operatingMarginPct,
        thresholdPct: minOperatingMarginPct,
        severity: operatingMarginPct < minOperatingMarginPct ? 'warning' : 'ok',
      },
      {
        metric: 'Margen Neto',
        currentPct: netMarginPct,
        thresholdPct: minNetMarginPct,
        severity: netMarginPct < 0 ? 'critical' : netMarginPct < minNetMarginPct ? 'warning' : 'ok',
      },
    ]

    return {
      generatedAt: new Date().toISOString(),
      filtersApplied: filters,
      summary: {
        grossRevenue,
        creditNotes,
        totalRevenue,
        cogs,
        grossProfit,
        grossMarginPct,
        adminExpenses,
        operatingExpenses,
        payrollCost,
        totalOperatingExpenses,
        operatingIncome,
        operatingMarginPct,
        financialExpenses,
        otherIncome,
        ebt,
        taxes: estimatedTaxes,
        netIncome,
        netMarginPct,
      },
      breakEven: {
        fixedCosts,
        variableCosts,
        contributionMargin,
        contributionMarginRatioPct: round2(contributionMarginRatio * 100),
        breakEvenSales,
        safetyMarginAmount: round2(totalRevenue - breakEvenSales),
        coverageRatioPct: breakEvenSales > 0 ? round2((totalRevenue / breakEvenSales) * 100) : 100,
      },
      departmentBreakdown: Array.from(byDepartmentMap.values()).sort((a, b) => b.total - a.total),
      marginAlerts,
    }
  }

  async getFinanceAndTreasury(organizationId: string, filters: ReportFilterInput) {
    const s = await this.loadOrgSnapshot(organizationId)
    const currency = filters.currency && filters.currency !== 'Todas' ? filters.currency : undefined

    const accounts = s.bankAccounts.filter((b) => !currency || b.currency === currency)
    const activeAccounts = accounts.filter((b) => b.active)

    const liquidityByCurrency: Record<string, number> = {}
    for (const acc of activeAccounts) {
      liquidityByCurrency[acc.currency] = round2((liquidityByCurrency[acc.currency] || 0) + acc.balance)
    }

    const txns = s.paymentTransactions.filter(
      (t) => (!currency || t.currency === currency) && inDateRange(t.transactionDate, filters.dateFrom, filters.dateTo)
    )
    const inflows = round2(txns.filter((t) => t.type === 'Cobro de cliente').reduce((acc, t) => acc + t.amount, 0))
    const outflows = round2(txns.filter((t) => t.type !== 'Cobro de cliente').reduce((acc, t) => acc + t.amount, 0))

    const chartByType: Record<string, { count: number; totalBalance: number }> = {}
    for (const acc of s.chartAccounts.filter((c) => c.status === 'Activa')) {
      const entry = chartByType[acc.type] || { count: 0, totalBalance: 0 }
      entry.count += 1
      entry.totalBalance = round2(entry.totalBalance + acc.balance)
      chartByType[acc.type] = entry
    }

    return {
      generatedAt: new Date().toISOString(),
      filtersApplied: filters,
      totalLiquidity: round2(activeAccounts.reduce((acc, b) => acc + b.balance, 0)),
      liquidityByCurrency,
      cashflow: {
        inflows,
        outflows,
        netFlow: round2(inflows - outflows),
        transactionsCount: txns.length,
      },
      bankAccounts: accounts,
      chartSummaryByType: chartByType,
      recentTransactions: txns.slice(0, 20),
    }
  }

  async getPayablesAndEbp(organizationId: string, filters: ReportFilterInput) {
    const s = await this.loadOrgSnapshot(organizationId)
    const currency = filters.currency && filters.currency !== 'Todas' ? filters.currency : undefined
    const todayIso = new Date().toISOString().slice(0, 10)

    const payables = s.payables.filter(
      (p) => p.status !== 'Cancelada' && (!currency || p.currency === currency) && inDateRange(p.issueDate, filters.dateFrom, filters.dateTo)
    )
    const agingBuckets = { vigente: 0, '1_30': 0, '31_60': 0, '60_plus': 0 }
    const bySupplierMap = new Map<string, { supplierCompany: string; balance: number; count: number }>()

    for (const p of payables) {
      if (p.balance > 0) {
        const bucket = computeAgingBucket(p.dueDate, todayIso)
        agingBuckets[bucket] = round2(agingBuckets[bucket] + p.balance)
        const cur = bySupplierMap.get(p.supplierCompany) || { supplierCompany: p.supplierCompany, balance: 0, count: 0 }
        cur.balance = round2(cur.balance + p.balance)
        cur.count += 1
        bySupplierMap.set(p.supplierCompany, cur)
      }
    }

    const ebpBatches = s.ebpBatches.filter(
      (b) => (!currency || b.currency === currency) && inDateRange(b.executionDate, filters.dateFrom, filters.dateTo)
    )
    const appliedBatches = ebpBatches.filter((b) => b.status === 'Aplicado en banco')

    return {
      generatedAt: new Date().toISOString(),
      filtersApplied: filters,
      payablesSummary: {
        totalRecords: payables.length,
        totalOriginal: round2(payables.reduce((acc, p) => acc + p.total, 0)),
        totalPaid: round2(payables.reduce((acc, p) => acc + p.paidAmount, 0)),
        totalPendingBalance: round2(payables.reduce((acc, p) => acc + p.balance, 0)),
        overdueBalance: round2(payables.filter((p) => p.status === 'Vencida').reduce((acc, p) => acc + p.balance, 0)),
        agingBuckets,
      },
      topSuppliersOwed: Array.from(bySupplierMap.values()).sort((a, b) => b.balance - a.balance).slice(0, 10),
      ebpSummary: {
        installedPacksCount: s.ebpPacks.filter((p) => p.installed).length,
        totalBatches: ebpBatches.length,
        appliedBatchesCount: appliedBatches.length,
        totalAppliedAmount: round2(appliedBatches.reduce((acc, b) => acc + b.totalAmount, 0)),
        totalOperationsDispersed: appliedBatches.reduce((acc, b) => acc + b.operationsCount, 0),
        recentBatches: ebpBatches.slice(0, 15),
      },
    }
  }

  async getSalesAndReceivables(organizationId: string, filters: ReportFilterInput) {
    const s = await this.loadOrgSnapshot(organizationId)
    const currency = filters.currency && filters.currency !== 'Todas' ? filters.currency : undefined
    const todayIso = new Date().toISOString().slice(0, 10)

    const quotes = s.quotes.filter((q) => (!currency || q.currency === currency) && inDateRange(q.issueDate, filters.dateFrom, filters.dateTo))
    const orders = s.orders.filter((o) => o.status !== 'Cancelado' && (!currency || o.currency === currency) && inDateRange(o.orderDate, filters.dateFrom, filters.dateTo))
    const invoices = s.salesInvoices.filter((i) => i.status !== 'Cancelada' && (!currency || i.currency === currency) && inDateRange(i.issueDate, filters.dateFrom, filters.dateTo))
    const returns = s.customerReturns.filter((r) => r.status !== 'Rechazada' && (!currency || r.currency === currency) && inDateRange(r.returnDate, filters.dateFrom, filters.dateTo))
    const receivables = s.receivables.filter((r) => r.status !== 'Cancelada' && (!currency || r.currency === currency) && inDateRange(r.issueDate, filters.dateFrom, filters.dateTo))

    const convertedQuotes = quotes.filter((q) => q.status === 'Convertida' || q.status === 'Aprobada').length
    const conversionRatePct = quotes.length > 0 ? round2((convertedQuotes / quotes.length) * 100) : 0

    const agingBuckets = { vigente: 0, '1_30': 0, '31_60': 0, '60_plus': 0 }
    const byClientMap = new Map<string, { clientName: string; invoicedTotal: number; openBalance: number }>()

    for (const inv of invoices) {
      const cur = byClientMap.get(inv.clientName) || { clientName: inv.clientName, invoicedTotal: 0, openBalance: 0 }
      cur.invoicedTotal = round2(cur.invoicedTotal + inv.total)
      byClientMap.set(inv.clientName, cur)
    }
    for (const rec of receivables) {
      if (rec.balance > 0) {
        const bucket = computeAgingBucket(rec.dueDate, todayIso)
        agingBuckets[bucket] = round2(agingBuckets[bucket] + rec.balance)
        const cur = byClientMap.get(rec.clientCompany) || { clientName: rec.clientCompany, invoicedTotal: 0, openBalance: 0 }
        cur.openBalance = round2(cur.openBalance + rec.balance)
        byClientMap.set(rec.clientCompany, cur)
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      filtersApplied: filters,
      quotesSummary: {
        totalQuotes: quotes.length,
        convertedOrApproved: convertedQuotes,
        conversionRatePct,
        totalQuotedAmount: round2(quotes.reduce((acc, q) => acc + q.total, 0)),
      },
      ordersSummary: {
        totalOrders: orders.length,
        totalOrderedAmount: round2(orders.reduce((acc, o) => acc + o.total, 0)),
        deliveredCount: orders.filter((o) => o.status === 'Entregado').length,
      },
      invoicesSummary: {
        totalInvoices: invoices.length,
        totalInvoiced: round2(invoices.reduce((acc, i) => acc + i.total, 0)),
        totalCollected: round2(invoices.reduce((acc, i) => acc + i.paidAmount, 0)),
        returnsRefundTotal: round2(returns.reduce((acc, r) => acc + r.totalRefund, 0)),
      },
      receivablesAging: {
        totalOpenBalance: round2(receivables.reduce((acc, r) => acc + r.balance, 0)),
        overdueBalance: round2(receivables.filter((r) => r.status === 'Vencida').reduce((acc, r) => acc + r.balance, 0)),
        agingBuckets,
      },
      topClients: Array.from(byClientMap.values()).sort((a, b) => b.invoicedTotal - a.invoicedTotal).slice(0, 10),
    }
  }

  async getPurchasesAndInventory(organizationId: string, filters: ReportFilterInput) {
    const s = await this.loadOrgSnapshot(organizationId)
    const currency = filters.currency && filters.currency !== 'Todas' ? filters.currency : undefined

    const requisitions = s.purchaseRequisitions.filter(
      (r) =>
        (!currency || r.currency === currency) &&
        (!filters.departmentId || r.departmentId === filters.departmentId) &&
        inDateRange(r.requestDate, filters.dateFrom, filters.dateTo)
    )
    const purchaseOrders = s.purchaseOrders.filter(
      (p) => p.status !== 'Cancelada' && (!currency || p.currency === currency) && inDateRange(p.orderDate, filters.dateFrom, filters.dateTo)
    )
    const supplierBills = s.supplierBills.filter(
      (b) => b.status !== 'Cancelada' && (!currency || b.currency === currency) && inDateRange(b.issueDate, filters.dateFrom, filters.dateTo)
    )
    const supplierReturns = s.supplierReturns.filter(
      (r) => r.status !== 'Cancelada' && (!currency || r.currency === currency) && inDateRange(r.returnDate, filters.dateFrom, filters.dateTo)
    )

    const thresholdMap = new Map(s.stockThresholds.map((t) => [t.category.trim().toLowerCase(), t]))
    const filteredInventory = s.inventoryItems.filter((it) => {
      if (!filters.locationId) return true
      const wh = s.warehouses.find((w) => w.id === it.warehouseId)
      return wh?.locationId === filters.locationId
    })

    const lowStockItems: Array<{
      id: string
      sku: string
      productName: string | null
      category: string | null
      warehouseName: string | null
      stockQuantity: number
      effectiveMinStock: number
    }> = []

    const byWarehouseMap = new Map<string, { warehouseId: string; warehouseName: string; skuCount: number; totalUnits: number; valuation: number }>()
    for (const item of filteredInventory) {
      const effMin = this.resolveEffectiveMinStock(item, thresholdMap)
      if (item.stockQuantity <= effMin) {
        lowStockItems.push({
          id: item.id,
          sku: item.sku,
          productName: item.productName,
          category: item.category,
          warehouseName: item.warehouseName,
          stockQuantity: item.stockQuantity,
          effectiveMinStock: effMin,
        })
      }
      const whName = item.warehouseName || item.warehouseId
      const cur = byWarehouseMap.get(item.warehouseId) || {
        warehouseId: item.warehouseId,
        warehouseName: whName,
        skuCount: 0,
        totalUnits: 0,
        valuation: 0,
      }
      cur.skuCount += 1
      cur.totalUnits = round2(cur.totalUnits + item.stockQuantity)
      cur.valuation = round2(cur.valuation + item.stockQuantity * item.unitCost)
      byWarehouseMap.set(item.warehouseId, cur)
    }

    const movements = s.stockMovements.filter((m) => inDateRange(m.movementDate, filters.dateFrom, filters.dateTo))
    const transfers = s.transfers.filter((t) => inDateRange(t.transferDate, filters.dateFrom, filters.dateTo))

    return {
      generatedAt: new Date().toISOString(),
      filtersApplied: filters,
      purchasesSummary: {
        requisitionsCount: requisitions.length,
        pendingRequisitions: requisitions.filter((r) => r.status === 'Pendiente').length,
        purchaseOrdersCount: purchaseOrders.length,
        totalOrderedAmount: round2(purchaseOrders.reduce((acc, p) => acc + p.total, 0)),
        supplierBillsTotal: round2(supplierBills.reduce((acc, b) => acc + b.total, 0)),
        supplierReturnsTotalCredit: round2(supplierReturns.reduce((acc, r) => acc + r.totalCredit, 0)),
      },
      inventorySummary: {
        warehousesCount: s.warehouses.filter((w) => w.active).length,
        skusTracked: filteredInventory.length,
        totalUnitsOnHand: round2(filteredInventory.reduce((acc, i) => acc + i.stockQuantity, 0)),
        totalReservedUnits: round2(filteredInventory.reduce((acc, i) => acc + i.reservedQuantity, 0)),
        totalValuation: round2(filteredInventory.reduce((acc, i) => acc + i.stockQuantity * i.unitCost, 0)),
        lowStockCount: lowStockItems.length,
        lowStockItems: lowStockItems.slice(0, 25),
        warehousesBreakdown: Array.from(byWarehouseMap.values()),
      },
      operationsFlow: {
        movementsCount: movements.length,
        activeTransfersCount: transfers.filter((t) => t.status === 'Solicitado' || t.status === 'En tránsito').length,
        shipmentsDeliveredCount: s.shipments.filter((sh) => sh.status === 'Entregado').length,
      },
    }
  }

  async getPayrollAndHr(organizationId: string, filters: ReportFilterInput) {
    const s = await this.loadOrgSnapshot(organizationId)
    const deptNameMap = new Map(s.departments.map((d) => [d.id, d.name]))

    const employees = s.employees.filter((e) => {
      if (filters.departmentId && e.departmentId !== filters.departmentId) return false
      if (filters.locationId && e.locationId !== filters.locationId) return false
      return true
    })

    const activeEmployees = employees.filter((e) => e.status === 'Activo')
    const byDepartment: Record<string, { departmentName: string; headcount: number; monthlySalaryTotal: number }> = {}
    for (const emp of employees) {
      const deptName = (emp.departmentId && deptNameMap.get(emp.departmentId)) || 'Sin departamento'
      const cur = byDepartment[deptName] || { departmentName: deptName, headcount: 0, monthlySalaryTotal: 0 }
      cur.headcount += 1
      cur.monthlySalaryTotal = round2(cur.monthlySalaryTotal + emp.grossMonthlySalary)
      byDepartment[deptName] = cur
    }

    const runs = s.payrollRuns.filter((r) => inDateRange(r.paymentDate, filters.dateFrom, filters.dateTo))
    const paidRuns = runs.filter((r) => r.status === 'Pagada')
    const avgSalary =
      activeEmployees.length > 0
        ? round2(activeEmployees.reduce((acc, e) => acc + e.grossMonthlySalary, 0) / activeEmployees.length)
        : 0

    return {
      generatedAt: new Date().toISOString(),
      filtersApplied: filters,
      headcountSummary: {
        totalEmployees: employees.length,
        activeEmployees: activeEmployees.length,
        onLeaveEmployees: employees.filter((e) => e.status === 'Vacaciones').length,
        inactiveEmployees: employees.filter((e) => e.status === 'Inactivo').length,
        monthlyGrossPayrollBase: round2(activeEmployees.reduce((acc, e) => acc + e.grossMonthlySalary, 0)),
        averageMonthlySalary: avgSalary,
        byDepartment: Object.values(byDepartment).sort((a, b) => b.headcount - a.headcount),
      },
      payrollRunsSummary: {
        totalRuns: runs.length,
        paidRunsCount: paidRuns.length,
        totalGrossDispersed: round2(paidRuns.reduce((acc, r) => acc + r.totalGross, 0)),
        totalBonusesDispersed: round2(paidRuns.reduce((acc, r) => acc + r.totalBonuses, 0)),
        totalDeductionsRetained: round2(paidRuns.reduce((acc, r) => acc + r.totalDeductions, 0)),
        totalNetDispersed: round2(paidRuns.reduce((acc, r) => acc + r.totalNet, 0)),
        recentRuns: runs.slice(0, 12),
      },
    }
  }
}
