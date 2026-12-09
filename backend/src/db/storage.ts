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
  mfaEnrolled?: boolean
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
  description: string
  environment: 'production' | 'sandbox'
  roleId: string
  keyPrefix: string
  keyHash: string
  status: 'active' | 'paused' | 'revoked'
  webhookCallbackUrl: string
  ipAllowlist: string
  rateLimitPerMin: number
  requestsCount: number
  lastUsedAt: string | null
  recentLogs: Array<Record<string, unknown>>
  externalId: string | null
  externalSource: string | null
  externalSyncedAt: string | null
  createdAt: string
  updatedAt: string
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

export interface SupplierSubsidiaryAssignmentEntity {
  subsidiaryId: string
  isPrimary: boolean
  localTaxId?: string | null
  currency?: string | null
  paymentTerms?: 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días' | null
  notes?: string | null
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
  subsidiaryId?: string | null
  additionalSubsidiaryIds?: string[]
  subsidiaryAssignments?: SupplierSubsidiaryAssignmentEntity[]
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
  parentSubsidiaryId?: string | null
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

export interface EmployeeSubsidiaryAssignmentEntity {
  subsidiaryId: string
  isPrimary: boolean
  assignmentReason: string | null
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
  additionalSubsidiaryIds?: string[]
  subsidiaryAssignments?: EmployeeSubsidiaryAssignmentEntity[]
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
  primarySubsidiaryId?: string | null
  primarySubsidiaryName?: string | null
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
  subsidiaryId?: string | null
  subsidiaryName?: string | null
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

export type ChartAccountType =
  | 'Activo circulante'
  | 'Activo no circulante'
  | 'Pasivo a corto plazo'
  | 'Pasivo a largo plazo'
  | 'Capital contable'
  | 'Ingresos'
  | 'Costos'
  | 'Gastos de operación'
  | 'Gastos financieros'
  | 'Otros ingresos'

export type ChartAccountNature = 'Deudora' | 'Acreedora'

export interface ChartAccountEntity extends TenantScopedEntity {
  code: string
  name: string
  type: ChartAccountType
  nature: ChartAccountNature
  balance: number
  description: string | null
  status: 'Activa' | 'Inactiva'
}

export type BankAccountType = 'Cheques / Operativa' | 'Concentradora' | 'Caja chica'

export interface BankAccountEntity extends TenantScopedEntity {
  code: string | null
  bankName: string
  accountNumber: string
  clabe: string
  balance: number
  currency: string
  type: BankAccountType
  chartAccountId: string | null
  chartAccountCode: string | null
  bankPackValues: Record<string, Record<string, string>>
  isDefault: boolean
  active: boolean
}

export type ReceivableStatus = 'Pendiente' | 'Parcial' | 'Pagada' | 'Vencida' | 'Cancelada'

export interface ReceivableEntity extends TenantScopedEntity {
  folio: string
  invoiceId: string | null
  orderId: string | null
  orderFolio: string | null
  clientId: string | null
  clientCompany: string
  clientName: string
  clientRfc: string | null
  issueDate: string
  dueDate: string
  subtotal: number
  tax: number
  total: number
  paidAmount: number
  balance: number
  status: ReceivableStatus
  currency: string
  exchangeRate: number
  paymentMethod: string
  paymentTerms: string | null
  cfdiUse: string | null
  billingPercentage: number | null
  items: SalesLineItemEntity[]
  notes: string | null
}

export type PayableStatus = 'Pendiente' | 'Parcial' | 'Pagada' | 'Vencida' | 'Cancelada'

export interface PayableEntity extends TenantScopedEntity {
  folio: string
  billId: string | null
  purchaseOrderId: string | null
  purchaseOrderFolio: string | null
  supplierId: string | null
  supplierCompany: string
  supplierContact: string
  issueDate: string
  dueDate: string
  subtotal: number
  tax: number
  total: number
  paidAmount: number
  balance: number
  status: PayableStatus
  currency: string
  exchangeRate: number
  paymentMethod: string
  notes: string | null
}

export type EbpOperationType = 'payroll' | 'vendor_payment' | 'both'
export type EbpChannel = 'same_bank' | 'interbank_spei' | 'mixed'
export type EbpLicenseTier = 'included' | 'promo' | 'paid'

export interface EbpFormatPackEntity extends TenantScopedEntity {
  packCode: string
  version: string
  name: string
  bankName: string
  country: string
  operationType: EbpOperationType
  channel: EbpChannel
  description: string
  companyBankSchema: Array<Record<string, unknown>>
  beneficiaryBankSchema: Array<Record<string, unknown>>
  embeddedCatalogs: Record<string, unknown>
  templateBody: string
  encoding: string
  outputExtension: string
  lineEnding: 'CRLF' | 'LF'
  filenamePattern: string
  supportedCurrencies: string[]
  licenseTier: EbpLicenseTier
  promoBadge: string | null
  priceLabel: string
  installed: boolean
  licenseActive: boolean
  changelog: string | null
  isCustomPack: boolean
}

export type EbpBatchStatus = 'Validado' | 'Archivo generado' | 'Aplicado en banco' | 'Rechazado'

export interface EbpBatchLineBillAllocationEntity {
  billId: string
  billFolio: string
  purchaseOrderFolio?: string | null
  dueDate?: string | null
  currency?: string
  originalBalance?: number
  amountToPay: number
}

export interface EbpBatchLineEntity {
  id: string
  sourceLineId: string
  beneficiaryName: string
  beneficiaryCode: string
  rfc?: string | null
  bankName: string
  clabe: string
  accountNumber?: string | null
  amount: number
  reference: string
  concept: string
  isSameBank: boolean
  customValues: Record<string, string>
  validationErrors: string[]
  included: boolean
  aggregationMode?: 'individual' | 'consolidated'
  selectedBankAccountId?: string | null
  selectedBankAlias?: string | null
  paymentReason?: string | null
  billAllocations?: EbpBatchLineBillAllocationEntity[]
}

export interface EbpBatchEntity extends TenantScopedEntity {
  folio: string
  batchType: 'Nómina' | 'Proveedores'
  aggregationMode: string | null
  packId: string | null
  packCode: string | null
  packName: string
  packVersion: string
  bankAccountId: string
  bankAccountName: string
  currency: string
  sourceRefId: string | null
  sourceFolio: string
  executionDate: string
  operationsCount: number
  totalAmount: number
  status: EbpBatchStatus
  generatedFilename: string
  generatedContent: string
  encoding: string
  lines: EbpBatchLineEntity[]
  appliedAt: string | null
}

export type PaymentTransactionType =
  | 'Cobro de cliente'
  | 'Pago a proveedor'
  | 'Gasto operativo'
  | 'Transferencia'
  | 'Ajuste'

export interface PaymentTransactionEntity extends TenantScopedEntity {
  folio: string
  transactionDate: string
  type: PaymentTransactionType
  entityName: string
  reference: string
  amount: number
  currency: string
  method: string
  bankAccountId: string | null
  accountName: string
  receivableId: string | null
  payableId: string | null
  ebpBatchId: string | null
  notes: string | null
  actorName: string
}

export type ExpenseCategory =
  | 'Arrendamiento'
  | 'Servicios'
  | 'Nómina y honorarios'
  | 'Logística y fletes'
  | 'Software y herramientas'
  | 'Impuestos y derechos'
  | 'Viáticos y representación'
  | 'Comisiones e intereses'

export type CompanyExpenseCategory =
  | 'Gastos administrativos'
  | 'Gastos operativos'
  | 'Gastos financieros'

export type ExpenseNature =
  | 'Administrativo'
  | 'Operativo'
  | 'Financiero'
  | 'Costo de venta'
  | 'Impuestos'

export type ExpenseStatus = 'Pendiente' | 'Aprobado' | 'Pagado' | 'Cancelado'
export type ExpenseRecurrenceFrequency = 'Mensual' | 'Quincenal' | 'Anual'

export interface ExpenseEntity extends TenantScopedEntity {
  folio: string
  expenseDate: string
  category: ExpenseCategory
  companyCategory: CompanyExpenseCategory
  expenseNature: ExpenseNature
  status: ExpenseStatus
  costBehavior: 'Fijo' | 'Variable'
  departmentId: string | null
  departmentName: string | null
  costCenter: string | null
  locationId: string | null
  locationName: string | null
  chartAccountId: string | null
  accountCode: string | null
  accountName: string | null
  bankAccountId: string | null
  bankAccountName: string | null
  description: string
  beneficiary: string
  amount: number
  tax: number
  total: number
  paymentMethod: string
  referenceDoc: string | null
  issuerRfc: string | null
  recordedBy: string
  isRecurring: boolean
  recurrenceId: string | null
  paidAt: string | null
  notes: string | null
}

export interface ExpenseBudgetEntity extends TenantScopedEntity {
  nature: ExpenseNature
  category: ExpenseCategory | null
  departmentId: string | null
  departmentName: string | null
  monthlyLimit: number
  warningThresholdPct: number
  criticalThresholdPct: number
  alertsEnabled: boolean
  active: boolean
}

export interface RecurringExpenseEntity extends TenantScopedEntity {
  title: string
  nature: ExpenseNature
  category: ExpenseCategory
  costBehavior: 'Fijo' | 'Variable'
  beneficiary: string
  description: string
  amount: number
  hasTax: boolean
  paymentMethod: string
  bankAccountId: string | null
  bankAccountName: string
  departmentId: string | null
  departmentName: string
  costCenter: string | null
  locationId: string | null
  locationName: string | null
  chartAccountId: string | null
  accountCode: string | null
  accountName: string | null
  frequency: ExpenseRecurrenceFrequency
  nextRunDate: string
  lastGeneratedDate: string | null
  active: boolean
}

export interface WorkspaceSettingsEntity extends TenantScopedEntity {
  generalSettings: Record<string, unknown>
  organizationSettings: Record<string, unknown>
  localeSettings: Record<string, unknown>
  securitySettings: Record<string, unknown>
  appearanceSettings: Record<string, unknown>
  notificationSettings: Record<string, unknown>
  planSettings: Record<string, unknown>
  marginAlertSettings: Record<string, unknown>
  defaultNewUserRole: string
}

export interface CategoryStockThresholdEntity extends TenantScopedEntity {
  category: string
  minStock: number
  enabled: boolean
  mode: 'inherit_default' | 'override_sku'
  notes: string | null
  isCustom: boolean
}

export interface CommercialIntegrationEntity extends TenantScopedEntity {
  marketplaceId: string
  name: string
  vendor: string
  category: string
  description: string
  enabled: boolean
  environment: 'production' | 'sandbox'
  syncInterval: '5m' | '15m' | '30m' | '1h' | '6h' | '24h' | 'manual'
  endpointLabel: string
  endpointUrl: string
  apiKeyLabel: string
  apiKeyEncrypted: string
  apiSecretLabel: string
  apiSecretHash: string
  secretMask: string
  dataSyncedLabel: string
  lastSyncAt: string | null
  lastSyncStatus: 'idle' | 'success' | 'error'
  recentLogs: Array<Record<string, unknown>>
}

export interface PushSubscriptionEntity extends TenantScopedEntity {
  userId: string | null
  endpoint: string
  p256dh: string
  auth: string
  userAgent: string
  active: boolean
  lastNotifiedAt: string | null
}

export interface NotificationDeliveryLogEntity {
  id: string
  organizationId: string
  channel: 'email' | 'web_push'
  provider: 'resend' | 'web-push'
  eventType: string
  recipient: string
  subject: string
  status: 'sent' | 'failed' | 'unconfigured' | 'skipped'
  providerMessageId: string | null
  errorMessage: string | null
  metadata: Record<string, unknown>
  createdAt: string
}

export interface SupportTicketNoteEntity {
  id: string
  author: string
  date: string
  message: string
}

export interface SupportTicketEntity extends TenantScopedEntity {
  code: string
  subject: string
  moduleName: string
  priority: 'Baja' | 'Media' | 'Alta'
  status: 'Abierto' | 'En revisión' | 'Resuelto'
  requesterName: string
  requesterUserId: string | null
  description: string
  notes: SupportTicketNoteEntity[]
}

export interface AttachmentEntity {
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
  isEncryptedSecret: boolean
  createdBy: string | null
  createdAt: string
}

export interface IdempotencyRecord {
  organizationId: string
  idempotencyKey: string
  requestHash: string
  statusCode: number
  responseBody: unknown
  createdAt: string
  expiresAt: string
}

export interface RefreshTokenRecord {
  id: string
  familyId: string
  userId: string
  tokenHash: string
  expiresAt: string
  revokedAt: string | null
  replacedByTokenId: string | null
  createdAt: string
}

export interface PasswordResetTokenRecord {
  id: string
  userId: string
  codeHash: string
  attempts: number
  maxAttempts: number
  expiresAt: string
  usedAt: string | null
  createdAt: string
}

export interface DatabaseState {
  organizations: CoreOrganizationRecord[]
  users: CoreUserRecord[]
  refreshTokens?: RefreshTokenRecord[]
  passwordResetTokens?: PasswordResetTokenRecord[]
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
  chartAccounts: ChartAccountEntity[]
  bankAccounts: BankAccountEntity[]
  receivables: ReceivableEntity[]
  payables: PayableEntity[]
  ebpFormatPacks: EbpFormatPackEntity[]
  ebpBatches: EbpBatchEntity[]
  paymentTransactions: PaymentTransactionEntity[]
  expenses: ExpenseEntity[]
  expenseBudgets: ExpenseBudgetEntity[]
  recurringExpenses: RecurringExpenseEntity[]
  workspaceSettings: WorkspaceSettingsEntity[]
  categoryStockThresholds: CategoryStockThresholdEntity[]
  commercialIntegrations: CommercialIntegrationEntity[]
  pushSubscriptions: PushSubscriptionEntity[]
  notificationDeliveryLogs: NotificationDeliveryLogEntity[]
  supportTickets: SupportTicketEntity[]
  attachments: AttachmentEntity[]
  subsidiaries: SubsidiaryEntity[]
  departments: DepartmentEntity[]
  locations: LocationEntity[]
  returnWorkflows: ReturnWorkflowEntity[]
  externalMappings: ExternalIdMappingRecord[]
  auditLogs: AuditLogRecord[]
  idempotencyKeys: IdempotencyRecord[]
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
          Configuración: { General: 'full', Organización: 'full', 'Idioma y región': 'full', Monedas: 'full', Usuarios: 'full', 'Roles y permisos': 'full', Seguridad: 'full', Apariencia: 'full', Notificaciones: 'full', 'Umbrales de stock': 'full', Auditoría: 'full', Integraciones: 'full', 'Plan y facturación': 'full' },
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
        id: '1ca00001-0000-4000-8000-000000000001',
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
        supplierId: '1ca00001-0000-4000-8000-000000000001',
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
        locationId: '12a00001-0000-4000-8000-000000000001',
        subsidiaryId: '19a00001-0000-4000-8000-000000000001',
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
        id: '16a00001-0000-4000-8000-000000000001',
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
            productId: '16a00001-0000-4000-8000-000000000001',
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
            productId: '16a00001-0000-4000-8000-000000000001',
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
        id: '17a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'REQ-2026-001',
        requestDate: '2026-11-01',
        requesterName: 'Andrea Morales Escala',
        departmentId: 'd1a00001-0000-4000-8000-000000000001',
        departmentName: 'Dirección y Administración',
        warehouseId: '1da00001-0000-4000-8000-000000000001',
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
            productId: '16a00001-0000-4000-8000-000000000001',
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
        id: '15a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'OC-2026-001',
        requisitionId: '17a00001-0000-4000-8000-000000000001',
        supplierId: '1ca00001-0000-4000-8000-000000000001',
        supplierName: 'Logística y Suministros del Norte S.A.',
        warehouseId: '1da00001-0000-4000-8000-000000000001',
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
            productId: '16a00001-0000-4000-8000-000000000001',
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
        id: '18200001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'REC-2026-001',
        purchaseOrderId: '15a00001-0000-4000-8000-000000000001',
        purchaseOrderFolio: 'OC-2026-001',
        supplierId: '1ca00001-0000-4000-8000-000000000001',
        supplierName: 'Logística y Suministros del Norte S.A.',
        warehouseId: '1da00001-0000-4000-8000-000000000001',
        warehouseName: 'Almacén Central Monterrey',
        receivedBy: 'Andrea Morales Escala',
        receivedAt: '2026-11-08T16:00:00.000Z',
        status: 'Completada',
        lines: [
          {
            productId: '16a00001-0000-4000-8000-000000000001',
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
        purchaseOrderId: '15a00001-0000-4000-8000-000000000001',
        purchaseOrderFolio: 'OC-2026-001',
        supplierId: '1ca00001-0000-4000-8000-000000000001',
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
            productId: '16a00001-0000-4000-8000-000000000001',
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
        id: '1da00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        code: 'ALM-CENT',
        name: 'Almacén Central Monterrey',
        locationId: '12a00001-0000-4000-8000-000000000001',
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
        id: '1da00001-0000-4000-8000-000000000002',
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
        id: '11a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        productId: '16a00001-0000-4000-8000-000000000001',
        sku: 'HW-POS-100',
        productName: 'Terminal Punto de Venta Pro X1',
        category: 'Hardware',
        warehouseId: '1da00001-0000-4000-8000-000000000001',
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
        id: '14200001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'MOV-2026-001',
        movementDate: '2026-11-08T16:00:00.000Z',
        productId: '16a00001-0000-4000-8000-000000000001',
        sku: 'HW-POS-100',
        productName: 'Terminal Punto de Venta Pro X1',
        warehouseId: '1da00001-0000-4000-8000-000000000001',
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
        id: '1ba00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'TRF-2026-001',
        transferDate: '2026-11-04',
        expectedArrival: '2026-11-05',
        completedDate: '2026-11-05',
        fromWarehouseId: '1da00001-0000-4000-8000-000000000001',
        sourceWarehouseName: 'Almacén Central Monterrey',
        toWarehouseId: '1da00001-0000-4000-8000-000000000002',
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
            inventoryItemId: '11a00001-0000-4000-8000-000000000001',
            productId: '16a00001-0000-4000-8000-000000000001',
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
        id: '1a200001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'DESP-2026-001',
        orderId: null,
        orderFolio: 'PED-2026-001',
        clientId: 'c1a00001-0000-4000-8000-000000000001',
        clientCompany: 'Grupo Industrial Regio S.A. de C.V.',
        clientName: 'Laura Garza Montemayor',
        warehouseId: '1da00001-0000-4000-8000-000000000001',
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
    chartAccounts: [
      {
        id: 'f1000001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        code: '1001-001',
        name: 'Caja general y fondos fijos',
        type: 'Activo circulante',
        nature: 'Deudora',
        balance: 19300,
        description: 'Efectivo disponible en caja chica para gastos menores de almacén.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        code: '1002-001',
        name: 'BBVA México · Cuenta operativa',
        type: 'Activo circulante',
        nature: 'Deudora',
        balance: 512400,
        description: 'Cuenta de cheques principal para dispersión de pagos y nómina.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000003',
        organizationId: DEFAULT_ORG_ID,
        code: '1002-002',
        name: 'Banorte · Cuenta concentradora',
        type: 'Activo circulante',
        nature: 'Deudora',
        balance: 310800,
        description: 'Recepción de pagos SPEI y liquidaciones con tarjeta de clientes.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000004',
        organizationId: DEFAULT_ORG_ID,
        code: '1005-001',
        name: 'Clientes nacionales por cobrar',
        type: 'Activo circulante',
        nature: 'Deudora',
        balance: 131565,
        description: 'Cuentas por cobrar derivadas de facturas comerciales emitidas.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000005',
        organizationId: DEFAULT_ORG_ID,
        code: '1150-001',
        name: 'Inventario de mercancías en almacén',
        type: 'Activo circulante',
        nature: 'Deudora',
        balance: 325180,
        description: 'Valuación al costo de productos almacenados.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000006',
        organizationId: DEFAULT_ORG_ID,
        code: '2001-001',
        name: 'Proveedores nacionales por pagar',
        type: 'Pasivo a corto plazo',
        nature: 'Acreedora',
        balance: 246956,
        description: 'Obligaciones contraídas por adquisición de inventario e insumos.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000007',
        organizationId: DEFAULT_ORG_ID,
        code: '2005-001',
        name: 'Impuestos y retenciones por pagar',
        type: 'Pasivo a corto plazo',
        nature: 'Acreedora',
        balance: 38420,
        description: 'IVA trasladado cobrado y retenciones fiscales.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000008',
        organizationId: DEFAULT_ORG_ID,
        code: '3001-001',
        name: 'Capital social aportado',
        type: 'Capital contable',
        nature: 'Acreedora',
        balance: 1013869,
        description: 'Aportaciones de socios formalizadas en acta constitutiva.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000009',
        organizationId: DEFAULT_ORG_ID,
        code: '4001-001',
        name: 'Ingresos por venta de productos',
        type: 'Ingresos',
        nature: 'Acreedora',
        balance: 784500,
        description: 'Ventas brutas facturadas en catálogo.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000010',
        organizationId: DEFAULT_ORG_ID,
        code: '5001-001',
        name: 'Costo de ventas de mercancías',
        type: 'Costos',
        nature: 'Deudora',
        balance: 412000,
        description: 'Costo directo de adquisición de productos vendidos.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000011',
        organizationId: DEFAULT_ORG_ID,
        code: '6002-001',
        name: 'Sueldos, nómina y honorarios asimilados',
        type: 'Gastos de operación',
        nature: 'Deudora',
        balance: 115000,
        description: 'Retribución de equipo de operaciones, ventas y administración.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f1000001-0000-4000-8000-000000000012',
        organizationId: DEFAULT_ORG_ID,
        code: '7001-001',
        name: 'Comisiones bancarias e intereses financieros',
        type: 'Gastos financieros',
        nature: 'Deudora',
        balance: 9706,
        description: 'Comisiones SPEI e intereses bancarios.',
        status: 'Activa',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    bankAccounts: [
      {
        id: 'f2000001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        code: 'BNK-001',
        bankName: 'BBVA México',
        accountNumber: '**** 4920',
        clabe: '012180004920192848',
        balance: 512400,
        currency: 'MXN',
        type: 'Cheques / Operativa',
        chartAccountId: 'f1000001-0000-4000-8000-000000000002',
        chartAccountCode: '1002-001',
        bankPackValues: {
          pack_bbva_netcash_nomina: {
            emisoraCode: '00048219',
            contractNumber: '98210455',
            serviceType: 'NOM',
          },
        },
        isDefault: true,
        active: true,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f2000001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        code: 'BNK-002',
        bankName: 'Banorte',
        accountNumber: '**** 8812',
        clabe: '072180008812049181',
        balance: 310800,
        currency: 'MXN',
        type: 'Concentradora',
        chartAccountId: 'f1000001-0000-4000-8000-000000000003',
        chartAccountCode: '1002-002',
        bankPackValues: {
          pack_banorte_bem_pagos: {
            companyId: '008812',
            originAccount11: '0881204918',
          },
        },
        isDefault: false,
        active: true,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f2000001-0000-4000-8000-000000000003',
        organizationId: DEFAULT_ORG_ID,
        code: 'BNK-003',
        bankName: 'Caja Operativa Vallejo',
        accountNumber: 'Efectivo',
        clabe: 'N/A',
        balance: 19300,
        currency: 'MXN',
        type: 'Caja chica',
        chartAccountId: 'f1000001-0000-4000-8000-000000000001',
        chartAccountCode: '1001-001',
        bankPackValues: {},
        isDefault: false,
        active: true,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    receivables: [
      {
        id: 'f3000001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'FAC-2026-001',
        invoiceId: 'f2a00001-0000-4000-8000-000000000001',
        orderId: 'd2a00001-0000-4000-8000-000000000001',
        orderFolio: 'PED-2026-001',
        clientId: 'c1a00001-0000-4000-8000-000000000001',
        clientCompany: 'Estudio Nómada',
        clientName: 'Sofía Ramírez',
        clientRfc: 'ENO190412TK8',
        issueDate: '2026-11-01',
        dueDate: '2026-11-16',
        subtotal: 51870,
        tax: 8299,
        total: 60169,
        paidAmount: 0,
        balance: 60169,
        status: 'Pendiente',
        currency: 'MXN',
        exchangeRate: 1,
        paymentMethod: 'Transferencia SPEI',
        paymentTerms: 'Crédito 15 días',
        cfdiUse: 'G03',
        billingPercentage: 100,
        items: [],
        notes: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f3000001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        folio: 'FAC-2026-002',
        invoiceId: null,
        orderId: null,
        orderFolio: 'PED-2026-002',
        clientId: null,
        clientCompany: 'Casa Oliva',
        clientName: 'Valentina Ruiz',
        clientRfc: 'COL180905M12',
        issueDate: '2026-10-26',
        dueDate: '2026-11-10',
        subtotal: 48600,
        tax: 7776,
        total: 56376,
        paidAmount: 25000,
        balance: 31376,
        status: 'Parcial',
        currency: 'MXN',
        exchangeRate: 1,
        paymentMethod: 'Transferencia SPEI',
        paymentTerms: 'Crédito 15 días',
        cfdiUse: 'G01',
        billingPercentage: 100,
        items: [],
        notes: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f3000001-0000-4000-8000-000000000003',
        organizationId: DEFAULT_ORG_ID,
        folio: 'FAC-2026-003',
        invoiceId: null,
        orderId: null,
        orderFolio: 'PED-2026-003',
        clientId: null,
        clientCompany: 'Lumen Studio',
        clientName: 'Mateo Cruz',
        clientRfc: 'LST210314R77',
        issueDate: '2026-10-15',
        dueDate: '2026-10-30',
        subtotal: 34500,
        tax: 5520,
        total: 40020,
        paidAmount: 0,
        balance: 40020,
        status: 'Vencida',
        currency: 'MXN',
        exchangeRate: 1,
        paymentMethod: 'Transferencia SPEI',
        paymentTerms: 'Crédito 15 días',
        cfdiUse: 'G03',
        billingPercentage: 100,
        items: [],
        notes: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    payables: [
      {
        id: 'f4000001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'CXP-2026-001',
        billId: 'fb200001-0000-4000-8000-000000000001',
        purchaseOrderId: '15a00001-0000-4000-8000-000000000001',
        purchaseOrderFolio: 'OC-2026-001',
        supplierId: '1ca00001-0000-4000-8000-000000000001',
        supplierCompany: 'Atlas Comercial',
        supplierContact: 'contacto@atlascomercial.mx',
        issueDate: '2026-10-28',
        dueDate: '2026-11-12',
        subtotal: 172800,
        tax: 27648,
        total: 200448,
        paidAmount: 100000,
        balance: 100448,
        status: 'Parcial',
        currency: 'MXN',
        exchangeRate: 1,
        paymentMethod: 'Transferencia SPEI',
        notes: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f4000001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        folio: 'CXP-2026-002',
        billId: null,
        purchaseOrderId: null,
        purchaseOrderFolio: 'OC-2026-002',
        supplierId: '1ca00001-0000-4000-8000-000000000001',
        supplierCompany: 'Atlas Comercial',
        supplierContact: 'contacto@atlascomercial.mx',
        issueDate: '2026-11-04',
        dueDate: '2026-11-19',
        subtotal: 113800,
        tax: 18208,
        total: 132008,
        paidAmount: 0,
        balance: 132008,
        status: 'Pendiente',
        currency: 'MXN',
        exchangeRate: 1,
        paymentMethod: 'Transferencia SPEI',
        notes: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f4000001-0000-4000-8000-000000000003',
        organizationId: DEFAULT_ORG_ID,
        folio: 'CXP-2026-003',
        billId: null,
        purchaseOrderId: null,
        purchaseOrderFolio: 'FAC-LOG-992',
        supplierId: null,
        supplierCompany: 'Logística del Valle',
        supplierContact: 'operaciones@logisticavalle.mx',
        issueDate: '2026-10-20',
        dueDate: '2026-11-04',
        subtotal: 12500,
        tax: 2000,
        total: 14500,
        paidAmount: 0,
        balance: 14500,
        status: 'Vencida',
        currency: 'MXN',
        exchangeRate: 1,
        paymentMethod: 'Transferencia SPEI',
        notes: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    ebpFormatPacks: [
      {
        id: 'f5000001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        packCode: 'BBVA-NETCASH-NOMINA-TXT',
        version: '2.4.0',
        name: 'BBVA Net Cash · Dispersión de Nómina',
        bankName: 'BBVA México',
        country: 'MX',
        operationType: 'payroll',
        channel: 'same_bank',
        description: 'Layout oficial BBVA Net Cash para abono de nómina en cuentas propias.',
        companyBankSchema: [],
        beneficiaryBankSchema: [],
        embeddedCatalogs: {},
        templateBody: '01{{padLeft(bankAccount.custom.emisoraCode,8,"0")}}{{padLeft(bankAccount.custom.contractNumber,10,"0")}}',
        encoding: 'ISO-8859-1',
        outputExtension: '.txt',
        lineEnding: 'CRLF',
        filenamePattern: 'BBVA_NOM_{{dateFmt(batch.executionDate,"yyyyMMdd")}}.txt',
        supportedCurrencies: ['MXN'],
        licenseTier: 'included',
        promoBadge: null,
        priceLabel: 'Incluido',
        installed: true,
        licenseActive: true,
        changelog: null,
        isCustomPack: false,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f5000001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        packCode: 'BANORTE-BEM-PAGOS-PROVEEDORES',
        version: '3.1.2',
        name: 'Banorte BEM · Pagos a Proveedores e Interbancarios',
        bankName: 'Banorte',
        country: 'MX',
        operationType: 'vendor_payment',
        channel: 'mixed',
        description: 'Layout Banorte Empresa para dispersión a proveedores mismo banco y SPEI.',
        companyBankSchema: [],
        beneficiaryBankSchema: [],
        embeddedCatalogs: {},
        templateBody: 'H01|{{padLeft(bankAccount.custom.companyId,8,"0")}}|{{dateFmt(batch.executionDate,"yyyyMMdd")}}',
        encoding: 'UTF-8',
        outputExtension: '.txt',
        lineEnding: 'CRLF',
        filenamePattern: 'BANORTE_PROV_{{dateFmt(batch.executionDate,"yyyyMMdd")}}.txt',
        supportedCurrencies: ['MXN', 'USD'],
        licenseTier: 'included',
        promoBadge: null,
        priceLabel: 'Incluido',
        installed: true,
        licenseActive: true,
        changelog: null,
        isCustomPack: false,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    ebpBatches: [
      {
        id: 'f6000001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'EBP-2026-0001',
        batchType: 'Nómina',
        aggregationMode: 'individual',
        packId: 'f5000001-0000-4000-8000-000000000001',
        packCode: 'BBVA-NETCASH-NOMINA-TXT',
        packName: 'BBVA Net Cash · Dispersión de Nómina',
        packVersion: '2.4.0',
        bankAccountId: 'f2000001-0000-4000-8000-000000000001',
        bankAccountName: 'BBVA México (**** 4920)',
        currency: 'MXN',
        sourceRefId: null,
        sourceFolio: 'NOM-2026-Q21',
        executionDate: '2026-11-15',
        operationsCount: 5,
        totalAmount: 98420,
        status: 'Aplicado en banco',
        generatedFilename: 'BBVA_NOM_20261115_0001.txt',
        generatedContent: '01000482190098210455NOM202611150001',
        encoding: 'ISO-8859-1',
        lines: [],
        appliedAt: '2026-11-15T10:15:00.000Z',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    paymentTransactions: [
      {
        id: 'f7000001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'PAG-2026-001',
        transactionDate: '2026-11-06T12:00:00.000Z',
        type: 'Pago a proveedor',
        entityName: 'Atlas Comercial',
        reference: 'SPEI-884920 · Anticipo OC-2026-001',
        amount: 100000,
        currency: 'MXN',
        method: 'Transferencia SPEI',
        bankAccountId: 'f2000001-0000-4000-8000-000000000001',
        accountName: 'BBVA México',
        receivableId: null,
        payableId: 'f4000001-0000-4000-8000-000000000001',
        ebpBatchId: null,
        notes: null,
        actorName: 'Andrea Morales Escala',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'f7000001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        folio: 'PAG-2026-002',
        transactionDate: '2026-11-02T16:30:00.000Z',
        type: 'Cobro de cliente',
        entityName: 'Casa Oliva',
        reference: 'SPEI-772104 · Anticipo FAC-2026-002',
        amount: 25000,
        currency: 'MXN',
        method: 'Transferencia SPEI',
        bankAccountId: 'f2000001-0000-4000-8000-000000000001',
        accountName: 'BBVA México',
        receivableId: 'f3000001-0000-4000-8000-000000000002',
        payableId: null,
        ebpBatchId: null,
        notes: null,
        actorName: 'Andrea Morales Escala',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    expenses: [
      {
        id: 'e9a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        folio: 'GST-2026-001',
        expenseDate: '2026-11-05',
        category: 'Arrendamiento',
        companyCategory: 'Gastos administrativos',
        expenseNature: 'Administrativo',
        status: 'Pagado',
        costBehavior: 'Fijo',
        departmentId: 'd1a00001-0000-4000-8000-000000000001',
        departmentName: 'Dirección y Administración',
        costCenter: 'CC-100',
        locationId: '12a00001-0000-4000-8000-000000000001',
        locationName: 'Matriz Monterrey Centro',
        chartAccountId: null,
        accountCode: '6001-001',
        accountName: 'Gastos de arrendamiento y bodegas',
        bankAccountId: 'f2000001-0000-4000-8000-000000000001',
        bankAccountName: 'BBVA México',
        description: 'Renta mensual de bodega y oficinas Calz. Vallejo',
        beneficiary: 'Inmobiliaria Industrial Vallejo S.A.',
        amount: 32000,
        tax: 5120,
        total: 37120,
        paymentMethod: 'Transferencia SPEI',
        referenceDoc: 'FAC-INM-8821',
        issuerRfc: 'IIV980312K91',
        recordedBy: 'Andrea Morales',
        isRecurring: true,
        recurrenceId: 'e9c00001-0000-4000-8000-000000000001',
        paidAt: '2026-11-05T15:00:00.000Z',
        notes: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'e9a00001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        folio: 'GST-2026-002',
        expenseDate: '2026-11-04',
        category: 'Servicios',
        companyCategory: 'Gastos operativos',
        expenseNature: 'Operativo',
        status: 'Pagado',
        costBehavior: 'Fijo',
        departmentId: 'd1a00001-0000-4000-8000-000000000001',
        departmentName: 'Operaciones y Logística',
        costCenter: 'CC-200',
        locationId: '12a00001-0000-4000-8000-000000000001',
        locationName: 'Almacén Central Vallejo',
        chartAccountId: null,
        accountCode: '6003-001',
        accountName: 'Servicios públicos y energía eléctrica',
        bankAccountId: 'f2000001-0000-4000-8000-000000000001',
        bankAccountName: 'BBVA México',
        description: 'Suministro de energía eléctrica CFE Nave A y B',
        beneficiary: 'Comisión Federal de Electricidad',
        amount: 7450,
        tax: 1192,
        total: 8642,
        paymentMethod: 'Domiciliación bancaria',
        referenceDoc: 'CFE-OCT-9901',
        issuerRfc: 'CSS160330CP7',
        recordedBy: 'Andrea Morales',
        isRecurring: true,
        recurrenceId: 'e9c00001-0000-4000-8000-000000000002',
        paidAt: '2026-11-04T15:00:00.000Z',
        notes: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'e9a00001-0000-4000-8000-000000000003',
        organizationId: DEFAULT_ORG_ID,
        folio: 'GST-2026-003',
        expenseDate: '2026-11-06',
        category: 'Impuestos y derechos',
        companyCategory: 'Gastos administrativos',
        expenseNature: 'Impuestos',
        status: 'Pendiente',
        costBehavior: 'Fijo',
        departmentId: 'd1a00001-0000-4000-8000-000000000001',
        departmentName: 'Finanzas y Tesorería',
        costCenter: 'CC-300',
        locationId: '12a00001-0000-4000-8000-000000000001',
        locationName: 'Sede Corporativa Reforma',
        chartAccountId: null,
        accountCode: '2005-001',
        accountName: 'Impuestos y retenciones por pagar',
        bankAccountId: 'f2000001-0000-4000-8000-000000000001',
        bankAccountName: 'BBVA México',
        description: 'Impuesto sobre nómina (3% CDMX) y derechos de funcionamiento mensual',
        beneficiary: 'Tesorería de la Ciudad de México',
        amount: 9400,
        tax: 0,
        total: 9400,
        paymentMethod: 'Transferencia SPEI',
        referenceDoc: 'ISN-NOV-2026',
        issuerRfc: null,
        recordedBy: 'Gabriela Morales',
        isRecurring: false,
        recurrenceId: null,
        paidAt: null,
        notes: null,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    expenseBudgets: [
      {
        id: 'e9b00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        nature: 'Administrativo',
        category: null,
        departmentId: null,
        departmentName: null,
        monthlyLimit: 62000,
        warningThresholdPct: 80,
        criticalThresholdPct: 95,
        alertsEnabled: true,
        active: true,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'e9b00001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        nature: 'Operativo',
        category: null,
        departmentId: null,
        departmentName: null,
        monthlyLimit: 18000,
        warningThresholdPct: 80,
        criticalThresholdPct: 95,
        alertsEnabled: true,
        active: true,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'e9b00001-0000-4000-8000-000000000003',
        organizationId: DEFAULT_ORG_ID,
        nature: 'Financiero',
        category: null,
        departmentId: null,
        departmentName: null,
        monthlyLimit: 10000,
        warningThresholdPct: 80,
        criticalThresholdPct: 95,
        alertsEnabled: true,
        active: true,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'e9b00001-0000-4000-8000-000000000004',
        organizationId: DEFAULT_ORG_ID,
        nature: 'Costo de venta',
        category: null,
        departmentId: null,
        departmentName: null,
        monthlyLimit: 24000,
        warningThresholdPct: 80,
        criticalThresholdPct: 95,
        alertsEnabled: true,
        active: true,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'e9b00001-0000-4000-8000-000000000005',
        organizationId: DEFAULT_ORG_ID,
        nature: 'Impuestos',
        category: null,
        departmentId: null,
        departmentName: null,
        monthlyLimit: 11200,
        warningThresholdPct: 80,
        criticalThresholdPct: 95,
        alertsEnabled: true,
        active: true,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    recurringExpenses: [
      {
        id: 'e9c00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        title: 'Renta mensual bodega y oficinas Vallejo',
        nature: 'Administrativo',
        category: 'Arrendamiento',
        costBehavior: 'Fijo',
        beneficiary: 'Inmobiliaria Industrial Vallejo S.A.',
        description: 'Renta mensual de bodega y oficinas Calz. Vallejo',
        amount: 32000,
        hasTax: true,
        paymentMethod: 'Transferencia SPEI',
        bankAccountId: 'f2000001-0000-4000-8000-000000000001',
        bankAccountName: 'BBVA México',
        departmentId: 'd1a00001-0000-4000-8000-000000000001',
        departmentName: 'Dirección y Administración',
        costCenter: 'CC-100',
        locationId: '12a00001-0000-4000-8000-000000000001',
        locationName: 'Matriz Monterrey Centro',
        chartAccountId: null,
        accountCode: '6001-001',
        accountName: 'Gastos de arrendamiento y bodegas',
        frequency: 'Mensual',
        nextRunDate: '2026-12-05',
        lastGeneratedDate: '2026-11-05',
        active: true,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'e9c00001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        title: 'Suministro eléctrico CFE Naves A y B',
        nature: 'Operativo',
        category: 'Servicios',
        costBehavior: 'Fijo',
        beneficiary: 'Comisión Federal de Electricidad',
        description: 'Suministro mensual de energía eléctrica CFE Nave A y B',
        amount: 7450,
        hasTax: true,
        paymentMethod: 'Domiciliación bancaria',
        bankAccountId: 'f2000001-0000-4000-8000-000000000001',
        bankAccountName: 'BBVA México',
        departmentId: 'd1a00001-0000-4000-8000-000000000001',
        departmentName: 'Operaciones y Logística',
        costCenter: 'CC-200',
        locationId: '12a00001-0000-4000-8000-000000000001',
        locationName: 'Matriz Monterrey Centro',
        chartAccountId: null,
        accountCode: '6003-001',
        accountName: 'Servicios públicos y energía eléctrica',
        frequency: 'Mensual',
        nextRunDate: '2026-12-04',
        lastGeneratedDate: '2026-11-04',
        active: true,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    workspaceSettings: [
      {
        id: 'c0a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        generalSettings: {
          companyDisplayName: 'Brújula Estudio S.A. de C.V.',
          supportEmail: 'soporte@brujulaestudio.mx',
          fiscalYearStartMonth: 'Enero',
          enforceStrictFolios: true,
        },
        organizationSettings: {
          legalName: 'Brújula Estudio S.A. de C.V.',
          taxId: 'BES1904128A1',
          country: 'México',
          currency: 'MXN',
          timezone: 'America/Mexico_City',
          fiscalRegime: '601 · General de Ley Personas Morales',
        },
        localeSettings: {
          language: 'es',
          countryCode: 'MX',
          dateFormat: 'DD/MM/YYYY',
          numberFormat: '1,234.56',
        },
        securitySettings: {
          requireMfaForAdmins: false,
          sessionTimeoutMinutes: 480,
          enforceIpAllowlist: false,
          passwordMinLength: 8,
        },
        appearanceSettings: {
          theme: 'light',
          density: 'comfortable',
          accentPreset: 'cobalt',
        },
        notificationSettings: {
          lowStockAlerts: true,
          budgetThresholdAlerts: true,
          overdueInvoicesAlerts: true,
          dailyDigestEmail: true,
        },
        planSettings: {
          tier: 'Enterprise',
          billingCycle: 'annual',
          autoRenew: true,
          paymentBrand: 'VISA',
          paymentLast4: '4821',
          paymentExpiry: '09/2028',
          paymentHolder: 'Andrea Morales Escala',
          billingEmail: 'facturacion@brujulaestudio.mx',
          nextBillingIso: '2026-12-01T00:00:00.000Z',
          storageUsedGb: 18.4,
          addons: {
            extraWarehouses: false,
            speiH2H: true,
            auditArchive: false,
          },
        },
        marginAlertSettings: {
          minGrossMarginPct: 25,
          minOperatingMarginPct: 10,
          minNetMarginPct: 5,
          alertsEnabled: true,
        },
        defaultNewUserRole: 'Operaciones',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    categoryStockThresholds: [
      {
        id: 'c7a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        category: 'Hardware',
        minStock: 5,
        enabled: true,
        mode: 'inherit_default',
        notes: 'Servidores, terminales POS, lectores y hardware de red física.',
        isCustom: false,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'c7a00001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        category: 'Software y Licencias',
        minStock: 3,
        enabled: true,
        mode: 'inherit_default',
        notes: 'Licencias empresariales y claves de activación disponibles.',
        isCustom: false,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'c7a00001-0000-4000-8000-000000000003',
        organizationId: DEFAULT_ORG_ID,
        category: 'Mantenimiento',
        minStock: 2,
        enabled: true,
        mode: 'inherit_default',
        notes: 'Refacciones, kits de soporte y pólizas operativas.',
        isCustom: false,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    commercialIntegrations: [
      {
        id: 'c9a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        marketplaceId: 'mkt_finkok_pac',
        name: 'Finkok PAC CFDI 4.0',
        vendor: 'Finkok SAPI de CV',
        category: 'PAC Fiscal',
        description: 'Consulta y timbrado de CFDI 4.0, descarga de acuses SAT, validaciones de RFC y cancelaciones.',
        enabled: true,
        environment: 'production',
        syncInterval: '15m',
        endpointLabel: 'URL Webservice PAC',
        endpointUrl: 'https://facturacion.finkok.com/servicios/soap/stamp',
        apiKeyLabel: 'Usuario PAC',
        apiKeyEncrypted: 'facturacion@brujulaestudio.mx',
        apiSecretLabel: 'Contraseña / Llave PAC',
        apiSecretHash: '',
        secretMask: 'fkk_••••••••9QtN',
        dataSyncedLabel: 'Estatus CFDI 4.0, Acuses SAT y Timbres',
        lastSyncAt: '2026-11-16T14:20:00.000Z',
        lastSyncStatus: 'success',
        recentLogs: [],
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'c9a00001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        marketplaceId: 'mkt_stp_spei',
        name: 'STP · Dispersión SPEI',
        vendor: 'Sistema de Transferencias y Pagos',
        category: 'Banca & Pagos',
        description: 'AES Nexus consulta movimientos entrantes, saldos de cuenta concentradora y rastreo de órdenes SPEI.',
        enabled: true,
        environment: 'production',
        syncInterval: '5m',
        endpointLabel: 'Endpoint STP / Cuenta CLABE',
        endpointUrl: 'https://prod.stpmex.com/speiws/rest',
        apiKeyLabel: 'Empresa / Prefijo STP',
        apiKeyEncrypted: 'BRUJULAESTUDIO',
        apiSecretLabel: 'Llave privada / Passphrase',
        apiSecretHash: '',
        secretMask: 'stp_••••••••91A',
        dataSyncedLabel: 'Movimientos bancarios, Saldos y Rastreo',
        lastSyncAt: '2026-11-16T14:15:00.000Z',
        lastSyncStatus: 'success',
        recentLogs: [],
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    supportTickets: [
      {
        id: '59a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        code: 'SOP-2026-104',
        subject: 'Validación de cuenta CLABE secundaria para proveedor NorteLogística',
        moduleName: 'Finanzas · Pagos Bancarios (EBP)',
        priority: 'Media',
        status: 'En revisión',
        requesterName: 'Ana Sofí Morales',
        requesterUserId: null,
        description:
          'Al consolidar dos facturas en USD para el proveedor NorteLogística necesitamos confirmar si su segunda cuenta Banamex tiene habilitado el layout internacional.',
        notes: [
          {
            id: 'tkt-note-1',
            author: 'Mesa de Soporte ERP',
            date: '2026-11-22T14:40:00.000Z',
            message:
              'Se verificó que la cuenta predeterminada estaba en MXN; se recomendó marcar la cuenta USD como activa para facturas en dólares.',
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
        id: '59a00001-0000-4000-8000-000000000002',
        organizationId: DEFAULT_ORG_ID,
        code: 'SOP-2026-103',
        subject: 'Ajuste de umbral crítico al 95% en Gastos operativos',
        moduleName: 'Gastos · Presupuestos y alertas',
        priority: 'Alta',
        status: 'Abierto',
        requesterName: 'Carlos Méndez',
        requesterUserId: null,
        description:
          'Requerimos habilitar notificación inmediata para el departamento Comercial cuando Logística y fletes alcance el 95% del tope mensual.',
        notes: [],
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: '59a00001-0000-4000-8000-000000000003',
        organizationId: DEFAULT_ORG_ID,
        code: 'SOP-2026-098',
        subject: 'Acceso de solo lectura a Estado de Resultados para Dirección Regional',
        moduleName: 'Configuración · Roles y permisos',
        priority: 'Baja',
        status: 'Resuelto',
        requesterName: 'Dirección General',
        requesterUserId: null,
        description:
          'Se solicitó crear perfil de consulta para ver el P&L y Punto de Equilibrio sin permisos de edición sobre pólizas.',
        notes: [
          {
            id: 'tkt-note-2',
            author: 'Administrador ERP',
            date: '2026-11-19T11:20:00.000Z',
            message: 'Rol configurado con nivel Ver en Reportes > Estado de Resultados y Resumen ejecutivo.',
          },
        ],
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
        id: '19a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        code: 'EMP-MX-01',
        legalName: 'Brújula Estudio S.A. de C.V.',
        tradeName: 'Brújula Estudio Matriz',
        taxId: 'BES180524AB1',
        country: 'México',
        currency: 'MXN',
        status: 'Activa',
        isHeadquarters: true,
        parentSubsidiaryId: null,
        linkedDepartmentIds: ['d1a00001-0000-4000-8000-000000000001'],
        linkedLocationIds: ['12a00001-0000-4000-8000-000000000001'],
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
        id: '12a00001-0000-4000-8000-000000000001',
        organizationId: DEFAULT_ORG_ID,
        code: 'SUC-MTY',
        name: 'Matriz Monterrey Centro',
        type: 'Sucursal',
        city: 'Monterrey',
        state: 'Nuevo León',
        address: 'Av. Ignacio Morones Prieto 2110',
        subsidiaryId: '19a00001-0000-4000-8000-000000000001',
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
        id: '13a00001-0000-4000-8000-000000000001',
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
    pushSubscriptions: [],
    notificationDeliveryLogs: [],
    attachments: [],
    refreshTokens: [],
    passwordResetTokens: [],
    auditLogs: [],
    idempotencyKeys: [],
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
      if (!Array.isArray(parsed.chartAccounts)) {
        parsed.chartAccounts = seed.chartAccounts
      }
      if (!Array.isArray(parsed.bankAccounts)) {
        parsed.bankAccounts = seed.bankAccounts
      }
      if (!Array.isArray(parsed.receivables)) {
        parsed.receivables = seed.receivables
      }
      if (!Array.isArray(parsed.payables)) {
        parsed.payables = seed.payables
      }
      if (!Array.isArray(parsed.ebpFormatPacks)) {
        parsed.ebpFormatPacks = seed.ebpFormatPacks
      }
      if (!Array.isArray(parsed.ebpBatches)) {
        parsed.ebpBatches = seed.ebpBatches
      }
      if (!Array.isArray(parsed.paymentTransactions)) {
        parsed.paymentTransactions = seed.paymentTransactions
      }
      if (!Array.isArray(parsed.expenses)) {
        parsed.expenses = seed.expenses
      }
      if (!Array.isArray(parsed.expenseBudgets)) {
        parsed.expenseBudgets = seed.expenseBudgets
      }
      if (!Array.isArray(parsed.recurringExpenses)) {
        parsed.recurringExpenses = seed.recurringExpenses
      }
      if (!Array.isArray(parsed.workspaceSettings)) {
        parsed.workspaceSettings = seed.workspaceSettings
      }
      if (!Array.isArray(parsed.categoryStockThresholds)) {
        parsed.categoryStockThresholds = seed.categoryStockThresholds
      }
      if (!Array.isArray(parsed.commercialIntegrations)) {
        parsed.commercialIntegrations = seed.commercialIntegrations
      }
      if (!Array.isArray(parsed.pushSubscriptions)) {
        parsed.pushSubscriptions = []
      }
      if (!Array.isArray(parsed.notificationDeliveryLogs)) {
        parsed.notificationDeliveryLogs = []
      }
      if (!Array.isArray(parsed.supportTickets)) {
        parsed.supportTickets = seed.supportTickets
      }
      if (!Array.isArray(parsed.attachments)) {
        parsed.attachments = []
      }
      if (!Array.isArray(parsed.idempotencyKeys)) {
        parsed.idempotencyKeys = []
      }
      if (!Array.isArray(parsed.refreshTokens)) {
        parsed.refreshTokens = []
      }
      if (!Array.isArray(parsed.passwordResetTokens)) {
        parsed.passwordResetTokens = []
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
