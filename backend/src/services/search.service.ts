import { AuthRepository } from '../repositories/auth.repository.ts'
import { SearchRepository } from '../repositories/search.repository.ts'
import type { SectionAccessLevel, TenantContext } from '../types/common.ts'

export type SearchFilterType =
  | 'all'
  | 'modules'
  | 'clients'
  | 'suppliers'
  | 'invoices'
  | 'operations'
  | 'help'

export type SearchEntityType =
  | 'module'
  | 'client'
  | 'supplier'
  | 'invoice'
  | 'operations'
  | 'help'

export type SearchIconKind =
  | 'home'
  | 'crm'
  | 'sales'
  | 'purchases'
  | 'operations'
  | 'finance'
  | 'expenses'
  | 'reports'
  | 'admin'
  | 'settings'
  | 'help'
  | 'invoice'
  | 'order'
  | 'product'
  | 'bank'
  | 'action'

export interface BackendSearchItem {
  id: string
  entityType: SearchEntityType
  groupLabel: string
  title: string
  subtitle: string
  meta?: string
  keywords?: string
  matchedTags?: string[]
  iconKind: SearchIconKind
  priorityBoost?: number
  target: {
    module: string
    section?: string
    entityId?: string
    action?: string
  }
}

export interface ParsedSearchQuery {
  rawQuery: string
  effectiveFilter: SearchFilterType
  detectedDirectiveLabel: string | null
  searchTokens: string[]
  normalizedTerms: string
}

const DIRECTIVE_ALIASES: Array<{
  prefixes: string[]
  filter: SearchFilterType
  label: string
}> = [
  { prefixes: ['mod:', 'modulo:', 'modulos:', '@modulos', '@modulo'], filter: 'modules', label: 'Módulos' },
  { prefixes: ['cli:', 'cliente:', 'clientes:', '@clientes', '@cliente'], filter: 'clients', label: 'Clientes' },
  { prefixes: ['prov:', 'proveedor:', 'proveedores:', '@proveedores', '@proveedor'], filter: 'suppliers', label: 'Proveedores' },
  { prefixes: ['fac:', 'factura:', 'facturas:', 'cxc:', 'cxp:', '@facturas', '@factura'], filter: 'invoices', label: 'Facturas' },
  { prefixes: ['ops:', 'op:', 'stock:', 'venta:', 'compra:', '@operaciones'], filter: 'operations', label: 'Operación y stock' },
  { prefixes: ['ayuda:', 'faq:', 'guia:', '@ayuda'], filter: 'help', label: 'Ayuda y estructura' },
]

const INTENT_SYNONYM_MAP: Record<string, string[]> = {
  pnl: ['estado de resultados', 'utilidad', 'margen'],
  pyl: ['estado de resultados', 'utilidad', 'margen'],
  breakeven: ['punto de equilibrio'],
  equilibrio: ['punto de equilibrio'],
  cxc: ['cobros', 'factura', 'cliente'],
  cxp: ['pagos', 'factura', 'proveedor'],
  cfdi: ['factura', 'rfc', 'fiscal'],
  alta: ['nuevo', 'crear'],
  dispersion: ['ebp', 'bancario', 'clabe'],
  impuestos: ['iva', 'isr', 'fiscal'],
  bodega: ['almacen', 'ubicacion', 'inventario'],
}

const LEVEL_RANK: Record<SectionAccessLevel, number> = {
  none: 0,
  view: 1,
  create: 2,
  edit: 3,
  full: 4,
}

