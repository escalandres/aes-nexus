import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_ORG_ID,
  checkDatabaseHealth,
  getActiveDbMode,
  getPgPool,
  isPostgresEnabled,
  type DbConnectionMode,
} from './postgres.ts'
import type {
  AuditLogRecord,
  ExternalIdMappingRecord,
  PaginationMeta,
  PaginationQuery,
  RoleSectionPermissions,
  TenantScopedEntity,
} from '../types/common.ts'

export { DEFAULT_ORG_ID, checkDatabaseHealth, getActiveDbMode, getPgPool, isPostgresEnabled }
export type { DbConnectionMode }

export interface CoreOrganizationRecord {
  id: string
  slug: string
  name: string
  status: 'active' | 'suspended'
  planTier: 'Growth' | 'Enterprise' | 'Corporate'
  reportingCurrency: string
  externalId: string | null
  externalSource: string | null
  externalSyncedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface CoreUserRecord {
  id: string
  email: string
  fullName: string
  avatarInitials: string
  passwordHash: string
  status: 'active' | 'suspended'
  organizationIds: string[]
  rolesByOrg: Record<string, string[]>
  externalId: string | null
  externalSource: string | null
  externalSyncedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ExternalApiKeyRecord {
  id: string
  organizationId: string
  name: string
  externalSystem: string
  roleId: string
  keyPrefix: string
  keyHash: string
  status: 'active' | 'paused' | 'revoked'
  rateLimitPerMin: number
  externalId: string | null
  externalSource: string | null
  externalSyncedAt: string | null
  createdAt: string
}

export interface RoleDefinitionEntity extends TenantScopedEntity {
  name: string
  description: string
  sectionPermissions: RoleSectionPermissions
  builtInKey?: 'admin' | 'ops' | 'sales' | 'fin'
  forApiIntegration: boolean
}

export interface ClientAddressEntity {
  id?: string
  street?: string
  colony?: string
  city?: string
  state?: string
  zipCode?: string
  country: string
  isShipping: boolean
  isBilling: boolean
}

export interface ClientEntity extends TenantScopedEntity {
  clientCode: string | null
  entityType: 'company' | 'individual'
  company: string
  name: string
  email: string
  phone: string
  rfc: string | null
  status: 'Activo' | 'Prospecto' | 'Inactivo'
  country: string | null
  currency: string
  paymentTerms: 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días'
  city: string | null
  state: string | null
  notes: string | null
  addresses: ClientAddressEntity[]
}

export interface VendorEntity extends TenantScopedEntity {
  vendorCode: string | null
  entityType: 'company' | 'individual'
  company: string
  name: string
  email: string
  phone: string
  rfc: string | null
  category: string | null
  status: 'Activo' | 'Inactivo'
  country: string | null
  currency: string
  paymentTerms: 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días'
  notes: string | null
  addresses: ClientAddressEntity[]
}

export interface CatalogItemEntity extends TenantScopedEntity {
  sku: string
  name: string
  itemType: 'Producto' | 'Servicio'
  category: string
  unit: string
  unitPrice: number
  costPrice: number
  taxRate: number
  currency: string
  billingModel: 'Único' | 'Recurrente'
  status: 'Activo' | 'Inactivo'
  trackInventory: boolean
  description: string | null
}

export interface SalesLineItemEntity {
  productId?: string | null
  sku?: string | null
  name: string
  quantity: number
  unitPrice: number
  discountPct: number
  taxRate: number
  lineSubtotal: number
  lineTax: number
  lineTotal: number
}

export interface QuoteEntity extends TenantScopedEntity {
  folio: string
  clientId: string | null
  clientName: string
  issueDate: string
  validUntil: string
  status: 'Borrador' | 'Enviada' | 'Aprobada' | 'Rechazada' | 'Convertida' | 'Vencida'
  currency: string
  exchangeRate: number
  subtotal: number
  taxAmount: number
  total: number
  items: SalesLineItemEntity[]
  notes: string | null
}

export interface SalesOrderEntity extends TenantScopedEntity {
  folio: string
  quoteId: string | null
  clientId: string | null
  clientName: string
  orderDate: string
  deliveryDate: string | null
  status: 'Pendiente' | 'Confirmado' | 'En preparación' | 'Enviado' | 'Entregado' | 'Cancelado'
  currency: string
  exchangeRate: number
  subtotal: number
  taxAmount: number
  total: number
  items: SalesLineItemEntity[]
  notes: string | null
}

export type SalesInvoiceStatus =
  | 'Borrador'
  | 'Emitida'
  | 'Pendiente'
  | 'Parcial'
  | 'Pagada'
  | 'Vencida'
  | 'Cancelada'

export type SalesInvoiceBillingMode = 'Fiscal' | 'Interna' | 'Remisión' | 'Anticipo'

export interface SalesInvoiceEntity extends TenantScopedEntity {
  folio: string
  orderId: string | null
  orderFolio: string | null
  clientId: string | null
  clientName: string
  issueDate: string
  dueDate: string
  status: SalesInvoiceStatus
  billingMode: SalesInvoiceBillingMode
  cfdiUuid: string | null
  currency: string
  exchangeRate: number
  subtotal: number
  taxAmount: number
  total: number
  paidAmount: number
  paymentMethod: string
  items: SalesLineItemEntity[]
  notes: string | null
}

export interface CustomerReturnLineItemEntity {
  id?: string
  sku?: string | null
  name: string
  quantity: number
  unitAmount: number
  taxRate: number
  unitOfMeasure?: string
  subtotal: number
  taxAmount: number
  total: number
  condition?: string
  disposition?: string
}

export interface CustomerReturnWorkflowHistoryEntryEntity {
  id: string
  timestampIso: string
  fromStatus?: string
  toStatus: string
  actor: string
  action: 'created' | 'transition' | 'approval_requested' | 'approved' | 'approval_rejected'
  note?: string
}

export type CustomerReturnStatus =
  | 'Solicitada'
  | 'En tránsito a almacén'
  | 'Recibida en almacén'
  | 'Nota de crédito emitida'
  | 'Rechazada'

export interface CustomerReturnEntity extends TenantScopedEntity {
  folio: string
  returnDate: string
  orderId: string | null
  orderFolio: string | null
  invoiceId: string | null
  invoiceFolio: string | null
  clientId: string | null
  clientName: string
  warehouseId: string | null
  warehouseName: string | null
  reason: string
  resolution: string
  status: CustomerReturnStatus
  currency: string
  subtotal: number
  taxTotal: number
  totalRefund: number
  creditNoteFolio: string | null
  items: CustomerReturnLineItemEntity[]
  workflowHistory: CustomerReturnWorkflowHistoryEntryEntity[]
  approvalStatus: 'not_required' | 'pending' | 'approved' | 'rejected'
  pendingTargetStatus: CustomerReturnStatus | null
  inventoryApplied: boolean
  financeApplied: boolean
  notes: string | null
  createdBy: string
}

export interface SubsidiaryEntity extends TenantScopedEntity {
  code: string
  legalName: string
  tradeName: string
  taxId: string
  country: string
  currency: string
  status: 'Activa' | 'Inactiva'
  isHeadquarters: boolean
  linkedDepartmentIds: string[]
  linkedLocationIds: string[]
}

export interface DepartmentEntity extends TenantScopedEntity {
  code: string
  name: string
  costCenter: string
  leader: string
  subsidiaryId?: string | null
  locationId?: string | null
  status: 'Activo' | 'Inactivo'
}

export interface LocationEntity extends TenantScopedEntity {
  code: string
  name: string
  type: 'Oficina' | 'Sucursal' | 'Almacén' | 'Centro de distribución'
  city: string
  state: string
  address: string
  subsidiaryId?: string | null
  status: 'Activa' | 'Inactiva'
}

export interface ReturnWorkflowStepRuleEntity {
  status: string
  enabled: boolean
  isFinalState: boolean
  requiresApproval: boolean
  approverRole: string
  approvalThresholdAmount: number
  requireNotesOnEntry: boolean
  requireDocumentRefOnEntry?: boolean
  allowedNextStatuses: string[]
}

export interface ReturnWorkflowEntity extends TenantScopedEntity {
  entityKind: 'customer' | 'supplier'
  initialStatus: string
  preventDeleteAfterSettlement: boolean
  updatedBy: string
  steps: ReturnWorkflowStepRuleEntity[]
}

export interface EmployeeEntity extends TenantScopedEntity {
  employeeCode: string
  fullName: string
  email: string
  phone: string | null
  position: string
  departmentId: string | null
  locationId: string | null
  subsidiaryId: string | null
  status: 'Activo' | 'Inactivo' | 'Vacaciones'
  contractType: string
  paymentFrequency: string
  grossMonthlySalary: number
  rfc: string | null
  curp: string | null
  nss: string | null
}

export interface SupplierBankAccountEntity extends TenantScopedEntity {
  supplierId: string
  alias: string
  bankName: string
  clabe: string | null
  accountNumber: string | null
  currency: string
  defaultReference: string | null
  isDefault: boolean
  bankPackValues: Record<string, unknown> | null
}

export interface PayrollReceiptLineEntity {
  id: string
  employeeId: string
  employeeCode: string
  employeeName: string
  roleTitle: string
  departmentName: string
  bankName?: string
  clabe?: string
  daysWorked: number
  baseGross: number
  bonuses: number
  isrDeduction: number
  imssDeduction: number
  otherDeductions: number
  netPay: number
}

export interface PayrollRunEntity extends TenantScopedEntity {
  folio: string
  periodLabel: string
  frequency: 'Quincenal' | 'Semanal' | 'Mensual' | 'Extraordinaria'
  startDate: string | null
  endDate: string | null
  paymentDate: string
  status: 'Borrador' | 'Aprobada' | 'Pagada'
  paymentMethod: string
  employeesCount: number
  totalGross: number
  totalBonuses: number
  totalDeductions: number
  totalNet: number
  notes: string | null
  receipts: PayrollReceiptLineEntity[]
  bankAccountId: string | null
  expensePolicyId: string | null
}

export type OpportunityStage =
  | 'Prospecto'
  | 'Calificada'
  | 'Propuesta'
  | 'Negociación'
  | 'Ganada'
  | 'Perdida'

export interface OpportunityEntity extends TenantScopedEntity {
  title: string
  clientId: string | null
  company: string
  ownerName: string
  stage: OpportunityStage
  value: number
  currency: string
  probability: number
  expectedCloseDate: string | null
  notes: string | null
}

export interface CrmActivityEntity extends TenantScopedEntity {
  title: string
  relatedEntity: string | null
  clientId: string | null
  opportunityId: string | null
  assignee: string
  dueDate: string
  status: 'Pendiente' | 'Completada' | 'Reprogramada'
  icon: string | null
  tone: string | null
  notes: string | null
}

export type RequisitionStatus = 'Pendiente' | 'Aprobada' | 'Convertida a OC' | 'Rechazada'
export type RequisitionPriority = 'Baja' | 'Normal' | 'Media' | 'Alta' | 'Urgente'

export interface PurchaseRequisitionEntity extends TenantScopedEntity {
  folio: string
  requestDate: string
  requesterName: string
  departmentId: string | null
  departmentName: string | null
  warehouseId: string | null
  warehouseName: string | null
  priority: RequisitionPriority
  status: RequisitionStatus
  neededBy: string | null
  estimatedTotal: number
  currency: string
  linkedPoFolio: string | null
  approvedBy: string | null
  approvedAt: string | null
  items: SalesLineItemEntity[]
  notes: string | null
}

export interface PurchaseOrderLineItemEntity extends SalesLineItemEntity {
  receivedQty?: number
}

export interface PurchaseOrderEntity extends TenantScopedEntity {
  folio: string
  requisitionId: string | null
  supplierId: string | null
  supplierName: string
  warehouseId: string | null
  warehouseName: string | null
  orderDate: string
  expectedDate: string | null
  status: string
  currency: string
  exchangeRate: number
  subtotal: number
  taxAmount: number
  total: number
  items: PurchaseOrderLineItemEntity[]
  notes: string | null
}

export interface PurchaseReceptionLineEntity {
  productId?: string | null
  sku?: string | null
  name: string
  orderedQty: number
  receivedQty: number
  unitCost: number
}

export interface PurchaseReceptionEntity extends TenantScopedEntity {
  folio: string
  purchaseOrderId: string
  purchaseOrderFolio: string | null
  supplierId: string | null
  supplierName: string | null
  warehouseId: string
  warehouseName: string | null
  receivedBy: string
  receivedAt: string
  status: 'Parcial' | 'Completada' | 'Cancelada'
  lines: PurchaseReceptionLineEntity[]
  notes: string | null
}

export type SupplierBillStatus = 'Pendiente' | 'Parcial' | 'Pagada' | 'Vencida' | 'Cancelada'

export interface SupplierBillEntity extends TenantScopedEntity {
  folio: string
  supplierInvoiceRef: string | null
  purchaseOrderId: string | null
  purchaseOrderFolio: string | null
  supplierId: string | null
  supplierName: string
  issueDate: string
  dueDate: string
  status: SupplierBillStatus
  currency: string
  exchangeRate: number
  subtotal: number
  taxAmount: number
  total: number
  paidAmount: number
  paymentMethod: string
  items: SalesLineItemEntity[]
  notes: string | null
}

export type SupplierReturnStatus =
  | 'Borrador'
  | 'Solicitada'
  | 'Autorizada por proveedor'
  | 'Enviada a proveedor'
  | 'Acreditada / compensada'
  | 'Cancelada'

export interface SupplierReturnEntity extends TenantScopedEntity {
  folio: string
  returnDate: string
  purchaseOrderId: string | null
  purchaseOrderFolio: string | null
  billId: string | null
  billFolio: string | null
  supplierId: string | null
  supplierName: string
  warehouseId: string | null
  warehouseName: string | null
  reason: string
  resolution: string
  status: SupplierReturnStatus
  currency: string
  subtotal: number
  taxTotal: number
  totalCredit: number
  creditNoteFolio: string | null
  rmaSupplierCode: string | null
  items: CustomerReturnLineItemEntity[]
  workflowHistory: CustomerReturnWorkflowHistoryEntryEntity[]
  approvalStatus: 'not_required' | 'pending' | 'approved' | 'rejected'
  pendingTargetStatus: SupplierReturnStatus | null
  inventoryApplied: boolean
  financeApplied: boolean
  notes: string | null
  createdBy: string
}

export interface WarehouseEntity extends TenantScopedEntity {
  code: string
  name: string
  locationId: string | null
  locationType: string | null
  city: string | null
  state: string | null
  address: string | null
  capacityPercentage: number
  isDefault: boolean
  active: boolean
  manager: string | null
  status: 'Activo' | 'Inactivo'
}

export interface InventoryItemEntity extends TenantScopedEntity {
  productId: string
  sku: string
  productName: string | null
  category: string | null
  warehouseId: string
  warehouseName: string | null
  stockQuantity: number
  reservedQuantity: number
  inTransitQuantity: number
  minStock: number
  thresholdSource: string
  unitCost: number
  unitOfMeasure: string
  locationBin: string | null
}

export type StockMovementType = 'Entrada' | 'Salida' | 'Transferencia' | 'Ajuste'

export interface StockMovementEntity extends TenantScopedEntity {
  folio: string
  movementDate: string
  productId: string
  sku: string | null
  productName: string | null
  warehouseId: string
  sourceWarehouseName: string | null
  targetWarehouseId: string | null
  targetWarehouseName: string | null
  movementType: StockMovementType
  quantity: number
  referenceDoc: string | null
  reason: string | null
  notes: string | null
  actorName: string
}

export interface InventoryTransferItemEntity {
  id: string
  inventoryItemId?: string | null
  productId: string
  sku: string
  name: string
  unitOfMeasure: string
  quantity: number
  unitCost: number
  sourceBin: string | null
  targetBin: string | null
}

export type InventoryTransferStatus = 'Solicitado' | 'En tránsito' | 'Completado' | 'Cancelado'

export interface InventoryTransferEntity extends TenantScopedEntity {
  folio: string
  transferDate: string
  expectedArrival: string | null
  completedDate: string | null
  fromWarehouseId: string
  sourceWarehouseName: string | null
  toWarehouseId: string
  targetWarehouseName: string | null
  status: InventoryTransferStatus
  transferMode: string
  carrierOrMethod: string
  responsibleUser: string
  totalUnits: number
  totalValue: number
  items: InventoryTransferItemEntity[]
  notes: string | null
}

export type ShipmentStatus = 'Preparando' | 'En ruta' | 'Entregado' | 'Devuelto'

export interface ShipmentEntity extends TenantScopedEntity {
  folio: string
  orderId: string | null
  orderFolio: string | null
  clientId: string | null
  clientCompany: string | null
  clientName: string | null
  warehouseId: string | null
  warehouseName: string | null
  carrier: string
  trackingNumber: string | null
  status: ShipmentStatus
  shippingDate: string
  estimatedDelivery: string | null
  actualDeliveryDate: string | null
  address: string | null
  packages: number
  notes: string | null
  shippedAt: string | null
  deliveredAt: string | null
}

export interface DatabaseState {
  organizations: CoreOrganizationRecord[]
  users: CoreUserRecord[]
  apiKeys: ExternalApiKeyRecord[]
  roles: RoleDefinitionEntity[]
  clients: ClientEntity[]
  vendors: VendorEntity[]
  supplierBankAccounts: SupplierBankAccountEntity[]
  employees: EmployeeEntity[]
  payrollRuns: PayrollRunEntity[]
  opportunities: OpportunityEntity[]
  crmActivities: CrmActivityEntity[]
  catalogItems: CatalogItemEntity[]
  quotes: QuoteEntity[]
  orders: SalesOrderEntity[]
  salesInvoices: SalesInvoiceEntity[]
  customerReturns: CustomerReturnEntity[]
  purchaseRequisitions: PurchaseRequisitionEntity[]
  purchaseOrders: PurchaseOrderEntity[]
  purchaseReceptions: PurchaseReceptionEntity[]
  supplierBills: SupplierBillEntity[]
  supplierReturns: SupplierReturnEntity[]
  warehouses: WarehouseEntity[]
  inventoryItems: InventoryItemEntity[]
  stockMovements: StockMovementEntity[]
  transfers: InventoryTransferEntity[]
  shipments: ShipmentEntity[]
  subsidiaries: SubsidiaryEntity[]
  departments: DepartmentEntity[]
  locations: LocationEntity[]
  returnWorkflows: ReturnWorkflowEntity[]
  externalMappings: ExternalIdMappingRecord[]
  auditLogs: AuditLogRecord[]
  folioSequences: Record<string, number>
}

const DATA_DIR = path.resolve(import.meta.dirname, '../../.data')
const DB_FILE_PATH = path.resolve(DATA_DIR, 'aes-nexus-db.json')

export function createDefaultReturnWorkflows(
  organizationId: string,
  now = new Date().toISOString()
): ReturnWorkflowEntity[] {
  return [
    {
      id: organizationId === DEFAULT_ORG_ID ? 'f1a00001-0000-4000-8000-000000000001' : crypto.randomUUID(),
      organizationId,
      entityKind: 'customer',
      initialStatus: 'Solicitada',
      preventDeleteAfterSettlement: true,
      updatedBy: 'Sistema (Estándar)',
      steps: [
        {
          status: 'Solicitada',
          enabled: true,
          isFinalState: false,
          requiresApproval: false,
          approverRole: 'Cualquier editor',
          approvalThresholdAmount: 0,
          requireNotesOnEntry: false,
          allowedNextStatuses: ['En tránsito a almacén', 'Recibida en almacén', 'Rechazada'],
        },
        {
          status: 'En tránsito a almacén',
          enabled: true,
          isFinalState: false,
          requiresApproval: false,
          approverRole: 'Operaciones',
          approvalThresholdAmount: 0,
          requireNotesOnEntry: false,
          allowedNextStatuses: ['Recibida en almacén', 'Rechazada'],
        },
        {
          status: 'Recibida en almacén',
          enabled: true,
          isFinalState: false,
          requiresApproval: false,
          approverRole: 'Operaciones',
          approvalThresholdAmount: 0,
          requireNotesOnEntry: false,
          allowedNextStatuses: ['Nota de crédito emitida', 'Rechazada'],
        },
        {
          status: 'Nota de crédito emitida',
          enabled: true,
          isFinalState: true,
          requiresApproval: true,
          approverRole: 'Finanzas',
          approvalThresholdAmount: 0,
          requireNotesOnEntry: false,
          allowedNextStatuses: [],
        },
        {
          status: 'Rechazada',
          enabled: true,
          isFinalState: true,
          requiresApproval: true,
          approverRole: 'Administrador',
          approvalThresholdAmount: 0,
          requireNotesOnEntry: true,
          allowedNextStatuses: [],
        },
      ],
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: organizationId === DEFAULT_ORG_ID ? 'f1a00001-0000-4000-8000-000000000002' : crypto.randomUUID(),
      organizationId,
      entityKind: 'supplier',
      initialStatus: 'Borrador',
      preventDeleteAfterSettlement: true,
      updatedBy: 'Sistema (Estándar)',
      steps: [
        {
          status: 'Borrador',
          enabled: true,
          isFinalState: false,
          requiresApproval: false,
          approverRole: 'Cualquier editor',
          approvalThresholdAmount: 0,
          requireNotesOnEntry: false,
          requireDocumentRefOnEntry: false,
          allowedNextStatuses: ['Autorizada por proveedor', 'Enviada a proveedor', 'Cancelada'],
        },
        {
          status: 'Autorizada por proveedor',
          enabled: true,
          isFinalState: false,
          requiresApproval: false,
          approverRole: 'Operaciones',
          approvalThresholdAmount: 0,
          requireNotesOnEntry: false,
          requireDocumentRefOnEntry: false,
          allowedNextStatuses: ['Enviada a proveedor', 'Cancelada'],
        },
        {
          status: 'Enviada a proveedor',
          enabled: true,
          isFinalState: false,
          requiresApproval: false,
          approverRole: 'Operaciones',
          approvalThresholdAmount: 0,
          requireNotesOnEntry: false,
          requireDocumentRefOnEntry: false,
          allowedNextStatuses: ['Acreditada / compensada', 'Cancelada'],
        },
        {
          status: 'Acreditada / compensada',
          enabled: true,
          isFinalState: true,
          requiresApproval: true,
          approverRole: 'Finanzas',
          approvalThresholdAmount: 0,
          requireNotesOnEntry: false,
          requireDocumentRefOnEntry: false,
          allowedNextStatuses: [],
        },
        {
          status: 'Cancelada',
          enabled: true,
          isFinalState: true,
          requiresApproval: true,
          approverRole: 'Administrador',
          approvalThresholdAmount: 0,
          requireNotesOnEntry: true,
          requireDocumentRefOnEntry: false,
          allowedNextStatuses: [],
        },
      ],
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
  ]
}

function createInitialSeed(): DatabaseState {
  const now = new Date().toISOString()
  return {
    organizations: [
      {
        id: DEFAULT_ORG_ID,
        slug: 'brujula-estudio',
        name: 'Brújula Estudio S.A. de C.V.',
        status: 'active',
        planTier: 'Enterprise',
        reportingCurrency: 'MXN',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    users: [],
    apiKeys: [],
    roles: [
      {
        id: 'Administrador',
        organizationId: DEFAULT_ORG_ID,
        name: 'Administrador General',
        description: 'Control total del espacio de trabajo, configuración y módulos.',
        builtInKey: 'admin',
        forApiIntegration: false,
        sectionPermissions: {
          CRM: { Resumen: 'full', Clientes: 'full', Proveedores: 'full', Empleados: 'full', Nómina: 'full', Oportunidades: 'full', Actividades: 'full' },
          Ventas: { Catálogo: 'full', Cotizaciones: 'full', Pedidos: 'full', Facturas: 'full', Devoluciones: 'full', Resumen: 'full' },
          Compras: { Resumen: 'full', Requisiciones: 'full', 'Órdenes de compra': 'full', Recepciones: 'full', Facturas: 'full', Devoluciones: 'full' },
          Operaciones: { Inventario: 'full', Traslados: 'full', Compras: 'full', Entregas: 'full', Resumen: 'full' },
          Finanzas: { Cobros: 'full', Pagos: 'full', 'Pagos Bancarios': 'full', 'Cuentas contables': 'full', Resumen: 'full' },
          Gastos: { 'Resumen y control': 'full', 'Registro y pólizas': 'full', 'Presupuestos y alertas': 'full', 'Gastos recurrentes': 'full' },
          Reportes: { 'Resumen ejecutivo': 'full', 'Estado de Resultados': 'full', 'Finanzas y Tesorería': 'full', 'CxP y Pagos EBP': 'full', 'Ventas y CxC': 'full', 'Compras e Inventario': 'full', 'Nómina y RRHH': 'full' },
          Administración: { Subsidiarias: 'full', Departamentos: 'full', Ubicaciones: 'full', 'Flujos de devoluciones': 'full', Resumen: 'full', 'Historial de Auditoría': 'full' },
          Configuración: { General: 'full', Organización: 'full', 'Idioma y región': 'full', Usuarios: 'full', 'Roles y permisos': 'full', Seguridad: 'full', Apariencia: 'full', Notificaciones: 'full', 'Umbrales de stock': 'full', Auditoría: 'full', Integraciones: 'full', 'Plan y facturación': 'full' },
        },
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'Operaciones',
        organizationId: DEFAULT_ORG_ID,
        name: 'Gerencia de Operaciones',
        description: 'Gestión de inventario, almacenes, compras y entregas.',
        builtInKey: 'ops',
        forApiIntegration: false,
        sectionPermissions: {
          CRM: { Proveedores: 'view' },
          Compras: { Resumen: 'view', Requisiciones: 'create', 'Órdenes de compra': 'edit', Recepciones: 'edit', Facturas: 'view', Devoluciones: 'edit' },
          Operaciones: { Inventario: 'edit', Traslados: 'edit', Compras: 'view', Entregas: 'edit', Resumen: 'view' },
        },
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'Ventas',
        organizationId: DEFAULT_ORG_ID,
        name: 'Equipo Comercial & Ventas',
        description: 'Gestión de clientes, catálogo, cotizaciones y pedidos.',
        builtInKey: 'sales',
        forApiIntegration: false,
        sectionPermissions: {
          CRM: { Resumen: 'view', Clientes: 'edit', Proveedores: 'view', Oportunidades: 'full', Actividades: 'full' },
          Ventas: { Catálogo: 'view', Cotizaciones: 'full', Pedidos: 'edit', Facturas: 'create', Devoluciones: 'edit', Resumen: 'view' },
        },
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    clients: [
      {
        id: 'c1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        clientCode: 'CLI-001',
        entityType: 'company',
        company: 'Grupo Industrial Regio S.A. de C.V.',
        name: 'Laura Garza Montemayor',
        email: 'laura.garza@regioindustrial.mx',
        phone: '+52 81 8340 1200',
        rfc: 'GIR980412AB1',
        status: 'Activo',
        country: 'MX',
        currency: 'MXN',
        paymentTerms: 'Crédito 30 días',
        city: 'Monterrey',
        state: 'Nuevo León',
        notes: 'Cliente corporativo con entregas programadas mensuales.',
        addresses: [
          {
            street: 'Av. Constitución 1450 Pte.',
            colony: 'Centro',
            city: 'Monterrey',
            state: 'Nuevo León',
            zipCode: '64000',
            country: 'MX',
            isShipping: true,
            isBilling: true,
          },
        ],
        externalId: 'shp_cus_894210',
        externalSource: 'shopify',
        externalSyncedAt: now,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    vendors: [
      {
        id: 'v1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        vendorCode: 'PRV-001',
        entityType: 'company',
        company: 'Logística y Suministros del Norte S.A.',
        name: 'Fernando Saldívar',
        email: 'cxp@logisticadelnorte.mx',
        phone: '+52 81 8122 4400',
        rfc: 'LSN051120XY9',
        category: 'Logística y Hardware',
        status: 'Activo',
        country: 'MX',
        currency: 'MXN',
        paymentTerms: 'Crédito 30 días',
        notes: null,
        addresses: [],
        externalId: 'ERP-PRV-001',
        externalSource: 'contpaqi',
        externalSyncedAt: now,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    supplierBankAccounts: [
      {
        id: 'b1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        supplierId: 'v1a00001-0000-4000-8000-000000000001',
        alias: 'BBVA Operativa Norte',
        bankName: 'BBVA México',
        clabe: '012580001234567892',
        accountNumber: '0123456789',
        currency: 'MXN',
        defaultReference: 'PROVEEDOR-NORTE',
        isDefault: true,
        bankPackValues: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    employees: [
      {
        id: 'e1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        employeeCode: 'EMP-001',
        fullName: 'Andrea Morales Escala',
        email: 'andrea.morales@brujula.mx',
        phone: '+52 81 8000 1001',
        position: 'Dirección de Operaciones',
        departmentId: 'd1a00001-0000-4000-8000-000000000001',
        locationId: 'l1a00001-0000-4000-8000-000000000001',
        subsidiaryId: 's1a00001-0000-4000-8000-000000000001',
        status: 'Activo',
        contractType: 'Tiempo indeterminado',
        paymentFrequency: 'Quincenal',
        grossMonthlySalary: 48000,
        rfc: 'MOEA880512HT1',
        curp: null,
        nss: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    payrollRuns: [],
    opportunities: [
      {
        id: '01a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        title: 'Expansión TPV Sucursales Norte',
        clientId: 'c1a00001-0000-4000-8000-000000000001',
        company: 'Grupo Industrial Regio S.A. de C.V.',
        ownerName: 'Laura Garza Montemayor',
        stage: 'Propuesta',
        value: 68500,
        currency: 'MXN',
        probability: 65,
        expectedCloseDate: '2026-12-15',
        notes: 'Propuesta anual de equipamiento y soporte.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: '01a00001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        title: 'Renovación Licencias Almacén',
        clientId: null,
        company: 'Taller Norte',
        ownerName: 'Diego Fernández',
        stage: 'Negociación',
        value: 42300,
        currency: 'MXN',
        probability: 80,
        expectedCloseDate: '2026-12-08',
        notes: 'Validando condiciones de crédito a 15 días.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    crmActivities: [
      {
        id: 'a1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        title: 'Enviar propuesta comercial TPV',
        relatedEntity: 'Grupo Industrial Regio S.A. de C.V.',
        clientId: 'c1a00001-0000-4000-8000-000000000001',
        opportunityId: '01a00001-0000-4000-8000-000000000001',
        assignee: 'Andrea Morales Escala',
        dueDate: '2026-12-01T10:30:00.000Z',
        status: 'Pendiente',
        icon: 'send',
        tone: 'blue',
        notes: 'Incluir desglose de hardware y tiempos de entrega.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'a1a00001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        title: 'Llamada de seguimiento comercial',
        relatedEntity: 'Taller Norte',
        clientId: null,
        opportunityId: '01a00001-0000-4000-8000-000000000002',
        assignee: 'Carlos Herrera',
        dueDate: '2026-12-02T13:00:00.000Z',
        status: 'Pendiente',
        icon: 'phone',
        tone: 'amber',
        notes: 'Confirmar aprobación de presupuesto.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    catalogItems: [
      {
        id: 'p1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        sku: 'HW-POS-100',
        name: 'Terminal Punto de Venta Pro X1',
        itemType: 'Producto',
        category: 'Hardware',
        unit: 'Pieza',
        unitPrice: 12500,
        costPrice: 8200,
        taxRate: 16,
        currency: 'MXN',
        billingModel: 'Único',
        status: 'Activo',
        trackInventory: true,
        description: 'Terminal táctil industrial con impresora térmica integrada.',
        externalId: 'shp_prod_4410',
        externalSource: 'shopify',
        externalSyncedAt: now,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    quotes: [],
    orders: [
      {
        id: 'd2a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'PED-2026-001',
        quoteId: null,
        clientId: 'c1a00001-0000-4000-8000-000000000001',
        clientName: 'Grupo Industrial Regio S.A. de C.V.',
        orderDate: '2026-11-03',
        deliveryDate: '2026-11-10',
        status: 'Entregado',
        currency: 'MXN',
        exchangeRate: 1,
        subtotal: 37500,
        taxAmount: 6000,
        total: 43500,
        items: [
          {
            productId: 'p1a00001-0000-4000-8000-000000000001',
            sku: 'HW-POS-100',
            name: 'Terminal Punto de Venta Pro X1',
            quantity: 3,
            unitPrice: 12500,
            discountPct: 0,
            taxRate: 16,
            lineSubtotal: 37500,
            lineTax: 6000,
            lineTotal: 43500,
          },
        ],
        notes: 'Pedido inicial entregado en planta Monterrey.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    salesInvoices: [
      {
        id: 'f2a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'FAC-2026-001',
        orderId: 'd2a00001-0000-4000-8000-000000000001',
        orderFolio: 'PED-2026-001',
        clientId: 'c1a00001-0000-4000-8000-000000000001',
        clientName: 'Grupo Industrial Regio S.A. de C.V.',
        issueDate: '2026-11-03',
        dueDate: '2026-12-03',
        status: 'Emitida',
        billingMode: 'Fiscal',
        cfdiUuid: null,
        currency: 'MXN',
        exchangeRate: 1,
        subtotal: 37500,
        taxAmount: 6000,
        total: 43500,
        paidAmount: 0,
        paymentMethod: 'Transferencia SPEI',
        items: [
          {
            productId: 'p1a00001-0000-4000-8000-000000000001',
            sku: 'HW-POS-100',
            name: 'Terminal Punto de Venta Pro X1',
            quantity: 3,
            unitPrice: 12500,
            discountPct: 0,
            taxRate: 16,
            lineSubtotal: 37500,
            lineTax: 6000,
            lineTotal: 43500,
          },
        ],
        notes: 'Factura emitida contra pedido PED-2026-001.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    customerReturns: [],
    purchaseRequisitions: [
      {
        id: 'r2a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'REQ-2026-001',
        requestDate: '2026-11-01',
        requesterName: 'Andrea Morales Escala',
        departmentId: 'd1a00001-0000-4000-8000-000000000001',
        departmentName: 'Dirección y Administración',
        warehouseId: 'w1a00001-0000-4000-8000-000000000001',
        warehouseName: 'Almacén Central Monterrey',
        priority: 'Alta',
        status: 'Convertida a OC',
        neededBy: '2026-11-10',
        estimatedTotal: 41000,
        currency: 'MXN',
        linkedPoFolio: 'OC-2026-001',
        approvedBy: 'Andrea Morales Escala',
        approvedAt: now,
        items: [
          {
            productId: 'p1a00001-0000-4000-8000-000000000001',
            sku: 'HW-POS-100',
            name: 'Terminal Punto de Venta Pro X1',
            quantity: 5,
            unitPrice: 8200,
            discountPct: 0,
            taxRate: 16,
            lineSubtotal: 41000,
            lineTax: 6560,
            lineTotal: 47560,
          },
        ],
        notes: 'Reposición inicial de hardware POS para almacén central.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    purchaseOrders: [
      {
        id: 'o2a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'OC-2026-001',
        requisitionId: 'r2a00001-0000-4000-8000-000000000001',
        supplierId: 'v1a00001-0000-4000-8000-000000000001',
        supplierName: 'Logística y Suministros del Norte S.A.',
        warehouseId: 'w1a00001-0000-4000-8000-000000000001',
        warehouseName: 'Almacén Central Monterrey',
        orderDate: '2026-11-02',
        expectedDate: '2026-11-08',
        status: 'Recibida',
        currency: 'MXN',
        exchangeRate: 1,
        subtotal: 41000,
        taxAmount: 6560,
        total: 47560,
        items: [
          {
            productId: 'p1a00001-0000-4000-8000-000000000001',
            sku: 'HW-POS-100',
            name: 'Terminal Punto de Venta Pro X1',
            quantity: 5,
            receivedQty: 5,
            unitPrice: 8200,
            discountPct: 0,
            taxRate: 16,
            lineSubtotal: 41000,
            lineTax: 6560,
            lineTotal: 47560,
          },
        ],
        notes: 'Orden de compra recibida completamente en almacén central.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    purchaseReceptions: [
      {
        id: 'rc200001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'REC-2026-001',
        purchaseOrderId: 'o2a00001-0000-4000-8000-000000000001',
        purchaseOrderFolio: 'OC-2026-001',
        supplierId: 'v1a00001-0000-4000-8000-000000000001',
        supplierName: 'Logística y Suministros del Norte S.A.',
        warehouseId: 'w1a00001-0000-4000-8000-000000000001',
        warehouseName: 'Almacén Central Monterrey',
        receivedBy: 'Andrea Morales Escala',
        receivedAt: '2026-11-08T16:00:00.000Z',
        status: 'Completada',
        lines: [
          {
            productId: 'p1a00001-0000-4000-8000-000000000001',
            sku: 'HW-POS-100',
            name: 'Terminal Punto de Venta Pro X1',
            orderedQty: 5,
            receivedQty: 5,
            unitCost: 8200,
          },
        ],
        notes: 'Recepción completa verificada sin incidencias.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    supplierBills: [
      {
        id: 'fb200001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'FP-2026-001',
        supplierInvoiceRef: 'FAC-PRV-9910',
        purchaseOrderId: 'o2a00001-0000-4000-8000-000000000001',
        purchaseOrderFolio: 'OC-2026-001',
        supplierId: 'v1a00001-0000-4000-8000-000000000001',
        supplierName: 'Logística y Suministros del Norte S.A.',
        issueDate: '2026-11-08',
        dueDate: '2026-12-08',
        status: 'Pendiente',
        currency: 'MXN',
        exchangeRate: 1,
        subtotal: 41000,
        taxAmount: 6560,
        total: 47560,
        paidAmount: 0,
        paymentMethod: 'Transferencia SPEI',
        items: [
          {
            productId: 'p1a00001-0000-4000-8000-000000000001',
            sku: 'HW-POS-100',
            name: 'Terminal Punto de Venta Pro X1',
            quantity: 5,
            unitPrice: 8200,
            discountPct: 0,
            taxRate: 16,
            lineSubtotal: 41000,
            lineTax: 6560,
            lineTotal: 47560,
          },
        ],
        notes: 'Factura de proveedor asociada a OC-2026-001.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    supplierReturns: [],
    warehouses: [
      {
        id: 'w1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        code: 'ALM-CENT',
        name: 'Almacén Central Monterrey',
        locationId: 'l1a00001-0000-4000-8000-000000000001',
        locationType: 'Almacén / Bodega',
        city: 'Monterrey',
        state: 'Nuevo León',
        address: 'Av. Ignacio Morones Prieto 2110, Centro',
        capacityPercentage: 64,
        isDefault: true,
        active: true,
        manager: 'Gerencia de Operaciones',
        status: 'Activo',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'w1a00001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        code: 'ALM-CDMX',
        name: 'Almacén Central Vallejo',
        locationId: null,
        locationType: 'Almacén / Bodega',
        city: 'Ciudad de México',
        state: 'CDMX',
        address: 'Calz. Vallejo 1020, Bodega 4, Azcapotzalco',
        capacityPercentage: 72,
        isDefault: false,
        active: true,
        manager: 'Andrea Morales Escala',
        status: 'Activo',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    inventoryItems: [
      {
        id: 'i1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        productId: 'p1a00001-0000-4000-8000-000000000001',
        sku: 'HW-POS-100',
        productName: 'Terminal Punto de Venta Pro X1',
        category: 'Hardware',
        warehouseId: 'w1a00001-0000-4000-8000-000000000001',
        warehouseName: 'Almacén Central Monterrey',
        stockQuantity: 28,
        reservedQuantity: 4,
        inTransitQuantity: 0,
        minStock: 10,
        thresholdSource: 'sku',
        unitCost: 8200,
        unitOfMeasure: 'Pieza',
        locationBin: 'Rack A-01',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    stockMovements: [
      {
        id: 'mv200001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'MOV-2026-001',
        movementDate: '2026-11-08T16:00:00.000Z',
        productId: 'p1a00001-0000-4000-8000-000000000001',
        sku: 'HW-POS-100',
        productName: 'Terminal Punto de Venta Pro X1',
        warehouseId: 'w1a00001-0000-4000-8000-000000000001',
        sourceWarehouseName: 'Almacén Central Monterrey',
        targetWarehouseId: null,
        targetWarehouseName: null,
        movementType: 'Entrada',
        quantity: 5,
        referenceDoc: 'REC-2026-001',
        reason: 'Recepción de orden de compra OC-2026-001',
        notes: 'Ingreso a inventario sin incidencias.',
        actorName: 'Andrea Morales Escala',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    transfers: [
      {
        id: 't2a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'TRF-2026-001',
        transferDate: '2026-11-04',
        expectedArrival: '2026-11-05',
        completedDate: '2026-11-05',
        fromWarehouseId: 'w1a00001-0000-4000-8000-000000000001',
        sourceWarehouseName: 'Almacén Central Monterrey',
        toWarehouseId: 'w1a00001-0000-4000-8000-000000000002',
        targetWarehouseName: 'Almacén Central Vallejo',
        status: 'Completado',
        transferMode: 'Inmediato',
        carrierOrMethod: 'Mensajería interna',
        responsibleUser: 'Andrea Morales Escala',
        totalUnits: 2,
        totalValue: 16400,
        items: [
          {
            id: 'trfi-seed-1',
            inventoryItemId: 'i1a00001-0000-4000-8000-000000000001',
            productId: 'p1a00001-0000-4000-8000-000000000001',
            sku: 'HW-POS-100',
            name: 'Terminal Punto de Venta Pro X1',
            unitOfMeasure: 'Pieza',
            quantity: 2,
            unitCost: 8200,
            sourceBin: 'Rack A-01',
            targetBin: 'Recepción CDMX',
          },
        ],
        notes: 'Rebalanceo inicial de hardware POS entre Monterrey y CDMX.',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    shipments: [
      {
        id: 'sh200001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'DESP-2026-001',
        orderId: null,
        orderFolio: 'PED-2026-001',
        clientId: 'c1a00001-0000-4000-8000-000000000001',
        clientCompany: 'Grupo Industrial Regio S.A. de C.V.',
        clientName: 'Laura Garza Montemayor',
        warehouseId: 'w1a00001-0000-4000-8000-000000000001',
        warehouseName: 'Almacén Central Monterrey',
        carrier: 'Logística del Valle',
        trackingNumber: 'LV-MTY-882104',
        status: 'En ruta',
        shippingDate: '2026-11-06',
        estimatedDelivery: '2026-11-10',
        actualDeliveryDate: null,
        address: 'Av. Constitución 1450 Pte., Centro, Monterrey, N.L.',
        packages: 2,
        notes: '2 cajas selladas con hardware POS y documentación de entrega.',
        shippedAt: '2026-11-06T12:00:00.000Z',
        deliveredAt: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    subsidiaries: [
      {
        id: 's1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        code: 'EMP-MX-01',
        legalName: 'Brújula Estudio S.A. de C.V.',
        tradeName: 'Brújula Estudio Matriz',
        taxId: 'BES180524AB1',
        country: 'México',
        currency: 'MXN',
        status: 'Activa',
        isHeadquarters: true,
        linkedDepartmentIds: ['d1a00001-0000-4000-8000-000000000001'],
        linkedLocationIds: ['l1a00001-0000-4000-8000-000000000001'],
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    departments: [
      {
        id: 'd1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        code: 'DEP-DIR',
        name: 'Dirección y Administración',
        costCenter: 'CC-100',
        leader: 'Andrea Morales Escala',
        status: 'Activo',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    locations: [
      {
        id: 'l1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        code: 'SUC-MTY',
        name: 'Matriz Monterrey Centro',
        type: 'Sucursal',
        city: 'Monterrey',
        state: 'Nuevo León',
        address: 'Av. Ignacio Morones Prieto 2110',
        subsidiaryId: 's1a00001-0000-4000-8000-000000000001',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    returnWorkflows: createDefaultReturnWorkflows(DEFAULT_ORG_ID, now),
    externalMappings: [
      {
        id: 'm1a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        entityType: 'client',
        entityId: 'c1a00001-0000-4000-8000-000000000001',
        externalSystem: 'shopify',
        externalId: 'shp_cus_894210',
        externalUrl: null,
        syncDirection: 'bidirectional',
        lastSyncedAt: now,
        payloadHash: null,
        metadata: null,
      },
    ],
    auditLogs: [],
    folioSequences: {},
  }
}

let cachedState: DatabaseState | null = null

export function readDb(): DatabaseState {
  if (cachedState) return cachedState
  try {
    if (fs.existsSync(DB_FILE_PATH)) {
      const raw = fs.readFileSync(DB_FILE_PATH, 'utf8')
      const parsed = JSON.parse(raw) as DatabaseState
      const seed = createInitialSeed()
      if (!Array.isArray(parsed.subsidiaries)) {
        parsed.subsidiaries = seed.subsidiaries
      }
      if (!Array.isArray(parsed.employees)) {
        parsed.employees = seed.employees
      }
      if (!Array.isArray(parsed.purchaseOrders)) {
        parsed.purchaseOrders = seed.purchaseOrders
      }
      if (!Array.isArray(parsed.inventoryItems)) {
        parsed.inventoryItems = seed.inventoryItems
      }
      if (!Array.isArray(parsed.supplierBankAccounts)) {
        parsed.supplierBankAccounts = seed.supplierBankAccounts
      }
      if (!Array.isArray(parsed.payrollRuns)) {
        parsed.payrollRuns = seed.payrollRuns
      }
      if (!Array.isArray(parsed.opportunities)) {
        parsed.opportunities = seed.opportunities
      }
      if (!Array.isArray(parsed.crmActivities)) {
        parsed.crmActivities = seed.crmActivities
      }
      if (!Array.isArray(parsed.returnWorkflows)) {
        parsed.returnWorkflows = seed.returnWorkflows
      }
      if (!Array.isArray(parsed.salesInvoices)) {
        parsed.salesInvoices = seed.salesInvoices
      }
      if (!Array.isArray(parsed.customerReturns)) {
        parsed.customerReturns = seed.customerReturns
      }
      if (!Array.isArray(parsed.purchaseRequisitions)) {
        parsed.purchaseRequisitions = seed.purchaseRequisitions
      }
      if (!Array.isArray(parsed.purchaseReceptions)) {
        parsed.purchaseReceptions = seed.purchaseReceptions
      }
      if (!Array.isArray(parsed.supplierBills)) {
        parsed.supplierBills = seed.supplierBills
      }
      if (!Array.isArray(parsed.supplierReturns)) {
        parsed.supplierReturns = seed.supplierReturns
      }
      if (!Array.isArray(parsed.warehouses)) {
        parsed.warehouses = seed.warehouses
      }
      if (!Array.isArray(parsed.stockMovements)) {
        parsed.stockMovements = seed.stockMovements
      }
      if (!Array.isArray(parsed.transfers)) {
        parsed.transfers = seed.transfers
      }
      if (!Array.isArray(parsed.shipments)) {
        parsed.shipments = seed.shipments
      }
      cachedState = parsed
      return cachedState
    }
  } catch {
    // Fallback to initial seed if corrupt
  }
  cachedState = createInitialSeed()
  persistDb(cachedState)
  return cachedState
}

export function persistDb(state: DatabaseState): void {
  cachedState = state
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true })
  }
  const tempPath = path.resolve(DATA_DIR, `aes-nexus-db.${process.pid}.tmp`)
  fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8')
  fs.renameSync(tempPath, DB_FILE_PATH)
}

export function nextFolio(organizationId: string, prefix: string, year = new Date().getUTCFullYear()): string {
  const db = readDb()
  const key = `${organizationId}:${prefix}:${year}`
  const next = (db.folioSequences[key] || 0) + 1
  db.folioSequences[key] = next
  persistDb(db)
  return `${prefix}-${year}-${String(next).padStart(3, '0')}`
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':')
  if (parts.length !== 2) return false
  const [salt, hexHash] = parts
  const expected = Buffer.from(hexHash, 'hex')
  const actual = crypto.scryptSync(password, salt, 64)
  if (expected.length !== actual.length) return false
  return crypto.timingSafeEqual(expected, actual)
}

export function hashSecretSha256(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex')
}

export function paginateArray<T extends Record<string, unknown>>(
  rows: T[],
  query: PaginationQuery,
  requestId: string,
  searchableFields: Array<keyof T>
): { data: T[]; meta: PaginationMeta } {
  const term = query.search.trim().toLowerCase()
  const filtered = rows.filter((row) => {
    if (!query.includeDeleted && row.deletedAt) return false
    if (query.externalSource && row.externalSource !== query.externalSource) return false
    if (query.externalId && row.externalId !== query.externalId) return false
    if (!term) return true
    return searchableFields.some((field) => {
      const val = row[field]
      return typeof val === 'string' && val.toLowerCase().includes(term)
    })
  })

  const sortField = query.sortBy || 'updatedAt'
  const sorted = [...filtered].sort((a, b) => {
    const av = String(a[sortField] ?? '')
    const bv = String(b[sortField] ?? '')
    const cmp = av.localeCompare(bv, 'es', { numeric: true })
    return query.sortDir === 'asc' ? cmp : -cmp
  })

  const totalItems = sorted.length
  const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
  const safePage = Math.min(Math.max(1, query.page), totalPages)
  const offset = (safePage - 1) * query.pageSize
  const data = sorted.slice(offset, offset + query.pageSize)

  return {
    data,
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
