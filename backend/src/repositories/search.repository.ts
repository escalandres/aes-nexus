import { getPrismaClientReady } from '../db/prisma.ts'
import { readDb } from '../db/storage.ts'

export interface OrgSearchDataset {
  clients: Array<{
    id: string
    clientCode: string | null
    company: string
    name: string
    email: string
    rfc: string | null
    status: string
    currency: string
    city: string | null
  }>
  vendors: Array<{
    id: string
    vendorCode: string | null
    company: string
    name: string
    email: string
    rfc: string | null
    category: string | null
    status: string
    currency: string
    bankClabes: string[]
  }>
  employees: Array<{
    id: string
    employeeCode: string
    fullName: string
    position: string
    email: string
    status: string
  }>
  opportunities: Array<{
    id: string
    title: string
    company: string
    stage: string
    value: number
    currency: string
  }>
  catalogItems: Array<{
    id: string
    sku: string
    name: string
    itemType: string
    category: string
    unitPrice: number
    currency: string
    status: string
  }>
  quotes: Array<{
    id: string
    folio: string
    clientName: string
    status: string
    total: number
    currency: string
  }>
  orders: Array<{
    id: string
    folio: string
    clientName: string
    status: string
    total: number
    currency: string
  }>
  salesInvoices: Array<{
    id: string
    folio: string
    clientName: string
    status: string
    dueDate: string
    total: number
    paidAmount: number
    currency: string
  }>
  purchaseRequisitions: Array<{
    id: string
    folio: string
    requesterName: string
    status: string
    estimatedTotal: number
    currency: string
  }>
  purchaseOrders: Array<{
    id: string
    folio: string
    supplierName: string
    status: string
    total: number
    currency: string
  }>
  supplierBills: Array<{
    id: string
    folio: string
    supplierName: string
    status: string
    dueDate: string
    total: number
    paidAmount: number
    currency: string
  }>
  warehouses: Array<{
    id: string
    code: string
    name: string
    city: string | null
    status: string
  }>
  inventoryItems: Array<{
    id: string
    sku: string
    productName: string | null
    warehouseName: string | null
    stockQuantity: number
    minStock: number
    category: string | null
  }>
  shipments: Array<{
    id: string
    folio: string
    clientCompany: string | null
    carrier: string
    trackingNumber: string | null
    status: string
  }>
  bankAccounts: Array<{
    id: string
    bankName: string
    accountNumber: string
    clabe: string
    balance: number
    currency: string
  }>
  chartAccounts: Array<{
    id: string
    code: string
    name: string
    type: string
    balance: number
  }>
  receivables: Array<{
    id: string
    folio: string
    clientCompany: string
    status: string
    dueDate: string
    balance: number
    currency: string
  }>
  payables: Array<{
    id: string
    folio: string
    supplierCompany: string
    status: string
    dueDate: string
    balance: number
    currency: string
  }>
  expenses: Array<{
    id: string
    folio: string
    beneficiary: string
    category: string
    description: string
    status: string
    total: number
  }>
  supportTickets: Array<{
    id: string
    code: string
    subject: string
    moduleName: string
    priority: string
    status: string
  }>
}

export class SearchRepository {
  async loadOrgSearchDataset(organizationId: string): Promise<OrgSearchDataset> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const [
        clients,
        suppliers,
        supplierBanks,
        employees,
        opportunities,
        catalogItems,
        quotes,
        orders,
        salesInvoices,
        purchaseRequisitions,
        purchaseOrders,
        supplierBills,
        warehouses,
        inventoryItems,
        shipments,
        bankAccounts,
        chartAccounts,
        receivables,
        payables,
        expenses,
        supportTickets,
      ] = await Promise.all([
        prisma.client.findMany({ where: { organizationId, deletedAt: null }, take: 250 }),
        prisma.supplier.findMany({ where: { organizationId, deletedAt: null }, take: 250 }),
        prisma.supplierBankAccount.findMany({ where: { organizationId, deletedAt: null }, take: 400 }),
        prisma.employee.findMany({ where: { organizationId, deletedAt: null }, take: 250 }),
        prisma.opportunity.findMany({ where: { organizationId, deletedAt: null }, take: 200 }),
        prisma.catalogItem.findMany({ where: { organizationId, deletedAt: null }, take: 300 }),
        prisma.quote.findMany({ where: { organizationId, deletedAt: null }, take: 200 }),
        prisma.salesOrder.findMany({ where: { organizationId, deletedAt: null }, take: 200 }),
        prisma.salesInvoice.findMany({ where: { organizationId, deletedAt: null }, take: 250 }),
        prisma.purchaseRequisition.findMany({ where: { organizationId, deletedAt: null }, take: 200 }),
        prisma.purchaseOrder.findMany({ where: { organizationId, deletedAt: null }, take: 200 }),
        prisma.supplierBill.findMany({ where: { organizationId, deletedAt: null }, take: 250 }),
        prisma.warehouse.findMany({ where: { organizationId, deletedAt: null }, take: 100 }),
        prisma.inventoryItem.findMany({ where: { organizationId, deletedAt: null }, take: 300 }),
        prisma.shipment.findMany({ where: { organizationId, deletedAt: null }, take: 200 }),
        prisma.bankAccount.findMany({ where: { organizationId, deletedAt: null }, take: 100 }),
        prisma.chartAccount.findMany({ where: { organizationId, deletedAt: null }, take: 250 }),
        prisma.receivable.findMany({ where: { organizationId, deletedAt: null }, take: 250 }),
        prisma.payable.findMany({ where: { organizationId, deletedAt: null }, take: 250 }),
        prisma.expense.findMany({ where: { organizationId, deletedAt: null }, take: 250 }),
        prisma.supportTicket.findMany({ where: { organizationId, deletedAt: null }, take: 150 }),
      ])