function normalizeSearchValue(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

export function parseDirectedSearchQuery(
  rawQuery: string,
  explicitFilter: SearchFilterType
): ParsedSearchQuery {
  const normalized = normalizeSearchValue(rawQuery)
  const rawTokens = normalized.split(/\s+/).filter(Boolean)

  let directiveFilter: SearchFilterType | null = null
  let detectedDirectiveLabel: string | null = null
  const remainingTokens: string[] = []

  for (const token of rawTokens) {
    let matchedPrefix = false
    for (const rule of DIRECTIVE_ALIASES) {
      const hitPrefix = rule.prefixes.find((p) => token.startsWith(p))
      if (hitPrefix) {
        directiveFilter = rule.filter
        detectedDirectiveLabel = rule.label
        const suffix = token.slice(hitPrefix.length).trim()
        if (suffix) remainingTokens.push(suffix)
        matchedPrefix = true
        break
      }
    }
    if (!matchedPrefix) remainingTokens.push(token)
  }

  const effectiveFilter = explicitFilter !== 'all' ? explicitFilter : directiveFilter ?? 'all'
  return {
    rawQuery,
    effectiveFilter,
    detectedDirectiveLabel: explicitFilter === 'all' ? detectedDirectiveLabel : null,
    searchTokens: remainingTokens,
    normalizedTerms: remainingTokens.join(' '),
  }
}

function scoreItem(item: BackendSearchItem, tokens: string[], normalizedTerms: string): number {
  if (tokens.length === 0) return item.priorityBoost ?? 0

  const title = normalizeSearchValue(item.title)
  const subtitle = normalizeSearchValue(item.subtitle)
  const meta = normalizeSearchValue(item.meta || '')
  const keywords = normalizeSearchValue(item.keywords || '')
  const tags = normalizeSearchValue((item.matchedTags || []).join(' '))
  const group = normalizeSearchValue(item.groupLabel)

  const haystack = `${title} ${subtitle} ${meta} ${keywords} ${tags} ${group}`

  for (const token of tokens) {
    if (haystack.includes(token)) continue
    const synonyms = INTENT_SYNONYM_MAP[token]
    if (!synonyms || !synonyms.some((syn) => haystack.includes(syn))) {
      return -1
    }
  }

  let score = item.priorityBoost ?? 0
  if (title === normalizedTerms || meta === normalizedTerms) score += 130
  else if (title.startsWith(normalizedTerms)) score += 85
  else if (title.includes(normalizedTerms)) score += 55
  if (meta.includes(normalizedTerms)) score += 48
  if (tags.includes(normalizedTerms) || keywords.includes(normalizedTerms)) score += 32
  if (subtitle.includes(normalizedTerms)) score += 24
  if (item.entityType === 'module') score += 8
  return score
}

function matchesEntityFilter(item: BackendSearchItem, filter: SearchFilterType): boolean {
  if (filter === 'all') return true
  if (filter === 'modules') return item.entityType === 'module'
  if (filter === 'clients') return item.entityType === 'client'
  if (filter === 'suppliers') return item.entityType === 'supplier'
  if (filter === 'invoices') return item.entityType === 'invoice'
  if (filter === 'operations') return item.entityType === 'operations'
  if (filter === 'help') return item.entityType === 'help'
  return true
}

const MODULE_INDEX_CATALOG: Array<{
  id: string
  moduleName: string
  sectionName: string
  title: string
  subtitle: string
  meta?: string
  keywords: string
  iconKind: SearchIconKind
  priorityBoost: number
  requireAnySection?: boolean
}> = [
  { id: 'mod-home', moduleName: 'Inicio', sectionName: 'Inicio', title: 'Inicio · Panel Ejecutivo', subtitle: 'KPIs generales, alertas y resumen del ERP', keywords: 'dashboard inicio resumen kpi', iconKind: 'home', priorityBoost: 95, requireAnySection: true },
  { id: 'mod-crm-cli', moduleName: 'CRM', sectionName: 'Clientes', title: 'CRM · Clientes', subtitle: 'Directorio de clientes, RFC y condiciones de crédito', keywords: 'clientes crm rfc directorio', iconKind: 'crm', priorityBoost: 90 },
  { id: 'mod-crm-prov', moduleName: 'CRM', sectionName: 'Proveedores', title: 'CRM · Proveedores', subtitle: 'Proveedores, cuentas CLABE y condiciones comerciales', keywords: 'proveedores clabe banco crm', iconKind: 'crm', priorityBoost: 86 },
  { id: 'mod-crm-emp', moduleName: 'CRM', sectionName: 'Empleados', title: 'CRM · Empleados y RRHH', subtitle: 'Plantilla laboral, sueldos y departamentos', keywords: 'empleados rrhh nomina salario', iconKind: 'crm', priorityBoost: 78 },
  { id: 'mod-crm-nom', moduleName: 'CRM', sectionName: 'Nómina', title: 'CRM · Nómina', subtitle: 'Corridas quincenales y dispersión salarial', keywords: 'nomina recibos dispersion ebp', iconKind: 'crm', priorityBoost: 78 },
  { id: 'mod-crm-opp', moduleName: 'CRM', sectionName: 'Oportunidades', title: 'CRM · Oportunidades', subtitle: 'Embudo comercial, propuestas y cierres', keywords: 'oportunidades pipeline ventas crm', iconKind: 'crm', priorityBoost: 76 },
  { id: 'mod-sales-cat', moduleName: 'Ventas', sectionName: 'Catálogo', title: 'Ventas · Catálogo de Productos', subtitle: 'SKUs, precios de lista, costos e IVA', keywords: 'catalogo productos servicios sku precios', iconKind: 'product', priorityBoost: 86 },
  { id: 'mod-sales-cot', moduleName: 'Ventas', sectionName: 'Cotizaciones', title: 'Ventas · Cotizaciones', subtitle: 'Propuestas comerciales y conversión a pedido', keywords: 'cotizaciones ventas presupuestos', iconKind: 'sales', priorityBoost: 82 },
  { id: 'mod-sales-ped', moduleName: 'Ventas', sectionName: 'Pedidos', title: 'Ventas · Pedidos de Venta', subtitle: 'Órdenes confirmadas y seguimiento de entrega', keywords: 'pedidos ordenes venta', iconKind: 'order', priorityBoost: 84 },
  { id: 'mod-sales-fac', moduleName: 'Ventas', sectionName: 'Facturas', title: 'Ventas · Facturas y CFDI', subtitle: 'Facturación fiscal, remisiones y saldos', keywords: 'facturas cfdi ventas cobros', iconKind: 'invoice', priorityBoost: 88 },
  { id: 'mod-pur-req', moduleName: 'Compras', sectionName: 'Requisiciones', title: 'Compras · Requisiciones', subtitle: 'Solicitudes internas de compra y aprobaciones', keywords: 'requisiciones compras aprobacion', iconKind: 'purchases', priorityBoost: 78 },
  { id: 'mod-pur-oc', moduleName: 'Compras', sectionName: 'Órdenes de compra', title: 'Compras · Órdenes de Compra', subtitle: 'Pedidos a proveedores y recepciones', keywords: 'ordenes compra oc proveedores', iconKind: 'purchases', priorityBoost: 84 },
  { id: 'mod-pur-fac', moduleName: 'Compras', sectionName: 'Facturas', title: 'Compras · Facturas de Proveedor', subtitle: 'Recepción de comprobantes y CxP', keywords: 'facturas proveedor compras cxp', iconKind: 'invoice', priorityBoost: 80 },
  { id: 'mod-ops-inv', moduleName: 'Operaciones', sectionName: 'Inventario', title: 'Operaciones · Inventario y Almacenes', subtitle: 'Stock disponible, mínimos y kárdex multi-almacén', keywords: 'inventario almacen stock bodega kardex', iconKind: 'operations', priorityBoost: 88 },
  { id: 'mod-ops-trs', moduleName: 'Operaciones', sectionName: 'Traslados', title: 'Operaciones · Traslados entre Almacenes', subtitle: 'Envíos y recepciones internas de stock', keywords: 'traslados inventario almacenes', iconKind: 'operations', priorityBoost: 76 },
  { id: 'mod-ops-ent', moduleName: 'Operaciones', sectionName: 'Entregas', title: 'Operaciones · Entregas y Envíos', subtitle: 'Guías de envío, paqueterías y entregas a clientes', keywords: 'entregas envios guias logistica', iconKind: 'operations', priorityBoost: 78 },
  { id: 'mod-fin-cxc', moduleName: 'Finanzas', sectionName: 'Cobros', title: 'Finanzas · Cuentas por Cobrar (CxC)', subtitle: 'Cobranza, cartera vencida y abonos', keywords: 'cobros cxc clientes vencida', iconKind: 'finance', priorityBoost: 88 },
  { id: 'mod-fin-cxp', moduleName: 'Finanzas', sectionName: 'Pagos', title: 'Finanzas · Cuentas por Pagar (CxP)', subtitle: 'Obligaciones con proveedores y vencimientos', keywords: 'pagos cxp proveedores', iconKind: 'finance', priorityBoost: 86 },
  { id: 'mod-fin-ebp', moduleName: 'Finanzas', sectionName: 'Pagos Bancarios', title: 'Finanzas · Pagos Bancarios (EBP)', subtitle: 'Layouts SPEI, lotes de dispersión y formatos bancarios', keywords: 'ebp dispersion bancaria clabe spei lotes', iconKind: 'bank', priorityBoost: 88 },
  { id: 'mod-fin-cta', moduleName: 'Finanzas', sectionName: 'Cuentas contables', title: 'Finanzas · Cuentas Contables y Bancos', subtitle: 'Catálogo contable y saldos de tesorería', keywords: 'cuentas contables bancos tesoreria', iconKind: 'bank', priorityBoost: 82 },
  { id: 'mod-exp-reg', moduleName: 'Gastos', sectionName: 'Registro y pólizas', title: 'Gastos · Registro y Pólizas', subtitle: 'Gastos fijos, variables, aprobaciones y pago', keywords: 'gastos polizas egresos deducibles', iconKind: 'expenses', priorityBoost: 84 },
  { id: 'mod-exp-pre', moduleName: 'Gastos', sectionName: 'Presupuestos y alertas', title: 'Gastos · Presupuestos y Alertas', subtitle: 'Topes mensuales y semáforos de gasto', keywords: 'presupuestos alertas limites gastos', iconKind: 'expenses', priorityBoost: 78 },
  { id: 'mod-exp-rec', moduleName: 'Gastos', sectionName: 'Gastos recurrentes', title: 'Gastos · Gastos Recurrentes', subtitle: 'Plantillas automáticas mensuales, quincenales y anuales', keywords: 'gastos recurrentes automatizacion scheduler', iconKind: 'expenses', priorityBoost: 78 },
  { id: 'mod-rep-res', moduleName: 'Reportes', sectionName: 'Resumen ejecutivo', title: 'Reportes · Resumen Ejecutivo', subtitle: 'Indicadores consolidados de negocio y flujo', keywords: 'reportes ejecutivo indicadores', iconKind: 'reports', priorityBoost: 86 },
  { id: 'mod-rep-pnl', moduleName: 'Reportes', sectionName: 'Estado de Resultados', title: 'Reportes · Estado de Resultados y Márgenes', subtitle: 'Ingresos, costos, gastos operativos y punto de equilibrio', keywords: 'estado resultados pnl margen utilidad equilibrio', iconKind: 'reports', priorityBoost: 92 },
  { id: 'mod-adm-sub', moduleName: 'Administración', sectionName: 'Subsidiarias', title: 'Administración · Subsidiarias y Estructura', subtitle: 'Razones sociales, departamentos y ubicaciones', keywords: 'administracion subsidiarias departamentos ubicaciones', iconKind: 'admin', priorityBoost: 76 },
  { id: 'mod-cfg-gen', moduleName: 'Configuración', sectionName: 'General', title: 'Configuración · Preferencias y Empresa', subtitle: 'Ajustes generales, usuarios, roles RBAC e integraciones', keywords: 'configuracion usuarios roles integraciones seguridad', iconKind: 'settings', priorityBoost: 78 },
]

export class SearchService {
  private readonly repo = new SearchRepository()
  private readonly authRepo = new AuthRepository()

  async search(
    ctx: TenantContext,
    rawQuery: string,
    explicitFilter: SearchFilterType,
    limit = 32
  ) {
    const parsed = parseDirectedSearchQuery(rawQuery, explicitFilter)
    const roles = ctx.isFullAdmin
      ? []
      : await this.authRepo.listRolesForOrgByIds(ctx.organizationId, ctx.roleIds)

    const canView = (moduleName: string, sectionName: string): boolean => {
      if (ctx.isFullAdmin) return true
      let maxRank = 0
      for (const role of roles) {
        const level = role.sectionPermissions?.[moduleName]?.[sectionName] || 'none'
        if (LEVEL_RANK[level] > maxRank) {
          maxRank = LEVEL_RANK[level]
        }
      }
      return maxRank >= LEVEL_RANK.view
    }

    const dataset = await this.repo.loadOrgSearchDataset(ctx.organizationId)
    const indexItems: BackendSearchItem[] = []

    // 1. Modules permitted by user's role
    for (const mod of MODULE_INDEX_CATALOG) {
      if (mod.requireAnySection || canView(mod.moduleName, mod.sectionName)) {
        indexItems.push({
          id: mod.id,
          entityType: 'module',
          groupLabel: 'Módulos y secciones',
          title: mod.title,
          subtitle: mod.subtitle,
          keywords: mod.keywords,
          iconKind: mod.iconKind,
          priorityBoost: mod.priorityBoost,
          target: { module: mod.moduleName, section: mod.sectionName },
        })
      }
    }

    // Quick create shortcuts if role allows
    if (canView('CRM', 'Clientes')) {
      indexItems.push({
        id: 'act-new-client',
        entityType: 'module',
        groupLabel: 'Acciones rápidas',
        title: 'Nuevo cliente',
        subtitle: 'Abrir CRM · Clientes para dar de alta un nuevo cliente',
        keywords: 'nuevo crear alta rapida cliente',
        iconKind: 'action',
        priorityBoost: 80,
        target: { module: 'CRM', section: 'Clientes', action: 'new' },
      })
    }
    if (canView('Ventas', 'Facturas')) {
      indexItems.push({
        id: 'act-new-invoice',
        entityType: 'module',
        groupLabel: 'Acciones rápidas',
        title: 'Nueva factura / CxC',
        subtitle: 'Emitir comprobante desde Ventas · Facturas',
        keywords: 'nuevo crear alta rapida factura',
        iconKind: 'action',
        priorityBoost: 80,
        target: { module: 'Ventas', section: 'Facturas', action: 'new' },
      })
    }

    // 2. CRM entities
    if (canView('CRM', 'Clientes')) {
      for (const c of dataset.clients) {
        indexItems.push({
          id: `cli-${c.id}`,
          entityType: 'client',
          groupLabel: 'CRM · Clientes',
          title: c.company || c.name,
          subtitle: `${c.clientCode || 'CLI'} · ${c.name} · ${c.email}`,
          meta: `${c.status} · ${c.currency}`,
          keywords: `${c.rfc || ''} ${c.city || ''} ${c.status} cliente activo`,
          iconKind: 'crm',
          priorityBoost: 68,
          target: { module: 'CRM', section: 'Clientes', entityId: c.id },
        })
      }
    }

    if (canView('CRM', 'Oportunidades')) {
      for (const o of dataset.opportunities) {
        indexItems.push({
          id: `opp-${o.id}`,
          entityType: 'client',
          groupLabel: 'CRM · Oportunidades',
          title: o.title,
          subtitle: `${o.company} · Etapa: ${o.stage}`,
          meta: `$${o.value.toLocaleString('es-MX')} ${o.currency}`,
          keywords: `oportunidad pipeline ${o.stage}`,
          iconKind: 'crm',
          priorityBoost: 62,
          target: { module: 'CRM', section: 'Oportunidades', entityId: o.id },
        })
      }
    }

    if (canView('CRM', 'Empleados')) {
      for (const e of dataset.employees) {
        indexItems.push({
          id: `emp-${e.id}`,
          entityType: 'module',
          groupLabel: 'CRM · Empleados',
          title: e.fullName,
          subtitle: `${e.employeeCode} · ${e.position} · ${e.email}`,
          meta: e.status,
          keywords: `empleado rrhh ${e.position}`,
          iconKind: 'crm',
          priorityBoost: 56,
          target: { module: 'CRM', section: 'Empleados', entityId: e.id },
        })
      }
    }

    if (canView('CRM', 'Proveedores')) {
      for (const v of dataset.vendors) {
        indexItems.push({
          id: `prov-${v.id}`,
          entityType: 'supplier',
          groupLabel: 'CRM · Proveedores',
          title: v.company || v.name,
          subtitle: `${v.vendorCode || 'PRV'} · ${v.name} · ${v.category || 'General'}`,
          meta: `${v.status} · ${v.currency}`,
          keywords: `${v.rfc || ''} ${v.bankClabes.join(' ')} ${v.bankClabes.length > 0 ? 'clabe banco cuenta' : ''} proveedor`,
          iconKind: 'purchases',
          priorityBoost: 68,
          target: { module: 'CRM', section: 'Proveedores', entityId: v.id },
        })
      }
    }

    // 3. Invoices, Receivables & Payables
    if (canView('Ventas', 'Facturas')) {
      for (const inv of dataset.salesInvoices) {
        const balance = Math.max(0, inv.total - inv.paidAmount)
        indexItems.push({
          id: `sinv-${inv.id}`,
          entityType: 'invoice',
          groupLabel: 'Ventas · Facturas',
          title: `${inv.folio} · ${inv.clientName}`,
          subtitle: `Vence ${inv.dueDate} · Total $${inv.total.toLocaleString('es-MX')} ${inv.currency}`,
          meta: `${inv.status} · Saldo $${balance.toLocaleString('es-MX')}`,
          keywords: `factura venta cxc ${inv.status.toLowerCase()}`,
          iconKind: 'invoice',
          priorityBoost: 72,
          target: { module: 'Ventas', section: 'Facturas', entityId: inv.id },
        })
      }
    }

    if (canView('Finanzas', 'Cobros')) {
      for (const rec of dataset.receivables) {
        indexItems.push({
          id: `rec-${rec.id}`,
          entityType: 'invoice',
          groupLabel: 'Finanzas · Cobros CxC',
          title: `${rec.folio} · ${rec.clientCompany}`,
          subtitle: `Vence ${rec.dueDate} · Saldo pendiente $${rec.balance.toLocaleString('es-MX')} ${rec.currency}`,
          meta: rec.status,
          keywords: `cobro cxc factura ${rec.status.toLowerCase()}`,
          iconKind: 'invoice',
          priorityBoost: 70,
          target: { module: 'Finanzas', section: 'Cobros', entityId: rec.id },
        })
      }
    }

    if (canView('Compras', 'Facturas')) {
      for (const bill of dataset.supplierBills) {
        const balance = Math.max(0, bill.total - bill.paidAmount)
        indexItems.push({
          id: `bill-${bill.id}`,
          entityType: 'invoice',
          groupLabel: 'Compras · Facturas Proveedor',
          title: `${bill.folio} · ${bill.supplierName}`,
          subtitle: `Vence ${bill.dueDate} · Total $${bill.total.toLocaleString('es-MX')} ${bill.currency}`,
          meta: `${bill.status} · Saldo $${balance.toLocaleString('es-MX')}`,
          keywords: `factura proveedor cxp ${bill.status.toLowerCase()}`,
          iconKind: 'invoice',
          priorityBoost: 68,
          target: { module: 'Compras', section: 'Facturas', entityId: bill.id },
        })
      }
    }

    if (canView('Finanzas', 'Pagos')) {
      for (const pay of dataset.payables) {
        indexItems.push({
          id: `pay-${pay.id}`,
          entityType: 'invoice',
          groupLabel: 'Finanzas · Pagos CxP',
          title: `${pay.folio} · ${pay.supplierCompany}`,
          subtitle: `Vence ${pay.dueDate} · Saldo $${pay.balance.toLocaleString('es-MX')} ${pay.currency}`,
          meta: pay.status,
          keywords: `pago cxp proveedor factura ${pay.status.toLowerCase()}`,
          iconKind: 'invoice',
          priorityBoost: 68,
          target: { module: 'Finanzas', section: 'Pagos', entityId: pay.id },
        })
      }
    }

    // 4. Operations, Catalog, Sales Orders, POs, Expenses
    if (canView('Ventas', 'Catálogo')) {
      for (const p of dataset.catalogItems) {
        indexItems.push({
          id: `prod-${p.id}`,
          entityType: 'operations',
          groupLabel: 'Ventas · Catálogo',
          title: `${p.sku} · ${p.name}`,
          subtitle: `${p.itemType} · ${p.category}`,
          meta: `$${p.unitPrice.toLocaleString('es-MX')} ${p.currency}`,
          keywords: `producto sku catalogo ${p.category}`,
          iconKind: 'product',
          priorityBoost: 64,
          target: { module: 'Ventas', section: 'Catálogo', entityId: p.id },
        })
      }
    }

    if (canView('Ventas', 'Pedidos')) {
      for (const ord of dataset.orders) {
        indexItems.push({
          id: `ord-${ord.id}`,
          entityType: 'operations',
          groupLabel: 'Ventas · Pedidos',
          title: `${ord.folio} · ${ord.clientName}`,
          subtitle: `Pedido de venta · $${ord.total.toLocaleString('es-MX')} ${ord.currency}`,
          meta: ord.status,
          keywords: `pedido venta ${ord.status}`,
          iconKind: 'order',
          priorityBoost: 64,
          target: { module: 'Ventas', section: 'Pedidos', entityId: ord.id },
        })
      }
    }

    if (canView('Compras', 'Órdenes de compra')) {
      for (const po of dataset.purchaseOrders) {
        indexItems.push({
          id: `po-${po.id}`,
          entityType: 'operations',
          groupLabel: 'Compras · Órdenes de Compra',
          title: `${po.folio} · ${po.supplierName}`,
          subtitle: `Orden de compra · $${po.total.toLocaleString('es-MX')} ${po.currency}`,
          meta: po.status,
          keywords: `orden compra oc proveedor ${po.status}`,
          iconKind: 'purchases',
          priorityBoost: 64,
          target: { module: 'Compras', section: 'Órdenes de compra', entityId: po.id },
        })
      }
    }

    if (canView('Operaciones', 'Inventario')) {
      for (const wh of dataset.warehouses) {
        indexItems.push({
          id: `wh-${wh.id}`,
          entityType: 'operations',
          groupLabel: 'Operaciones · Almacenes',
          title: `${wh.code} · ${wh.name}`,
          subtitle: `Almacén · ${wh.city || 'Sede principal'}`,
          meta: wh.status,
          keywords: 'almacen bodega stock inventario',
          iconKind: 'operations',
          priorityBoost: 64,
          target: { module: 'Operaciones', section: 'Inventario', entityId: wh.id },
        })
      }
      for (const inv of dataset.inventoryItems) {
        indexItems.push({
          id: `inv-${inv.id}`,
          entityType: 'operations',
          groupLabel: 'Operaciones · Existencias',
          title: `${inv.sku} · ${inv.productName || inv.sku}`,
          subtitle: `${inv.warehouseName || 'Almacén'} · Stock ${inv.stockQuantity} (mín ${inv.minStock})`,
          meta: inv.stockQuantity <= inv.minStock ? 'Stock bajo' : `${inv.stockQuantity} disp.`,
          keywords: `inventario stock almacen ${inv.category || ''}`,
          iconKind: 'operations',
          priorityBoost: 62,
          target: { module: 'Operaciones', section: 'Inventario', entityId: inv.id },
        })
      }
    }

    if (canView('Operaciones', 'Entregas')) {
      for (const shp of dataset.shipments) {
        indexItems.push({
          id: `shp-${shp.id}`,
          entityType: 'operations',
          groupLabel: 'Operaciones · Entregas',
          title: `${shp.folio} · ${shp.clientCompany || shp.carrier}`,
          subtitle: `${shp.carrier} · Guía ${shp.trackingNumber || 'Pendiente'}`,
          meta: shp.status,
          keywords: 'envio entrega guia logistica',
          iconKind: 'operations',
          priorityBoost: 58,
          target: { module: 'Operaciones', section: 'Entregas', entityId: shp.id },
        })
      }
    }

    if (canView('Finanzas', 'Cuentas contables')) {
      for (const bank of dataset.bankAccounts) {
        indexItems.push({
          id: `bank-${bank.id}`,
          entityType: 'operations',
          groupLabel: 'Finanzas · Bancos',
          title: `${bank.bankName} · ${bank.accountNumber}`,
          subtitle: `CLABE ${bank.clabe} · Saldo $${bank.balance.toLocaleString('es-MX')} ${bank.currency}`,
          meta: bank.currency,
          keywords: 'banco clabe tesoreria ebp dispersion',
          iconKind: 'bank',
          priorityBoost: 60,
          target: { module: 'Finanzas', section: 'Pagos Bancarios', entityId: bank.id },
        })
      }
    }

    if (canView('Gastos', 'Registro y pólizas')) {
      for (const exp of dataset.expenses) {
        indexItems.push({
          id: `exp-${exp.id}`,
          entityType: 'operations',
          groupLabel: 'Gastos · Pólizas',
          title: `${exp.folio} · ${exp.beneficiary}`,
          subtitle: `${exp.category} · ${exp.description}`,
          meta: `${exp.status} · $${exp.total.toLocaleString('es-MX')}`,
          keywords: `gasto poliza ${exp.category}`,
          iconKind: 'expenses',
          priorityBoost: 60,
          target: { module: 'Gastos', section: 'Registro y pólizas', entityId: exp.id },
        })
      }
    }

    // 5. Help & Support Tickets
    for (const t of dataset.supportTickets) {
      indexItems.push({
        id: `tkt-${t.id}`,
        entityType: 'help',
        groupLabel: 'Soporte · Tickets',
        title: `${t.code} · ${t.subject}`,
        subtitle: `Módulo: ${t.moduleName} · Prioridad ${t.priority}`,
        meta: t.status,
        keywords: `soporte ayuda ticket ${t.moduleName}`,
        iconKind: 'help',
        priorityBoost: 62,
        target: { module: 'Soporte', entityId: t.id },
      })
    }

    if (canView('Finanzas', 'Pagos Bancarios')) {
      indexItems.push({
        id: 'help-ebp-guide',
        entityType: 'help',
        groupLabel: 'Guías del sistema',
        title: 'Guía rápida · Dispersión bancaria EBP',
        subtitle: 'Validación CLABE, layouts SPEI y aplicación de pagos por lotes',
        keywords: 'ayuda guia ebp dispersion spei clabe banco',
        iconKind: 'help',
        priorityBoost: 55,
        target: { module: 'Finanzas', section: 'Pagos Bancarios' },
      })
    }
    if (canView('Reportes', 'Estado de Resultados')) {
      indexItems.push({
        id: 'help-pnl-guide',
        entityType: 'help',
        groupLabel: 'Guías del sistema',
        title: 'Guía rápida · Estado de Resultados (P&L) y Punto de Equilibrio',
        subtitle: 'Interpretación de margen bruto, EBITDA y cobertura de costos fijos',
        keywords: 'ayuda guia estado resultados pnl equilibrio margen',
        iconKind: 'help',
        priorityBoost: 55,
        target: { module: 'Reportes', section: 'Estado de Resultados' },
      })
    }

    const scoredByQuery =
      parsed.searchTokens.length === 0
        ? indexItems
            .map((item) => ({ item, score: item.priorityBoost ?? 0 }))
            .sort((a, b) => b.score - a.score)
        : indexItems
            .map((item) => ({
              item,
              score: scoreItem(item, parsed.searchTokens, parsed.normalizedTerms),
            }))
            .filter((entry) => entry.score >= 0)
            .sort((a, b) => b.score - a.score)

    const countsByFilter: Record<SearchFilterType, number> = {
      all: scoredByQuery.length,
      modules: 0,
      clients: 0,
      suppliers: 0,
      invoices: 0,
      operations: 0,
      help: 0,
    }

    for (const { item } of scoredByQuery) {
      if (item.entityType === 'module') countsByFilter.modules += 1
      else if (item.entityType === 'client') countsByFilter.clients += 1
      else if (item.entityType === 'supplier') countsByFilter.suppliers += 1
      else if (item.entityType === 'invoice') countsByFilter.invoices += 1
      else if (item.entityType === 'operations') countsByFilter.operations += 1
      else if (item.entityType === 'help') countsByFilter.help += 1
    }

    const effectiveLimit = Math.min(80, Math.max(1, limit))
    const results = scoredByQuery
      .filter(({ item }) => matchesEntityFilter(item, parsed.effectiveFilter))
      .slice(0, parsed.searchTokens.length === 0 ? Math.min(18, effectiveLimit) : effectiveLimit)
      .map(({ item }) => item)

    return {
      results,
      totalMatched: countsByFilter[parsed.effectiveFilter],
      countsByFilter,
      parsed,
      indexedCount: indexItems.length,
      source: 'backend-api' as const,
    }
  }
}