      const clabesBySupplier = new Map<string, string[]>()
      for (const b of supplierBanks) {
        const list = clabesBySupplier.get(b.supplierId) || []
        if (b.clabe) list.push(`${b.bankName} ${b.clabe}`)
        else list.push(`${b.bankName} ${b.accountNumber || ''}`)
        clabesBySupplier.set(b.supplierId, list)
      }

      return {
        clients: clients.map((c) => ({
          id: c.id,
          clientCode: c.clientCode,
          company: c.company,
          name: c.name,
          email: c.email,
          rfc: c.rfc,
          status: c.status,
          currency: c.currency,
          city: c.city,
        })),
        vendors: suppliers.map((v) => ({
          id: v.id,
          vendorCode: v.vendorCode,
          company: v.company,
          name: v.name,
          email: v.email,
          rfc: v.rfc,
          category: v.category,
          status: v.status,
          currency: v.currency,
          bankClabes: clabesBySupplier.get(v.id) || [],
        })),
        employees: employees.map((e) => ({
          id: e.id,
          employeeCode: e.employeeCode,
          fullName: e.fullName,
          position: e.position,
          email: e.email,
          status: e.status,
        })),
        opportunities: opportunities.map((o) => ({
          id: o.id,
          title: o.title,
          company: o.company,
          stage: o.stage,
          value: Number(o.value),
          currency: o.currency,
        })),
        catalogItems: catalogItems.map((p) => ({
          id: p.id,
          sku: p.sku,
          name: p.name,
          itemType: p.itemType,
          category: p.category,
          unitPrice: Number(p.unitPrice),
          currency: p.currency,
          status: p.status,
        })),
        quotes: quotes.map((q) => ({
          id: q.id,
          folio: q.folio,
          clientName: q.clientName,
          status: q.status,
          total: Number(q.total),
          currency: q.currency,
        })),
        orders: orders.map((o) => ({
          id: o.id,
          folio: o.folio,
          clientName: o.clientName,
          status: o.status,
          total: Number(o.total),
          currency: o.currency,
        })),
        salesInvoices: salesInvoices.map((i) => ({
          id: i.id,
          folio: i.folio,
          clientName: i.clientName,
          status: i.status,
          dueDate: i.dueDate.toISOString().slice(0, 10),
          total: Number(i.total),
          paidAmount: Number(i.paidAmount),
          currency: i.currency,
        })),
        purchaseRequisitions: purchaseRequisitions.map((r) => ({
          id: r.id,
          folio: r.folio,
          requesterName: r.requesterName,
          status: r.status,
          estimatedTotal: Number(r.estimatedTotal),
          currency: r.currency,
        })),
        purchaseOrders: purchaseOrders.map((po) => ({
          id: po.id,
          folio: po.folio,
          supplierName: po.supplierName,
          status: po.status,
          total: Number(po.total),
          currency: po.currency,
        })),
        supplierBills: supplierBills.map((b) => ({
          id: b.id,
          folio: b.folio,
          supplierName: b.supplierName,
          status: b.status,
          dueDate: b.dueDate.toISOString().slice(0, 10),
          total: Number(b.total),
          paidAmount: Number(b.paidAmount),
          currency: b.currency,
        })),
        warehouses: warehouses.map((w) => ({
          id: w.id,
          code: w.code,
          name: w.name,
          city: w.city,
          status: w.status,
        })),
        inventoryItems: inventoryItems.map((it) => ({
          id: it.id,
          sku: it.sku,
          productName: it.productName,
          warehouseName: it.warehouseName,
          stockQuantity: Number(it.stockQuantity),
          minStock: Number(it.minStock),
          category: it.category,
        })),
        shipments: shipments.map((s) => ({
          id: s.id,
          folio: s.folio,
          clientCompany: s.clientCompany,
          carrier: s.carrier,
          trackingNumber: s.trackingNumber,
          status: s.status,
        })),
        bankAccounts: bankAccounts.map((b) => ({
          id: b.id,
          bankName: b.bankName,
          accountNumber: b.accountNumber,
          clabe: b.clabe,
          balance: Number(b.balance),
          currency: b.currency,
        })),
        chartAccounts: chartAccounts.map((a) => ({
          id: a.id,
          code: a.code,
          name: a.name,
          type: a.type,
          balance: Number(a.balance),
        })),
        receivables: receivables.map((r) => ({
          id: r.id,
          folio: r.folio,
          clientCompany: r.clientCompany,
          status: r.status,
          dueDate: r.dueDate.toISOString().slice(0, 10),
          balance: Number(r.balance),
          currency: r.currency,
        })),
        payables: payables.map((p) => ({
          id: p.id,
          folio: p.folio,
          supplierCompany: p.supplierCompany,
          status: p.status,
          dueDate: p.dueDate.toISOString().slice(0, 10),
          balance: Number(p.balance),
          currency: p.currency,
        })),
        expenses: expenses.map((ex) => ({
          id: ex.id,
          folio: ex.folio,
          beneficiary: ex.beneficiary,
          category: ex.category,
          description: ex.description,
          status: ex.status,
          total: Number(ex.total),
        })),
        supportTickets: supportTickets.map((t) => ({
          id: t.id,
          code: t.code,
          subject: t.subject,
          moduleName: t.moduleName,
          priority: t.priority,
          status: t.status,
        })),
      }
    }

    const db = readDb()
    const clabesBySupplier = new Map<string, string[]>()
    for (const b of db.supplierBankAccounts) {
      if (b.organizationId !== organizationId || b.deletedAt) continue
      const list = clabesBySupplier.get(b.supplierId) || []
      list.push(`${b.bankName} ${b.clabe || b.accountNumber || ''}`.trim())
      clabesBySupplier.set(b.supplierId, list)
    }

    return {
      clients: db.clients
        .filter((c) => c.organizationId === organizationId && !c.deletedAt)
        .map((c) => ({
          id: c.id,
          clientCode: c.clientCode,
          company: c.company,
          name: c.name,
          email: c.email,
          rfc: c.rfc,
          status: c.status,
          currency: c.currency,
          city: c.city,
        })),
      vendors: db.vendors
        .filter((v) => v.organizationId === organizationId && !v.deletedAt)
        .map((v) => ({
          id: v.id,
          vendorCode: v.vendorCode,
          company: v.company,
          name: v.name,
          email: v.email,
          rfc: v.rfc,
          category: v.category,
          status: v.status,
          currency: v.currency,
          bankClabes: clabesBySupplier.get(v.id) || [],
        })),
      employees: db.employees
        .filter((e) => e.organizationId === organizationId && !e.deletedAt)
        .map((e) => ({
          id: e.id,
          employeeCode: e.employeeCode,
          fullName: e.fullName,
          position: e.position,
          email: e.email,
          status: e.status,
        })),
      opportunities: db.opportunities
        .filter((o) => o.organizationId === organizationId && !o.deletedAt)
        .map((o) => ({
          id: o.id,
          title: o.title,
          company: o.company,
          stage: o.stage,
          value: o.value,
          currency: o.currency,
        })),
      catalogItems: db.catalogItems
        .filter((p) => p.organizationId === organizationId && !p.deletedAt)
        .map((p) => ({
          id: p.id,
          sku: p.sku,
          name: p.name,
          itemType: p.itemType,
          category: p.category,
          unitPrice: p.unitPrice,
          currency: p.currency,
          status: p.status,
        })),
      quotes: db.quotes
        .filter((q) => q.organizationId === organizationId && !q.deletedAt)
        .map((q) => ({
          id: q.id,
          folio: q.folio,
          clientName: q.clientName,
          status: q.status,
          total: q.total,
          currency: q.currency,
        })),
      orders: db.orders
        .filter((o) => o.organizationId === organizationId && !o.deletedAt)
        .map((o) => ({
          id: o.id,
          folio: o.folio,
          clientName: o.clientName,
          status: o.status,
          total: o.total,
          currency: o.currency,
        })),
      salesInvoices: db.salesInvoices
        .filter((i) => i.organizationId === organizationId && !i.deletedAt)
        .map((i) => ({
          id: i.id,
          folio: i.folio,
          clientName: i.clientName,
          status: i.status,
          dueDate: i.dueDate,
          total: i.total,
          paidAmount: i.paidAmount,
          currency: i.currency,
        })),
      purchaseRequisitions: db.purchaseRequisitions
        .filter((r) => r.organizationId === organizationId && !r.deletedAt)
        .map((r) => ({
          id: r.id,
          folio: r.folio,
          requesterName: r.requesterName,
          status: r.status,
          estimatedTotal: r.estimatedTotal,
          currency: r.currency,
        })),
      purchaseOrders: db.purchaseOrders
        .filter((po) => po.organizationId === organizationId && !po.deletedAt)
        .map((po) => ({
          id: po.id,
          folio: po.folio,
          supplierName: po.supplierName,
          status: po.status,
          total: po.total,
          currency: po.currency,
        })),
      supplierBills: db.supplierBills
        .filter((b) => b.organizationId === organizationId && !b.deletedAt)
        .map((b) => ({
          id: b.id,
          folio: b.folio,
          supplierName: b.supplierName,
          status: b.status,
          dueDate: b.dueDate,
          total: b.total,
          paidAmount: b.paidAmount,
          currency: b.currency,
        })),
      warehouses: db.warehouses
        .filter((w) => w.organizationId === organizationId && !w.deletedAt)
        .map((w) => ({
          id: w.id,
          code: w.code,
          name: w.name,
          city: w.city,
          status: w.status,
        })),
      inventoryItems: db.inventoryItems
        .filter((it) => it.organizationId === organizationId && !it.deletedAt)
        .map((it) => ({
          id: it.id,
          sku: it.sku,
          productName: it.productName,
          warehouseName: it.warehouseName,
          stockQuantity: it.stockQuantity,
          minStock: it.minStock,
          category: it.category,
        })),
      shipments: db.shipments
        .filter((s) => s.organizationId === organizationId && !s.deletedAt)
        .map((s) => ({
          id: s.id,
          folio: s.folio,
          clientCompany: s.clientCompany,
          carrier: s.carrier,
          trackingNumber: s.trackingNumber,
          status: s.status,
        })),
      bankAccounts: db.bankAccounts
        .filter((b) => b.organizationId === organizationId && !b.deletedAt)
        .map((b) => ({
          id: b.id,
          bankName: b.bankName,
          accountNumber: b.accountNumber,
          clabe: b.clabe,
          balance: b.balance,
          currency: b.currency,
        })),
      chartAccounts: db.chartAccounts
        .filter((a) => a.organizationId === organizationId && !a.deletedAt)
        .map((a) => ({
          id: a.id,
          code: a.code,
          name: a.name,
          type: a.type,
          balance: a.balance,
        })),
      receivables: db.receivables
        .filter((r) => r.organizationId === organizationId && !r.deletedAt)
        .map((r) => ({
          id: r.id,
          folio: r.folio,
          clientCompany: r.clientCompany,
          status: r.status,
          dueDate: r.dueDate,
          balance: r.balance,
          currency: r.currency,
        })),
      payables: db.payables
        .filter((p) => p.organizationId === organizationId && !p.deletedAt)
        .map((p) => ({
          id: p.id,
          folio: p.folio,
          supplierCompany: p.supplierCompany,
          status: p.status,
          dueDate: p.dueDate,
          balance: p.balance,
          currency: p.currency,
        })),
      expenses: db.expenses
        .filter((ex) => ex.organizationId === organizationId && !ex.deletedAt)
        .map((ex) => ({
          id: ex.id,
          folio: ex.folio,
          beneficiary: ex.beneficiary,
          category: ex.category,
          description: ex.description,
          status: ex.status,
          total: ex.total,
        })),
      supportTickets: db.supportTickets
        .filter((t) => t.organizationId === organizationId && !t.deletedAt)
        .map((t) => ({
          id: t.id,
          code: t.code,
          subject: t.subject,
          moduleName: t.moduleName,
          priority: t.priority,
          status: t.status,
        })),
    }
  }
}
