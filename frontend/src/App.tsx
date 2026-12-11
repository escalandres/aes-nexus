import { useCallback, useEffect, useState, useMemo, useRef, type FormEvent } from 'react'
import {
  ArrowRight, ArrowUpRight, Bell, BellRing, BriefcaseBusiness,
  ChevronDown, CircleHelp, Clock3, Edit3, Eye,
  FolderKanban, Landmark, LayoutDashboard, Menu,
  MoreHorizontal, Plus, Search, Settings2, ShoppingBag, ShoppingCart, Sparkles,
  Target, Users, WalletCards, Warehouse as WarehouseIcon, ShieldCheck, X,
  Check, MapPin, AlertTriangle, SlidersHorizontal, CheckCircle2, Package,
  LockKeyhole, ShieldAlert, UserCheck, CheckCheck, Truck, Receipt, FileText, RotateCcw,
  LogIn, LogOut, BarChart3, BadgeCheck, Trash2, Upload, Download,
} from 'lucide-react'
import {
  activities,
  CRM_TODAY_ISO,
  opportunities,
  type CrmActivity,
  type CrmActivityStatus,
} from './data/dashboard'
import { CrmActivitiesSection } from './components/CrmActivitiesSection'
import { ExecutiveDashboard } from './components/ExecutiveDashboard'
import { createClientApi, type ClientAddress } from './services/clientService'
import { apiRequest } from './services/apiClient'
import { beginBackendRequest, type FinishBackendRequest } from './services/requestLoaderStore'
import {
  getInMemoryAuthSession,
  isSessionOnboardingPending,
  logoutFromServer,
  refreshAuthSession,
  setInMemoryAuthSession,
  subscribeAuthSession,
  type AuthSession,
} from './services/authService'
import { AccountSetupWizard } from './components/AccountSetupWizard'
import { BackendRequestLoader } from './components/BackendRequestLoader'
import { ModulePageSkeleton } from './components/DbSkeletons'
import { LoginView } from './components/LoginView'
import CountryDropdown, { countries, findCountry } from './components/CountryDropdown'
import { CountryFlag } from './components/CountryFlag'
import { ToastProvider, useToast } from './components/Toast'
import { I18nProvider, useI18n } from './i18n/I18nContext'
import { normalizeFolioPrefixScheme, normalizeLocale } from './i18n/types'
import type { TranslationKey } from './i18n/translations'
import {
  saveStoredCurrenciesConfig,
  type WorkspaceCurrenciesSettings,
} from './services/currencyService'
import { getEntityCountryFields } from './data/countryLocalization'
import { SettingsSection } from './components/SettingsSection'
import { CsvImportModal } from './components/CsvImportWorkspace'
import {
  buildAndDownloadUtf8Csv,
  type CsvImportEntityKey,
  type CsvImportExecuteResult,
} from './services/csvImportService'
import { RoleSessionSelectorModal } from './components/RoleSessionSelectorModal'
import { CrmEmployees } from './components/CrmEmployees'
import { CrmPayroll } from './components/CrmPayroll'
import { DirectorySheetModal, DirectoryEditModal } from './components/DirectorySheetModal'
import {
  initialEmployees,
  isEmployeeSystemUser,
  type EmployeeRecord,
} from './data/employees'
import {
  CATEGORY_STOCK_THRESHOLDS_CHANGED_EVENT,
  ROLES_CHANGED_EVENT,
  STORAGE_KEYS,
  SYSTEM_MODULE_SECTIONS,
  USERS_CHANGED_EVENT,
  appendAuditLog,
  buildProductCategoryLookup,
  detectClientDeviceBrowser,
  getWorkspaceUserRoleIds,
  loadStoredCategoryStockThresholds,
  loadStoredRoleDefinitions,
  loadStoredWorkspaceUsers,
  readStoredJson,
  resolveEffectiveStockThreshold,
  resolveSessionIpAddress,
  saveStoredCategoryStockThresholds,
  writeStoredJson,
  type CategoryStockThresholdRule,
  type RoleDefinition,
  type RoleKey,
  type WorkspaceUserRecord,
} from './data/settings'
import {
  ACTIVE_SESSION_STORAGE_KEY,
  CAPABILITY_LABELS_ES,
  canAccessModule,
  canAccessSection,
  canCreateInSection,
  canDeleteInSection,
  canEditInSection,
  getFirstAccessibleSection,
  getRequiredCapabilities,
  resolveEffectiveAccess,
} from './data/accessControl'
import { initialPayrollRuns, type PayrollRunRecord } from './data/payroll'
import { ProductsAndServices, type CatalogSaveSyncOptions } from './components/ProductsAndServices'
import { QuotesSection } from './components/QuotesSection'
import { OrdersSection, type CreateSalesOrderPayload } from './components/OrdersSection'
import { SalesInvoices } from './components/SalesInvoices'
import { SalesOverview } from './components/SalesOverview'
import {
  initialQuotes,
  initialOrders,
  type Quote,
  type SalesOrder,
  type SalesSectionTab,
  type OperationsSectionTab,
} from './data/sales'
import { initialProductsAndServices, type ProductServiceItem } from './data/products'
import {
  deriveSyncedProducts,
  matchesProductInventoryRow,
  syncCatalogToInventoryOnSave,
  syncInventoryToCatalogOnUpdate,
} from './utils/catalogInventorySync'
import { formatLocalFolio, resolveFolioPrefix } from './utils/folioSchemes'
import { OperationsInventory } from './components/OperationsInventory'
import { OperationsTransfers } from './components/OperationsTransfers'
import { OperationsPurchases } from './components/OperationsPurchases'
import { OperationsDeliveries } from './components/OperationsDeliveries'
import { OperationsOverview } from './components/OperationsOverview'
import { PurchasesOverview } from './components/PurchasesOverview'
import { PurchasesRequisitions } from './components/PurchasesRequisitions'
import { PurchasesReceptions } from './components/PurchasesReceptions'
import { PurchasesInvoices } from './components/PurchasesInvoices'
import { SalesReturnsSection } from './components/SalesReturnsSection'
import { PurchasesReturnsSection } from './components/PurchasesReturnsSection'
import {
  canUserApproveWorkflowStep,
  doesTransitionRequireApproval,
  getAllowedNextStatusesForReturn,
  getDefaultInitialStatusForReturn,
  initialCustomerReturns,
  initialSupplierReturns,
  isReturnDeleteBlocked,
  isReturnEditBlocked,
  loadStoredCustomerReturns,
  loadStoredReturnWorkflows,
  loadStoredSupplierReturns,
  saveStoredCustomerReturns,
  saveStoredReturnWorkflows,
  saveStoredSupplierReturns,
  type CustomerReturn,
  type CustomerReturnStatus,
  type ReturnWorkflowsSettings,
  type SupplierReturn,
  type SupplierReturnStatus,
} from './data/returns'
import {
  clearAllErpWorkspaceStorage,
  clearTransactionalErpStorage,
  ERP_DATA_STORAGE_KEYS,
  loadPersistedArray,
  savePersistedJson,
} from './utils/erpPersistence'
import {
  initialRequisitions,
  type PurchaseRequisition,
  type PurchasesSectionTab,
} from './data/purchases'
import {
  initialWarehouses,
  initialInventory,
  initialTransfers,
  initialMovements,
  initialPurchaseOrders,
  initialShipments,
  type Warehouse,
  type InventoryItemLocation,
  type InventoryTransfer,
  type StockMovement,
  type PurchaseOrder,
  type ShipmentDelivery,
} from './data/operations'
import { FinanceReceivables } from './components/FinanceReceivables'
import { FinancePayables } from './components/FinancePayables'
import {
  FinanceCompanyExpenses,
  type ExpensesSectionTab,
} from './components/FinanceCompanyExpenses'
import { FinanceOverview } from './components/FinanceOverview'
import { FinanceAccounting } from './components/FinanceAccounting'
import { FinanceEbp } from './components/FinanceEbp'
import { EbpBatchWizardModal, type EbpWizardCandidateLine } from './components/EbpBatchWizardModal'
import { SupplierBankAccountsManager } from './components/SupplierBankAccountsManager'
import {
  getPreferredSupplierBankAccount,
  initialBankFormatPacks,
  initialEbpBatches,
  makeValidClabe,
  normalizeSupplierBankAccounts,
  type BankFormatPack,
  type EbpAggregationMode,
  type ElectronicPaymentBatch,
  type SupplierBankAccount,
} from './data/ebp'
import {
  AdministrationSection,
  type AdminSectionTab,
  type DepartmentRecord,
  type PhysicalLocationRecord,
  type SubsidiaryRecord,
} from './components/AdministrationSection'
import {
  buildSubsidiaryHierarchy,
  MAX_SUBSIDIARY_HIERARCHY_LEVEL,
  normalizeSubsidiariesHierarchy,
} from './utils/subsidiaryHierarchy'
import { ReportsSection, type ReportsSectionTab } from './components/ReportsSection'
import { HelpCenterSection } from './components/HelpCenterSection'
import { HELP_ARTICLES, HELP_FAQS, type HelpModuleTarget } from './data/helpCenter'
import {
  GlobalSearchModal,
  type GlobalSearchIconKind,
  type GlobalSearchItem,
  type GlobalSearchTarget,
} from './components/GlobalSearchModal'
import {
  applyEbpBatchApi,
  convertQuoteToOrderApi,
  convertRequisitionToOrderApi,
  createActivityApi,
  createCatalogItemApi,
  createCustomerReturnApi,
  createDepartmentApi,
  createEbpBatchApi,
  createEmployeeApi,
  createExpenseApi,
  createLocationApi,
  createMovementApi,
  createOpportunityApi,
  createPayrollRunApi,
  createReceivableApi,
  createRecurringExpenseApi,
  createRequisitionApi,
  createSalesInvoiceApi,
  createSalesOrderApi,
  createSubsidiaryApi,
  createSupplierBillApi,
  createSupplierReturnApi,
  createTransactionApi,
  createVendorRecordApi,
  deleteActivityApi,
  deleteCatalogItemApi,
  deleteChartAccountApi,
  deleteClientRecordApi,
  deleteCustomerReturnApi,
  deleteDepartmentApi,
  deleteEbpBatchApi,
  deleteEmployeeApi,
  deleteExpenseApi,
  deleteInventoryItemApi,
  deleteLocationApi,
  deleteOpportunityApi,
  deleteOrderApi,
  deletePayableApi,
  deletePayrollRunApi,
  deletePurchaseOrderApi,
  deleteQuoteApi,
  deleteReceivableApi,
  deleteRecurringExpenseApi,
  deleteRequisitionApi,
  deleteSalesInvoiceApi,
  deleteShipmentApi,
  deleteSubsidiaryApi,
  deleteSupplierBillApi,
  deleteSupplierReturnApi,
  deleteTransferApi,
  deleteVendorRecordApi,
  fromIsoToShortDate,
  hydrateErpWorkspaceFromApi,
  isApiAuthenticated,
  isUuid,
  payPayrollRunApi,
  runRecurringExpenseApi,
  saveBudgetApi,
  syncChartAccountsDiffApi,
  syncDepartmentsDiffApi,
  syncEbpPacksDiffApi,
  syncInventoryDiffApi,
  syncLocationsDiffApi,
  syncOrdersDiffApi,
  syncPayablesDiffApi,
  syncPurchaseOrdersDiffApi,
  syncQuotesDiffApi,
  syncReceivablesDiffApi,
  syncShipmentsDiffApi,
  syncSubsidiariesDiffApi,
  syncSupplierBankAccountsApi,
  syncTransfersDiffApi,
  toIsoDate,
  toggleBudgetApi,
  toggleRecurringExpenseApi,
  transitionCustomerReturnApi,
  transitionSupplierReturnApi,
  updateActivityApi,
  updateBankAccountBalanceApi,
  updateBankAccountPackValuesApi,
  updateCatalogItemApi,
  updateClientRecordApi,
  updateCustomerReturnNotesApi,
  updateEmployeeApi,
  updateExpenseApi,
  updateExpenseStatusApi,
  updateOpportunityApi,
  updatePayrollRunApi,
  updateRecurringExpenseApi,
  updateRequisitionStatusApi,
  updateReturnWorkflowsApi,
  updateSupplierReturnDetailsApi,
  updateVendorRecordApi,
  type AccountRefreshExecuteResult,
  type SupplierSubsidiaryAssignment,
} from './services/erpApiService'
import {
  initialBankAccounts,
  initialReceivables,
  initialPayables,
  initialExpenses,
  initialExpenseBudgets,
  initialRecurringExpenses,
  initialTransactions,
  initialChartAccounts,
  type BankAccount,
  type InvoiceReceivable,
  type BillPayable,
  type ExpenseRecord,
  type ExpenseBudgetRule,
  type ExpenseStatus,
  type RecurringExpenseTemplate,
  type PaymentTransaction,
  type ChartAccount,
} from './data/finance'
import { WorkspaceSetupModal } from './components/WorkspaceSetupModal'
import {
  DEFAULT_WORKSPACE_SETUP_STATE,
  loadWorkspaceSetupState,
  saveWorkspaceSetupState,
  type WorkspaceSetupPersistedState,
  type WorkspaceSetupStepId,
  type WorkspaceSetupStepView,
} from './data/workspaceSetup'
import { computeIncomeStatementData } from './components/IncomeStatementReport'
import {
  evaluateMarginAlerts,
  loadMarginAlertSettings,
  MARGIN_ALERTS_CHANGED_EVENT,
  type MarginAlertSettings,
} from './data/marginAlerts'

const sections: { labelKey: TranslationKey; items: { name: string; labelKey: TranslationKey; icon: typeof LayoutDashboard; count?: string }[] }[] = [
  { labelKey: 'nav.workspace', items: [{ name: 'Inicio', labelKey: 'nav.home', icon: LayoutDashboard }] },
  { labelKey: 'nav.modules', items: [
    { name: 'CRM', labelKey: 'nav.crm', icon: Users, count: 'H2' },
    { name: 'Ventas', labelKey: 'nav.sales', icon: ShoppingBag, count: 'H2' },
    { name: 'Compras', labelKey: 'nav.purchases', icon: ShoppingCart, count: 'H3' },
    { name: 'Operaciones', labelKey: 'nav.operations', icon: WarehouseIcon, count: 'H3' },
    { name: 'Finanzas', labelKey: 'nav.finance', icon: WalletCards, count: 'H3' },
    { name: 'Gastos', labelKey: 'nav.expenses', icon: Receipt, count: 'OPS' },
    { name: 'Reportes', labelKey: 'nav.reports', icon: BarChart3, count: 'BI' },
    { name: 'Administración', labelKey: 'nav.admin', icon: ShieldCheck, count: 'H1' },
  ] },
]

const moduleDetails = {
  CRM: { icon: Users, phase: 'H2 · Piloto comercial', description: 'Centraliza las relaciones y el seguimiento comercial de tu organización.', areas: ['Empresas y contactos', 'Empleados y colaboradores', 'Nómina de empleados', 'Oportunidades y pipeline', 'Actividades y seguimiento'] },
  Ventas: { icon: ShoppingBag, phase: 'H2 · Piloto comercial', description: 'Acompaña el proceso desde una cotización y pedido hasta la factura de venta sincronizada con Finanzas.', areas: ['Cotizaciones y aprobaciones', 'Pedidos de venta', 'Facturas de venta y CxC', 'Devoluciones de clientes'] },
  Compras: { icon: ShoppingCart, phase: 'H3 · MVP operativo', description: 'Centraliza requisiciones internas, órdenes de compra a proveedores, recepciones en almacén y facturas sincronizadas con Finanzas.', areas: ['Requisiciones y aprobación', 'Órdenes de compra', 'Recepciones en andén', 'Facturas de proveedor (CxP)'] },
  Operaciones: { icon: WarehouseIcon, phase: 'H3 · MVP operativo', description: 'Organiza el catálogo maestro, existencias por almacén, compras operativas y entregas.', areas: ['Inventario por almacén', 'Catálogo de productos y servicios', 'Traslados entre ubicaciones', 'Compras, recepciones y entregas'] },
  Finanzas: { icon: WalletCards, phase: 'H3 · MVP operativo', description: 'Da seguimiento a saldos, cobros, pagos y gastos con finanzas operativas.', areas: ['Cuentas por cobrar y cobros', 'Cuentas por pagar', 'Gastos y reportes'] },
  Gastos: { icon: Receipt, phase: 'OPS · Control de egresos', description: 'Control integral de egresos, flujo de autorización y pago, presupuestos por naturaleza y plantillas recurrentes.', areas: ['Resumen y control', 'Registro y pólizas', 'Presupuestos y alertas', 'Gastos recurrentes'] },
  Reportes: { icon: BarChart3, phase: 'BI · Analítica ERP', description: 'Inteligencia financiera y operativa consolidada en tiempo real con exportación CSV e impresión.', areas: ['Resumen ejecutivo', 'Estado de Resultados', 'Finanzas y Tesorería', 'CxP y Pagos EBP', 'Ventas, Inventario y Nómina'] },
  Administración: { icon: ShieldCheck, phase: 'H1 · Núcleo del sistema', description: 'Gestiona la estructura organizativa interna: subsidiarias, departamentos, sedes físicas, centros de costos e historial de auditoría.', areas: ['Subsidiarias y razones sociales', 'Departamentos y líderes', 'Ubicaciones físicas y sedes', 'Historial de auditoría'] },
} as const

type DirectoryRecord = {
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

const clients: DirectoryRecord[] = [
  { clientCode: 'CLI-001', name: 'Sofía Ramírez', company: 'Estudio Nómada', email: 'sofia@estudionomada.mx', phone: '55 2184 6301', status: 'Activo', lastActivity: 'Hoy', initials: 'SR', color: 'lilac', rfc: 'ENO190520AB1', entityType: 'company', currency: 'MXN', paymentTerms: 'Contado', country: 'MX', city: 'CDMX', addresses: [{ id: 'a1', street: 'Colima 245, Roma Norte', city: 'Ciudad de México', state: 'CDMX', zipCode: '06700', country: 'MX', isShipping: true, isBilling: true }] },
  { clientCode: 'CLI-002', name: 'Diego Fernández', company: 'Taller Norte', email: 'diego@tallernorte.mx', phone: '81 3045 1120', status: 'Activo', lastActivity: 'Ayer', initials: 'DF', color: 'peach', rfc: 'FED901102XX3', entityType: 'individual', currency: 'MXN', paymentTerms: 'Crédito 15 días', country: 'MX', city: 'Monterrey', addresses: [{ id: 'a2', street: 'Av. Constitución 1400', city: 'Monterrey', state: 'Nuevo León', zipCode: '64000', country: 'MX', isShipping: true, isBilling: false }] },
  { clientCode: 'CLI-003', name: 'Valentina Ruiz', company: 'Casa Oliva', email: 'valentina@casaoliva.mx', phone: '33 1470 9822', status: 'Prospecto', lastActivity: 'Ayer', initials: 'VR', color: 'sage', rfc: 'COL210314TY7', entityType: 'company', currency: 'MXN', paymentTerms: 'Contado', country: 'MX', city: 'Guadalajara', addresses: [{ id: 'a3', street: 'Av. Chapultepec 480', city: 'Guadalajara', state: 'Jalisco', zipCode: '44160', country: 'MX', isShipping: false, isBilling: true }] },
  { clientCode: 'CLI-004', name: 'Mateo Cruz', company: 'Lumen Studio', email: 'mateo@lumenstudio.mx', phone: '55 7740 2108', status: 'Activo', lastActivity: '12 nov', initials: 'MC', color: 'blue', rfc: 'LUM180905MK8', entityType: 'company', currency: 'MXN', paymentTerms: 'Crédito 30 días', country: 'MX', city: 'CDMX' },
  { clientCode: 'CLI-005', name: 'Camila Torres', company: 'Punto Cero', email: 'camila@puntocero.mx', phone: '55 4402 7718', status: 'Inactivo', lastActivity: '28 oct', initials: 'CT', color: 'amber', rfc: 'PCE160719881', entityType: 'company', currency: 'MXN', paymentTerms: 'Contado', country: 'MX', city: 'Puebla' },
]

const suppliers: DirectoryRecord[] = [
  {
    supplierCode: 'PRV-001',
    name: 'Distribuidora Atlas',
    company: 'Atlas Comercial',
    email: 'contacto@atlascomercial.mx',
    phone: '55 3055 4820',
    status: 'Activo',
    lastActivity: 'Hoy',
    initials: 'DA',
    color: 'blue',
    rfc: 'ACO170812K90',
    currency: 'MXN',
    paymentTerms: 'Crédito 30 días',
    subsidiaryId: 'sub_1',
    subsidiaryName: 'AES Nexus México (Matriz)',
    additionalSubsidiaryIds: ['sub_2', 'sub_3'],
    subsidiaryAssignments: [
      { subsidiaryId: 'sub_1', isPrimary: true },
      { subsidiaryId: 'sub_2', isPrimary: false, paymentTerms: 'Crédito 15 días', notes: 'Entregas directas planta Monterrey' },
      { subsidiaryId: 'sub_3', isPrimary: false, notes: 'Cobertura centro de distribución Guadalajara' },
    ],
    bankName: 'BBVA México',
    clabe: makeValidClabe('01218000512098761'),
    accountNumber: '0512098761',
    defaultReference: '1049201',
    bankPackValues: { pack_banorte_bem_pagos: { operationCode: '04', destBankCode: '012' } },
    bankAccounts: [
      {
        id: 'sba_atlas_1',
        alias: 'BBVA Principal Mercancía',
        bankName: 'BBVA México',
        clabe: makeValidClabe('01218000512098761'),
        accountNumber: '0512098761',
        currency: 'MXN',
        defaultReference: '1049201',
        isDefault: true,
        active: true,
        bankPackValues: { pack_banorte_bem_pagos: { operationCode: '04', destBankCode: '012' } },
      },
      {
        id: 'sba_atlas_2',
        alias: 'Banorte Operativa Logística',
        bankName: 'Banorte',
        clabe: makeValidClabe('07218000912044551'),
        accountNumber: '0912044551',
        currency: 'MXN',
        defaultReference: '1049209',
        isDefault: false,
        active: true,
        bankPackValues: { pack_banorte_bem_pagos: { operationCode: '01', destBankCode: '072' } },
      },
    ],
    country: 'MX',
    city: 'CDMX',
    addresses: [{ id: 's1', street: 'Calz. Vallejo 1020, Bodega 4', city: 'Azcapotzalco', state: 'CDMX', zipCode: '02300', country: 'MX', isShipping: true, isBilling: true }],
  },
  {
    supplierCode: 'PRV-002',
    name: 'Papelería Central',
    company: 'Central de Insumos',
    email: 'ventas@centralinsumos.mx',
    phone: '81 2104 6651',
    status: 'Activo',
    lastActivity: '3 nov',
    initials: 'PC',
    color: 'sage',
    rfc: 'CIN190305AB4',
    currency: 'MXN',
    paymentTerms: 'Crédito 15 días',
    subsidiaryId: 'sub_2',
    subsidiaryName: 'AES Nexus Norte Operaciones',
    additionalSubsidiaryIds: ['sub_1'],
    subsidiaryAssignments: [
      { subsidiaryId: 'sub_2', isPrimary: true },
      { subsidiaryId: 'sub_1', isPrimary: false, notes: 'Suministro corporativo CDMX' },
    ],
    bankName: 'Banorte',
    clabe: makeValidClabe('07258000334455112'),
    accountNumber: '0334455112',
    defaultReference: '2055102',
    bankPackValues: { pack_banorte_bem_pagos: { operationCode: '01', destBankCode: '072' } },
    bankAccounts: [
      {
        id: 'sba_central_1',
        alias: 'Banorte Cuenta Principal',
        bankName: 'Banorte',
        clabe: makeValidClabe('07258000334455112'),
        accountNumber: '0334455112',
        currency: 'MXN',
        defaultReference: '2055102',
        isDefault: true,
        active: true,
        bankPackValues: { pack_banorte_bem_pagos: { operationCode: '01', destBankCode: '072' } },
      },
      {
        id: 'sba_central_2',
        alias: 'Santander Sucursal Monterrey',
        bankName: 'Santander',
        clabe: makeValidClabe('01458000778899001'),
        accountNumber: '7788990012',
        currency: 'MXN',
        defaultReference: '2055199',
        isDefault: false,
        active: true,
        bankPackValues: { pack_banorte_bem_pagos: { operationCode: '04', destBankCode: '014' } },
      },
    ],
    country: 'MX',
  },
  { supplierCode: 'PRV-003', name: 'Logística del Valle', company: 'Logística del Valle', email: 'operaciones@logisticavalle.mx', phone: '33 3810 9920', status: 'Prospecto', lastActivity: '30 oct', initials: 'LV', color: 'lilac', rfc: 'LVA200918RT2', currency: 'MXN', paymentTerms: 'Contado', subsidiaryId: 'sub_3', subsidiaryName: 'AES Nexus Occidente Comercial', subsidiaryAssignments: [{ subsidiaryId: 'sub_3', isPrimary: true }], bankName: 'Santander', clabe: makeValidClabe('01432000991122334'), accountNumber: '9911223340', defaultReference: '3091122', bankPackValues: { pack_banorte_bem_pagos: { operationCode: '04', destBankCode: '014' } }, country: 'MX' },
  {
    supplierCode: 'PRV-004',
    name: 'Servicios Nube',
    company: 'Nube Digital',
    email: 'soporte@nubedigital.mx',
    phone: '55 7284 1176',
    status: 'Activo',
    lastActivity: '25 oct',
    initials: 'SN',
    color: 'peach',
    rfc: 'NDI181122M88',
    currency: 'MXN',
    paymentTerms: 'Crédito 30 días',
    subsidiaryId: 'sub_1',
    subsidiaryName: 'AES Nexus México (Matriz)',
    additionalSubsidiaryIds: ['sub_2', 'sub_3'],
    subsidiaryAssignments: [
      { subsidiaryId: 'sub_1', isPrimary: true },
      { subsidiaryId: 'sub_2', isPrimary: false, currency: 'USD', notes: 'Facturación cloud infraestructura Norte' },
      { subsidiaryId: 'sub_3', isPrimary: false, notes: 'Licenciamiento comercial Occidente' },
    ],
    bankName: 'HSBC',
    clabe: makeValidClabe('02118000665544332'),
    accountNumber: '6655443320',
    defaultReference: '4066554',
    bankPackValues: { pack_banorte_bem_pagos: { operationCode: '04', destBankCode: '021' } },
    country: 'MX',
  },
]

const initialSubsidiaries: SubsidiaryRecord[] = [
  {
    id: 'sub_1',
    code: 'SUB-MX',
    name: 'AES Nexus México (Matriz)',
    legalName: 'AES Nexus Corporativo México S.A. de C.V.',
    taxId: 'ANM210412KX8',
    country: 'México',
    currency: 'MXN',
    legalRep: 'Andrea Morales',
    fiscalAddress: 'Paseo de la Reforma 222, Piso 14, Cuauhtémoc, CDMX',
    isHolding: true,
    parentSubsidiaryId: null,
    active: true,
  },
  {
    id: 'sub_2',
    code: 'SUB-NTE',
    name: 'AES Nexus Norte Operaciones',
    legalName: 'AES Nexus Norte Logística S.A.P.I. de C.V.',
    taxId: 'ANN220815PL4',
    country: 'México',
    currency: 'MXN',
    legalRep: 'Roberto Santos',
    fiscalAddress: 'Av. Constitución 1400, Monterrey, Nuevo León',
    isHolding: false,
    parentSubsidiaryId: 'sub_1',
    active: true,
  },
  {
    id: 'sub_3',
    code: 'SUB-OCC',
    name: 'AES Nexus Occidente Comercial',
    legalName: 'AES Nexus Occidente S. de R.L. de C.V.',
    taxId: 'ANO230309TR1',
    country: 'México',
    currency: 'MXN',
    legalRep: 'Carlos Méndez',
    fiscalAddress: 'Av. Chapultepec 480, Guadalajara, Jalisco',
    isHolding: false,
    parentSubsidiaryId: 'sub_2',
    active: true,
  },
]

const initialDepartments: DepartmentRecord[] = [
  { id: 'dep_1', code: 'DIR-01', name: 'Dirección General', leader: 'Andrea Morales', costCenter: 'CC-100', description: 'Toma de decisiones estratégicas y gobierno corporativo.', subsidiaryIds: ['sub_1', 'sub_2', 'sub_3'], active: true },
  { id: 'dep_2', code: 'OPE-02', name: 'Operaciones y Logística', leader: 'Roberto Santos', costCenter: 'CC-200', description: 'Control de inventarios, compras, almacén y distribución.', subsidiaryIds: ['sub_1', 'sub_2'], active: true },
  { id: 'dep_3', code: 'FIN-03', name: 'Finanzas y Tesorería', leader: 'Gabriela Morales', costCenter: 'CC-300', description: 'Flujo de caja, cuentas por cobrar, pagos e impuestos.', subsidiaryIds: ['sub_1', 'sub_2', 'sub_3'], active: true },
  { id: 'dep_4', code: 'VEN-04', name: 'Ventas y Comercial', leader: 'Carlos Méndez', costCenter: 'CC-400', description: 'Prospección, cotizaciones, pedidos y atención a cuentas.', subsidiaryIds: ['sub_1', 'sub_3'], active: true },
  { id: 'dep_5', code: 'TEC-05', name: 'Tecnología y Sistemas', leader: 'Laura R.', costCenter: 'CC-500', description: 'Infraestructura TI, software ERP y soporte técnico.', subsidiaryIds: ['sub_1'], active: true },
]

const initialLocations: PhysicalLocationRecord[] = [
  { id: 'loc_1', code: 'CORP-CDMX', name: 'Sede Corporativa Reforma', type: 'Oficina corporativa', address: 'Paseo de la Reforma 222, Piso 14', city: 'Ciudad de México', state: 'CDMX', country: 'México', manager: 'Andrea Morales', subsidiaryIds: ['sub_1'], active: true },
  { id: 'loc_2', code: 'ALM-VALLEJO', name: 'Almacén Central Vallejo', type: 'Almacén / Bodega', address: 'Calz. Vallejo 1020, Bodega 4', city: 'Azcapotzalco', state: 'CDMX', country: 'México', manager: 'Roberto Santos', subsidiaryIds: ['sub_1', 'sub_2'], active: true },
  { id: 'loc_3', code: 'SUC-MTY', name: 'Sucursal y Bodega Monterrey', type: 'Sucursal', address: 'Av. Constitución 1400', city: 'Monterrey', state: 'Nuevo León', country: 'México', manager: 'Diego Fernández', subsidiaryIds: ['sub_2'], active: true },
  { id: 'loc_4', code: 'SUC-GDL', name: 'Punto de Operación Guadalajara', type: 'Punto de venta', address: 'Av. Chapultepec 480', city: 'Guadalajara', state: 'Jalisco', country: 'México', manager: 'Valentina Ruiz', subsidiaryIds: ['sub_1', 'sub_3'], active: true },
]

function normalizeSingleHeadquarters(items: SubsidiaryRecord[]): SubsidiaryRecord[] {
  return normalizeSubsidiariesHierarchy(items)
}

function loadStoredSubsidiaries(): SubsidiaryRecord[] {
  const raw = readStoredJson<SubsidiaryRecord[] | null>(STORAGE_KEYS.subsidiaries, null)
  if (!Array.isArray(raw)) return normalizeSingleHeadquarters(initialSubsidiaries)
  const parsed = raw
    .filter((item): item is SubsidiaryRecord => Boolean(item && typeof item.id === 'string' && typeof item.name === 'string'))
    .map((item) => ({
      ...item,
      code: String(item.code || '').toUpperCase(),
      country: item.country || 'México',
      currency: String(item.currency || 'MXN').toUpperCase(),
      isHolding: Boolean(item.isHolding),
      parentSubsidiaryId:
        typeof item.parentSubsidiaryId === 'string' && item.parentSubsidiaryId
          ? item.parentSubsidiaryId
          : null,
      active: item.active !== false,
    }))
  return normalizeSingleHeadquarters(parsed)
}

function normalizeSubsidiaryIdsList(ids: unknown, validSubIds: Set<string>, fallbackIds: string[] = []): string[] {
  if (!Array.isArray(ids)) return fallbackIds.filter((id) => validSubIds.has(id))
  const seen = new Set<string>()
  const next: string[] = []
  for (const rawId of ids) {
    if (typeof rawId !== 'string' || !validSubIds.has(rawId) || seen.has(rawId)) continue
    seen.add(rawId)
    next.push(rawId)
  }
  return next
}

function loadStoredDepartments(validSubIds: Set<string>): DepartmentRecord[] {
  const raw = readStoredJson<DepartmentRecord[] | null>(STORAGE_KEYS.departments, null)
  if (!Array.isArray(raw)) return initialDepartments
  return raw
    .filter((item): item is DepartmentRecord => Boolean(item && typeof item.id === 'string' && typeof item.name === 'string'))
    .map((item) => {
      const seedMatch = initialDepartments.find((d) => d.id === item.id)
      return {
        ...item,
        code: String(item.code || '').toUpperCase(),
        subsidiaryIds: normalizeSubsidiaryIdsList(
          item.subsidiaryIds,
          validSubIds,
          seedMatch?.subsidiaryIds || []
        ),
        active: item.active !== false,
      }
    })
}

function loadStoredLocations(validSubIds: Set<string>): PhysicalLocationRecord[] {
  const raw = readStoredJson<PhysicalLocationRecord[] | null>(STORAGE_KEYS.locations, null)
  if (!Array.isArray(raw)) return initialLocations
  return raw
    .filter((item): item is PhysicalLocationRecord => Boolean(item && typeof item.id === 'string' && typeof item.name === 'string'))
    .map((item) => {
      const seedMatch = initialLocations.find((l) => l.id === item.id)
      return {
        ...item,
        code: String(item.code || '').toUpperCase(),
        country: item.country || 'México',
        subsidiaryIds: normalizeSubsidiaryIdsList(
          item.subsidiaryIds,
          validSubIds,
          seedMatch?.subsidiaryIds || []
        ),
        active: item.active !== false,
      }
    })
}

function buildWarehousesFromLocations(persistedLocations: PhysicalLocationRecord[]): Warehouse[] {
  const matchedLocationIds = new Set<string>()
  const syncedDefaults = initialWarehouses
    .map((w) => {
      const matched = persistedLocations.find(
        (l) =>
          l.id === w.locationId ||
          l.code.toLowerCase() === w.code.toLowerCase() ||
          l.name.toLowerCase() === w.name.toLowerCase()
      )
      if (!matched) {
        return w.locationId ? null : w
      }
      matchedLocationIds.add(matched.id)
      return {
        ...w,
        active: matched.active,
        name: matched.name,
        city: matched.city,
        state: matched.state,
        address: matched.address,
        locationType: matched.type,
      }
    })
    .filter((w): w is Warehouse => w !== null)

  const extraWarehouses: Warehouse[] = persistedLocations
    .filter(
      (loc) =>
        !matchedLocationIds.has(loc.id) &&
        loc.id !== 'loc_1' &&
        !syncedDefaults.some(
          (w) =>
            w.locationId === loc.id ||
            w.code.toLowerCase() === loc.code.toLowerCase() ||
            w.name.toLowerCase() === loc.name.toLowerCase()
        )
    )
    .map((loc) => ({
      id: `wh_${loc.id}`,
      code: loc.code,
      name: loc.name,
      city: loc.city,
      state: loc.state,
      address: loc.address,
      capacityPercentage: 0,
      isDefault: false,
      active: loc.active,
      locationId: loc.id,
      locationType: loc.type,
    }))

  return [...syncedDefaults, ...extraWarehouses]
}

const accentOptions = [
  { id: 'green', label: 'Verde', color: '#456a61', description: 'Natural y equilibrado' },
  { id: 'blue', label: 'Azul', color: '#3f6f9f', description: 'Claro y profesional' },
  { id: 'purple', label: 'Morado', color: '#7860a6', description: 'Creativo y distintivo' },
  { id: 'terracotta', label: 'Terracota', color: '#b96e56', description: 'Cálido y cercano' },
] as const
type AccentTheme = typeof accentOptions[number]['id']
type CreateKind = 'client' | 'supplier' | 'opportunity' | 'activity'

const money = (value: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(value)

const SPANISH_MONTH_INDEX: Record<string, number> = {
  ene: 0, enero: 0,
  feb: 1, febrero: 1,
  mar: 2, marzo: 2,
  abr: 3, abril: 3,
  may: 4, mayo: 4,
  jun: 5, junio: 5,
  jul: 6, julio: 6,
  ago: 7, agosto: 7,
  sep: 8, sept: 8, septiembre: 8,
  oct: 9, octubre: 9,
  nov: 10, noviembre: 10,
  dic: 11, diciembre: 11,
}

const isDateInCurrentMonth = (rawDate: string, reference: Date): boolean => {
  const targetMonth = reference.getMonth()
  const targetYear = reference.getFullYear()
  const trimmed = rawDate.trim().toLowerCase()
  const spanishMatch = trimmed.match(/^(\d{1,2})\s+([a-záéíóú]+)\.?\s+(\d{4})$/i)
  if (spanishMatch) {
    const m = SPANISH_MONTH_INDEX[spanishMatch[2]]
    const y = Number(spanishMatch[3])
    return m === targetMonth && y === targetYear
  }
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (isoMatch) {
    return Number(isoMatch[1]) === targetYear && Number(isoMatch[2]) - 1 === targetMonth
  }
  const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (slashMatch) {
    return Number(slashMatch[3]) === targetYear && Number(slashMatch[2]) - 1 === targetMonth
  }
  return false
}

const pageRoutes: Record<string, string> = {
  Inicio: '/app',
  CRM: '/crm',
  Ventas: '/sales',
  Compras: '/purchases',
  Operaciones: '/operations',
  Finanzas: '/finance',
  Gastos: '/expenses',
  Reportes: '/reports',
  Administración: '/admin',
  Configuración: '/settings',
  'Centro de ayuda': '/help',
}

const pageFromPath = (pathname: string) => {
  if (pathname.startsWith('/crm')) return 'CRM'
  if (pathname.startsWith('/sales') || pathname.startsWith('/ventas')) return 'Ventas'
  if (
    pathname.startsWith('/purchases') ||
    pathname.startsWith('/compras') ||
    pathname === '/vendorbill' ||
    pathname === '/vendorbills'
  ) {
    return 'Compras'
  }
  if (pathname.startsWith('/operations') || pathname.startsWith('/operaciones')) return 'Operaciones'
  if (
    pathname === '/finance/company-expenses' ||
    pathname === '/finance/gastos-empresa' ||
    pathname === '/finanzas/gastos-empresa' ||
    pathname === '/finance/expenses' ||
    pathname === '/finance/gastos' ||
    pathname === '/finanzas/gastos'
  ) {
    return 'Gastos'
  }
  if (pathname.startsWith('/finance') || pathname.startsWith('/finanzas')) return 'Finanzas'
  if (pathname.startsWith('/expenses') || pathname.startsWith('/gastos')) return 'Gastos'
  if (pathname.startsWith('/reports') || pathname.startsWith('/reportes')) return 'Reportes'
  if (pathname.startsWith('/admin') || pathname.startsWith('/administracion')) return 'Administración'
  if (
    pathname.startsWith('/help') ||
    pathname.startsWith('/ayuda') ||
    pathname.startsWith('/centro-ayuda')
  ) {
    return 'Centro de ayuda'
  }
  const normalized = pathname.replace(/\/$/, '') || '/'
  if (normalized === '/app') return 'Inicio'
  return Object.entries(pageRoutes).find(([, route]) => route === normalized)?.[0] ?? 'Inicio'
}

const purchasesSectionFromPath = (pathname: string): PurchasesSectionTab =>
  pathname === '/purchases/requisitions' || pathname === '/compras/requisiciones'
    ? 'Requisiciones'
    : pathname === '/purchases/orders' || pathname === '/compras/ordenes'
    ? 'Órdenes de compra'
    : pathname === '/purchases/receptions' || pathname === '/compras/recepciones'
    ? 'Recepciones'
    : pathname === '/purchases/vendorbill' ||
      pathname === '/purchases/vendorbills' ||
      pathname === '/purchases/vendor-bills' ||
      pathname === '/vendorbill' ||
      pathname === '/vendorbills' ||
      pathname === '/purchases/invoices' ||
      pathname === '/compras/facturas'
    ? 'Facturas'
    : pathname === '/purchases/returns' || pathname === '/compras/devoluciones'
    ? 'Devoluciones'
    : 'Resumen'

const crmSectionFromPath = (pathname: string) =>
  pathname === '/crm/customers' || pathname === '/crm/clients' || pathname === '/crm/clientes'
    ? 'Clientes'
    : pathname === '/crm/vendors' || pathname === '/crm/suppliers' || pathname === '/crm/proveedores'
    ? 'Proveedores'
    : pathname === '/crm/employees' || pathname === '/crm/empleados'
    ? 'Empleados'
    : pathname === '/crm/payroll' || pathname === '/crm/nomina'
    ? 'Nómina'
    : pathname === '/crm/opportunities' || pathname === '/crm/oportunidades'
    ? 'Oportunidades'
    : pathname === '/crm/activities' || pathname === '/crm/actividades'
    ? 'Actividades'
    : 'Resumen'

const salesSectionFromPath = (pathname: string): SalesSectionTab =>
  pathname === '/sales/orders' || pathname === '/ventas/pedidos'
    ? 'Pedidos'
    : pathname === '/sales/invoices' || pathname === '/ventas/facturas'
    ? 'Facturas'
    : pathname === '/sales/returns' || pathname === '/ventas/devoluciones'
    ? 'Devoluciones'
    : pathname === '/sales/summary' || pathname === '/ventas/resumen'
    ? 'Resumen'
    : 'Cotizaciones'

const operationsSectionFromPath = (pathname: string): OperationsSectionTab =>
  pathname === '/operations/inventory' || pathname === '/operations/inventario' || pathname === '/operaciones/inventario'
    ? 'Inventario'
    : pathname === '/operations/transfers' || pathname === '/operations/traslados' || pathname === '/operaciones/traslados'
    ? 'Traslados'
    : pathname === '/operations/purchases' || pathname === '/operations/compras' || pathname === '/operaciones/compras'
    ? 'Compras'
    : pathname === '/operations/deliveries' || pathname === '/operations/entregas' || pathname === '/operaciones/entregas'
    ? 'Entregas'
    : pathname === '/operations/summary' || pathname === '/operations/resumen' || pathname === '/operaciones/resumen'
    ? 'Resumen'
    : 'Catálogo'

const financeSectionFromPath = (pathname: string) =>
  pathname === '/finance/accounting' || pathname === '/finance/cuentas-contables' || pathname === '/finanzas/cuentas-contables'
    ? 'Cuentas contables'
    : pathname === '/finance/ebp' || pathname === '/finance/pagos-bancarios' || pathname === '/finanzas/pagos-bancarios'
    ? 'Pagos Bancarios'
    : pathname === '/finance/payables' || pathname === '/finance/pagos' || pathname === '/finanzas/pagos'
    ? 'Pagos'
    : pathname === '/finance/summary' || pathname === '/finance/resumen' || pathname === '/finanzas/resumen'
    ? 'Resumen'
    : 'Cobros'

const expensesSectionFromPath = (pathname: string): ExpensesSectionTab =>
  pathname === '/expenses/ledger' || pathname === '/gastos/polizas'
    ? 'Registro y pólizas'
    : pathname === '/expenses/budgets' || pathname === '/gastos/presupuestos'
      ? 'Presupuestos y alertas'
      : pathname === '/expenses/recurring' || pathname === '/gastos/recurrentes'
        ? 'Gastos recurrentes'
        : 'Resumen y control'

const reportsSectionFromPath = (pathname: string): ReportsSectionTab =>
  pathname === '/reports/income-statement' || pathname === '/reportes/estado-resultados'
    ? 'Estado de Resultados'
    : pathname === '/reports/financial' || pathname === '/reportes/finanzas'
    ? 'Finanzas y Tesorería'
    : pathname === '/reports/payables-ebp' || pathname === '/reportes/cxp-ebp'
    ? 'CxP y Pagos EBP'
    : pathname === '/reports/sales' || pathname === '/reportes/ventas'
    ? 'Ventas y CxC'
    : pathname === '/reports/inventory' || pathname === '/reportes/inventario'
    ? 'Compras e Inventario'
    : pathname === '/reports/payroll' || pathname === '/reportes/nomina'
    ? 'Nómina y RRHH'
    : 'Resumen ejecutivo'

const adminSectionFromPath = (pathname: string): AdminSectionTab =>
  pathname.startsWith('/admin/subsidiaries') ||
  pathname.startsWith('/admin/subsidiarias') ||
  pathname.startsWith('/administracion/subsidiarias')
    ? 'Subsidiarias'
    : pathname === '/admin/locations' || pathname === '/admin/ubicaciones' || pathname === '/administracion/ubicaciones'
    ? 'Ubicaciones'
    : pathname === '/admin/return-workflows' ||
      pathname === '/admin/flujos-devoluciones' ||
      pathname === '/administracion/flujos-devoluciones'
    ? 'Flujos de devoluciones'
    : pathname === '/admin/summary' || pathname === '/admin/resumen' || pathname === '/administracion/resumen'
    ? 'Resumen'
    : pathname === '/admin/audit' || pathname === '/admin/auditoria' || pathname === '/administracion/auditoria'
    ? 'Historial de Auditoría'
    : 'Departamentos'

const subsidiaryIdFromPath = (pathname: string): string | null => {
  const prefixes = ['/admin/subsidiaries/', '/admin/subsidiarias/', '/administracion/subsidiarias/']
  for (const prefix of prefixes) {
    if (pathname.startsWith(prefix)) {
      const slug = pathname.slice(prefix.length).split('/')[0]?.trim()
      if (!slug) return null
      if (slug === 'nueva' || slug === 'new') return '__new__'
      try {
        return decodeURIComponent(slug)
      } catch {
        return slug
      }
    }
  }
  return null
}

interface AppContentProps {
  authSession: AuthSession
  onLogout: () => void
  onWorkspaceHydrationStarted?: () => void
}

function AppContent({ authSession, onLogout, onWorkspaceHydrationStarted }: AppContentProps) {
  const toast = useToast()
  const {
    t,
    regional,
    countryProfile,
    reportingCurrency,
    activeOperatingCurrencies,
    updateGeneralLocalization,
    updateRegional,
  } = useI18n()
  const activeCurrency = reportingCurrency || countryProfile.defaultCurrency
  const standardVatPct = countryProfile.vat.standardRatePct
  const standardVatRate = standardVatPct / 100
  const [activePage, setActivePage] = useState(() => pageFromPath(window.location.pathname))
  const [crmSection, setCrmSection] = useState(() => crmSectionFromPath(window.location.pathname))
  const [salesSection, setSalesSection] = useState<SalesSectionTab>(() => salesSectionFromPath(window.location.pathname))
  const [purchasesSection, setPurchasesSection] = useState<PurchasesSectionTab>(() => purchasesSectionFromPath(window.location.pathname))
  const [operationsSection, setOperationsSection] = useState<OperationsSectionTab>(() => operationsSectionFromPath(window.location.pathname))
  const [financeSection, setFinanceSection] = useState<'Cobros' | 'Pagos' | 'Pagos Bancarios' | 'Cuentas contables' | 'Resumen'>(() => financeSectionFromPath(window.location.pathname))
  const [expensesSection, setExpensesSection] = useState<ExpensesSectionTab>(() => expensesSectionFromPath(window.location.pathname))
  const [reportsSection, setReportsSection] = useState<ReportsSectionTab>(() => reportsSectionFromPath(window.location.pathname))
  const [adminSection, setAdminSection] = useState<AdminSectionTab>(() => adminSectionFromPath(window.location.pathname))
  const [selectedSubsidiaryId, setSelectedSubsidiaryId] = useState<string | null>(() =>
    subsidiaryIdFromPath(window.location.pathname)
  )
  const [isHydratingWorkspace, setIsHydratingWorkspace] = useState<boolean>(() =>
    Boolean(authSession.token)
  )
  const skipDataPersistRef = useRef(false)
  const [quotes, setQuotes] = useState<Quote[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.quotes, initialQuotes)
  )
  const [orders, setOrders] = useState<SalesOrder[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.orders, initialOrders)
  )
  const [customerReturns, setCustomerReturns] = useState<CustomerReturn[]>(() => loadStoredCustomerReturns())
  const [supplierReturns, setSupplierReturns] = useState<SupplierReturn[]>(() => loadStoredSupplierReturns())
  const [returnWorkflows, setReturnWorkflows] = useState<ReturnWorkflowsSettings>(() => loadStoredReturnWorkflows())
  const [presetOrderToInvoice, setPresetOrderToInvoice] = useState<SalesOrder | null>(null)
  const [presetInvoiceIdToView, setPresetInvoiceIdToView] = useState<string | null>(null)
  const [presetOrderFolioToView, setPresetOrderFolioToView] = useState<string | null>(null)
  const [subsidiaries, setSubsidiaries] = useState<SubsidiaryRecord[]>(() => loadStoredSubsidiaries())
  const [departments, setDepartments] = useState<DepartmentRecord[]>(() => {
    const validSubIds = new Set(loadStoredSubsidiaries().map((s) => s.id))
    return loadStoredDepartments(validSubIds)
  })
  const [locations, setLocations] = useState<PhysicalLocationRecord[]>(() => {
    const validSubIds = new Set(loadStoredSubsidiaries().map((s) => s.id))
    return loadStoredLocations(validSubIds)
  })
  const [warehouses, setWarehouses] = useState<Warehouse[]>(() => {
    const validSubIds = new Set(loadStoredSubsidiaries().map((s) => s.id))
    return buildWarehousesFromLocations(loadStoredLocations(validSubIds))
  })
  const [products, setProducts] = useState<ProductServiceItem[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.products, initialProductsAndServices)
  )
  const [presetCatalogSearchSku, setPresetCatalogSearchSku] = useState<string>('')
  const [presetInventorySearchSku, setPresetInventorySearchSku] = useState<string>('')
  const [inventory, setInventory] = useState<InventoryItemLocation[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.inventory, initialInventory)
  )
  const [transfers, setTransfers] = useState<InventoryTransfer[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.transfers, initialTransfers)
  )
  const [presetTransferItem, setPresetTransferItem] = useState<InventoryItemLocation | null>(null)
  const [categoryStockThresholds, setCategoryStockThresholds] = useState<CategoryStockThresholdRule[]>(
    () => loadStoredCategoryStockThresholds()
  )

  const inventoryRef = useRef<InventoryItemLocation[]>(inventory)
  inventoryRef.current = inventory
  const productsRef = useRef<ProductServiceItem[]>(products)
  productsRef.current = products

  useEffect(() => {
    const syncCategoryThresholds = (e: Event) => {
      const custom = e as CustomEvent<{ rules?: CategoryStockThresholdRule[] }>
      if (custom.detail?.rules) {
        setCategoryStockThresholds(custom.detail.rules)
      } else {
        setCategoryStockThresholds(loadStoredCategoryStockThresholds())
      }
    }
    window.addEventListener(CATEGORY_STOCK_THRESHOLDS_CHANGED_EVENT, syncCategoryThresholds)
    return () =>
      window.removeEventListener(CATEGORY_STOCK_THRESHOLDS_CHANGED_EVENT, syncCategoryThresholds)
  }, [])

  const productCategoryMap = useMemo(
    () => buildProductCategoryLookup(products),
    [products]
  )

  const effectiveInventory = useMemo<InventoryItemLocation[]>(() => {
    return inventory.map((item) => {
      const resolved = resolveEffectiveStockThreshold(
        item,
        categoryStockThresholds,
        productCategoryMap
      )
      if (resolved.effectiveMinStock === item.minStock && item.category === resolved.category) {
        return item
      }
      return {
        ...item,
        category: resolved.category,
        minStock: resolved.effectiveMinStock,
      }
    })
  }, [inventory, categoryStockThresholds, productCategoryMap])

  const syncedProducts = useMemo<ProductServiceItem[]>(
    () => deriveSyncedProducts(products, effectiveInventory),
    [products, effectiveInventory]
  )

  const handleUpdateCategoryThresholds = (nextRules: CategoryStockThresholdRule[]) => {
    setCategoryStockThresholds(nextRules)
    saveStoredCategoryStockThresholds(nextRules)
    const activeSummary = nextRules
      .filter((r) => r.enabled)
      .map(
        (r) =>
          `${r.category}: ${r.minStock} uds. (${r.mode === 'override_sku' ? 'Forzado' : 'Heredado'})`
      )
      .join(' · ')
    appendAuditLog({
      category: 'settings',
      crudOperation: 'UPDATE',
      entityType: 'Umbral por categoría',
      action: 'Actualización de umbrales de stock por categoría',
      detail: activeSummary || `${nextRules.length} categoría(s) configuradas`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
  }

  // Notificaciones Push y Alerta Persistente de Stock en Barra Superior
  const [pushEnabled, setPushEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('nexus_stock_push_alerts_config')
      if (saved) return JSON.parse(saved).enabled !== false
    } catch {
      // fallback
    }
    return true
  })

  // Sincronizar estado de notificaciones push si se modifica desde el dashboard ejecutivo
  useEffect(() => {
    const handlePushEvent = (e: Event) => {
      const custom = e as CustomEvent<{ enabled: boolean }>
      if (custom.detail && typeof custom.detail.enabled === 'boolean') {
        setPushEnabled(custom.detail.enabled)
      }
    }
    window.addEventListener('nexus_push_config_changed', handlePushEvent)
    return () => window.removeEventListener('nexus_push_config_changed', handlePushEvent)
  }, [])

  const handleTogglePush = (explicitVal?: boolean) => {
    const nextVal = typeof explicitVal === 'boolean' ? explicitVal : !pushEnabled
    setPushEnabled(nextVal)
    try {
      const saved = localStorage.getItem('nexus_stock_push_alerts_config')
      const current = saved ? JSON.parse(saved) : {}
      const updated = { ...current, enabled: nextVal }
      localStorage.setItem('nexus_stock_push_alerts_config', JSON.stringify(updated))
    } catch {
      // fallback
    }
    window.dispatchEvent(
      new CustomEvent('nexus_push_config_changed', { detail: { enabled: nextVal } })
    )
    if (nextVal) {
      toast.success(
        'Notificaciones push y alerta persistente activadas. Se mostrará el aviso en la barra superior ante stock crítico.',
        'Push de Stock activado'
      )
    } else {
      toast.info('Notificaciones push de stock pausadas.', 'Push de Stock')
    }
  }

  // Ítems de inventario bajo umbral mínimo (considerando umbrales por categoría y SKU)
  const lowStockItems = useMemo(() => {
    return effectiveInventory.filter((item) => item.stock <= item.minStock)
  }, [effectiveInventory])

  // Estado del Centro de Notificaciones Superior
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] = useState(false)
  const notificationCenterRef = useRef<HTMLDivElement>(null)

  // Control del modal de configuración de stock desde el centro de notificaciones
  const [isStockConfigOpen, setIsStockConfigOpen] = useState(false)
  const [stockConfigTab, setStockConfigTab] = useState<'thresholds' | 'push' | 'email'>('thresholds')

  const handleOpenStockConfigFromNotif = (tab: 'thresholds' | 'push' | 'email' = 'thresholds') => {
    setIsNotificationCenterOpen(false)
    if (
      tab === 'thresholds' &&
      !isFullAdmin &&
      !activeCapabilities.has('adjustThresholds') &&
      !activeCapabilities.has('sysConfig')
    ) {
      toast.warning(
        'Acceso restringido: tu rol no cuenta con permiso para ajustar umbrales de stock.',
        'Control de acceso'
      )
      return
    }
    setStockConfigTab(tab)
    setIsStockConfigOpen(true)
    if (activePage !== 'Inicio') {
      navigateTo('Inicio')
    }
  }

  // Cerrar centro de notificaciones al hacer clic fuera o presionar Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        notificationCenterRef.current &&
        !notificationCenterRef.current.contains(e.target as Node)
      ) {
        setIsNotificationCenterOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsNotificationCenterOpen(false)
      }
    }
    if (isNotificationCenterOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleKeyDown)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isNotificationCenterOpen])
  const [movements, setMovements] = useState<StockMovement[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.movements, initialMovements)
  )
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.purchaseOrders, initialPurchaseOrders)
  )
  const [requisitions, setRequisitions] = useState<PurchaseRequisition[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.requisitions, initialRequisitions)
  )
  const [shipments, setShipments] = useState<ShipmentDelivery[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.shipments, initialShipments)
  )
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.bankAccounts, initialBankAccounts)
  )
  const [receivables, setReceivables] = useState<InvoiceReceivable[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.receivables, initialReceivables)
  )
  const [payables, setPayables] = useState<BillPayable[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.payables, initialPayables)
  )
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.expenses, initialExpenses)
  )
  const [expenseBudgets, setExpenseBudgets] = useState<ExpenseBudgetRule[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.expenseBudgets, initialExpenseBudgets)
  )
  const [recurringExpenses, setRecurringExpenses] = useState<RecurringExpenseTemplate[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.recurringExpenses, initialRecurringExpenses)
  )
  const [transactions, setTransactions] = useState<PaymentTransaction[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.transactions, initialTransactions)
  )
  const [chartAccounts, setChartAccounts] = useState<ChartAccount[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.chartAccounts, initialChartAccounts)
  )
  const [payrollRuns, setPayrollRuns] = useState<PayrollRunRecord[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.payrollRuns, initialPayrollRuns)
  )

  const quotesRef = useRef(quotes)
  quotesRef.current = quotes
  const ordersRef = useRef(orders)
  ordersRef.current = orders
  const purchaseOrdersRef = useRef(purchaseOrders)
  purchaseOrdersRef.current = purchaseOrders
  const transfersRef = useRef(transfers)
  transfersRef.current = transfers
  const shipmentsRef = useRef(shipments)
  shipmentsRef.current = shipments
  const receivablesRef = useRef(receivables)
  receivablesRef.current = receivables
  const payablesRef = useRef(payables)
  payablesRef.current = payables
  const chartAccountsRef = useRef(chartAccounts)
  chartAccountsRef.current = chartAccounts
  const skipEbpFinanceSyncRef = useRef(false)

  const runApiSync = (task: Promise<unknown>, fallbackTitle = 'Error de sincronización') => {
    if (!isApiAuthenticated()) return
    void task.catch((err) => {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo sincronizar la operación con el servidor.'
      toast.error(msg, fallbackTitle)
    })
  }

  const [marginAlertSettings, setMarginAlertSettings] = useState<MarginAlertSettings>(() =>
    loadMarginAlertSettings()
  )

  useEffect(() => {
    const syncMarginAlertSettings = (e: Event) => {
      const custom = e as CustomEvent<{ settings?: MarginAlertSettings }>
      if (custom.detail?.settings) {
        setMarginAlertSettings(custom.detail.settings)
      } else {
        setMarginAlertSettings(loadMarginAlertSettings())
      }
    }
    const handleStorageSync = (e: StorageEvent) => {
      if (!e.key || e.key === 'aes_nexus_pnl_margin_alerts_v1') {
        setMarginAlertSettings(loadMarginAlertSettings())
      }
    }
    window.addEventListener(MARGIN_ALERTS_CHANGED_EVENT, syncMarginAlertSettings)
    window.addEventListener('storage', handleStorageSync)
    return () => {
      window.removeEventListener(MARGIN_ALERTS_CHANGED_EVENT, syncMarginAlertSettings)
      window.removeEventListener('storage', handleStorageSync)
    }
  }, [])

  const livePnlMarginEval = useMemo(() => {
    const computedPnl = computeIncomeStatementData({
      scopedExpenses: expenses.filter((e) => e.status !== 'Cancelado'),
      allExpenses: expenses,
      chartAccounts,
      scopedReceivables: receivables,
      allReceivables: receivables,
      scopedOrders: orders,
      allOrders: orders,
      inventory,
      scopedPayrollRuns: payrollRuns,
      allPayrollRuns: payrollRuns,
      sourceMode: 'consolidated',
      taxRate: 30,
      currencyFilter: 'Todas',
      hasScopedDateOrOrgFilter: false,
    })
    return evaluateMarginAlerts({
      operatingMarginPct: computedPnl.operatingMarginPct,
      netMarginPct: computedPnl.netMarginPct,
      operatingIncome: computedPnl.operatingIncome,
      netIncome: computedPnl.netIncome,
      totalRevenue: computedPnl.totalRevenue,
      settings: marginAlertSettings,
    })
  }, [expenses, chartAccounts, receivables, orders, inventory, payrollRuns, marginAlertSettings])

  const prevGlobalPnlBreachRef = useRef<string | null>(null)
  useEffect(() => {
    const signature = livePnlMarginEval.triggeredAlerts
      .map((a) => `${a.id}:${a.severity}:${a.targetPct}`)
      .join('|')
    if (prevGlobalPnlBreachRef.current === null) {
      prevGlobalPnlBreachRef.current = signature
      return
    }
    const isViewingPnl =
      activePage === 'Reportes' && reportsSection === 'Estado de Resultados'
    if (
      !isViewingPnl &&
      signature !== '' &&
      signature !== prevGlobalPnlBreachRef.current &&
      marginAlertSettings.enabled &&
      marginAlertSettings.notifyInAppToast &&
      pushEnabled
    ) {
      const hasCritical = livePnlMarginEval.triggeredAlerts.some(
        (a) => a.severity === 'critical'
      )
      const summary = livePnlMarginEval.triggeredAlerts.map((a) => a.message).join(' ')
      if (hasCritical) {
        toast.error(summary, 'Alerta crítica · Estado de Resultados')
      } else {
        toast.warning(summary, 'Alerta de margen · Estado de Resultados')
      }
    }
    prevGlobalPnlBreachRef.current = signature
  }, [
    livePnlMarginEval.triggeredAlerts,
    marginAlertSettings.enabled,
    marginAlertSettings.notifyInAppToast,
    pushEnabled,
    activePage,
    reportsSection,
    toast,
  ])

  useEffect(() => {
    writeStoredJson(STORAGE_KEYS.subsidiaries, subsidiaries)
  }, [subsidiaries])

  useEffect(() => {
    writeStoredJson(STORAGE_KEYS.departments, departments)
  }, [departments])

  useEffect(() => {
    writeStoredJson(STORAGE_KEYS.locations, locations)
  }, [locations])

  // Centro de Notificaciones: Avisos dinámicos conectados a Operaciones, Finanzas y Ventas + estado leído/descartado
  const [notifPrefState, setNotifPrefState] = useState<{
    read: Record<string, string>
    dismissed: Record<string, string>
  }>(() => {
    try {
      const saved = window.localStorage.getItem('aes_nexus_notif_status_v1')
      if (saved) {
        const parsed = JSON.parse(saved)
        return {
          read: parsed?.read && typeof parsed.read === 'object' ? parsed.read : {},
          dismissed: parsed?.dismissed && typeof parsed.dismissed === 'object' ? parsed.dismissed : {},
        }
      }
    } catch {
      // fallback
    }
    return { read: {}, dismissed: {} }
  })

  useEffect(() => {
    try {
      window.localStorage.setItem('aes_nexus_notif_status_v1', JSON.stringify(notifPrefState))
    } catch {
      // ignore storage errors
    }
  }, [notifPrefState])

  type SystemNotice = {
    id: string
    fingerprint: string
    tone: 'blue' | 'amber' | 'green'
    title: string
    desc: string
    meta: string
    targetModule: 'Compras' | 'Operaciones' | 'Finanzas' | 'Ventas' | 'Reportes'
    targetSection: string
    actionLabel: string
  }

  const liveSystemNotifications = useMemo<SystemNotice[]>(() => {
    const items: SystemNotice[] = []

    if (
      marginAlertSettings.enabled &&
      marginAlertSettings.notifyNotificationCenter &&
      livePnlMarginEval.triggeredAlerts.length > 0
    ) {
      const breachedNames = livePnlMarginEval.triggeredAlerts
        .map((a) => a.metricLabel)
        .join(' y ')
      items.push({
        id: 'pnl_margin_alert',
        fingerprint: livePnlMarginEval.triggeredAlerts
          .map(
            (a) =>
              `${a.id}:${a.severity}:${a.currentPct.toFixed(1)}:${a.targetPct.toFixed(1)}`
          )
          .join('|'),
        tone: 'amber',
        title: `Alerta de rentabilidad: ${breachedNames} bajo objetivo`,
        desc: livePnlMarginEval.triggeredAlerts.map((a) => a.message).join(' '),
        meta: 'Reportes · Estado de Resultados',
        targetModule: 'Reportes',
        targetSection: 'Estado de Resultados',
        actionLabel: 'Ir a Estado de Resultados',
      })
    }

    const pendingShipments = shipments.filter(
      (s) => s.status === 'Preparando' || s.status === 'En ruta'
    )
    if (pendingShipments.length > 0) {
      items.push({
        id: 'ops_shipments',
        fingerprint: `${pendingShipments.length}:${pendingShipments.map((s) => `${s.id}-${s.status}`).join(',')}`,
        tone: 'blue',
        title: `${pendingShipments.length} envío${pendingShipments.length > 1 ? 's' : ''} por completar entrega`,
        desc: `${pendingShipments
          .slice(0, 2)
          .map((s) => `${s.folio} (${s.clientCompany})`)
          .join(', ')}${pendingShipments.length > 2 ? ` y ${pendingShipments.length - 2} más` : ''} en estado ${pendingShipments[0].status.toLowerCase()}.`,
        meta: 'Operaciones · Entregas',
        targetModule: 'Operaciones',
        targetSection: 'Entregas',
        actionLabel: 'Ir a Entregas',
      })
    }

    const pendingPurchaseOrders = purchaseOrders.filter(
      (po) => po.status === 'Emitida' || po.status === 'Recepción parcial'
    )
    if (pendingPurchaseOrders.length > 0) {
      items.push({
        id: 'ops_purchases',
        fingerprint: `${pendingPurchaseOrders.length}:${pendingPurchaseOrders.map((p) => `${p.id}-${p.status}`).join(',')}`,
        tone: 'blue',
        title: `${pendingPurchaseOrders.length} orden${pendingPurchaseOrders.length > 1 ? 'es' : ''} de compra por recibir`,
        desc: `${pendingPurchaseOrders
          .slice(0, 2)
          .map((p) => `${p.folio} (${p.supplierCompany})`)
          .join(', ')}${pendingPurchaseOrders.length > 2 ? ` y ${pendingPurchaseOrders.length - 2} más` : ''} esperando recepción en almacén.`,
        meta: 'Compras · Recepciones',
        targetModule: 'Compras',
        targetSection: 'Recepciones',
        actionLabel: 'Ir a Compras',
      })
    }

    const pendingReceivables = receivables.filter(
      (inv) => inv.balance > 0 && inv.status !== 'Pagada'
    )
    if (pendingReceivables.length > 0) {
      const overdueCount = pendingReceivables.filter((inv) => inv.status === 'Vencida').length
      const pendingTotal = pendingReceivables.reduce((sum, inv) => sum + inv.balance, 0)
      items.push({
        id: 'fin_receivables',
        fingerprint: `${pendingReceivables.length}:${overdueCount}:${pendingTotal}:${pendingReceivables.map((r) => r.id).join(',')}`,
        tone: 'amber',
        title:
          overdueCount > 0
            ? `${pendingReceivables.length} factura${pendingReceivables.length > 1 ? 's' : ''} por cobrar (${overdueCount} vencida${overdueCount > 1 ? 's' : ''})`
            : `${pendingReceivables.length} factura${pendingReceivables.length > 1 ? 's' : ''} pendiente${pendingReceivables.length > 1 ? 's' : ''} de cobro`,
        desc: `Saldo pendiente de ${money(pendingTotal)} (${pendingReceivables
          .slice(0, 2)
          .map((r) => r.folio)
          .join(', ')}${pendingReceivables.length > 2 ? '…' : ''}).`,
        meta: 'Finanzas · Cobros',
        targetModule: 'Finanzas',
        targetSection: 'Cobros',
        actionLabel: 'Ir a Cobros',
      })
    }

    const pendingPayables = payables.filter((b) => b.balance > 0 && b.status !== 'Pagada')
    if (pendingPayables.length > 0) {
      const payablesTotal = pendingPayables.reduce((sum, b) => sum + b.balance, 0)
      items.push({
        id: 'fin_payables',
        fingerprint: `${pendingPayables.length}:${payablesTotal}:${pendingPayables.map((b) => b.id).join(',')}`,
        tone: 'amber',
        title: `${pendingPayables.length} cuenta${pendingPayables.length > 1 ? 's' : ''} por pagar a proveedores`,
        desc: `Saldo comprometido por ${money(payablesTotal)} (${pendingPayables
          .slice(0, 2)
          .map((b) => b.folio)
          .join(', ')}${pendingPayables.length > 2 ? '…' : ''}).`,
        meta: 'Finanzas · Pagos',
        targetModule: 'Finanzas',
        targetSection: 'Pagos',
        actionLabel: 'Ir a Pagos',
      })
    }

    const unbilledOrders = orders.filter(
      (o) => o.status !== 'Cancelado' && !(o.invoiceIds && o.invoiceIds.length > 0)
    )
    if (unbilledOrders.length > 0) {
      items.push({
        id: 'sales_unbilled_orders',
        fingerprint: `${unbilledOrders.length}:${unbilledOrders.map((o) => o.id).join(',')}`,
        tone: 'green',
        title: `${unbilledOrders.length} pedido${unbilledOrders.length > 1 ? 's' : ''} confirmado${unbilledOrders.length > 1 ? 's' : ''} sin facturar`,
        desc: `${unbilledOrders
          .slice(0, 2)
          .map((o) => `${o.folio} (${o.clientCompany})`)
          .join(', ')}${unbilledOrders.length > 2 ? ` y ${unbilledOrders.length - 2} más` : ''} listo para facturación.`,
        meta: 'Ventas · Facturas',
        targetModule: 'Ventas',
        targetSection: 'Facturas',
        actionLabel: 'Ir a Facturas',
      })
    }

    const openQuotes = quotes.filter(
      (q) => (q.status === 'Enviada' || q.status === 'Borrador') && !q.convertedToOrderId
    )
    if (openQuotes.length > 0) {
      items.push({
        id: 'sales_open_quotes',
        fingerprint: `${openQuotes.length}:${openQuotes.map((q) => `${q.id}-${q.status}`).join(',')}`,
        tone: 'green',
        title: `${openQuotes.length} cotización${openQuotes.length > 1 ? 'es' : ''} abierta${openQuotes.length > 1 ? 's' : ''} en seguimiento`,
        desc: `${openQuotes
          .slice(0, 2)
          .map((q) => `${q.folio} (${q.clientCompany})`)
          .join(', ')}${openQuotes.length > 2 ? ` y ${openQuotes.length - 2} más` : ''} por aprobar o convertir a pedido.`,
        meta: 'Ventas · Cotizaciones',
        targetModule: 'Ventas',
        targetSection: 'Cotizaciones',
        actionLabel: 'Ir a Cotizaciones',
      })
    }

    return items
  }, [
    shipments,
    purchaseOrders,
    receivables,
    payables,
    orders,
    quotes,
    marginAlertSettings.enabled,
    marginAlertSettings.notifyNotificationCenter,
    livePnlMarginEval.triggeredAlerts,
  ])

  const activeSystemNotifications = useMemo(
    () =>
      liveSystemNotifications.filter(
        (n) => notifPrefState.dismissed[n.id] !== n.fingerprint
      ),
    [liveSystemNotifications, notifPrefState.dismissed]
  )

  const unreadSystemNotifsCount = useMemo(
    () =>
      activeSystemNotifications.filter((n) => notifPrefState.read[n.id] !== n.fingerprint)
        .length,
    [activeSystemNotifications, notifPrefState.read]
  )

  const readSystemNotifsCount = activeSystemNotifications.length - unreadSystemNotifsCount
  const dismissedSystemNotifsCount =
    liveSystemNotifications.length - activeSystemNotifications.length

  const markSystemNotifRead = (id: string, fingerprint: string, read = true) => {
    setNotifPrefState((prev) => {
      const nextRead = { ...prev.read }
      if (read) {
        nextRead[id] = fingerprint
      } else {
        delete nextRead[id]
      }
      return { ...prev, read: nextRead }
    })
  }

  const dismissSystemNotif = (id: string, fingerprint: string) => {
    setNotifPrefState((prev) => ({
      read: { ...prev.read, [id]: fingerprint },
      dismissed: { ...prev.dismissed, [id]: fingerprint },
    }))
  }

  const markAllSystemNotifsRead = () => {
    setNotifPrefState((prev) => {
      const nextRead = { ...prev.read }
      activeSystemNotifications.forEach((n) => {
        nextRead[n.id] = n.fingerprint
      })
      return { ...prev, read: nextRead }
    })
  }

  const clearReadSystemNotifs = () => {
    setNotifPrefState((prev) => {
      const nextDismissed = { ...prev.dismissed }
      activeSystemNotifications.forEach((n) => {
        if (prev.read[n.id] === n.fingerprint) {
          nextDismissed[n.id] = n.fingerprint
        }
      })
      return { ...prev, dismissed: nextDismissed }
    })
  }

  const restoreDismissedSystemNotifs = () => {
    setNotifPrefState((prev) => ({
      ...prev,
      dismissed: {},
    }))
  }
  const [employees, setEmployees] = useState<EmployeeRecord[]>(() => {
    try {
      const saved = window.localStorage.getItem('aes_nexus_employees_v1')
      if (saved) {
        const parsed = JSON.parse(saved) as EmployeeRecord[]
        if (Array.isArray(parsed) && parsed.length > 0) {
          const validRoleIds = new Set(loadStoredRoleDefinitions().map((r) => r.id))
          return parsed.map((emp) => {
            const fallbackRoles = initialEmployees.find((i) => i.id === emp.id)?.roles || []
            const rawRoles = Array.isArray(emp.roles) ? emp.roles : fallbackRoles
            const filteredRoles = rawRoles.filter((id) => validRoleIds.has(id))
            const hasAccess = emp.hasSystemAccess !== false && filteredRoles.length > 0
            return {
              ...emp,
              hasSystemAccess: hasAccess,
              roles: hasAccess ? filteredRoles : [],
            }
          })
        }
      }
    } catch {
      // fallback
    }
    return initialEmployees
  })

  useEffect(() => {
    try {
      window.localStorage.setItem('aes_nexus_employees_v1', JSON.stringify(employees))
    } catch {
      // ignore storage quota errors
    }
  }, [employees])

  useEffect(() => {
    const syncEmployeeRoles = () => {
      const validIds = new Set(loadStoredRoleDefinitions().map((r) => r.id))
      setEmployees((prev) => {
        let changed = false
        const next = prev.map((emp) => {
          const filtered = (emp.roles || []).filter((rId) => validIds.has(rId))
          const nextAccess = emp.hasSystemAccess !== false && filtered.length > 0
          if (filtered.length !== (emp.roles || []).length || emp.hasSystemAccess !== nextAccess) {
            changed = true
            return { ...emp, hasSystemAccess: nextAccess, roles: nextAccess ? filtered : [] }
          }
          return emp
        })
        return changed ? next : prev
      })
    }
    window.addEventListener(ROLES_CHANGED_EVENT, syncEmployeeRoles)
    return () => window.removeEventListener(ROLES_CHANGED_EVENT, syncEmployeeRoles)
  }, [])

  // Active User / Role-Based Access Control (RBAC)
  const [roleDefinitions, setRoleDefinitions] = useState<RoleDefinition[]>(() =>
    loadStoredRoleDefinitions()
  )
  const [workspaceUsers, setWorkspaceUsers] = useState<WorkspaceUserRecord[]>(() =>
    loadStoredWorkspaceUsers()
  )
  const [activeSessionId, setActiveSessionId] = useState<string>('auth:current')
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  const [isTopbarRoleMenuOpen, setIsTopbarRoleMenuOpen] = useState(false)
  const topbarRoleMenuRef = useRef<HTMLDivElement>(null)
  const [roleLoginDialogMode, setRoleLoginDialogMode] = useState<'modal' | 'gate' | null>(null)

  useEffect(() => {
    const syncRoles = () => setRoleDefinitions(loadStoredRoleDefinitions())
    const syncUsers = () => setWorkspaceUsers(loadStoredWorkspaceUsers())
    window.addEventListener(ROLES_CHANGED_EVENT, syncRoles)
    window.addEventListener(USERS_CHANGED_EVENT, syncUsers)
    window.addEventListener('storage', syncRoles)
    window.addEventListener('storage', syncUsers)
    return () => {
      window.removeEventListener(ROLES_CHANGED_EVENT, syncRoles)
      window.removeEventListener(USERS_CHANGED_EVENT, syncUsers)
      window.removeEventListener('storage', syncRoles)
      window.removeEventListener('storage', syncUsers)
    }
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, activeSessionId)
    } catch {
      // ignore storage errors
    }
  }, [activeSessionId])

  useEffect(() => {
    if (!isProfileMenuOpen) return
    const handleClickOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setIsProfileMenuOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsProfileMenuOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [isProfileMenuOpen])

  useEffect(() => {
    if (!isTopbarRoleMenuOpen) return
    const handleClickOutside = (e: MouseEvent) => {
      if (topbarRoleMenuRef.current && !topbarRoleMenuRef.current.contains(e.target as Node)) {
        setIsTopbarRoleMenuOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsTopbarRoleMenuOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [isTopbarRoleMenuOpen])

  const getRoleDisplayName = (roleId: RoleKey) => {
    const found = roleDefinitions.find((r) => r.id === roleId)
    return found?.name || roleId
  }

  const activeSessionProfile = useMemo(() => {
    const validRoleIds = new Set(roleDefinitions.map((r) => r.id))

    if (activeSessionId === 'auth:current') {
      const assignedRoles = authSession.activeRoleIds.filter((id) => validRoleIds.has(id))
      const primaryRole: RoleKey =
        assignedRoles[0] || roleDefinitions[0]?.id || 'Administrador'
      return {
        key: `auth:${authSession.user.id}`,
        kind: 'user' as const,
        baseUserId: authSession.user.id,
        activeRoleId: primaryRole,
        name: authSession.user.fullName,
        initials: authSession.user.avatarInitials,
        roles: [primaryRole],
        isActive: true,
        statusLabel: 'Activo',
        subtitle: getRoleDisplayName(primaryRole),
      }
    }

    if (activeSessionId.startsWith('userrole:')) {
      const rest = activeSessionId.slice('userrole:'.length)
      const sepIndex = rest.indexOf(':')
      const userId = sepIndex >= 0 ? rest.slice(0, sepIndex) : rest
      const requestedRoleId = sepIndex >= 0 ? rest.slice(sepIndex + 1) : ''
      const user =
        workspaceUsers.find((u) => u.id === userId) ||
        workspaceUsers.find((u) => u.status === 'active') ||
        workspaceUsers[0]
      const resolvedRoleId = validRoleIds.has(requestedRoleId)
        ? requestedRoleId
        : getWorkspaceUserRoleIds(user, validRoleIds)[0] || roleDefinitions[0]?.id || 'Administrador'
      const isActive = user.status === 'active'
      const roleTitle = getRoleDisplayName(resolvedRoleId)
      return {
        key: `userrole:${user.id}:${resolvedRoleId}`,
        kind: 'userrole' as const,
        baseUserId: user.id,
        activeRoleId: resolvedRoleId,
        name: user.name,
        initials: user.avatarInitials,
        roles: [resolvedRoleId],
        isActive,
        statusLabel: isActive ? 'Activo' : 'Suspendido',
        subtitle: !isActive ? 'Suspendido' : roleTitle,
      }
    }

    if (activeSessionId.startsWith('role:')) {
      const requestedRoleId = activeSessionId.slice('role:'.length)
      const resolvedRoleId = validRoleIds.has(requestedRoleId)
        ? requestedRoleId
        : roleDefinitions[0]?.id || 'Administrador'
      const roleTitle = getRoleDisplayName(resolvedRoleId)
      const fallbackUser = workspaceUsers.find((u) => u.status === 'active') || workspaceUsers[0]
      return {
        key: `role:${resolvedRoleId}`,
        kind: 'role' as const,
        baseUserId: fallbackUser?.id || 'usr_1',
        activeRoleId: resolvedRoleId,
        name: roleTitle,
        initials: roleTitle.slice(0, 2).toUpperCase(),
        roles: [resolvedRoleId],
        isActive: true,
        statusLabel: 'Activo',
        subtitle: `Rol activo · ${roleTitle}`,
      }
    }

    if (activeSessionId.startsWith('emp:')) {
      const empId = activeSessionId.slice(4)
      const emp = employees.find((e) => e.id === empId)
      if (emp) {
        const isSysUser = isEmployeeSystemUser(emp, validRoleIds)
        const empRoles = isSysUser ? (emp.roles || []).filter((id) => validRoleIds.has(id)) : []
        const primaryEmpRole = empRoles[0]
        const isActive = isSysUser && emp.status !== 'Inactivo'
        const fallbackUser = workspaceUsers.find((u) => u.status === 'active') || workspaceUsers[0]
        return {
          key: `emp:${emp.id}`,
          kind: 'employee' as const,
          baseUserId: fallbackUser?.id || 'usr_1',
          activeRoleId: primaryEmpRole || roleDefinitions[0]?.id || 'Administrador',
          name: emp.fullName,
          initials: emp.initials,
          roles: primaryEmpRole ? [primaryEmpRole] : [],
          isActive,
          statusLabel: !isSysUser ? 'Sin acceso' : emp.status,
          subtitle: !isSysUser
            ? 'Solo empleado (sin acceso)'
            : emp.status === 'Inactivo'
            ? 'Inactivo'
            : primaryEmpRole
            ? getRoleDisplayName(primaryEmpRole)
            : 'Sin rol asignado',
        }
      }
    }

    const userId = activeSessionId.startsWith('user:') ? activeSessionId.slice(5) : activeSessionId
    const user = workspaceUsers.find((u) => u.id === userId) || workspaceUsers[0]
    const userRoles = getWorkspaceUserRoleIds(user, validRoleIds)
    const primaryUserRole = userRoles[0]
    const isActive = user.status === 'active'
    const roleText = primaryUserRole ? getRoleDisplayName(primaryUserRole) : 'Sin rol asignado'
    return {
      key: `user:${user.id}`,
      kind: 'user' as const,
      baseUserId: user.id,
      activeRoleId: primaryUserRole || roleDefinitions[0]?.id || 'Administrador',
      name: user.name,
      initials: user.avatarInitials,
      roles: primaryUserRole ? [primaryUserRole] : [],
      isActive,
      statusLabel: isActive ? 'Activo' : 'Suspendido',
      subtitle: !isActive ? 'Suspendido' : roleText,
    }
  }, [activeSessionId, employees, workspaceUsers, roleDefinitions, authSession])

  const activeActorUserId = useMemo(() => {
    if (activeSessionProfile.kind === 'employee') {
      return activeSessionProfile.key.slice(4) || activeSessionProfile.baseUserId
    }
    if (activeSessionProfile.kind === 'role') {
      return activeSessionProfile.key
    }
    return activeSessionProfile.baseUserId
  }, [activeSessionProfile])

  const {
    isFullAdmin,
    capabilities: activeCapabilities,
    sectionAccess: activeSectionAccess,
  } = useMemo(
    () =>
      resolveEffectiveAccess(
        activeSessionProfile.roles,
        roleDefinitions,
        activeSessionProfile.isActive
      ),
    [activeSessionProfile, roleDefinitions]
  )

  const initialLoginLoggedRef = useRef(false)

  useEffect(() => {
    if (initialLoginLoggedRef.current) return
    initialLoginLoggedRef.current = true
    try {
      const storageKey = 'aes_nexus_initial_login_logged_v1'
      if (window.sessionStorage.getItem(storageKey)) return
      window.sessionStorage.setItem(storageKey, activeSessionProfile.key)
    } catch {
      // ignore sessionStorage access errors
    }
    const deviceBrowser = detectClientDeviceBrowser()
    const ipAddress = resolveSessionIpAddress(activeSessionProfile.key)
    const roleLabel = activeSessionProfile.subtitle
    appendAuditLog({
      category: 'session',
      action: 'Inicio de sesión en el ambiente',
      detail: `Acceso confirmado · Rol: ${roleLabel} · IP ${ipAddress} · ${deviceBrowser}`,
      user: activeSessionProfile.name,
      sessionMeta: {
        roleLabel,
        ipAddress,
        deviceBrowser,
      },
    })
  }, [activeSessionProfile.key, activeSessionProfile.name, activeSessionProfile.subtitle])

  const handleSelectSessionProfile = (sessionKey: string, label: string, subtitle: string) => {
    const isSwitching = sessionKey !== activeSessionProfile.key
    setActiveSessionId(sessionKey)
    setIsProfileMenuOpen(false)
    setIsTopbarRoleMenuOpen(false)
    if (isSwitching) {
      const deviceBrowser = detectClientDeviceBrowser()
      const ipAddress = resolveSessionIpAddress(sessionKey)
      appendAuditLog({
        category: 'session',
        action: 'Inicio de sesión en el ambiente',
        detail: `Acceso confirmado · Rol: ${subtitle} · IP ${ipAddress} · ${deviceBrowser}`,
        user: label,
        sessionMeta: {
          roleLabel: subtitle,
          ipAddress,
          deviceBrowser,
        },
      })
      try {
        window.sessionStorage.setItem('aes_nexus_initial_login_logged_v1', sessionKey)
      } catch {
        // ignore sessionStorage access errors
      }
    }
    toast.info(`Sesión activa: ${label} (${subtitle})`, 'Cambio de perfil')
  }

  const handleSwitchActiveRole = (
    roleSelection: RoleKey,
    overrideUserId?: string
  ) => {
    const candidateUser =
      workspaceUsers.find((u) => u.id === (overrideUserId || activeSessionProfile.baseUserId)) ||
      workspaceUsers.find((u) => u.status === 'active') ||
      workspaceUsers[0]
    const targetUser =
      candidateUser && candidateUser.status === 'active'
        ? candidateUser
        : workspaceUsers.find((u) => u.status === 'active') || candidateUser

    if (!targetUser) return

    const nextSessionKey = `userrole:${targetUser.id}:${roleSelection}`
    const nextRoles: RoleKey[] = [roleSelection]
    const nextSubtitle = getRoleDisplayName(roleSelection)

    handleSelectSessionProfile(nextSessionKey, targetUser.name, nextSubtitle)
    setRoleLoginDialogMode(null)

    const nextAccess = resolveEffectiveAccess(nextRoles, roleDefinitions, true)
    if (
      activePage !== 'Inicio' &&
      !canAccessModule(
        activePage,
        nextAccess.capabilities,
        nextAccess.isFullAdmin,
        true,
        nextAccess.sectionAccess
      )
    ) {
      navigateTo('Inicio')
    }
  }
  const [ebpPacks, setEbpPacks] = useState<BankFormatPack[]>(() => {
    try {
      const saved = window.localStorage.getItem('aes_nexus_ebp_packs_v1')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
    } catch {
      // fallback
    }
    return initialBankFormatPacks
  })
  const [ebpBatches, setEbpBatches] = useState<ElectronicPaymentBatch[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.ebpBatches, initialEbpBatches)
  )
  const [globalEbpWizard, setGlobalEbpWizard] = useState<{
    isOpen: boolean
    batchType: 'Nómina' | 'Proveedores'
    defaultAggregationMode?: EbpAggregationMode
    sourceRefId: string
    sourceFolio: string
    candidates: EbpWizardCandidateLine[]
  }>({
    isOpen: false,
    batchType: 'Nómina',
    sourceRefId: '',
    sourceFolio: '',
    candidates: [],
  })
  const [editingSupplierBank, setEditingSupplierBank] = useState<DirectoryRecord | null>(null)
  const [detailDirectory, setDetailDirectory] = useState<{
    kind: 'client' | 'supplier'
    record: DirectoryRecord
  } | null>(null)
  const [editingDirectory, setEditingDirectory] = useState<{
    kind: 'client' | 'supplier'
    originalEmail: string
    originalCompany: string
    record: DirectoryRecord
  } | null>(null)
  const [editingOpportunity, setEditingOpportunity] = useState<{
    index: number
    company: string
    person: string
    value: string
    stage: string
    date: string
  } | null>(null)
  const [confirmDeleteOpp, setConfirmDeleteOpp] = useState(false)
  const [editingActivity, setEditingActivity] = useState<{
    index: number
    title: string
    company: string
    date: string
    time: string
    icon: string
    tone: 'blue' | 'amber' | 'green'
    status: CrmActivityStatus
    notes: string
  } | null>(null)
  const [confirmDeleteAct, setConfirmDeleteAct] = useState(false)

  const handleUpdateEbpPacks = (next: BankFormatPack[]) => {
    const prev = ebpPacks
    setEbpPacks(next)
    try {
      window.localStorage.setItem('aes_nexus_ebp_packs_v1', JSON.stringify(next))
    } catch {
      // ignore storage errors
    }
    runApiSync(syncEbpPacksDiffApi(prev, next), 'Error al actualizar packs EBP')
  }

  const handleUpdateBankAccountPackValues = (
    accountId: string,
    packId: string,
    values: Record<string, string>
  ) => {
    setBankAccounts((prev) =>
      prev.map((acc) =>
        acc.id === accountId
          ? {
              ...acc,
              bankPackValues: {
                ...(acc.bankPackValues || {}),
                [packId]: values,
              },
            }
          : acc
      )
    )
    runApiSync(
      updateBankAccountPackValuesApi(accountId, packId, values),
      'Error al guardar configuración bancaria'
    )
  }

  const settlePayrollInFinance = (run: PayrollRunRecord, overrideBankId?: string, refLabel?: string) => {
    const bankAcc =
      bankAccounts.find((b) => b.id === (overrideBankId || run.bankAccountId)) || bankAccounts[0]
    if (bankAcc) {
      handleUpdateBankAccountBalance(bankAcc.id, -run.totalNet)
    }
    const today = new Date()
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    const dateStr = `${String(today.getDate()).padStart(2, '0')} ${months[today.getMonth()]} ${today.getFullYear()}`
    const subTag = run.subsidiaryName ? ` · ${run.subsidiaryName}` : ''
    handleAddTransaction({
      id: `txn_${Date.now()}`,
      folio: formatLocalFolio('TXN', transactions.length + 1, {
        scheme: regional.folioPrefixScheme,
      }),
      date: dateStr,
      type: 'Gasto operativo',
      entityName: `Nómina ${run.periodLabel}${subTag}`,
      reference: refLabel || run.folio,
      amount: -run.totalNet,
      method: countryProfile.bank.defaultTransferMethod,
      account: bankAcc ? `${bankAcc.bankName} ${bankAcc.accountNumber}` : 'Cuenta operativa',
    })
    handleAddExpense({
      id: `exp_${Date.now()}`,
      folio: formatLocalFolio('GST', expenses.length + 1, {
        scheme: regional.folioPrefixScheme,
      }),
      date: dateStr,
      category: 'Nómina y honorarios',
      description: `Dispersión de nómina ${run.folio} (${run.periodLabel}${subTag}) · ${run.employeesCount} empleados`,
      beneficiary: 'Plantilla de empleados',
      amount: run.totalGross + run.totalBonuses,
      tax: 0,
      total: run.totalNet,
      paymentMethod: run.paymentMethod,
      referenceDoc: refLabel || run.folio,
      user: 'Andrea Morales',
    })

    // Sync tax retention liability into Payables & Chart Accounts (2005-001 & 6002-001)
    const taxRetentionTotal = run.receipts.reduce(
      (sum, r) => sum + r.isrDeduction + r.imssDeduction,
      0
    )
    if (taxRetentionTotal > 0) {
      const taxDue = new Date()
      taxDue.setDate(17)
      if (taxDue <= today) taxDue.setMonth(taxDue.getMonth() + 1)
      const dueStr = `${String(taxDue.getDate()).padStart(2, '0')} ${months[taxDue.getMonth()]} ${taxDue.getFullYear()}`
      setPayables((prev) => [
        {
          id: `cxp_tax_${Date.now()}`,
          folio: `${resolveFolioPrefix('CXP', regional.folioPrefixScheme)}-${countryProfile.taxId.authority.slice(0, 6).toUpperCase().replace(/\s+/g, '')}-${run.folio.replace(/^(NOM|PAYR)-/, '')}`,
          purchaseOrderFolio: run.folio,
          supplierCompany: countryProfile.fiscalDoc.taxAuthorityVendorName,
          supplierContact: `Entero mensual de retenciones (${countryProfile.hr.socialSecurityLabel})`,
          issueDate: dateStr,
          dueDate: dueStr,
          subtotal: taxRetentionTotal,
          tax: 0,
          total: taxRetentionTotal,
          paidAmount: 0,
          balance: taxRetentionTotal,
          status: 'Pendiente',
          currency: activeCurrency || 'MXN',
          paymentMethod: countryProfile.fiscalDoc.taxAuthorityPaymentMethod,
        },
        ...prev,
      ])
    }

    const bankAccCode = bankAcc?.id === 'bank_2' ? '1002-002' : '1002-001'
    setChartAccounts((prev) =>
      prev.map((acc) => {
        if (acc.code === bankAccCode) return { ...acc, balance: acc.balance - run.totalNet }
        if (acc.code === '6002-001')
          return { ...acc, balance: acc.balance + run.totalGross + run.totalBonuses }
        if (acc.code === '2005-001')
          return { ...acc, balance: acc.balance + taxRetentionTotal }
        return acc
      })
    )
  }

  const handlePayPayrollRun = (run: PayrollRunRecord) => {
    if (isUuid(run.id)) {
      runApiSync(payPayrollRunApi(run), 'Error al registrar pago de nómina')
    }
    settlePayrollInFinance(run)
  }

  const handleApplyEbpBatchInFinance = (batch: ElectronicPaymentBatch) => {
    if (batch.status === 'Aplicado en banco') return
    const bankAcc = bankAccounts.find((b) => b.id === batch.bankAccountId) || bankAccounts[0]
    if (!bankAcc || bankAcc.balance < batch.totalAmount) {
      toast.warning(
        `Saldo insuficiente en ${bankAcc?.bankName || 'cuenta'} para aplicar el lote ${batch.folio}.`,
        'Saldo insuficiente'
      )
      return
    }

    const now = new Date()
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    const dateStr = `${String(now.getDate()).padStart(2, '0')} ${months[now.getMonth()]} ${now.getFullYear()}`
    const appliedAt = `${dateStr} · ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    const syncedRemoteBatch = isUuid(batch.id)
    if (syncedRemoteBatch) {
      skipEbpFinanceSyncRef.current = true
    }
    try {
    if (batch.batchType === 'Nómina') {
      const targetRun = payrollRuns.find(
        (r) => r.id === batch.sourceRefId || r.folio === batch.sourceFolio
      )
      if (targetRun) {
        if (targetRun.status !== 'Pagada') {
          setPayrollRuns((prev) =>
            prev.map((r) =>
              r.id === targetRun.id
                ? {
                    ...r,
                    status: 'Pagada',
                    bankAccountId: bankAcc.id,
                    paymentMethod: `EBP ${batch.packName} · ${bankAcc.bankName}`,
                  }
                : r
            )
          )
          settlePayrollInFinance(targetRun, bankAcc.id, `${batch.folio} (${batch.generatedFilename})`)
        } else {
          handleUpdateBankAccountBalance(bankAcc.id, -batch.totalAmount)
          handleAddTransaction({
            id: `txn_${Date.now()}`,
            folio: formatLocalFolio('TXN', transactions.length + 1, {
              scheme: regional.folioPrefixScheme,
            }),
            date: dateStr,
            type: 'Gasto operativo',
            entityName: `Lote EBP Nómina ${batch.sourceFolio}`,
            reference: `${batch.folio} · ${batch.generatedFilename}`,
            amount: -batch.totalAmount,
            method: `EBP (${batch.packName})`,
            account: `${bankAcc.bankName} ${bankAcc.accountNumber}`,
          })
        }
      }
    } else {
      // Proveedores: liquidar todas las facturas individuales o consolidadas incluidas en el lote
      const lineAmountByBillId = new Map<string, number>()
      const paymentLabelByBillId = new Map<string, string>()

      batch.lines.forEach((line) => {
        const destLabel = `${batch.folio} · ${line.selectedBankAlias || line.bankName}`
        if (line.billAllocations && line.billAllocations.length > 0) {
          line.billAllocations.forEach((alloc) => {
            lineAmountByBillId.set(
              alloc.billId,
              (lineAmountByBillId.get(alloc.billId) || 0) + alloc.amountToPay
            )
            paymentLabelByBillId.set(alloc.billId, `EBP ${destLabel}`)
          })
        } else {
          lineAmountByBillId.set(
            line.sourceLineId,
            (lineAmountByBillId.get(line.sourceLineId) || 0) + line.amount
          )
          paymentLabelByBillId.set(line.sourceLineId, `EBP ${destLabel}`)
        }
      })

      setPayables((prev) =>
        prev.map((bill) => {
          const paidDelta = lineAmountByBillId.get(bill.id)
          if (!paidDelta) return bill
          const nextPaid = bill.paidAmount + paidDelta
          const nextBal = Math.max(0, bill.total - nextPaid)
          return {
            ...bill,
            paidAmount: nextPaid,
            balance: nextBal,
            status: nextBal === 0 ? 'Pagada' : 'Parcial',
            paymentMethod: paymentLabelByBillId.get(bill.id) || `EBP · ${batch.folio}`,
          }
        })
      )
      handleUpdateBankAccountBalance(bankAcc.id, -batch.totalAmount)
      batch.lines.forEach((line, idx) => {
        const foliosText =
          line.billAllocations && line.billAllocations.length > 0
            ? line.billAllocations.map((a) => a.billFolio).join(', ')
            : line.beneficiaryCode
        const destAccText = line.selectedBankAlias || `${line.bankName} ${line.clabe.slice(-4)}`
        const reasonText = line.paymentReason ? ` · ${line.paymentReason}` : ''
        handleAddTransaction({
          id: `txn_${Date.now()}_${idx}`,
          folio: formatLocalFolio('PAG', transactions.length + idx + 1, {
            scheme: regional.folioPrefixScheme,
          }),
          date: dateStr,
          type: 'Pago a proveedor',
          entityName: line.beneficiaryName,
          reference: `${batch.folio} (${destAccText})${reasonText} · Facturas: ${foliosText}`,
          amount: line.amount,
          method: `EBP (${batch.packName})`,
          account: bankAcc.bankName,
        })
      })
      const bankAccCode = bankAcc.id === 'bank_2' ? '1002-002' : '1002-001'
      setChartAccounts((prev) =>
        prev.map((acc) => {
          if (acc.code === bankAccCode) return { ...acc, balance: acc.balance - batch.totalAmount }
          if (acc.code === '2001-001')
            return { ...acc, balance: Math.max(0, acc.balance - batch.totalAmount) }
          return acc
        })
      )
    }

    setEbpBatches((prev) =>
      prev.map((b) =>
        b.id === batch.id ? { ...b, status: 'Aplicado en banco', appliedAt } : b
      )
    )
    } finally {
      skipEbpFinanceSyncRef.current = false
    }
    if (syncedRemoteBatch) {
      runApiSync(applyEbpBatchApi(batch.id), 'Error al aplicar lote EBP')
    }
    toast.success(
      `Lote ${batch.folio} aplicado en Finanzas (${money(batch.totalAmount)} debitados de ${bankAcc.bankName} y póliza actualizada).`,
      'Dispersión bancaria aplicada'
    )
    appendAuditLog({
      category: 'finance',
      action: 'Dispersión bancaria aplicada (EBP)',
      detail: `Lote ${batch.folio} aplicado en banco ${bankAcc.bankName} · ${money(batch.totalAmount)} (${batch.operationsCount} operación(es))`,
      user: activeSessionProfile.name,
    })
  }

  const openEbpWizardForPayrollRun = (run: PayrollRunRecord) => {
    const empMap = new Map(employees.map((e) => [e.id, e]))
    const candidates: EbpWizardCandidateLine[] = run.receipts.map((rec) => {
      const emp = empMap.get(rec.employeeId)
      const primarySubLabel = rec.primarySubsidiaryName || emp?.subsidiaryName || run.subsidiaryName
      return {
        sourceLineId: rec.id,
        beneficiaryName: rec.employeeName,
        beneficiaryCode: rec.employeeCode,
        rfc: emp?.rfc,
        bankName: emp?.bankName || rec.bankName || '',
        clabe: emp?.clabe || rec.clabe || '',
        accountNumber: emp?.accountNumber,
        amount: rec.netPay,
        reference: run.folio.replace(/\D/g, '') || '202601',
        concept: primarySubLabel ? `NOMINA ${run.periodLabel} (${primarySubLabel})` : `NOMINA ${run.periodLabel}`,
        bankPackValues: emp?.bankPackValues,
      }
    })
    setGlobalEbpWizard({
      isOpen: true,
      batchType: 'Nómina',
      defaultAggregationMode: 'individual',
      sourceRefId: run.id,
      sourceFolio: run.folio,
      candidates,
    })
  }

  const openEbpWizardForVendorBills = (
    bills: BillPayable[],
    preferredMode?: EbpAggregationMode
  ) => {
    const supMap = new Map(supplierRecords.map((s) => [s.company.toLowerCase(), s]))
    const candidates: EbpWizardCandidateLine[] = bills.map((bill) => {
      const sup = supMap.get(bill.supplierCompany.toLowerCase())
      const accounts = sup
        ? normalizeSupplierBankAccounts({
            company: sup.company,
            currency: sup.currency || bill.currency || 'MXN',
            bankName: sup.bankName,
            clabe: sup.clabe,
            accountNumber: sup.accountNumber,
            defaultReference: sup.defaultReference,
            bankPackValues: sup.bankPackValues,
            bankAccounts: sup.bankAccounts,
          })
        : []
      const preferredAcc = getPreferredSupplierBankAccount(
        accounts,
        bill.currency || 'MXN'
      )

      return {
        sourceLineId: bill.id,
        supplierKey: bill.supplierCompany.toLowerCase(),
        billId: bill.id,
        billFolio: bill.folio,
        purchaseOrderFolio: bill.purchaseOrderFolio,
        dueDate: bill.dueDate,
        currency: bill.currency || 'MXN',
        beneficiaryName: bill.supplierCompany,
        beneficiaryCode: bill.folio,
        rfc: sup?.rfc,
        bankName: preferredAcc?.bankName || sup?.bankName || '',
        clabe: preferredAcc?.clabe || sup?.clabe || '',
        accountNumber: preferredAcc?.accountNumber ?? sup?.accountNumber,
        amount: bill.balance,
        reference:
          preferredAcc?.defaultReference ||
          sup?.defaultReference ||
          bill.folio.replace(/\D/g, '').slice(-7) ||
          '100001',
        concept: `PAGO ${bill.folio}`,
        bankPackValues: preferredAcc?.bankPackValues || sup?.bankPackValues,
        availableBankAccounts: accounts,
        selectedBankAccountId: preferredAcc?.id,
      }
    })
    setGlobalEbpWizard({
      isOpen: true,
      batchType: 'Proveedores',
      defaultAggregationMode:
        preferredMode || (bills.length > 1 ? 'consolidated' : 'individual'),
      sourceRefId: bills.map((b) => b.id).join(','),
      sourceFolio:
        bills.length === 1 ? bills[0].folio : `LOTE-CXP (${bills.length} fact.)`,
      candidates,
    })
  }

  const usedSupplierBankAccountIds = useMemo(() => {
    const ids = new Set<string>()
    ebpBatches.forEach((b) => {
      b.lines.forEach((l) => {
        if (l.selectedBankAccountId) ids.add(l.selectedBankAccountId)
      })
    })
    return ids
  }, [ebpBatches])

  const handleUpdateSupplierBankAccounts = (
    supplierCompany: string,
    nextAccounts: SupplierBankAccount[]
  ) => {
    const targetKey = supplierCompany.trim().toLowerCase()
    const matchedSupplier = supplierRecords.find(
      (s) => s.company.trim().toLowerCase() === targetKey
    )
    setSupplierRecords((prev) =>
      prev.map((s) => {
        if (s.company.trim().toLowerCase() !== targetKey) return s
        const primaryAcc = getPreferredSupplierBankAccount(
          nextAccounts,
          s.currency || 'MXN'
        )
        return {
          ...s,
          bankAccounts: nextAccounts,
          bankName: primaryAcc?.bankName || undefined,
          clabe: primaryAcc?.clabe || undefined,
          accountNumber: primaryAcc?.accountNumber || undefined,
          defaultReference: primaryAcc?.defaultReference || undefined,
          bankPackValues: primaryAcc?.bankPackValues || {},
          lastActivity: 'Ahora',
        }
      })
    )
    if (matchedSupplier?.id) {
      runApiSync(
        syncSupplierBankAccountsApi(matchedSupplier.id, nextAccounts),
        'Error al sincronizar cuentas de proveedor'
      )
    }
    appendAuditLog({
      category: 'finance',
      action: 'Edición de cuentas bancarias de proveedor (EBP)',
      detail: `Actualización de detalles bancarios de ${supplierCompany} · ${nextAccounts.length} cuenta(s) registrada(s)`,
      user: activeSessionProfile.name,
    })
  }

  const handleAddMovement = (mov: StockMovement) => {
    setMovements((prev) => [mov, ...prev])
    if (!skipEbpFinanceSyncRef.current) {
      const matchedWh = warehouses.find(
        (w) => w.name === mov.targetWarehouse || w.name === mov.sourceWarehouse
      )
      runApiSync(createMovementApi(mov, matchedWh?.id), 'Error al registrar movimiento de inventario')
    }
    const whLabel = mov.targetWarehouse || mov.sourceWarehouse || 'Almacén'
    appendAuditLog({
      category: 'inventory',
      action: `Movimiento de inventario (${mov.type})`,
      detail: `${mov.productName} (${mov.sku}) · ${mov.quantity > 0 ? `+${mov.quantity}` : mov.quantity} u. en ${whLabel}`,
      user: activeSessionProfile.name,
    })
  }

  const handleUpdateInventorySynced = (
    updater:
      | InventoryItemLocation[]
      | ((prev: InventoryItemLocation[]) => InventoryItemLocation[])
  ) => {
    const prevInventory = inventoryRef.current
    const nextInventory =
      typeof updater === 'function' ? updater(prevInventory) : updater
    inventoryRef.current = nextInventory
    setInventory(nextInventory)
    runApiSync(syncInventoryDiffApi(prevInventory, nextInventory), 'Error al sincronizar inventario')

    const syncRes = syncInventoryToCatalogOnUpdate(nextInventory, productsRef.current)
    if (syncRes.createdSkus.length > 0 || syncRes.updatedSkus.length > 0) {
      productsRef.current = syncRes.nextProducts
      setProducts(syncRes.nextProducts)
    }

    if (syncRes.createdSkus.length > 0) {
      appendAuditLog({
        category: 'sales',
        crudOperation: 'CREATE',
        entityType: 'Catálogo de productos',
        action: 'Alta automática en catálogo desde Inventario',
        detail: `SKUs sincronizados: ${syncRes.createdSkus.join(', ')}`,
        user: activeSessionProfile.name,
        userId: activeActorUserId,
      })
    }
  }

  const handleCreateCatalogItem = (
    newItem: ProductServiceItem,
    options?: CatalogSaveSyncOptions
  ) => {
    const nextProducts = [newItem, ...productsRef.current]
    productsRef.current = nextProducts
    setProducts(nextProducts)

    if (newItem.type === 'product') {
      const syncResult = syncCatalogToInventoryOnSave({
        mode: 'create',
        savedItem: newItem,
        currentInventory: inventoryRef.current,
        warehouses,
        preferredWarehouseId: options?.warehouseId,
        preferredBin: options?.locationBin,
        movementsCount: movements.length,
        actorName: activeSessionProfile.name,
        folioPrefixScheme: regional.folioPrefixScheme,
      })
      const prevInv = inventoryRef.current
      inventoryRef.current = syncResult.nextInventory
      setInventory(syncResult.nextInventory)
      runApiSync(syncInventoryDiffApi(prevInv, syncResult.nextInventory), 'Error al sincronizar inventario')
      syncResult.newMovements.forEach((m) => handleAddMovement(m))

      toast.success(
        `"${newItem.name}" guardado en catálogo y sincronizado con ${
          syncResult.affectedWarehouses[0] || 'Inventario'
        }.`,
        'Artículo registrado y sincronizado'
      )
    } else {
      toast.success(`"${newItem.name}" se guardó en el catálogo maestro.`, 'Servicio registrado')
    }

    runApiSync(
      createCatalogItemApi(newItem).then((remoteId) => {
        if (remoteId && remoteId !== newItem.id) {
          const patched = productsRef.current.map((p) => (p.id === newItem.id ? { ...p, id: remoteId } : p))
          productsRef.current = patched
          setProducts(patched)
        }
      }),
      'Error al guardar artículo en catálogo'
    )

    appendAuditLog({
      category: 'sales',
      crudOperation: 'CREATE',
      entityType: newItem.type === 'product' ? 'Producto' : 'Servicio',
      entityId: newItem.id,
      action: 'Alta en catálogo maestro',
      detail: `${newItem.sku} · ${newItem.name} · ${money(newItem.unitPrice)}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
  }

  const handleUpdateCatalogItem = (
    updatedItem: ProductServiceItem,
    prevItem: ProductServiceItem,
    options?: CatalogSaveSyncOptions
  ) => {
    const nextProducts = productsRef.current.map((p) =>
      p.id === updatedItem.id ? updatedItem : p
    )
    productsRef.current = nextProducts
    setProducts(nextProducts)

    const syncResult = syncCatalogToInventoryOnSave({
      mode: 'edit',
      prevItem,
      savedItem: updatedItem,
      currentInventory: inventoryRef.current,
      warehouses,
      preferredWarehouseId: options?.warehouseId,
      preferredBin: options?.locationBin,
      movementsCount: movements.length,
      actorName: activeSessionProfile.name,
      folioPrefixScheme: regional.folioPrefixScheme,
    })
    const prevInv = inventoryRef.current
    inventoryRef.current = syncResult.nextInventory
    setInventory(syncResult.nextInventory)
    runApiSync(syncInventoryDiffApi(prevInv, syncResult.nextInventory), 'Error al sincronizar inventario')
    syncResult.newMovements.forEach((m) => handleAddMovement(m))
    runApiSync(updateCatalogItemApi(updatedItem), 'Error al actualizar catálogo')

    appendAuditLog({
      category: 'sales',
      crudOperation: 'UPDATE',
      entityType: updatedItem.type === 'product' ? 'Producto' : 'Servicio',
      entityId: updatedItem.id,
      action: 'Actualización de catálogo sincronizada con Inventario',
      detail: `${updatedItem.sku} · ${updatedItem.name}${
        syncResult.affectedWarehouses.length > 0
          ? ` · Almacén: ${syncResult.affectedWarehouses.join(', ')}`
          : ''
      }`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })

    toast.success(
      updatedItem.type === 'product'
        ? `Los cambios en "${updatedItem.name}" se sincronizaron entre Catálogo e Inventario.`
        : `Los cambios en "${updatedItem.name}" fueron guardados.`,
      'Artículo actualizado'
    )
  }

  const handleDuplicateCatalogItem = (item: ProductServiceItem) => {
    const baseSku = `${item.sku}-COPIA`
    let candidateSku = baseSku
    let suffix = 2
    while (
      productsRef.current.some(
        (p) => p.sku.trim().toUpperCase() === candidateSku.trim().toUpperCase()
      )
    ) {
      candidateSku = `${baseSku}-${suffix}`
      suffix += 1
    }

    const duplicated: ProductServiceItem = {
      ...item,
      id: `prod_${Date.now()}`,
      sku: candidateSku,
      name: `${item.name} (Copia)`,
      stock: item.type === 'product' ? 0 : undefined,
      lastUpdated: 'Hoy',
    }
    const nextProducts = [duplicated, ...productsRef.current]
    productsRef.current = nextProducts
    setProducts(nextProducts)

    if (duplicated.type === 'product') {
      const syncResult = syncCatalogToInventoryOnSave({
        mode: 'create',
        savedItem: duplicated,
        currentInventory: inventoryRef.current,
        warehouses,
        movementsCount: movements.length,
        actorName: activeSessionProfile.name,
        folioPrefixScheme: regional.folioPrefixScheme,
      })
      const prevInv = inventoryRef.current
      inventoryRef.current = syncResult.nextInventory
      setInventory(syncResult.nextInventory)
      runApiSync(syncInventoryDiffApi(prevInv, syncResult.nextInventory), 'Error al sincronizar inventario')
    }

    runApiSync(
      createCatalogItemApi(duplicated).then((remoteId) => {
        if (remoteId && remoteId !== duplicated.id) {
          const patched = productsRef.current.map((p) => (p.id === duplicated.id ? { ...p, id: remoteId } : p))
          productsRef.current = patched
          setProducts(patched)
        }
      }),
      'Error al duplicar artículo en catálogo'
    )

    toast.success(`Se duplicó "${item.name}" (${duplicated.sku}) en catálogo.`, 'Artículo duplicado')
  }

  const handleToggleCatalogStatus = (item: ProductServiceItem) => {
    const nextStatus: 'Activo' | 'Inactivo' = item.status === 'Activo' ? 'Inactivo' : 'Activo'
    const updatedItem: ProductServiceItem = { ...item, status: nextStatus, lastUpdated: 'Hoy' }
    const nextProducts = productsRef.current.map((p) =>
      p.id === item.id ? updatedItem : p
    )
    productsRef.current = nextProducts
    setProducts(nextProducts)
    runApiSync(updateCatalogItemApi(updatedItem), 'Error al cambiar estado del artículo')
    toast.info(`"${item.name}" ahora está ${nextStatus.toLowerCase()}.`, 'Estado actualizado')
  }

  const handleDeleteCatalogItem = (item: ProductServiceItem) => {
    const nextProducts = productsRef.current.filter((p) => p.id !== item.id)
    productsRef.current = nextProducts
    setProducts(nextProducts)

    const removedInvItems = inventoryRef.current.filter((inv) =>
      matchesProductInventoryRow(inv, item)
    )
    const removedInvCount = removedInvItems.length
    if (removedInvCount > 0) {
      const nextInventory = inventoryRef.current.filter(
        (inv) => !matchesProductInventoryRow(inv, item)
      )
      inventoryRef.current = nextInventory
      setInventory(nextInventory)
      removedInvItems.forEach((inv) => {
        runApiSync(deleteInventoryItemApi(inv.id), 'Error al desvincular inventario')
      })
    }
    runApiSync(deleteCatalogItemApi(item.id), 'Error al eliminar artículo del catálogo')

    appendAuditLog({
      category: 'sales',
      crudOperation: 'DELETE',
      entityType: item.type === 'product' ? 'Producto' : 'Servicio',
      entityId: item.id,
      action: 'Eliminación de artículo del catálogo',
      detail: `${item.sku} · ${item.name}${
        removedInvCount > 0 ? ` (${removedInvCount} registro(s) de almacén desvinculados)` : ''
      }`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    setNotice(`Artículo “${item.name}” eliminado del catálogo.`)
    toast.info(
      removedInvCount > 0
        ? `"${item.name}" eliminado del catálogo y de ${removedInvCount} registro(s) de almacén.`
        : `"${item.name}" fue eliminado del catálogo.`,
      'Artículo eliminado'
    )
  }

  const handleAddTransaction = (txn: PaymentTransaction) => {
    setTransactions((prev) => [txn, ...prev])
    if (!skipEbpFinanceSyncRef.current) {
      runApiSync(createTransactionApi(txn), 'Error al registrar movimiento financiero')
    }
  }

  const handleAddExpense = (exp: ExpenseRecord) => {
    setExpenses((prev) => [exp, ...prev])
    runApiSync(
      createExpenseApi(exp).then((remoteId) => {
        if (remoteId && remoteId !== exp.id) {
          setExpenses((prev) => prev.map((e) => (e.id === exp.id ? { ...e, id: remoteId } : e)))
        }
      }),
      'Error al registrar gasto'
    )
    appendAuditLog({
      category: 'finance',
      action: `Registro de gasto (${exp.expenseNature || exp.companyCategory || exp.category})`,
      detail: `${exp.folio} · ${exp.status || 'Pagado'} · ${exp.description} · ${money(exp.total)}`,
      user: activeSessionProfile.name,
    })
  }

  const handleUpdateExpense = (updated: ExpenseRecord) => {
    setExpenses((prev) => prev.map((e) => (e.id === updated.id ? updated : e)))
    runApiSync(updateExpenseApi(updated), 'Error al actualizar póliza de gasto')
    appendAuditLog({
      category: 'finance',
      action: `Edición / reclasificación de gasto (${updated.expenseNature || updated.category})`,
      detail: `${updated.folio} · ${updated.costBehavior || 'Fijo'} · ${updated.locationName || 'Matriz'} · ${updated.departmentName || 'General'} · ${money(updated.total)}`,
      user: activeSessionProfile.name,
    })
    toast.success(
      `Póliza ${updated.folio} actualizada y auditada (${updated.expenseNature || updated.category} · ${updated.costBehavior || 'Fijo'}).`,
      'Póliza actualizada'
    )
  }

  const handleUpdateExpenseStatus = (
    expenseId: string,
    nextStatus: ExpenseStatus,
    explicitBankId?: string
  ) => {
    const target = expenses.find((e) => e.id === expenseId)
    if (!target) return
    const prevStatus = target.status || 'Pagado'
    if (prevStatus === nextStatus) return

    let assignedBankName = target.bankAccountName
    if (nextStatus === 'Pagado' && prevStatus !== 'Pagado') {
      const targetBank =
        (explicitBankId ? bankAccounts.find((b) => b.id === explicitBankId) : undefined) ||
        bankAccounts.find((b) => b.bankName === target.bankAccountName) ||
        bankAccounts[0]
      if (!targetBank) {
        toast.error('No hay cuenta bancaria configurada para liquidar la póliza.', 'Cuenta requerida')
        return
      }
      if (targetBank.balance < target.total) {
        toast.warning(
          `Saldo insuficiente en ${targetBank.bankName} (Disponible: ${money(targetBank.balance)}) para pagar ${target.folio}.`,
          'Saldo insuficiente'
        )
        return
      }
      assignedBankName = targetBank.bankName
      handleUpdateBankAccountBalance(targetBank.id, -target.total)
      const now = new Date()
      const paidDate = `${String(now.getDate()).padStart(2, '0')} ${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][now.getMonth()]} ${now.getFullYear()}`
      handleAddTransaction({
        id: `txn_${Date.now()}`,
        folio: formatLocalFolio('PAG', Math.floor(100 + Math.random() * 900), {
          scheme: regional.folioPrefixScheme,
        }),
        date: paidDate,
        type: 'Gasto operativo',
        entityName: target.beneficiary,
        reference: `${target.expenseNature || target.category} · ${target.folio} · ${target.description}`,
        amount: target.total,
        method: target.paymentMethod,
        account: targetBank.bankName,
      })
    }

    setExpenses((prev) =>
      prev.map((e) =>
        e.id === expenseId
          ? {
              ...e,
              status: nextStatus,
              bankAccountName: assignedBankName || e.bankAccountName,
            }
          : e
      )
    )
    runApiSync(updateExpenseStatusApi(expenseId, nextStatus), 'Error al actualizar estado del gasto')
    appendAuditLog({
      category: 'finance',
      action: `Cambio de estado de gasto (${prevStatus} → ${nextStatus})`,
      detail: `${target.folio} · ${target.description} · ${money(target.total)}`,
      user: activeSessionProfile.name,
    })
    toast.success(
      nextStatus === 'Pagado'
        ? `Póliza ${target.folio} pagada por ${money(target.total)} desde ${assignedBankName}.`
        : nextStatus === 'Cancelado'
          ? `Póliza ${target.folio} cancelada y excluida de totales y P&L.`
          : `Póliza ${target.folio} aprobada y lista para pago.`,
      `Estado: ${nextStatus}`
    )
  }

  const handleSaveExpenseBudget = (budget: ExpenseBudgetRule) => {
    const isExisting = expenseBudgets.some((b) => b.id === budget.id)
    setExpenseBudgets((prev) => {
      const exists = prev.some((b) => b.id === budget.id)
      if (exists) return prev.map((b) => (b.id === budget.id ? budget : b))
      return [...prev, budget]
    })
    runApiSync(
      saveBudgetApi(budget, isExisting).then((remoteId) => {
        if (remoteId && remoteId !== budget.id) {
          setExpenseBudgets((prev) => prev.map((b) => (b.id === budget.id ? { ...b, id: remoteId } : b)))
        }
      }),
      'Error al guardar presupuesto'
    )
    appendAuditLog({
      category: 'finance',
      action: 'Configuración de presupuesto mensual',
      detail: `${budget.nature} · Límite ${money(budget.monthlyLimit)} · Alertas ${budget.warningThresholdPct}% / ${budget.criticalThresholdPct ?? 95}%`,
      user: activeSessionProfile.name,
    })
  }

  const handleToggleExpenseBudget = (budgetId: string) => {
    const target = expenseBudgets.find((b) => b.id === budgetId)
    setExpenseBudgets((prev) =>
      prev.map((b) => (b.id === budgetId ? { ...b, active: !b.active } : b))
    )
    if (target) {
      runApiSync(toggleBudgetApi(target), 'Error al actualizar estado del presupuesto')
    }
  }

  const handleAddRecurringExpense = (tpl: RecurringExpenseTemplate) => {
    setRecurringExpenses((prev) => [tpl, ...prev])
    runApiSync(
      createRecurringExpenseApi(tpl).then((remoteId) => {
        if (remoteId && remoteId !== tpl.id) {
          setRecurringExpenses((prev) => prev.map((t) => (t.id === tpl.id ? { ...t, id: remoteId } : t)))
        }
      }),
      'Error al crear gasto recurrente'
    )
    appendAuditLog({
      category: 'finance',
      action: 'Alta de plantilla de gasto recurrente',
      detail: `${tpl.title} · ${tpl.frequency} · ${money(tpl.amount)}`,
      user: activeSessionProfile.name,
    })
    toast.success(`Plantilla recurrente “${tpl.title}” creada.`, 'Plantilla guardada')
  }

  const handleToggleRecurringExpense = (tplId: string) => {
    const target = recurringExpenses.find((t) => t.id === tplId)
    setRecurringExpenses((prev) =>
      prev.map((t) => (t.id === tplId ? { ...t, active: !t.active } : t))
    )
    if (target) {
      runApiSync(toggleRecurringExpenseApi(target), 'Error al actualizar gasto recurrente')
    }
  }

  const handleUpdateRecurringExpense = (updated: RecurringExpenseTemplate) => {
    setRecurringExpenses((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))
    runApiSync(updateRecurringExpenseApi(updated), 'Error al actualizar plantilla recurrente')
    appendAuditLog({
      category: 'finance',
      action: 'Edición de plantilla de gasto recurrente',
      detail: `${updated.title} · ${updated.frequency} · ${money(updated.amount)} · Próx. ${updated.nextRunDate}`,
      user: activeSessionProfile.name,
    })
    toast.success(`Plantilla “${updated.title}” actualizada.`, 'Plantilla actualizada')
  }

  const handleDeleteRecurringExpense = (tplId: string) => {
    const target = recurringExpenses.find((t) => t.id === tplId)
    setRecurringExpenses((prev) => prev.filter((t) => t.id !== tplId))
    runApiSync(deleteRecurringExpenseApi(tplId), 'Error al eliminar plantilla recurrente')
    if (target) {
      appendAuditLog({
        category: 'finance',
        action: 'Eliminación de plantilla de gasto recurrente',
        detail: `${target.title} · ${target.beneficiary}`,
        user: activeSessionProfile.name,
      })
      toast.info(`Plantilla “${target.title}” eliminada.`, 'Plantilla eliminada')
    }
  }

  const buildRecurringExecution = (
    tpl: RecurringExpenseTemplate,
    nextSeq: number,
    uidSuffix = ''
  ) => {
    const tax = tpl.hasTax ? Number((tpl.amount * standardVatRate).toFixed(2)) : 0
    const total = Number((tpl.amount + tax).toFixed(2))
    const folio = formatLocalFolio('GST', nextSeq, { scheme: regional.folioPrefixScheme })
    const runIso = tpl.nextRunDate || new Date().toISOString().split('T')[0]
    const [yStr, mStr, dStr] = runIso.split('-')
    const mIdx = Math.max(0, Math.min(11, (Number(mStr) || 1) - 1))
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    const formattedDate = `${String(Number(dStr) || 1).padStart(2, '0')} ${months[mIdx]} ${yStr || '2026'}`

    const generated: ExpenseRecord = {
      id: `exp_${Date.now()}${uidSuffix}`,
      folio,
      date: formattedDate,
      category: tpl.category,
      expenseNature: tpl.nature,
      status: 'Pendiente',
      costBehavior: tpl.costBehavior,
      departmentId:
        tpl.departmentId || departments.find((d) => d.name === tpl.departmentName)?.id,
      departmentName: tpl.departmentName,
      costCenter:
        tpl.costCenter || departments.find((d) => d.name === tpl.departmentName)?.costCenter,
      locationId: tpl.locationId,
      locationName: tpl.locationName,
      accountCode: tpl.accountCode,
      accountName: tpl.accountName,
      bankAccountName: tpl.bankAccountName,
      description: tpl.description,
      beneficiary: tpl.beneficiary,
      amount: tpl.amount,
      tax,
      total,
      paymentMethod: tpl.paymentMethod,
      referenceDoc: `REC-${tpl.frequency.slice(0, 3).toUpperCase()}`,
      user: activeSessionProfile.name,
      isRecurring: true,
      recurrenceId: tpl.id,
    }

    const baseDate = new Date(`${runIso}T12:00:00`)
    if (!Number.isNaN(baseDate.getTime())) {
      if (tpl.frequency === 'Quincenal') baseDate.setDate(baseDate.getDate() + 15)
      else if (tpl.frequency === 'Anual') baseDate.setFullYear(baseDate.getFullYear() + 1)
      else baseDate.setMonth(baseDate.getMonth() + 1)
    }
    const nextIso = Number.isNaN(baseDate.getTime())
      ? runIso
      : baseDate.toISOString().split('T')[0]

    return { generated, runIso, nextIso, folio, total }
  }

  const handleGenerateRecurringExpense = (tplId: string) => {
    const tpl = recurringExpenses.find((t) => t.id === tplId)
    if (!tpl) return

    const { generated, runIso, nextIso, folio, total } = buildRecurringExecution(
      tpl,
      expenses.length + 1
    )

    setExpenses((prev) => [generated, ...prev])
    setRecurringExpenses((prev) =>
      prev.map((t) =>
        t.id === tpl.id
          ? { ...t, lastGeneratedDate: runIso, nextRunDate: nextIso }
          : t
      )
    )
    if (isUuid(tpl.id)) {
      runApiSync(runRecurringExpenseApi(tpl.id), 'Error al ejecutar plantilla recurrente')
    } else {
      runApiSync(createExpenseApi(generated), 'Error al guardar póliza recurrente')
    }

    appendAuditLog({
      category: 'finance',
      action: 'Generación de póliza desde gasto recurrente',
      detail: `${folio} · ${tpl.title} · ${money(total)}`,
      user: activeSessionProfile.name,
    })
    toast.success(
      `Póliza ${folio} por ${money(total)} generada como Pendiente. Próxima fecha: ${nextIso}.`,
      'Póliza recurrente generada'
    )
  }

  const handleGenerateRecurringBatch = (tplIds: string[]) => {
    const targets = tplIds
      .map((id) => recurringExpenses.find((t) => t.id === id))
      .filter((t): t is RecurringExpenseTemplate => Boolean(t))
    if (targets.length === 0) return

    const baseSeq = expenses.length + 1
    const executions = targets.map((tpl, idx) =>
      buildRecurringExecution(tpl, baseSeq + idx, `_b${idx}`)
    )

    const generatedList = executions.map((ex) => ex.generated).reverse()
    const updatesById = new Map(
      targets.map((tpl, idx) => [
        tpl.id,
        { runIso: executions[idx].runIso, nextIso: executions[idx].nextIso },
      ])
    )

    setExpenses((prev) => [...generatedList, ...prev])
    setRecurringExpenses((prev) =>
      prev.map((t) => {
        const upd = updatesById.get(t.id)
        return upd ? { ...t, lastGeneratedDate: upd.runIso, nextRunDate: upd.nextIso } : t
      })
    )
    targets.forEach((tpl, idx) => {
      if (isUuid(tpl.id)) {
        runApiSync(runRecurringExpenseApi(tpl.id), 'Error al ejecutar gasto recurrente')
      } else {
        runApiSync(createExpenseApi(executions[idx].generated), 'Error al guardar póliza recurrente')
      }
    })

    const totalBatch = executions.reduce((s, ex) => s + ex.total, 0)
    const folios = executions.map((ex) => ex.folio).join(', ')
    appendAuditLog({
      category: 'finance',
      action: 'Generación asistida en lote de gastos recurrentes',
      detail: `${targets.length} póliza(s) (${folios}) · Total ${money(totalBatch)}`,
      user: activeSessionProfile.name,
    })
    toast.success(
      `Se generaron ${targets.length} póliza(s) recurrentes (${folios}) por ${money(totalBatch)}.`,
      'Generación asistida completada'
    )
  }

  const handleAddSubsidiary = (sub: SubsidiaryRecord) => {
    const hierarchy = buildSubsidiaryHierarchy(subsidiaries)
    const existingHq = hierarchy.headquarters || subsidiaries[0]
    if (subsidiaries.length > 0 && sub.isHolding) {
      toast.warning(
        `Solo puede existir una subsidiaria matriz (${
          existingHq?.name || 'creada al configurar la empresa'
        }). La nueva subsidiaria se registrará como filial operativa.`,
        'Subsidiaria matriz única'
      )
    }

    const isFirstHq = subsidiaries.length === 0 ? Boolean(sub.isHolding || true) : false
    let resolvedParentId: string | null = null
    if (!isFirstHq) {
      const requestedParent = sub.parentSubsidiaryId || existingHq?.id || null
      if (requestedParent && hierarchy.getLevel(requestedParent) >= MAX_SUBSIDIARY_HIERARCHY_LEVEL) {
        toast.warning(
          `La jerarquía admite un máximo de ${MAX_SUBSIDIARY_HIERARCHY_LEVEL} niveles. Se vinculó automáticamente bajo ${existingHq?.name || 'la matriz'}.`,
          'Límite de 3 niveles'
        )
        resolvedParentId = existingHq?.id || null
      } else {
        resolvedParentId = requestedParent
      }
    }

    const sanitizedSub: SubsidiaryRecord = {
      ...sub,
      isHolding: isFirstHq,
      parentSubsidiaryId: resolvedParentId,
    }

    setSubsidiaries((prev) => normalizeSubsidiariesHierarchy([...prev, sanitizedSub]))
    runApiSync(
      createSubsidiaryApi(sanitizedSub).then((remoteId) => {
        if (remoteId && remoteId !== sanitizedSub.id) {
          setSubsidiaries((prev) =>
            prev.map((s) =>
              s.id === sanitizedSub.id
                ? { ...s, id: remoteId }
                : s.parentSubsidiaryId === sanitizedSub.id
                ? { ...s, parentSubsidiaryId: remoteId }
                : s
            )
          )
        }
      }),
      'Error al crear subsidiaria'
    )
    const parentSub = resolvedParentId ? subsidiaries.find((s) => s.id === resolvedParentId) : null
    appendAuditLog({
      category: 'admin',
      crudOperation: 'CREATE',
      entityType: 'Subsidiaria',
      entityId: sanitizedSub.id,
      action: 'Creación de subsidiaria',
      detail: `${sanitizedSub.code} · ${sanitizedSub.name} (${countryProfile.taxId.shortLabel}: ${sanitizedSub.taxId} · ${sanitizedSub.currency}${
        sanitizedSub.isHolding
          ? ' · Matriz (Nivel 1)'
          : parentSub
          ? ` · Depende de ${parentSub.code}`
          : ''
      })`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
  }

  const handleUpdateSubsidiaries = (updatedSubs: SubsidiaryRecord[]) => {
    const prevSubs = subsidiaries
    const prevById = new Map(subsidiaries.map((s) => [s.id, s]))
    const hierarchy = buildSubsidiaryHierarchy(subsidiaries)
    const foundingHq =
      hierarchy.headquarters ||
      subsidiaries.find((s) => s.code.trim().toUpperCase() === 'MATRIZ') ||
      subsidiaries.find((s) => s.isHolding) ||
      subsidiaries[0]

    let blockedHqChange = false
    let blockedDepthChange = false

    const checkedSubs = updatedSubs.map((next) => {
      const prev = prevById.get(next.id)
      const lockedHolding = foundingHq
        ? next.id === foundingHq.id
        : Boolean(prev?.isHolding)
      if (Boolean(next.isHolding) !== lockedHolding) {
        blockedHqChange = true
      }

      if (lockedHolding) {
        return { ...next, isHolding: true, parentSubsidiaryId: null }
      }

      const prevParentId = prev?.parentSubsidiaryId ?? foundingHq?.id ?? null
      const requestedParentId =
        next.parentSubsidiaryId !== undefined ? next.parentSubsidiaryId : prevParentId
      if (requestedParentId === next.id) {
        blockedDepthChange = true
        return { ...next, isHolding: false, parentSubsidiaryId: prevParentId }
      }
      const validParents = new Set(hierarchy.getValidParentsFor(next.id).map((p) => p.subsidiary.id))
      if (requestedParentId && validParents.size > 0 && !validParents.has(requestedParentId)) {
        blockedDepthChange = true
        return { ...next, isHolding: false, parentSubsidiaryId: prevParentId }
      }

      return {
        ...next,
        isHolding: false,
        parentSubsidiaryId: requestedParentId || foundingHq?.id || null,
      }
    })

    const safeUpdatedSubs = normalizeSubsidiariesHierarchy(checkedSubs)

    if (blockedHqChange) {
      toast.warning(
        `Solo puede existir una subsidiaria matriz (${
          foundingHq?.name || 'creada al configurar la empresa'
        }) y no puede modificarse ni transferirse.`,
        'Subsidiaria matriz única'
      )
    }
    if (blockedDepthChange) {
      toast.warning(
        `La jerarquía de subsidiarias admite un máximo de ${MAX_SUBSIDIARY_HIERARCHY_LEVEL} niveles (Matriz → Regional → Filial).`,
        'Jerarquía de 3 niveles'
      )
    }

    safeUpdatedSubs.forEach((next) => {
      const prev = prevById.get(next.id)
      if (!prev) return

      const changes: string[] = []
      if (prev.code !== next.code) changes.push(`Código: ${prev.code} → ${next.code}`)
      if (prev.name !== next.name) changes.push(`Nombre: ${prev.name} → ${next.name}`)
      if (prev.legalName !== next.legalName) changes.push('Razón social actualizada')
      if (prev.taxId !== next.taxId) changes.push(`${countryProfile.taxId.shortLabel}: ${prev.taxId} → ${next.taxId}`)
      if (prev.country !== next.country) changes.push(`País: ${prev.country} → ${next.country}`)
      if (prev.currency !== next.currency) changes.push(`Divisa: ${prev.currency} → ${next.currency}`)
      if ((prev.legalRep || '') !== (next.legalRep || '')) {
        changes.push(`Rep. legal: ${prev.legalRep || '—'} → ${next.legalRep || '—'}`)
      }
      if ((prev.fiscalAddress || '') !== (next.fiscalAddress || '')) {
        changes.push('Domicilio fiscal actualizado')
      }
      if ((prev.parentSubsidiaryId || null) !== (next.parentSubsidiaryId || null)) {
        const oldParent = prev.parentSubsidiaryId ? prevById.get(prev.parentSubsidiaryId)?.code || 'Matriz' : 'Raíz'
        const newParent = next.parentSubsidiaryId ? prevById.get(next.parentSubsidiaryId)?.code || 'Matriz' : 'Raíz'
        changes.push(`Dependencia: ${oldParent} → ${newParent}`)
      }
      if (prev.active !== next.active) {
        changes.push(`Estado: ${prev.active ? 'Activa' : 'Inactiva'} → ${next.active ? 'Activa' : 'Inactiva'}`)
      }

      if (changes.length === 0) return

      const isStatusOnly = changes.length === 1 && prev.active !== next.active
      appendAuditLog({
        category: 'admin',
        crudOperation: 'UPDATE',
        entityType: 'Subsidiaria',
        entityId: next.id,
        action: isStatusOnly ? 'Cambio de estado de subsidiaria' : 'Actualización de subsidiaria',
        detail: isStatusOnly
          ? `${next.code} · ${next.name} → ${next.active ? 'Activa' : 'Inactiva'}`
          : `${next.code} · ${next.name} (${changes.join(' · ')})`,
        user: activeSessionProfile.name,
        userId: activeActorUserId,
      })
    })

    setSubsidiaries(safeUpdatedSubs)
    runApiSync(syncSubsidiariesDiffApi(prevSubs, safeUpdatedSubs), 'Error al actualizar subsidiarias')
  }

  const handleDeleteSubsidiary = (subsidiaryId: string) => {
    const target = subsidiaries.find((s) => s.id === subsidiaryId)
    if (target?.isHolding) {
      toast.warning(
        'La subsidiaria matriz fue creada al configurar la empresa y no puede eliminarse.',
        'Subsidiaria matriz protegida'
      )
      return
    }
    const dependentChildren = subsidiaries.filter((s) => s.parentSubsidiaryId === subsidiaryId)
    if (dependentChildren.length > 0) {
      toast.warning(
        `No es posible eliminar “${target?.name || 'esta subsidiaria'}” porque tiene ${dependentChildren.length} filial(es) dependiente(s). Reasigna o elimina primero sus filiales.`,
        'Filiales dependientes activas'
      )
      return
    }
    const unlinkedDepts = departments.filter((d) => (d.subsidiaryIds || []).includes(subsidiaryId)).length
    const unlinkedLocs = locations.filter((l) => (l.subsidiaryIds || []).includes(subsidiaryId)).length

    setSubsidiaries((prev) => prev.filter((s) => s.id !== subsidiaryId))
    runApiSync(deleteSubsidiaryApi(subsidiaryId), 'Error al eliminar subsidiaria')
    setDepartments((prev) =>
      prev.map((d) => ({
        ...d,
        subsidiaryIds: (d.subsidiaryIds || []).filter((id) => id !== subsidiaryId),
      }))
    )
    setLocations((prev) =>
      prev.map((l) => ({
        ...l,
        subsidiaryIds: (l.subsidiaryIds || []).filter((id) => id !== subsidiaryId),
      }))
    )
    if (target) {
      appendAuditLog({
        category: 'admin',
        crudOperation: 'DELETE',
        entityType: 'Subsidiaria',
        entityId: target.id,
        action: 'Eliminación de subsidiaria',
        detail: `${target.code} · ${target.name} (${target.taxId})${
          unlinkedDepts + unlinkedLocs > 0
            ? ` · ${unlinkedDepts} depto(s) y ${unlinkedLocs} sede(s) desvinculadas`
            : ''
        }`,
        user: activeSessionProfile.name,
        userId: activeActorUserId,
      })
      toast.info(`Subsidiaria “${target.name}” eliminada del sistema.`, 'Subsidiaria eliminada')
    }
  }

  const handleAddDepartment = (dep: DepartmentRecord) => {
    setDepartments((prev) => [dep, ...prev])
    runApiSync(
      createDepartmentApi(dep).then((remoteId) => {
        if (remoteId && remoteId !== dep.id) {
          setDepartments((prev) => prev.map((d) => (d.id === dep.id ? { ...d, id: remoteId } : d)))
        }
      }),
      'Error al crear departamento'
    )
    const subCodes = (dep.subsidiaryIds || [])
      .map((id) => subsidiaries.find((s) => s.id === id)?.code || id)
      .join(', ')
    appendAuditLog({
      category: 'admin',
      crudOperation: 'CREATE',
      entityType: 'Departamento',
      entityId: dep.id,
      action: 'Creación de departamento',
      detail: `${dep.code} · ${dep.name} (Líder: ${dep.leader}${
        subCodes ? ` · Subsidiarias: ${subCodes}` : ''
      })`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
  }

  const handleUpdateDepartments = (updatedDepartments: DepartmentRecord[]) => {
    const prevDeps = departments
    const prevById = new Map(departments.map((d) => [d.id, d]))
    const subCodeById = new Map(subsidiaries.map((s) => [s.id, s.code]))

    const relationOnlyChanges: Array<{
      dept: DepartmentRecord
      addedSubId: string | null
      removedSubId: string | null
    }> = []
    const detailedChanges: Array<{
      dept: DepartmentRecord
      changes: string[]
      isStatusOnly: boolean
    }> = []

    updatedDepartments.forEach((next) => {
      const prev = prevById.get(next.id)
      if (!prev) return

      const changes: string[] = []
      if (prev.code !== next.code) changes.push(`Código: ${prev.code} → ${next.code}`)
      if (prev.name !== next.name) changes.push(`Nombre: ${prev.name} → ${next.name}`)
      if (prev.leader !== next.leader) changes.push(`Líder: ${prev.leader} → ${next.leader}`)
      if ((prev.costCenter || '') !== (next.costCenter || '')) {
        changes.push(`CC: ${prev.costCenter || '—'} → ${next.costCenter || '—'}`)
      }
      if ((prev.description || '') !== (next.description || '')) {
        changes.push('Descripción actualizada')
      }
      if (prev.active !== next.active) {
        changes.push(`Estado: ${prev.active ? 'Activo' : 'Inactivo'} → ${next.active ? 'Activo' : 'Inactivo'}`)
      }

      const prevSubSet = new Set(prev.subsidiaryIds || [])
      const nextSubSet = new Set(next.subsidiaryIds || [])
      const addedSubs = Array.from(nextSubSet).filter((id) => !prevSubSet.has(id))
      const removedSubs = Array.from(prevSubSet).filter((id) => !nextSubSet.has(id))

      if (addedSubs.length > 0) {
        changes.push(
          `+Vinculado a: ${addedSubs.map((id) => subCodeById.get(id) || id).join(', ')}`
        )
      }
      if (removedSubs.length > 0) {
        changes.push(
          `-Desvinculado de: ${removedSubs.map((id) => subCodeById.get(id) || id).join(', ')}`
        )
      }

      if (changes.length === 0) return

      const onlySingleSubToggle =
        changes.length === 1 &&
        ((addedSubs.length === 1 && removedSubs.length === 0) ||
          (removedSubs.length === 1 && addedSubs.length === 0))

      if (onlySingleSubToggle) {
        relationOnlyChanges.push({
          dept: next,
          addedSubId: addedSubs[0] || null,
          removedSubId: removedSubs[0] || null,
        })
      }

      detailedChanges.push({
        dept: next,
        changes,
        isStatusOnly: changes.length === 1 && prev.active !== next.active,
      })
    })

    const sharedAddedSubId =
      relationOnlyChanges.length > 1 &&
      relationOnlyChanges.length === detailedChanges.length &&
      relationOnlyChanges.every(
        (item) => item.addedSubId && item.addedSubId === relationOnlyChanges[0].addedSubId
      )
        ? relationOnlyChanges[0].addedSubId
        : null

    const sharedRemovedSubId =
      relationOnlyChanges.length > 1 &&
      relationOnlyChanges.length === detailedChanges.length &&
      relationOnlyChanges.every(
        (item) => item.removedSubId && item.removedSubId === relationOnlyChanges[0].removedSubId
      )
        ? relationOnlyChanges[0].removedSubId
        : null

    if (sharedAddedSubId || sharedRemovedSubId) {
      const targetSubId = (sharedAddedSubId || sharedRemovedSubId)!
      const subLabel = subCodeById.get(targetSubId) || targetSubId
      const codes = relationOnlyChanges.map((item) => item.dept.code).join(', ')
      appendAuditLog({
        category: 'admin',
        crudOperation: 'UPDATE',
        entityType: 'Departamento',
        entityId: relationOnlyChanges.map((item) => item.dept.id).join(','),
        action: sharedAddedSubId
          ? 'Vinculación masiva de departamentos'
          : 'Desvinculación masiva de departamentos',
        detail: `${relationOnlyChanges.length} departamento(s) ${
          sharedAddedSubId ? 'vinculados a' : 'desvinculados de'
        } ${subLabel} (${codes})`,
        user: activeSessionProfile.name,
        userId: activeActorUserId,
      })
    } else {
      detailedChanges.forEach(({ dept, changes, isStatusOnly }) => {
        appendAuditLog({
          category: 'admin',
          crudOperation: 'UPDATE',
          entityType: 'Departamento',
          entityId: dept.id,
          action: isStatusOnly
            ? 'Cambio de estado de departamento'
            : 'Actualización de departamento',
          detail: isStatusOnly
            ? `${dept.code} · ${dept.name} → ${dept.active ? 'Activo' : 'Inactivo'}`
            : `${dept.code} · ${dept.name} (${changes.join(' · ')})`,
          user: activeSessionProfile.name,
          userId: activeActorUserId,
        })
      })
    }

    setDepartments(updatedDepartments)
    runApiSync(syncDepartmentsDiffApi(prevDeps, updatedDepartments), 'Error al actualizar departamentos')
  }

  const handleDeleteDepartment = (departmentId: string) => {
    const target = departments.find((d) => d.id === departmentId)
    setDepartments((prev) => prev.filter((d) => d.id !== departmentId))
    runApiSync(deleteDepartmentApi(departmentId), 'Error al eliminar departamento')
    if (target) {
      appendAuditLog({
        category: 'admin',
        crudOperation: 'DELETE',
        entityType: 'Departamento',
        entityId: target.id,
        action: 'Eliminación de departamento',
        detail: `${target.code} · ${target.name} (Líder: ${target.leader})`,
        user: activeSessionProfile.name,
        userId: activeActorUserId,
      })
      toast.info(`Departamento “${target.name}” eliminado del sistema.`, 'Departamento eliminado')
    }
  }

  const handleAddLocation = (loc: PhysicalLocationRecord) => {
    const defaultSub =
      subsidiaries.find((s) => s.active && s.isHolding) ||
      subsidiaries.find((s) => s.active) ||
      subsidiaries[0]
    const normalizedLoc: PhysicalLocationRecord = {
      ...loc,
      subsidiaryIds:
        loc.subsidiaryIds && loc.subsidiaryIds.length > 0
          ? loc.subsidiaryIds
          : defaultSub
          ? [defaultSub.id]
          : [],
    }
    setLocations((prev) => [normalizedLoc, ...prev])
    runApiSync(
      createLocationApi(normalizedLoc).then((remoteId) => {
        if (remoteId && remoteId !== normalizedLoc.id) {
          setLocations((prev) => prev.map((l) => (l.id === normalizedLoc.id ? { ...l, id: remoteId } : l)))
        }
      }),
      'Error al crear ubicación física'
    )
    const subCodes = normalizedLoc.subsidiaryIds
      .map((id) => subsidiaries.find((s) => s.id === id)?.code || id)
      .join(', ')
    appendAuditLog({
      category: 'admin',
      crudOperation: 'CREATE',
      entityType: 'Ubicación física',
      entityId: normalizedLoc.id,
      action: 'Creación de ubicación física',
      detail: `${normalizedLoc.code} · ${normalizedLoc.name} (${normalizedLoc.city}, ${normalizedLoc.state}${
        subCodes ? ` · Subsidiarias: ${subCodes}` : ''
      })`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    setWarehouses((prev) => {
      const exists = prev.some(
        (w) =>
          w.locationId === normalizedLoc.id ||
          w.code.toLowerCase() === normalizedLoc.code.toLowerCase() ||
          w.name.toLowerCase() === normalizedLoc.name.toLowerCase()
      )
      if (exists) return prev
      return [
        ...prev,
        {
          id: `wh_${normalizedLoc.id}`,
          code: normalizedLoc.code,
          name: normalizedLoc.name,
          city: normalizedLoc.city,
          state: normalizedLoc.state,
          address: normalizedLoc.address,
          capacityPercentage: 0,
          isDefault: false,
          active: normalizedLoc.active,
          locationId: normalizedLoc.id,
          locationType: normalizedLoc.type,
        },
      ]
    })
  }

  const handleUpdateLocations = (updatedLocations: PhysicalLocationRecord[]) => {
    const prevLocs = locations
    const prevById = new Map(locations.map((l) => [l.id, l]))
    const subCodeById = new Map(subsidiaries.map((s) => [s.id, s.code]))

    const relationOnlyChanges: Array<{
      loc: PhysicalLocationRecord
      addedSubId: string | null
      removedSubId: string | null
    }> = []
    const detailedChanges: Array<{
      loc: PhysicalLocationRecord
      changes: string[]
      isStatusOnly: boolean
    }> = []

    updatedLocations.forEach((next) => {
      const prev = prevById.get(next.id)
      if (!prev) return

      const changes: string[] = []
      if (prev.code !== next.code) changes.push(`Código: ${prev.code} → ${next.code}`)
      if (prev.name !== next.name) changes.push(`Nombre: ${prev.name} → ${next.name}`)
      if (prev.type !== next.type) changes.push(`Tipo: ${prev.type} → ${next.type}`)
      if (prev.address !== next.address) changes.push('Dirección actualizada')
      if (prev.city !== next.city || prev.state !== next.state) {
        changes.push(`Ciudad: ${prev.city}, ${prev.state} → ${next.city}, ${next.state}`)
      }
      if (prev.country !== next.country) changes.push(`País: ${prev.country} → ${next.country}`)
      if ((prev.manager || '') !== (next.manager || '')) {
        changes.push(`Encargado: ${prev.manager || '—'} → ${next.manager || '—'}`)
      }
      if (prev.active !== next.active) {
        changes.push(`Estado: ${prev.active ? 'Activa' : 'Inactiva'} → ${next.active ? 'Activa' : 'Inactiva'}`)
      }

      const prevSubSet = new Set(prev.subsidiaryIds || [])
      const nextSubSet = new Set(next.subsidiaryIds || [])
      const addedSubs = Array.from(nextSubSet).filter((id) => !prevSubSet.has(id))
      const removedSubs = Array.from(prevSubSet).filter((id) => !nextSubSet.has(id))

      if (addedSubs.length > 0) {
        changes.push(
          `+Vinculada a: ${addedSubs.map((id) => subCodeById.get(id) || id).join(', ')}`
        )
      }
      if (removedSubs.length > 0) {
        changes.push(
          `-Desvinculada de: ${removedSubs.map((id) => subCodeById.get(id) || id).join(', ')}`
        )
      }

      if (changes.length === 0) return

      const onlySingleSubToggle =
        changes.length === 1 &&
        ((addedSubs.length === 1 && removedSubs.length === 0) ||
          (removedSubs.length === 1 && addedSubs.length === 0))

      if (onlySingleSubToggle) {
        relationOnlyChanges.push({
          loc: next,
          addedSubId: addedSubs[0] || null,
          removedSubId: removedSubs[0] || null,
        })
      }

      detailedChanges.push({
        loc: next,
        changes,
        isStatusOnly: changes.length === 1 && prev.active !== next.active,
      })
    })

    const sharedAddedSubId =
      relationOnlyChanges.length > 1 &&
      relationOnlyChanges.length === detailedChanges.length &&
      relationOnlyChanges.every(
        (item) => item.addedSubId && item.addedSubId === relationOnlyChanges[0].addedSubId
      )
        ? relationOnlyChanges[0].addedSubId
        : null

    const sharedRemovedSubId =
      relationOnlyChanges.length > 1 &&
      relationOnlyChanges.length === detailedChanges.length &&
      relationOnlyChanges.every(
        (item) => item.removedSubId && item.removedSubId === relationOnlyChanges[0].removedSubId
      )
        ? relationOnlyChanges[0].removedSubId
        : null

    if (sharedAddedSubId || sharedRemovedSubId) {
      const targetSubId = (sharedAddedSubId || sharedRemovedSubId)!
      const subLabel = subCodeById.get(targetSubId) || targetSubId
      const codes = relationOnlyChanges.map((item) => item.loc.code).join(', ')
      appendAuditLog({
        category: 'admin',
        crudOperation: 'UPDATE',
        entityType: 'Ubicación física',
        entityId: relationOnlyChanges.map((item) => item.loc.id).join(','),
        action: sharedAddedSubId
          ? 'Vinculación masiva de ubicaciones'
          : 'Desvinculación masiva de ubicaciones',
        detail: `${relationOnlyChanges.length} ubicación(es) ${
          sharedAddedSubId ? 'vinculadas a' : 'desvinculadas de'
        } ${subLabel} (${codes})`,
        user: activeSessionProfile.name,
        userId: activeActorUserId,
      })
    } else {
      detailedChanges.forEach(({ loc, changes, isStatusOnly }) => {
        appendAuditLog({
          category: 'admin',
          crudOperation: 'UPDATE',
          entityType: 'Ubicación física',
          entityId: loc.id,
          action: isStatusOnly
            ? 'Cambio de estado de ubicación física'
            : 'Actualización de ubicación física',
          detail: isStatusOnly
            ? `${loc.code} · ${loc.name} → ${loc.active ? 'Activa' : 'Inactiva'}`
            : `${loc.code} · ${loc.name} (${changes.join(' · ')})`,
          user: activeSessionProfile.name,
          userId: activeActorUserId,
        })
      })
    }

    setLocations(updatedLocations)
    runApiSync(syncLocationsDiffApi(prevLocs, updatedLocations), 'Error al actualizar ubicaciones')
    setWarehouses((prev) =>
      prev.map((w) => {
        const matched = updatedLocations.find(
          (l) =>
            l.id === w.locationId ||
            l.code.toLowerCase() === w.code.toLowerCase() ||
            l.name.toLowerCase() === w.name.toLowerCase()
        )
        return matched
          ? {
              ...w,
              active: matched.active,
              name: matched.name,
              city: matched.city,
              state: matched.state,
              address: matched.address,
              locationType: matched.type,
            }
          : w
      })
    )
  }

  const handleRemoveLocation = (locationId: string) => {
    const target = locations.find((l) => l.id === locationId)
    setLocations((prev) => prev.filter((l) => l.id !== locationId))
    runApiSync(deleteLocationApi(locationId), 'Error al eliminar ubicación')
    if (target) {
      setWarehouses((prev) =>
        prev.filter(
          (w) =>
            w.locationId !== target.id &&
            w.code.toLowerCase() !== target.code.toLowerCase() &&
            w.name.toLowerCase() !== target.name.toLowerCase()
        )
      )
    }
  }

  const handleDeleteAdminLocation = (locationId: string) => {
    const target = locations.find((l) => l.id === locationId)
    handleRemoveLocation(locationId)
    if (target) {
      appendAuditLog({
        category: 'admin',
        crudOperation: 'DELETE',
        entityType: 'Ubicación física',
        entityId: target.id,
        action: 'Eliminación de ubicación física',
        detail: `${target.code} · ${target.name} (${target.city}, ${target.state})`,
        user: activeSessionProfile.name,
        userId: activeActorUserId,
      })
      toast.info(`Ubicación física “${target.name}” eliminada del sistema.`, 'Ubicación eliminada')
    }
  }

  const handleUpdateBankAccountBalance = (accountId: string, delta: number) => {
    const target = bankAccounts.find((acc) => acc.id === accountId)
    const nextBalance = target ? target.balance + delta : undefined
    setBankAccounts((prev) =>
      prev.map((acc) => (acc.id === accountId ? { ...acc, balance: acc.balance + delta } : acc))
    )
    if (!skipEbpFinanceSyncRef.current && target && typeof nextBalance === 'number') {
      runApiSync(updateBankAccountBalanceApi(accountId, nextBalance), 'Error al actualizar saldo bancario')
    }
  }

  const handleConvertToOrder = (quote: Quote) => {
    const maxNum = orders.reduce((max, o) => {
      const n = parseInt(o.folio.split('-').pop() || '0', 10)
      return Number.isNaN(n) ? max : Math.max(max, n)
    }, orders.length)
    const folio = formatLocalFolio('PED', maxNum + 1, { scheme: regional.folioPrefixScheme })
    const today = new Date()
    const delivery = new Date()
    delivery.setDate(today.getDate() + 7)

    const formatDateStr = (d: Date) =>
      `${String(d.getDate()).padStart(2, '0')} ${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][d.getMonth()]} ${d.getFullYear()}`

    const newOrder: SalesOrder = {
      id: `order_${Date.now()}`,
      folio,
      quoteId: quote.id,
      quoteFolio: quote.folio,
      clientId: quote.clientId,
      clientName: quote.clientName,
      clientCompany: quote.clientCompany,
      date: formatDateStr(today),
      deliveryDate: formatDateStr(delivery),
      items: quote.items,
      subtotal: quote.subtotal,
      taxTotal: quote.taxTotal,
      total: quote.total,
      currency: quote.currency,
      status: 'Confirmado',
      shippingAddress: 'Dirección confirmada en cotización',
      notes: `Generado a partir de la cotización ${quote.folio}.`,
    }

    setQuotes((prevQuotes) =>
      prevQuotes.map((q) =>
        q.id === quote.id ? { ...q, status: 'Aprobada', convertedToOrderId: newOrder.id } : q
      )
    )
    setOrders((prevOrders) => [newOrder, ...prevOrders])
    if (isUuid(quote.id)) {
      runApiSync(
        convertQuoteToOrderApi(quote).then((createdOrder) => {
          const remoteId = typeof createdOrder?.id === 'string' ? createdOrder.id : undefined
          if (remoteId) {
            setOrders((prev) => prev.map((o) => (o.id === newOrder.id ? { ...o, id: remoteId } : o)))
            setQuotes((prev) => prev.map((q) => (q.id === quote.id ? { ...q, convertedToOrderId: remoteId } : q)))
          }
        }),
        'Error al convertir cotización en pedido'
      )
    } else {
      runApiSync(syncOrdersDiffApi([], [newOrder]), 'Error al guardar pedido de venta')
    }
    setSalesSection('Pedidos')
    toast.success(`La cotización ${quote.folio} se convirtió en el pedido ${folio}.`, 'Pedido de venta generado')
    appendAuditLog({
      category: 'sales',
      action: 'Generación de pedido de venta',
      detail: `Folio ${folio} desde cotización ${quote.folio} · ${quote.clientCompany} · ${money(quote.total)}`,
      user: activeSessionProfile.name,
    })
  }

  const handleCreateSalesInvoice = (
    invoice: InvoiceReceivable,
    immediatePayment?: {
      bankAccountId: string
      reference?: string
    }
  ) => {
    setReceivables((prev) => {
      const next = [invoice, ...prev]
      receivablesRef.current = next
      return next
    })
    if (invoice.orderId || (invoice.orderFolio && invoice.orderFolio !== 'DIRECTA')) {
      setOrders((prevOrders) => {
        const next = prevOrders.map((ord) => {
          const isMatch =
            (invoice.orderId && ord.id === invoice.orderId) ||
            ord.folio === invoice.orderFolio
          if (!isMatch) return ord
          return {
            ...ord,
            invoiceIds: [...(ord.invoiceIds || []), invoice.id],
            invoiceFolios: [...(ord.invoiceFolios || []), invoice.folio],
          }
        })
        ordersRef.current = next
        return next
      })
    }

    const isImmediatePaid = invoice.status === 'Pagada' && Boolean(immediatePayment)
    const targetBank =
      isImmediatePaid && immediatePayment
        ? bankAccounts.find((b) => b.id === immediatePayment.bankAccountId) || bankAccounts[0]
        : undefined

    if (isImmediatePaid && targetBank) {
      const bankIndex = bankAccounts.findIndex((b) => b.id === targetBank.id)
      const preferredBankCode =
        targetBank.id === 'bank_2' || bankIndex === 1 ? '1002-002' : '1002-001'
      const bankAccCode = chartAccountsRef.current.some((a) => a.code === preferredBankCode)
        ? preferredBankCode
        : '1002-001'

      handleUpdateChartAccountsSynced((prev) =>
        prev.map((acc) => {
          if (acc.code === bankAccCode) return { ...acc, balance: acc.balance + invoice.total }
          if (acc.code === '4001-001') return { ...acc, balance: acc.balance + invoice.subtotal }
          if (acc.code === '2005-001') return { ...acc, balance: acc.balance + invoice.tax }
          return acc
        })
      )
      handleUpdateBankAccountBalance(targetBank.id, invoice.total)
      handleAddTransaction({
        id: `txn_${Date.now()}`,
        folio: formatLocalFolio('PAG', transactions.length + 1, {
          scheme: regional.folioPrefixScheme,
        }),
        date: invoice.issueDate,
        type: 'Cobro de cliente',
        entityName: invoice.clientCompany,
        reference: `${immediatePayment?.reference?.trim() || invoice.paymentMethod || 'Contado'} · Cobro ${invoice.folio}`,
        amount: invoice.total,
        method: invoice.paymentMethod || 'Transferencia SPEI',
        account: targetBank.bankName,
      })
    } else {
      handleUpdateChartAccountsSynced((prev) =>
        prev.map((acc) => {
          if (acc.code === '1005-001') return { ...acc, balance: acc.balance + invoice.total }
          if (acc.code === '4001-001') return { ...acc, balance: acc.balance + invoice.subtotal }
          if (acc.code === '2005-001') return { ...acc, balance: acc.balance + invoice.tax }
          return acc
        })
      )
    }

    runApiSync(
      (async () => {
        const createdInv = await createSalesInvoiceApi(invoice)
        const remoteInvId = typeof createdInv?.id === 'string' ? createdInv.id : undefined
        const createdRec = await createReceivableApi(invoice, { invoiceId: remoteInvId })
        const remoteRecId = typeof createdRec?.id === 'string' ? createdRec.id : undefined
        const persistedId = remoteRecId || remoteInvId
        if (persistedId && persistedId !== invoice.id) {
          setReceivables((prev) => {
            const next = prev.map((r) => (r.id === invoice.id ? { ...r, id: persistedId } : r))
            receivablesRef.current = next
            return next
          })
          setOrders((prevOrders) => {
            const next = prevOrders.map((ord) => ({
              ...ord,
              invoiceIds: ord.invoiceIds?.map((id) => (id === invoice.id ? persistedId : id)),
            }))
            ordersRef.current = next
            return next
          })
        }
      })(),
      'Error al registrar factura de venta'
    )
    appendAuditLog({
      category: isImmediatePaid ? 'finance' : 'sales',
      action: isImmediatePaid
        ? 'Emisión y cobro de factura de contado'
        : 'Creación de factura de venta',
      detail: `Folio ${invoice.folio} · ${invoice.clientCompany} · ${money(invoice.total)}${targetBank ? ` · ${targetBank.bankName}` : ''}`,
      user: activeSessionProfile.name,
    })
  }

  const handleCreateSalesOrder = (payload: CreateSalesOrderPayload) => {
    const { order, immediatePayment } = payload
    let linkedInvoice: InvoiceReceivable | null = null

    if (immediatePayment) {
      const currentReceivables = receivablesRef.current
      const maxInvNum = currentReceivables.reduce((max, inv) => {
        const n = parseInt(inv.folio.split('-').pop() || '0', 10)
        return Number.isNaN(n) ? max : Math.max(max, n)
      }, currentReceivables.length)
      const invFolio = formatLocalFolio('FAC', maxInvNum + 1, {
        scheme: regional.folioPrefixScheme,
      })
      const clientMatch = clientRecords.find(
        (c) => c.company.toLowerCase() === order.clientCompany.toLowerCase()
      )
      linkedInvoice = {
        id: `cxc_${Date.now()}`,
        folio: invFolio,
        orderId: order.id,
        orderFolio: order.folio,
        clientCompany: order.clientCompany,
        clientName: order.clientName,
        clientRfc: clientMatch?.rfc || 'XAXX010101000',
        issueDate: order.date,
        dueDate: order.date,
        subtotal: order.subtotal,
        tax: order.taxTotal,
        total: order.total,
        paidAmount: order.total,
        balance: 0,
        status: 'Pagada',
        currency: order.currency,
        paymentMethod: immediatePayment.paymentMethod || 'Efectivo',
        paymentTerms: 'Contado',
        cfdiUse: countryProfile.fiscalDoc.defaultUsageCode || 'G01 - Adquisición de mercancías',
        billingPercentage: 100,
        notes: `Cobro inmediato de contado · Pedido ${order.folio}`,
        items: order.items,
      }
    }

    const orderToStore: SalesOrder = linkedInvoice
      ? {
          ...order,
          invoiceIds: [linkedInvoice.id],
          invoiceFolios: [linkedInvoice.folio],
        }
      : order

    setOrders((prev) => {
      const next = [orderToStore, ...prev]
      ordersRef.current = next
      return next
    })

    if (linkedInvoice && immediatePayment) {
      const createdInvoiceSnapshot = linkedInvoice
      setReceivables((prev) => {
        const next = [createdInvoiceSnapshot, ...prev]
        receivablesRef.current = next
        return next
      })

      const targetBank =
        bankAccounts.find((b) => b.id === immediatePayment.bankAccountId) || bankAccounts[0]
      if (targetBank) {
        const bankIndex = bankAccounts.findIndex((b) => b.id === targetBank.id)
        const preferredBankCode =
          targetBank.id === 'bank_2' || bankIndex === 1 ? '1002-002' : '1002-001'
        const bankAccCode = chartAccountsRef.current.some((a) => a.code === preferredBankCode)
          ? preferredBankCode
          : '1002-001'

        handleUpdateChartAccountsSynced((prev) =>
          prev.map((acc) => {
            if (acc.code === bankAccCode) return { ...acc, balance: acc.balance + order.total }
            if (acc.code === '4001-001') return { ...acc, balance: acc.balance + order.subtotal }
            if (acc.code === '2005-001') return { ...acc, balance: acc.balance + order.taxTotal }
            return acc
          })
        )
        handleUpdateBankAccountBalance(targetBank.id, order.total)
        handleAddTransaction({
          id: `txn_${Date.now()}`,
          folio: formatLocalFolio('PAG', transactions.length + 1, {
            scheme: regional.folioPrefixScheme,
          }),
          date: order.date,
          type: 'Cobro de cliente',
          entityName: order.clientCompany,
          reference: `${immediatePayment.reference?.trim() || immediatePayment.paymentMethod || 'Contado'} · Venta ${order.folio} (${createdInvoiceSnapshot.folio})`,
          amount: order.total,
          method: immediatePayment.paymentMethod || 'Efectivo',
          account: targetBank.bankName,
        })
      }
    }

    runApiSync(
      (async () => {
        const createdOrder = await createSalesOrderApi(orderToStore)
        const remoteOrderId = typeof createdOrder?.id === 'string' ? createdOrder.id : undefined
        if (remoteOrderId && remoteOrderId !== orderToStore.id) {
          setOrders((prev) => {
            const next = prev.map((o) => (o.id === orderToStore.id ? { ...o, id: remoteOrderId } : o))
            ordersRef.current = next
            return next
          })
        }
        if (linkedInvoice) {
          const invPayload: InvoiceReceivable = {
            ...linkedInvoice,
            orderId: remoteOrderId || linkedInvoice.orderId,
          }
          const createdInv = await createSalesInvoiceApi(invPayload)
          const remoteInvId = typeof createdInv?.id === 'string' ? createdInv.id : undefined
          const createdRec = await createReceivableApi(invPayload, { invoiceId: remoteInvId })
          const remoteRecId = typeof createdRec?.id === 'string' ? createdRec.id : undefined
          const persistedInvId = remoteRecId || remoteInvId
          setReceivables((prev) => {
            const next = prev.map((r) =>
              r.id === linkedInvoice!.id
                ? {
                    ...r,
                    id: persistedInvId || r.id,
                    orderId: remoteOrderId || r.orderId,
                  }
                : r
            )
            receivablesRef.current = next
            return next
          })
          if (persistedInvId && persistedInvId !== linkedInvoice.id) {
            const targetOrderId = remoteOrderId || orderToStore.id
            setOrders((prev) => {
              const next = prev.map((o) =>
                o.id === targetOrderId
                  ? {
                      ...o,
                      invoiceIds: o.invoiceIds?.map((id) =>
                        id === linkedInvoice!.id ? persistedInvId : id
                      ),
                    }
                  : o
              )
              ordersRef.current = next
              return next
            })
          }
        }
      })(),
      linkedInvoice
        ? 'Error al sincronizar pedido y cobro de contado'
        : 'Error al registrar pedido de venta'
    )

    if (linkedInvoice) {
      appendAuditLog({
        category: 'sales',
        action: 'Venta de contado registrada',
        detail: `${order.folio} (${order.status}) · Factura ${linkedInvoice.folio} · ${order.clientCompany} · ${money(order.total)}`,
        user: activeSessionProfile.name,
      })
      toast.success(
        `Pedido ${order.folio} (${order.status}) y factura ${linkedInvoice.folio} cobrada de contado por ${money(order.total)}.`,
        'Venta de contado registrada'
      )
    } else {
      appendAuditLog({
        category: 'sales',
        action: 'Registro de pedido de venta',
        detail: `${order.folio} (${order.status}) · ${order.clientCompany} · ${money(order.total)}`,
        user: activeSessionProfile.name,
      })
      toast.success(
        `Pedido ${order.folio} registrado (${order.status}) por ${money(order.total)}.`,
        'Pedido confirmado'
      )
    }
  }

  const formatShortReturnDate = () => {
    const d = new Date()
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    return `${String(d.getDate()).padStart(2, '0')} ${months[d.getMonth()]} ${d.getFullYear()}`
  }

  const handleUpdateReturnWorkflows = (
    next: ReturnWorkflowsSettings,
    summaryDetail: string
  ) => {
    setReturnWorkflows(next)
    saveStoredReturnWorkflows(next)
    runApiSync(updateReturnWorkflowsApi(next), 'Error al guardar flujos de devolución')
    appendAuditLog({
      category: 'admin',
      crudOperation: 'UPDATE',
      entityType: 'Flujos de devoluciones',
      entityId: 'return_workflows',
      action: 'Actualización de flujos y aprobaciones de devoluciones',
      detail: summaryDetail,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.success(
      'Flujos de trabajo de devoluciones actualizados y aplicados en Ventas y Compras.',
      'Flujos guardados'
    )
  }

  const handleCreateCustomerReturn = (ret: CustomerReturn) => {
    const resolvedInitialStatus = getDefaultInitialStatusForReturn(returnWorkflows.customer)
    let created: CustomerReturn = {
      ...ret,
      status: resolvedInitialStatus,
      workflowHistory:
        ret.workflowHistory && ret.workflowHistory.length > 0
          ? ret.workflowHistory.map((h, i) =>
              i === 0 ? { ...h, toStatus: resolvedInitialStatus } : h
            )
          : [
              {
                id: `whist_c_${Date.now()}`,
                timestampIso: new Date().toISOString(),
                toStatus: resolvedInitialStatus,
                actor: activeSessionProfile.name,
                action: 'created',
                note: ret.notes,
              },
            ],
    }
    if (created.status === 'Recibida en almacén' && !created.inventoryApplied) {
      const restockLines = created.items.filter((it) => it.disposition === 'Reingreso a almacén')
      if (restockLines.length > 0) {
        handleUpdateInventorySynced((prev) =>
          prev.map((inv) => {
            if (inv.warehouseId !== created.warehouseId) return inv
            const matched = restockLines.find(
              (l) => l.sku.trim().toLowerCase() === inv.sku.trim().toLowerCase()
            )
            return matched ? { ...inv, stock: inv.stock + matched.quantity } : inv
          })
        )
        restockLines.forEach((line, idx) => {
          handleAddMovement({
            id: `mov_cli_ret_init_${Date.now()}_${idx}`,
            folio: `MOV-DEV-${String(movements.length + idx + 1).padStart(3, '0')}`,
            date: formatShortReturnDate(),
            type: 'Entrada',
            sku: line.sku,
            productName: line.name,
            quantity: line.quantity,
            targetWarehouse: created.warehouseName,
            referenceDoc: created.folio,
            reason: `Reingreso inicial por devolución de cliente (${created.clientCompany})`,
            user: activeSessionProfile.name,
          })
        })
      }
      created = { ...created, inventoryApplied: true }
    }
    setCustomerReturns((prev) => {
      const next = [created, ...prev]
      saveStoredCustomerReturns(next)
      return next
    })
    runApiSync(
      createCustomerReturnApi(created).then((remoteId) => {
        if (remoteId && remoteId !== created.id) {
          setCustomerReturns((prev) => {
            const patched = prev.map((r) => (r.id === created.id ? { ...r, id: remoteId } : r))
            saveStoredCustomerReturns(patched)
            return patched
          })
        }
      }),
      'Error al registrar devolución de cliente'
    )
    appendAuditLog({
      category: 'sales',
      crudOperation: 'CREATE',
      entityType: 'Devolución de cliente',
      entityId: created.id,
      action: 'Registro de devolución de cliente (RMA)',
      detail: `${created.folio} · ${created.clientCompany} · ${created.orderFolio} · Estado inicial: ${created.status} · ${money(created.total)}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.success(`Devolución ${created.folio} registrada para ${created.clientCompany}.`, 'RMA registrado')
  }

  const applyCustomerReturnTransition = (
    target: CustomerReturn,
    nextStatus: CustomerReturnStatus,
    options?: { noteOverride?: string; approvedBy?: string }
  ) => {
    let appliedInv = Boolean(target.inventoryApplied)
    let appliedFin = Boolean(target.financeApplied)
    let creditNoteFolio = target.creditNoteFolio

    if (nextStatus === 'Recibida en almacén' && !appliedInv) {
      const restockLines = target.items.filter((it) => it.disposition === 'Reingreso a almacén')
      if (restockLines.length > 0) {
        handleUpdateInventorySynced((prev) =>
          prev.map((inv) => {
            if (inv.warehouseId !== target.warehouseId) return inv
            const matched = restockLines.find(
              (l) => l.sku.trim().toLowerCase() === inv.sku.trim().toLowerCase()
            )
            return matched ? { ...inv, stock: inv.stock + matched.quantity } : inv
          })
        )
        restockLines.forEach((line, idx) => {
          handleAddMovement({
            id: `mov_cli_ret_${Date.now()}_${idx}`,
            folio: `MOV-DEV-${String(movements.length + idx + 1).padStart(3, '0')}`,
            date: formatShortReturnDate(),
            type: 'Entrada',
            sku: line.sku,
            productName: line.name,
            quantity: line.quantity,
            targetWarehouse: target.warehouseName,
            referenceDoc: target.folio,
            reason: `Reingreso por devolución de cliente (${target.clientCompany})`,
            user: activeSessionProfile.name,
          })
        })
      }
      appliedInv = true
    }

    if (nextStatus === 'Nota de crédito emitida' && !appliedFin) {
      creditNoteFolio =
        creditNoteFolio ||
        formatLocalFolio('NC-CLI', customerReturns.length + 101, {
          scheme: regional.folioPrefixScheme,
        })
      if (target.invoiceId || target.invoiceFolio) {
        setReceivables((prev) =>
          prev.map((inv) => {
            const matches =
              (target.invoiceId && inv.id === target.invoiceId) ||
              (target.invoiceFolio && inv.folio === target.invoiceFolio)
            if (!matches) return inv
            const nextBalance = Math.max(0, inv.balance - target.total)
            const nextStatusInv =
              nextBalance === 0
                ? ('Pagada' as const)
                : inv.paidAmount > 0 || nextBalance < inv.total
                ? ('Parcial' as const)
                : inv.status
            return {
              ...inv,
              balance: nextBalance,
              status: nextStatusInv,
              notes: `${inv.notes ? `${inv.notes} · ` : ''}Acreditado por ${creditNoteFolio} (${money(target.total)})`,
            }
          })
        )
      }
      appliedFin = true
    }

    const nowIso = new Date().toISOString()
    const mergedNotes = options?.noteOverride
      ? target.notes
        ? `${target.notes} · ${options.noteOverride}`
        : options.noteOverride
      : target.notes

    setCustomerReturns((prev) => {
      const next = prev.map((r) =>
        r.id === target.id
          ? {
              ...r,
              status: nextStatus,
              notes: mergedNotes,
              inventoryApplied: appliedInv,
              financeApplied: appliedFin,
              creditNoteFolio,
              approvalStatus: options?.approvedBy ? ('approved' as const) : ('not_required' as const),
              pendingTargetStatus: undefined,
              approvedBy: options?.approvedBy || r.approvedBy,
              approvedAtIso: options?.approvedBy ? nowIso : r.approvedAtIso,
              updatedAtIso: nowIso,
              workflowHistory: [
                {
                  id: `whist_c_${Date.now()}`,
                  timestampIso: nowIso,
                  fromStatus: target.status,
                  toStatus: nextStatus,
                  actor: options?.approvedBy || activeSessionProfile.name,
                  action: options?.approvedBy ? ('approved' as const) : ('transition' as const),
                  note: options?.noteOverride,
                },
                ...(r.workflowHistory || []),
              ],
            }
          : r
      )
      saveStoredCustomerReturns(next)
      return next
    })
    runApiSync(
      transitionCustomerReturnApi(target.id, {
        action: options?.approvedBy ? 'approve' : 'transition',
        targetStatus: nextStatus,
        note: options?.noteOverride,
        creditNoteFolio,
      }),
      'Error al actualizar devolución de cliente'
    )

    appendAuditLog({
      category: nextStatus === 'Nota de crédito emitida' ? 'finance' : 'sales',
      crudOperation: 'UPDATE',
      entityType: 'Devolución de cliente',
      entityId: target.id,
      action: options?.approvedBy
        ? `Aprobación y transición de RMA cliente a "${nextStatus}"`
        : `Actualización de RMA cliente a "${nextStatus}"`,
      detail: `${target.folio} · ${target.clientCompany}${creditNoteFolio ? ` · ${creditNoteFolio}` : ''}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })

    if (nextStatus === 'Recibida en almacén') {
      toast.success(
        `Devolución ${target.folio} recibida en ${target.warehouseName}. Existencias y Kardex actualizados.`,
        'Recepción en almacén'
      )
    } else if (nextStatus === 'Nota de crédito emitida') {
      toast.success(
        `Nota de crédito ${creditNoteFolio} emitida${target.invoiceFolio ? ` sobre ${target.invoiceFolio}` : ''}.`,
        'Nota de crédito aplicada'
      )
    } else {
      toast.info(`Devolución ${target.folio} actualizada a "${nextStatus}".`, 'Estado RMA')
    }
  }

  const handleRequestCustomerReturnApproval = (
    returnId: string,
    targetStatus: CustomerReturnStatus,
    noteOverride?: string
  ) => {
    const target = customerReturns.find((r) => r.id === returnId)
    if (!target) return
    if (isReturnEditBlocked(returnWorkflows.customer, target.status)) {
      toast.warning(
        `El expediente ${target.folio} está en el estado final "${target.status}" y tiene la edición bloqueada.`,
        'Estado final bloqueado'
      )
      return
    }
    const allowed = getAllowedNextStatusesForReturn(returnWorkflows.customer, target.status)
    if (!allowed.includes(targetStatus)) {
      toast.warning(
        `El flujo configurado no permite pasar de "${target.status}" a "${targetStatus}".`,
        'Transición restringida'
      )
      return
    }
    const targetRule = returnWorkflows.customer.steps.find((s) => s.status === targetStatus)
    const nowIso = new Date().toISOString()
    const mergedNotes = noteOverride
      ? target.notes
        ? `${target.notes} · ${noteOverride}`
        : noteOverride
      : target.notes

    setCustomerReturns((prev) => {
      const next = prev.map((r) =>
        r.id === returnId
          ? {
              ...r,
              notes: mergedNotes,
              approvalStatus: 'pending' as const,
              pendingTargetStatus: targetStatus,
              approvalRequestedBy: activeSessionProfile.name,
              approvalRequestedAtIso: nowIso,
              updatedAtIso: nowIso,
              workflowHistory: [
                {
                  id: `whist_creq_${Date.now()}`,
                  timestampIso: nowIso,
                  fromStatus: target.status,
                  toStatus: targetStatus,
                  actor: activeSessionProfile.name,
                  action: 'approval_requested' as const,
                  note: noteOverride || `Requiere: ${targetRule?.approverRole || 'Administrador'}`,
                },
                ...(r.workflowHistory || []),
              ],
            }
          : r
      )
      saveStoredCustomerReturns(next)
      return next
    })
    runApiSync(
      transitionCustomerReturnApi(returnId, {
        action: 'request_approval',
        targetStatus,
        note: noteOverride,
      }),
      'Error al solicitar aprobación RMA'
    )

    appendAuditLog({
      category: 'sales',
      crudOperation: 'UPDATE',
      entityType: 'Devolución de cliente',
      entityId: target.id,
      action: `Solicitud de aprobación RMA → "${targetStatus}"`,
      detail: `${target.folio} · ${target.clientCompany} · Requiere rol: ${targetRule?.approverRole || 'Administrador'}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })

    toast.info(
      `Aprobación solicitada para ${target.folio} (${targetRule?.approverRole || 'Administrador'}).`,
      'En cola de aprobación'
    )
  }

  const handleApproveCustomerReturnTransition = (returnId: string) => {
    const target = customerReturns.find((r) => r.id === returnId)
    if (!target || target.approvalStatus !== 'pending' || !target.pendingTargetStatus) return
    if (isReturnEditBlocked(returnWorkflows.customer, target.status)) {
      toast.warning(
        `El expediente ${target.folio} está en el estado final "${target.status}" y tiene la edición bloqueada.`,
        'Estado final bloqueado'
      )
      return
    }
    const targetRule = returnWorkflows.customer.steps.find(
      (s) => s.status === target.pendingTargetStatus
    )
    const canApprove = canUserApproveWorkflowStep(
      targetRule?.approverRole || 'Administrador',
      activeSessionProfile.roles,
      isFullAdmin,
      true
    )
    if (!canApprove) {
      toast.warning(
        `Esta transición requiere aprobación del rol "${targetRule?.approverRole || 'Administrador'}".`,
        'Aprobación denegada'
      )
      return
    }
    applyCustomerReturnTransition(target, target.pendingTargetStatus, {
      approvedBy: activeSessionProfile.name,
    })
  }

  const handleRejectCustomerReturnApproval = (returnId: string, reason?: string) => {
    const target = customerReturns.find((r) => r.id === returnId)
    if (!target || target.approvalStatus !== 'pending') return
    const nowIso = new Date().toISOString()
    const rejectedTarget = target.pendingTargetStatus || target.status
    setCustomerReturns((prev) => {
      const next = prev.map((r) =>
        r.id === returnId
          ? {
              ...r,
              approvalStatus: 'rejected' as const,
              pendingTargetStatus: undefined,
              rejectionReason: reason,
              updatedAtIso: nowIso,
              workflowHistory: [
                {
                  id: `whist_crej_${Date.now()}`,
                  timestampIso: nowIso,
                  fromStatus: target.status,
                  toStatus: rejectedTarget,
                  actor: activeSessionProfile.name,
                  action: 'approval_rejected' as const,
                  note: reason || 'Solicitud rechazada por aprobador',
                },
                ...(r.workflowHistory || []),
              ],
            }
          : r
      )
      saveStoredCustomerReturns(next)
      return next
    })
    runApiSync(
      transitionCustomerReturnApi(returnId, {
        action: 'reject_approval',
        note: reason,
      }),
      'Error al rechazar solicitud RMA'
    )
    appendAuditLog({
      category: 'sales',
      crudOperation: 'UPDATE',
      entityType: 'Devolución de cliente',
      entityId: target.id,
      action: `Rechazo de aprobación RMA → "${rejectedTarget}"`,
      detail: `${target.folio} · ${target.clientCompany}${reason ? ` · ${reason}` : ''}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.warning(`Solicitud de transición para ${target.folio} rechazada.`, 'Aprobación rechazada')
  }

  const handleUpdateCustomerReturnDetails = (returnId: string, notes: string) => {
    const target = customerReturns.find((r) => r.id === returnId)
    if (!target) return
    if (isReturnEditBlocked(returnWorkflows.customer, target.status)) {
      toast.warning(
        `El expediente ${target.folio} está en el estado final "${target.status}" y tiene la edición bloqueada.`,
        'Edición bloqueada'
      )
      return
    }
    const nowIso = new Date().toISOString()
    const mergedNotes = target.notes ? `${target.notes} · ${notes}` : notes
    setCustomerReturns((prev) => {
      const next = prev.map((r) =>
        r.id === returnId ? { ...r, notes: mergedNotes, updatedAtIso: nowIso } : r
      )
      saveStoredCustomerReturns(next)
      return next
    })
    runApiSync(
      updateCustomerReturnNotesApi(returnId, mergedNotes),
      'Error al actualizar notas del RMA'
    )
    appendAuditLog({
      category: 'sales',
      crudOperation: 'UPDATE',
      entityType: 'Devolución de cliente',
      entityId: target.id,
      action: 'Actualización de notas en RMA cliente',
      detail: `${target.folio} · ${notes}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.success(`Nota agregada a ${target.folio}.`, 'RMA actualizado')
  }

  const handleAdvanceCustomerReturn = (
    returnId: string,
    nextStatus: CustomerReturnStatus,
    noteOverride?: string
  ) => {
    const target = customerReturns.find((r) => r.id === returnId)
    if (!target) return
    if (isReturnEditBlocked(returnWorkflows.customer, target.status)) {
      toast.warning(
        `El expediente ${target.folio} está en el estado final "${target.status}" y tiene la edición bloqueada.`,
        'Estado final bloqueado'
      )
      return
    }
    const allowed = getAllowedNextStatusesForReturn(returnWorkflows.customer, target.status)
    if (!allowed.includes(nextStatus)) {
      toast.warning(
        `Transición de "${target.status}" a "${nextStatus}" deshabilitada en el flujo.`,
        'Flujo de devoluciones'
      )
      return
    }
    if (doesTransitionRequireApproval(returnWorkflows.customer, nextStatus, target.total)) {
      handleRequestCustomerReturnApproval(returnId, nextStatus, noteOverride)
      return
    }
    applyCustomerReturnTransition(target, nextStatus, { noteOverride })
  }

  const handleDeleteCustomerReturn = (returnId: string) => {
    const target = customerReturns.find((r) => r.id === returnId)
    if (
      target &&
      isReturnDeleteBlocked(returnWorkflows.customer, target.status, {
        inventoryApplied: target.inventoryApplied,
        financeApplied: target.financeApplied,
      })
    ) {
      toast.warning(
        'No se puede eliminar un expediente en estado final o con impacto aplicado en Kardex/CxC.',
        'Bloqueado por flujo'
      )
      return
    }
    setCustomerReturns((prev) => {
      const next = prev.filter((r) => r.id !== returnId)
      saveStoredCustomerReturns(next)
      return next
    })
    runApiSync(deleteCustomerReturnApi(returnId), 'Error al eliminar devolución de cliente')
    if (target) {
      appendAuditLog({
        category: 'sales',
        crudOperation: 'DELETE',
        entityType: 'Devolución de cliente',
        entityId: target.id,
        action: 'Eliminación de devolución de cliente',
        detail: `${target.folio} · ${target.clientCompany}`,
        user: activeSessionProfile.name,
        userId: activeActorUserId,
      })
      toast.info(`Devolución ${target.folio} eliminada.`, 'RMA eliminado')
    }
  }

  const handleCreateSupplierReturn = (ret: SupplierReturn) => {
    const resolvedInitialStatus = getDefaultInitialStatusForReturn(returnWorkflows.supplier)
    let created: SupplierReturn = {
      ...ret,
      status: resolvedInitialStatus,
      workflowHistory:
        ret.workflowHistory && ret.workflowHistory.length > 0
          ? ret.workflowHistory.map((h, i) =>
              i === 0 ? { ...h, toStatus: resolvedInitialStatus } : h
            )
          : [
              {
                id: `whist_p_${Date.now()}`,
                timestampIso: new Date().toISOString(),
                toStatus: resolvedInitialStatus,
                actor: activeSessionProfile.name,
                action: 'created',
                note: ret.notes,
              },
            ],
    }
    if (created.status === 'Enviada a proveedor' && !created.inventoryApplied) {
      handleUpdateInventorySynced((prev) =>
        prev.map((inv) => {
          if (inv.warehouseId !== created.warehouseId) return inv
          const matched = created.items.find(
            (l) => l.sku.trim().toLowerCase() === inv.sku.trim().toLowerCase()
          )
          return matched ? { ...inv, stock: Math.max(0, inv.stock - matched.quantity) } : inv
        })
      )
      created.items.forEach((line, idx) => {
        handleAddMovement({
          id: `mov_prv_ret_init_${Date.now()}_${idx}`,
          folio: `MOV-RTV-${String(movements.length + idx + 1).padStart(3, '0')}`,
          date: formatShortReturnDate(),
          type: 'Salida',
          sku: line.sku,
          productName: line.name,
          quantity: line.quantity,
          sourceWarehouse: created.warehouseName,
          referenceDoc: created.folio,
          reason: `Salida inicial por devolución a proveedor (${created.supplierCompany})`,
          user: activeSessionProfile.name,
        })
      })
      created = { ...created, inventoryApplied: true }
    }
    setSupplierReturns((prev) => {
      const next = [created, ...prev]
      saveStoredSupplierReturns(next)
      return next
    })
    runApiSync(
      createSupplierReturnApi(created).then((remoteId) => {
        if (remoteId && remoteId !== created.id) {
          setSupplierReturns((prev) => {
            const patched = prev.map((r) => (r.id === created.id ? { ...r, id: remoteId } : r))
            saveStoredSupplierReturns(patched)
            return patched
          })
        }
      }),
      'Error al registrar devolución a proveedor'
    )
    appendAuditLog({
      category: 'inventory',
      crudOperation: 'CREATE',
      entityType: 'Devolución a proveedor',
      entityId: created.id,
      action: 'Registro de devolución a proveedor (RTV)',
      detail: `${created.folio} · ${created.supplierCompany} · ${created.purchaseOrderFolio} · Estado inicial: ${created.status} · ${money(created.total)}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.success(`Devolución ${created.folio} creada para ${created.supplierCompany}.`, 'RTV registrado')
  }

  const applySupplierReturnTransition = (
    target: SupplierReturn,
    nextStatus: SupplierReturnStatus,
    options?: { noteOverride?: string; rmaOverride?: string; approvedBy?: string }
  ) => {
    let appliedInv = Boolean(target.inventoryApplied)
    let appliedFin = Boolean(target.financeApplied)
    let creditNoteFolio = target.creditNoteFolio

    if (nextStatus === 'Enviada a proveedor' && !appliedInv) {
      handleUpdateInventorySynced((prev) =>
        prev.map((inv) => {
          if (inv.warehouseId !== target.warehouseId) return inv
          const matched = target.items.find(
            (l) => l.sku.trim().toLowerCase() === inv.sku.trim().toLowerCase()
          )
          return matched ? { ...inv, stock: Math.max(0, inv.stock - matched.quantity) } : inv
        })
      )
      target.items.forEach((line, idx) => {
        handleAddMovement({
          id: `mov_prv_ret_${Date.now()}_${idx}`,
          folio: `MOV-RTV-${String(movements.length + idx + 1).padStart(3, '0')}`,
          date: formatShortReturnDate(),
          type: 'Salida',
          sku: line.sku,
          productName: line.name,
          quantity: line.quantity,
          sourceWarehouse: target.warehouseName,
          referenceDoc: target.folio,
          reason: `Salida por devolución a proveedor (${target.supplierCompany})`,
          user: activeSessionProfile.name,
        })
      })
      appliedInv = true
    }

    if (nextStatus === 'Acreditada / compensada' && !appliedFin) {
      creditNoteFolio =
        creditNoteFolio ||
        formatLocalFolio('NC-PRV', supplierReturns.length + 201, {
          scheme: regional.folioPrefixScheme,
        })
      if (target.billId || target.billFolio) {
        setPayables((prev) =>
          prev.map((bill) => {
            const matches =
              (target.billId && bill.id === target.billId) ||
              (target.billFolio && bill.folio === target.billFolio)
            if (!matches) return bill
            const nextBalance = Math.max(0, bill.balance - target.total)
            const nextBillStatus =
              nextBalance === 0
                ? ('Pagada' as const)
                : bill.paidAmount > 0 || nextBalance < bill.total
                ? ('Parcial' as const)
                : bill.status
            return {
              ...bill,
              balance: nextBalance,
              status: nextBillStatus,
            }
          })
        )
      }
      appliedFin = true
    }

    const nowIso = new Date().toISOString()
    const mergedNotes = options?.noteOverride
      ? target.notes
        ? `${target.notes} · ${options.noteOverride}`
        : options.noteOverride
      : target.notes

    setSupplierReturns((prev) => {
      const next = prev.map((r) =>
        r.id === target.id
          ? {
              ...r,
              status: nextStatus,
              notes: mergedNotes,
              rmaSupplierCode: options?.rmaOverride || r.rmaSupplierCode,
              inventoryApplied: appliedInv,
              financeApplied: appliedFin,
              creditNoteFolio,
              approvalStatus: options?.approvedBy ? ('approved' as const) : ('not_required' as const),
              pendingTargetStatus: undefined,
              approvedBy: options?.approvedBy || r.approvedBy,
              approvedAtIso: options?.approvedBy ? nowIso : r.approvedAtIso,
              updatedAtIso: nowIso,
              workflowHistory: [
                {
                  id: `whist_p_${Date.now()}`,
                  timestampIso: nowIso,
                  fromStatus: target.status,
                  toStatus: nextStatus,
                  actor: options?.approvedBy || activeSessionProfile.name,
                  action: options?.approvedBy ? ('approved' as const) : ('transition' as const),
                  note: options?.noteOverride,
                },
                ...(r.workflowHistory || []),
              ],
            }
          : r
      )
      saveStoredSupplierReturns(next)
      return next
    })
    runApiSync(
      transitionSupplierReturnApi(target.id, {
        action: options?.approvedBy ? 'approve' : 'transition',
        targetStatus: nextStatus,
        note: options?.noteOverride,
        creditNoteFolio,
        rmaSupplierCode: options?.rmaOverride || target.rmaSupplierCode,
      }),
      'Error al actualizar devolución a proveedor'
    )

    appendAuditLog({
      category: nextStatus === 'Acreditada / compensada' ? 'finance' : 'inventory',
      crudOperation: 'UPDATE',
      entityType: 'Devolución a proveedor',
      entityId: target.id,
      action: options?.approvedBy
        ? `Aprobación y transición de RTV proveedor a "${nextStatus}"`
        : `Actualización de RTV proveedor a "${nextStatus}"`,
      detail: `${target.folio} · ${target.supplierCompany}${creditNoteFolio ? ` · ${creditNoteFolio}` : ''}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })

    if (nextStatus === 'Enviada a proveedor') {
      toast.success(
        `Mercancía de ${target.folio} despachada desde ${target.warehouseName}. Salida registrada en Kardex.`,
        'Salida despachada'
      )
    } else if (nextStatus === 'Acreditada / compensada') {
      toast.success(
        `Nota de crédito ${creditNoteFolio} compensada en CxP (${target.supplierCompany}).`,
        'Crédito CxP aplicado'
      )
    } else {
      toast.info(`Devolución ${target.folio} actualizada a "${nextStatus}".`, 'Estado RTV')
    }
  }

  const handleRequestSupplierReturnApproval = (
    returnId: string,
    targetStatus: SupplierReturnStatus,
    noteOverride?: string,
    rmaOverride?: string
  ) => {
    const target = supplierReturns.find((r) => r.id === returnId)
    if (!target) return
    if (isReturnEditBlocked(returnWorkflows.supplier, target.status)) {
      toast.warning(
        `El expediente ${target.folio} está en el estado final "${target.status}" y tiene la edición bloqueada.`,
        'Estado final bloqueado'
      )
      return
    }
    const allowed = getAllowedNextStatusesForReturn(returnWorkflows.supplier, target.status)
    if (!allowed.includes(targetStatus)) {
      toast.warning(
        `El flujo configurado no permite pasar de "${target.status}" a "${targetStatus}".`,
        'Transición restringida'
      )
      return
    }
    const targetRule = returnWorkflows.supplier.steps.find((s) => s.status === targetStatus)
    const nowIso = new Date().toISOString()
    const mergedNotes = noteOverride
      ? target.notes
        ? `${target.notes} · ${noteOverride}`
        : noteOverride
      : target.notes

    setSupplierReturns((prev) => {
      const next = prev.map((r) =>
        r.id === returnId
          ? {
              ...r,
              notes: mergedNotes,
              rmaSupplierCode: rmaOverride || r.rmaSupplierCode,
              approvalStatus: 'pending' as const,
              pendingTargetStatus: targetStatus,
              approvalRequestedBy: activeSessionProfile.name,
              approvalRequestedAtIso: nowIso,
              updatedAtIso: nowIso,
              workflowHistory: [
                {
                  id: `whist_preq_${Date.now()}`,
                  timestampIso: nowIso,
                  fromStatus: target.status,
                  toStatus: targetStatus,
                  actor: activeSessionProfile.name,
                  action: 'approval_requested' as const,
                  note: noteOverride || `Requiere: ${targetRule?.approverRole || 'Administrador'}`,
                },
                ...(r.workflowHistory || []),
              ],
            }
          : r
      )
      saveStoredSupplierReturns(next)
      return next
    })
    runApiSync(
      transitionSupplierReturnApi(returnId, {
        action: 'request_approval',
        targetStatus,
        note: noteOverride,
        rmaSupplierCode: rmaOverride || target.rmaSupplierCode,
      }),
      'Error al solicitar aprobación RTV'
    )

    appendAuditLog({
      category: 'inventory',
      crudOperation: 'UPDATE',
      entityType: 'Devolución a proveedor',
      entityId: target.id,
      action: `Solicitud de aprobación RTV → "${targetStatus}"`,
      detail: `${target.folio} · ${target.supplierCompany} · Requiere rol: ${targetRule?.approverRole || 'Administrador'}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })

    toast.info(
      `Aprobación solicitada para ${target.folio} (${targetRule?.approverRole || 'Administrador'}).`,
      'En cola de aprobación'
    )
  }

  const handleApproveSupplierReturnTransition = (returnId: string) => {
    const target = supplierReturns.find((r) => r.id === returnId)
    if (!target || target.approvalStatus !== 'pending' || !target.pendingTargetStatus) return
    if (isReturnEditBlocked(returnWorkflows.supplier, target.status)) {
      toast.warning(
        `El expediente ${target.folio} está en el estado final "${target.status}" y tiene la edición bloqueada.`,
        'Estado final bloqueado'
      )
      return
    }
    const targetRule = returnWorkflows.supplier.steps.find(
      (s) => s.status === target.pendingTargetStatus
    )
    const canApprove = canUserApproveWorkflowStep(
      targetRule?.approverRole || 'Administrador',
      activeSessionProfile.roles,
      isFullAdmin,
      true
    )
    if (!canApprove) {
      toast.warning(
        `Esta transición requiere aprobación del rol "${targetRule?.approverRole || 'Administrador'}".`,
        'Aprobación denegada'
      )
      return
    }
    applySupplierReturnTransition(target, target.pendingTargetStatus, {
      approvedBy: activeSessionProfile.name,
    })
  }

  const handleRejectSupplierReturnApproval = (returnId: string, reason?: string) => {
    const target = supplierReturns.find((r) => r.id === returnId)
    if (!target || target.approvalStatus !== 'pending') return
    const nowIso = new Date().toISOString()
    const rejectedTarget = target.pendingTargetStatus || target.status
    setSupplierReturns((prev) => {
      const next = prev.map((r) =>
        r.id === returnId
          ? {
              ...r,
              approvalStatus: 'rejected' as const,
              pendingTargetStatus: undefined,
              rejectionReason: reason,
              updatedAtIso: nowIso,
              workflowHistory: [
                {
                  id: `whist_prej_${Date.now()}`,
                  timestampIso: nowIso,
                  fromStatus: target.status,
                  toStatus: rejectedTarget,
                  actor: activeSessionProfile.name,
                  action: 'approval_rejected' as const,
                  note: reason || 'Solicitud rechazada por aprobador',
                },
                ...(r.workflowHistory || []),
              ],
            }
          : r
      )
      saveStoredSupplierReturns(next)
      return next
    })
    runApiSync(
      transitionSupplierReturnApi(returnId, {
        action: 'reject_approval',
        note: reason,
      }),
      'Error al rechazar aprobación RTV'
    )
    appendAuditLog({
      category: 'inventory',
      crudOperation: 'UPDATE',
      entityType: 'Devolución a proveedor',
      entityId: target.id,
      action: `Rechazo de aprobación RTV → "${rejectedTarget}"`,
      detail: `${target.folio} · ${target.supplierCompany}${reason ? ` · ${reason}` : ''}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.warning(`Solicitud de transición para ${target.folio} rechazada.`, 'Aprobación rechazada')
  }

  const handleUpdateSupplierReturnDetails = (
    returnId: string,
    payload: { notes?: string; rmaSupplierCode?: string }
  ) => {
    const target = supplierReturns.find((r) => r.id === returnId)
    if (!target) return
    if (isReturnEditBlocked(returnWorkflows.supplier, target.status)) {
      toast.warning(
        `El expediente ${target.folio} está en el estado final "${target.status}" y tiene la edición bloqueada.`,
        'Edición bloqueada'
      )
      return
    }
    const nowIso = new Date().toISOString()
    const mergedNotes = payload.notes
      ? target.notes
        ? `${target.notes} · ${payload.notes}`
        : payload.notes
      : target.notes
    const nextRma = payload.rmaSupplierCode ?? target.rmaSupplierCode
    setSupplierReturns((prev) => {
      const next = prev.map((r) =>
        r.id === returnId
          ? { ...r, notes: mergedNotes, rmaSupplierCode: nextRma, updatedAtIso: nowIso }
          : r
      )
      saveStoredSupplierReturns(next)
      return next
    })
    runApiSync(
      updateSupplierReturnDetailsApi(returnId, { notes: mergedNotes, rmaSupplierCode: nextRma }),
      'Error al actualizar devolución a proveedor'
    )
    appendAuditLog({
      category: 'inventory',
      crudOperation: 'UPDATE',
      entityType: 'Devolución a proveedor',
      entityId: target.id,
      action: 'Actualización de datos en RTV proveedor',
      detail: `${target.folio}${nextRma ? ` · RMA ${nextRma}` : ''}${payload.notes ? ` · ${payload.notes}` : ''}`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.success(`Expediente ${target.folio} actualizado.`, 'RTV actualizado')
  }

  const handleAdvanceSupplierReturn = (
    returnId: string,
    nextStatus: SupplierReturnStatus,
    noteOverride?: string,
    rmaOverride?: string
  ) => {
    const target = supplierReturns.find((r) => r.id === returnId)
    if (!target) return
    if (isReturnEditBlocked(returnWorkflows.supplier, target.status)) {
      toast.warning(
        `El expediente ${target.folio} está en el estado final "${target.status}" y tiene la edición bloqueada.`,
        'Estado final bloqueado'
      )
      return
    }
    const allowed = getAllowedNextStatusesForReturn(returnWorkflows.supplier, target.status)
    if (!allowed.includes(nextStatus)) {
      toast.warning(
        `Transición de "${target.status}" a "${nextStatus}" deshabilitada en el flujo.`,
        'Flujo de devoluciones'
      )
      return
    }
    if (doesTransitionRequireApproval(returnWorkflows.supplier, nextStatus, target.total)) {
      handleRequestSupplierReturnApproval(returnId, nextStatus, noteOverride, rmaOverride)
      return
    }
    applySupplierReturnTransition(target, nextStatus, { noteOverride, rmaOverride })
  }

  const handleDeleteSupplierReturn = (returnId: string) => {
    const target = supplierReturns.find((r) => r.id === returnId)
    if (
      target &&
      isReturnDeleteBlocked(returnWorkflows.supplier, target.status, {
        inventoryApplied: target.inventoryApplied,
        financeApplied: target.financeApplied,
      })
    ) {
      toast.warning(
        'No se puede eliminar un expediente en estado final o con impacto aplicado en Kardex/CxP.',
        'Bloqueado por flujo'
      )
      return
    }
    setSupplierReturns((prev) => {
      const next = prev.filter((r) => r.id !== returnId)
      saveStoredSupplierReturns(next)
      return next
    })
    runApiSync(deleteSupplierReturnApi(returnId), 'Error al eliminar devolución a proveedor')
    if (target) {
      appendAuditLog({
        category: 'inventory',
        crudOperation: 'DELETE',
        entityType: 'Devolución a proveedor',
        entityId: target.id,
        action: 'Eliminación de devolución a proveedor',
        detail: `${target.folio} · ${target.supplierCompany}`,
        user: activeSessionProfile.name,
        userId: activeActorUserId,
      })
      toast.info(`Devolución ${target.folio} eliminada.`, 'RTV eliminado')
    }
  }

  const handleCreateRequisition = (req: PurchaseRequisition) => {
    setRequisitions((prev) => [req, ...prev])
    runApiSync(
      createRequisitionApi(req).then((remoteId) => {
        if (remoteId && remoteId !== req.id) {
          setRequisitions((prev) => prev.map((r) => (r.id === req.id ? { ...r, id: remoteId } : r)))
        }
      }),
      'Error al guardar requisición'
    )
    toast.success(`Requisición ${req.folio} creada por ${money(req.estimatedTotal)}.`, 'Requisición registrada')
    appendAuditLog({
      category: 'inventory',
      action: 'Alta de requisición de compra',
      detail: `${req.folio} · ${req.department} · ${req.warehouseName} · ${money(req.estimatedTotal)}`,
      user: activeSessionProfile.name,
    })
  }

  const handleUpdateRequisitionStatus = (reqId: string, status: 'Aprobada' | 'Rechazada') => {
    const today = new Date()
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    const dateStr = `${String(today.getDate()).padStart(2, '0')} ${months[today.getMonth()]} ${today.getFullYear()}`
    let targetFolio = ''
    setRequisitions((prev) =>
      prev.map((r) => {
        if (r.id !== reqId) return r
        targetFolio = r.folio
        return {
          ...r,
          status,
          approvedBy: status === 'Aprobada' ? activeSessionProfile.name : r.approvedBy,
          approvedAt: status === 'Aprobada' ? dateStr : r.approvedAt,
        }
      })
    )
    runApiSync(updateRequisitionStatusApi(reqId, status), 'Error al actualizar requisición')
    toast[status === 'Aprobada' ? 'success' : 'info'](
      `Requisición ${targetFolio || reqId} marcada como ${status.toLowerCase()}.`,
      status === 'Aprobada' ? 'Requisición aprobada' : 'Requisición rechazada'
    )
    appendAuditLog({
      category: 'inventory',
      action: `Requisición de compra ${status.toLowerCase()}`,
      detail: `Folio ${targetFolio || reqId} revisada por ${activeSessionProfile.name}`,
      user: activeSessionProfile.name,
    })
  }

  const handleConvertRequisitionToPo = (
    req: PurchaseRequisition,
    supplierCompany: string,
    expectedDate: string
  ) => {
    const sup = supplierRecords.find((s) => s.company === supplierCompany)
    const maxNum = purchaseOrders.reduce((max, po) => {
      const n = parseInt(po.folio.split('-').pop() || '0', 10)
      return Number.isNaN(n) ? max : Math.max(max, n)
    }, purchaseOrders.length)
    const folio = formatLocalFolio('OC', maxNum + 1, { scheme: regional.folioPrefixScheme })
    const today = new Date()
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    const dateStr = `${String(today.getDate()).padStart(2, '0')} ${months[today.getMonth()]} ${today.getFullYear()}`

    const poItems = req.items.map((it, idx) => {
      const sub = it.quantity * it.estimatedUnitCost
      const tax = Math.round(sub * standardVatRate)
      return {
        id: `poi_${Date.now()}_${idx}`,
        sku: it.sku,
        name: it.name,
        quantity: it.quantity,
        receivedQty: 0,
        unitCost: it.estimatedUnitCost,
        taxRate: `${standardVatPct}%` as '16%',
        subtotal: sub,
        taxAmount: tax,
        total: sub + tax,
      }
    })

    const subtotal = poItems.reduce((s, it) => s + it.subtotal, 0)
    const taxTotal = poItems.reduce((s, it) => s + it.taxAmount, 0)
    const total = subtotal + taxTotal

    const newPO: PurchaseOrder = {
      id: `po_${Date.now()}`,
      folio,
      supplierCompany,
      supplierContact: sup?.email || 'ventas@proveedor.mx',
      supplierEmail: sup?.email || 'ventas@proveedor.mx',
      date: dateStr,
      expectedDeliveryDate: expectedDate.trim() || req.neededByDate,
      warehouseId: req.warehouseId,
      warehouseName: req.warehouseName,
      status: 'Emitida',
      notes: `Generada desde requisición ${req.folio}. ${req.notes || ''}`.trim(),
      items: poItems,
      subtotal,
      taxTotal,
      total,
      currency: activeCurrency || 'MXN',
    }

    setPurchaseOrders((prev) => [newPO, ...prev])
    setRequisitions((prev) =>
      prev.map((r) =>
        r.id === req.id ? { ...r, status: 'Convertida a OC', linkedPoFolio: folio } : r
      )
    )
    if (isUuid(req.id)) {
      runApiSync(
        convertRequisitionToOrderApi(req.id, supplierCompany, req.warehouseId, expectedDate, newPO.notes).then(
          (res) => {
            const createdPoId = (res as { data?: { id?: string } } | null)?.data?.id
            if (createdPoId) {
              setPurchaseOrders((prev) => prev.map((p) => (p.id === newPO.id ? { ...p, id: createdPoId } : p)))
            }
          }
        ),
        'Error al convertir requisición a OC'
      )
    } else {
      runApiSync(syncPurchaseOrdersDiffApi([], [newPO]), 'Error al crear orden de compra')
    }
    setPurchasesSection('Órdenes de compra')
    toast.success(
      `Requisición ${req.folio} convertida en orden de compra ${folio} para ${supplierCompany}.`,
      'Orden de compra emitida'
    )
    appendAuditLog({
      category: 'inventory',
      action: 'Conversión de requisición a Orden de Compra',
      detail: `${req.folio} → ${folio} · ${supplierCompany} · ${money(total)}`,
      user: activeSessionProfile.name,
    })
  }

  const handleCreateSupplierBill = (bill: BillPayable) => {
    setPayables((prev) => [bill, ...prev])
    runApiSync(
      createSupplierBillApi(bill).then((remoteId) => {
        if (remoteId && remoteId !== bill.id) {
          setPayables((prev) => prev.map((b) => (b.id === bill.id ? { ...b, id: remoteId } : b)))
        }
      }),
      'Error al registrar factura de proveedor'
    )
    setChartAccounts((prev) =>
      prev.map((acc) => {
        if (acc.code === '2001-001') return { ...acc, balance: acc.balance + bill.total }
        if (acc.code === '1150-001') return { ...acc, balance: acc.balance + bill.subtotal }
        return acc
      })
    )
    appendAuditLog({
      category: 'finance',
      action: 'Factura de proveedor registrada (CxP)',
      detail: `${bill.folio} · ${bill.supplierCompany}${bill.purchaseOrderFolio ? ` · ${bill.purchaseOrderFolio}` : ''} · ${money(bill.total)}`,
      user: activeSessionProfile.name,
    })
  }

  const handleRegisterSupplierBillFromPO = (po: PurchaseOrder) => {
    const existing = payables.find((b) => b.purchaseOrderFolio === po.folio)
    if (existing) {
      toast.info(
        `La orden ${po.folio} ya está vinculada a la factura ${existing.folio}.`,
        'Factura ya registrada'
      )
      return
    }
    const maxNum = payables.reduce((max, b) => {
      const n = parseInt(b.folio.split('-').pop() || '0', 10)
      return Number.isNaN(n) ? max : Math.max(max, n)
    }, payables.length)
    const folio = formatLocalFolio('CXP', maxNum + 1, { scheme: regional.folioPrefixScheme })
    const today = new Date()
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    const fmt = (d: Date) =>
      `${String(d.getDate()).padStart(2, '0')} ${months[d.getMonth()]} ${d.getFullYear()}`
    const due = new Date()
    due.setDate(today.getDate() + 15)

    const newBill: BillPayable = {
      id: `cxp_${Date.now()}`,
      folio,
      purchaseOrderFolio: po.folio,
      supplierCompany: po.supplierCompany,
      supplierContact: po.supplierEmail,
      issueDate: fmt(today),
      dueDate: fmt(due),
      subtotal: po.subtotal,
      tax: po.taxTotal,
      total: po.total,
      paidAmount: 0,
      balance: po.total,
      status: 'Pendiente',
      currency: po.currency,
      paymentMethod: countryProfile.bank.defaultTransferMethod,
    }
    handleCreateSupplierBill(newBill)
    toast.success(
      `Factura ${folio} generada desde ${po.folio} por ${money(po.total)} en Cuentas por pagar.`,
      'Factura CxP generada'
    )
  }

  const purchasesTopKpis = useMemo(() => {
    const now = new Date()
    const monthLabel = new Intl.DateTimeFormat('es-MX', {
      month: 'short',
      year: 'numeric',
    })
      .format(now)
      .replace('.', '')
    const monthlyOrders = purchaseOrders.filter(
      (po) => po.status !== 'Cancelada' && isDateInCurrentMonth(po.date, now)
    )
    const monthlyOrdersTotal = monthlyOrders.reduce((sum, po) => sum + po.total, 0)
    const receivedInvoicesTotal = payables.reduce((sum, bill) => sum + bill.total, 0)
    const receivedInvoicesPending = payables.reduce((sum, bill) => sum + bill.balance, 0)
    const pendingDeliveryOrders = purchaseOrders.filter(
      (po) => po.status === 'Emitida' || po.status === 'Recepción parcial'
    )
    const pendingDeliveryUnits = pendingDeliveryOrders.reduce(
      (sum, po) =>
        sum +
        po.items.reduce(
          (itemSum, item) => itemSum + Math.max(0, item.quantity - item.receivedQty),
          0
        ),
      0
    )

    return {
      monthLabel,
      monthlyOrdersCount: monthlyOrders.length,
      monthlyOrdersTotal,
      receivedInvoicesCount: payables.length,
      receivedInvoicesTotal,
      receivedInvoicesPending,
      pendingDeliveryCount: pendingDeliveryOrders.length,
      pendingDeliveryUnits,
    }
  }, [purchaseOrders, payables])
  const [clientQuery, setClientQuery] = useState('')
  const [clientStatus, setClientStatus] = useState('Todos')
  const [clientCountryFilter, setClientCountryFilter] = useState('Todos')
  const [supplierCountryFilter, setSupplierCountryFilter] = useState('Todos')
  const [supplierSubsidiaryFilter, setSupplierSubsidiaryFilter] = useState('Todos')
  const [clientRecords, setClientRecords] = useState<DirectoryRecord[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.clients, clients)
  )
  const [supplierRecords, setSupplierRecords] = useState<DirectoryRecord[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.suppliers, suppliers)
  )
  const [opportunityRecords, setOpportunityRecords] = useState(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.opportunities, opportunities)
  )
  const [activityRecords, setActivityRecords] = useState<CrmActivity[]>(() =>
    loadPersistedArray(ERP_DATA_STORAGE_KEYS.activities, activities)
  )

  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.quotes, quotes)
  }, [quotes])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.orders, orders)
  }, [orders])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.products, products)
  }, [products])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.inventory, inventory)
  }, [inventory])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.transfers, transfers)
  }, [transfers])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.movements, movements)
  }, [movements])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.purchaseOrders, purchaseOrders)
  }, [purchaseOrders])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.requisitions, requisitions)
  }, [requisitions])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.shipments, shipments)
  }, [shipments])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.bankAccounts, bankAccounts)
  }, [bankAccounts])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.receivables, receivables)
  }, [receivables])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.payables, payables)
  }, [payables])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.expenses, expenses)
  }, [expenses])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.expenseBudgets, expenseBudgets)
  }, [expenseBudgets])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.recurringExpenses, recurringExpenses)
  }, [recurringExpenses])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.transactions, transactions)
  }, [transactions])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.chartAccounts, chartAccounts)
  }, [chartAccounts])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.payrollRuns, payrollRuns)
  }, [payrollRuns])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.ebpBatches, ebpBatches)
  }, [ebpBatches])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.clients, clientRecords)
  }, [clientRecords])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.suppliers, supplierRecords)
  }, [supplierRecords])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.opportunities, opportunityRecords)
  }, [opportunityRecords])
  useEffect(() => {
    if (skipDataPersistRef.current) return
    savePersistedJson(ERP_DATA_STORAGE_KEYS.activities, activityRecords)
  }, [activityRecords])

  const hydrationContextRef = useRef({
    existingSuppliers: supplierRecords,
    existingEmployees: employees,
    existingSubsidiaries: subsidiaries,
    existingDepartments: departments,
    existingLocations: locations,
  })
  hydrationContextRef.current = {
    existingSuppliers: supplierRecords,
    existingEmployees: employees,
    existingSubsidiaries: subsidiaries,
    existingDepartments: departments,
    existingLocations: locations,
  }

  useEffect(() => {
    if (!authSession.token) {
      setIsHydratingWorkspace(false)
      onWorkspaceHydrationStarted?.()
      return
    }
    let cancelled = false
    setIsHydratingWorkspace(true)
    const finishHydrationLoader = beginBackendRequest({
      title: 'Sincronizando tu espacio de trabajo...',
      detail: 'Cargando módulos operativos, finanzas y panel ejecutivo.',
      kind: 'sync',
      minVisibleMs: 320,
    })
    onWorkspaceHydrationStarted?.()
    const hydratePromise = hydrateErpWorkspaceFromApi(hydrationContextRef.current)
      .then((hydrated) => {
        if (cancelled) return
        if (hydrated.subsidiaries) setSubsidiaries(hydrated.subsidiaries)
        if (hydrated.departments) setDepartments(hydrated.departments)
        if (hydrated.locations) {
          setLocations(hydrated.locations)
          if (!hydrated.warehouses) {
            setWarehouses(buildWarehousesFromLocations(hydrated.locations))
          }
        }
        if (hydrated.warehouses) setWarehouses(hydrated.warehouses)
        if (hydrated.returnWorkflows) {
          setReturnWorkflows(hydrated.returnWorkflows)
          saveStoredReturnWorkflows(hydrated.returnWorkflows)
        }
        if (hydrated.clients) setClientRecords(hydrated.clients)
        if (hydrated.suppliers) setSupplierRecords(hydrated.suppliers)
        if (hydrated.opportunities) setOpportunityRecords(hydrated.opportunities)
        if (hydrated.activities) setActivityRecords(hydrated.activities)
        if (hydrated.employees) setEmployees(hydrated.employees)
        if (hydrated.payrollRuns) setPayrollRuns(hydrated.payrollRuns)
        if (hydrated.products) {
          productsRef.current = hydrated.products
          setProducts(hydrated.products)
        }
        if (hydrated.quotes) {
          quotesRef.current = hydrated.quotes
          setQuotes(hydrated.quotes)
        }
        if (hydrated.orders) {
          ordersRef.current = hydrated.orders
          setOrders(hydrated.orders)
        }
        if (hydrated.customerReturns) {
          setCustomerReturns(hydrated.customerReturns)
          saveStoredCustomerReturns(hydrated.customerReturns)
        }
        if (hydrated.requisitions) setRequisitions(hydrated.requisitions)
        if (hydrated.purchaseOrders) {
          purchaseOrdersRef.current = hydrated.purchaseOrders
          setPurchaseOrders(hydrated.purchaseOrders)
        }
        if (hydrated.supplierReturns) {
          setSupplierReturns(hydrated.supplierReturns)
          saveStoredSupplierReturns(hydrated.supplierReturns)
        }
        if (hydrated.inventory) {
          inventoryRef.current = hydrated.inventory
          setInventory(hydrated.inventory)
        }
        if (hydrated.movements) setMovements(hydrated.movements)
        if (hydrated.transfers) {
          transfersRef.current = hydrated.transfers
          setTransfers(hydrated.transfers)
        }
        if (hydrated.shipments) {
          shipmentsRef.current = hydrated.shipments
          setShipments(hydrated.shipments)
        }
        if (hydrated.bankAccounts) setBankAccounts(hydrated.bankAccounts)
        if (hydrated.receivables) {
          receivablesRef.current = hydrated.receivables
          setReceivables(hydrated.receivables)
        }
        if (hydrated.payables) {
          payablesRef.current = hydrated.payables
          setPayables(hydrated.payables)
        }
        if (hydrated.transactions) setTransactions(hydrated.transactions)
        if (hydrated.chartAccounts) {
          chartAccountsRef.current = hydrated.chartAccounts
          setChartAccounts(hydrated.chartAccounts)
        }
        if (hydrated.ebpPacks) setEbpPacks(hydrated.ebpPacks)
        if (hydrated.ebpBatches) setEbpBatches(hydrated.ebpBatches)
        if (hydrated.expenses) setExpenses(hydrated.expenses)
        if (hydrated.expenseBudgets) setExpenseBudgets(hydrated.expenseBudgets)
        if (hydrated.recurringExpenses) setRecurringExpenses(hydrated.recurringExpenses)
      })
      .catch((err) => {
        if (cancelled) return
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'No se pudieron cargar algunos datos del servidor.'
        toast.warning(msg, 'Hidratación de sesión')
      })

    const summaryPromise = apiRequest<{
      settings?: {
        generalSettings?: Record<string, unknown>
        organizationSettings?: Record<string, unknown>
        localeSettings?: Record<string, unknown>
      }
    }>('/configuracion/summary')
      .then((summary) => {
        if (cancelled || !summary?.settings) return
        const { generalSettings, organizationSettings, localeSettings } = summary.settings
        if (generalSettings && typeof generalSettings === 'object') {
          try {
            window.localStorage.setItem(
              'aes_nexus_settings_general',
              JSON.stringify(generalSettings)
            )
          } catch {
            // ignore
          }
          setWorkspaceMeta({
            workspaceName:
              typeof generalSettings.workspaceName === 'string' &&
              generalSettings.workspaceName.trim()
                ? generalSettings.workspaceName
                : authSession.organizations.find((o) => o.id === authSession.activeOrganizationId)
                    ?.name || 'Brújula Estudio',
            avatarColor:
              typeof generalSettings.avatarColor === 'string' && generalSettings.avatarColor
                ? generalSettings.avatarColor
                : '#456a61',
          })
          const nextCountry =
            typeof generalSettings.mainCountry === 'string'
              ? generalSettings.mainCountry
              : undefined
          const nextCurrency =
            typeof generalSettings.reportingCurrency === 'string'
              ? generalSettings.reportingCurrency
              : undefined
          if (nextCountry) {
            updateGeneralLocalization(nextCountry, nextCurrency)
          }
          if (
            generalSettings.currenciesConfig &&
            typeof generalSettings.currenciesConfig === 'object'
          ) {
            saveStoredCurrenciesConfig(
              generalSettings.currenciesConfig as Partial<WorkspaceCurrenciesSettings>,
              nextCurrency
            )
          }
        }
        if (organizationSettings && typeof organizationSettings === 'object') {
          try {
            window.localStorage.setItem(
              'aes_nexus_settings_org',
              JSON.stringify(organizationSettings)
            )
          } catch {
            // ignore
          }
          const nextLogo =
            typeof organizationSettings.logoDataUrl === 'string'
              ? organizationSettings.logoDataUrl
              : ''
          setOrgLogoError(false)
          setOrgLogoUrl(nextLogo)
        }
        if (localeSettings && typeof localeSettings === 'object') {
          const lang = normalizeLocale(
            typeof localeSettings.language === 'string' ? localeSettings.language : 'es-MX'
          )
          const df =
            localeSettings.dateFormat === 'MM/DD/YYYY' ||
            localeSettings.dateFormat === 'YYYY-MM-DD'
              ? localeSettings.dateFormat
              : 'DD/MM/YYYY'
          const nf =
            localeSettings.numberFormat === 'dot_comma' ? 'dot_comma' : 'comma_dot'
          const fd =
            localeSettings.firstDayOfWeek === 'sunday' ? 'sunday' : 'monday'
          const tz =
            typeof localeSettings.timezone === 'string' && localeSettings.timezone
              ? localeSettings.timezone
              : 'America/Mexico_City'
          const folioScheme = normalizeFolioPrefixScheme(localeSettings.folioPrefixScheme)
          updateRegional({
            language: lang,
            timezone: tz,
            dateFormat: df,
            numberFormat: nf,
            firstDayOfWeek: fd,
            folioPrefixScheme: folioScheme,
          })
        }
      })
      .catch(() => {
        // Ignore summary hydration errors gracefully
      })

    void Promise.allSettled([hydratePromise, summaryPromise]).finally(() => {
      if (!cancelled) {
        setIsHydratingWorkspace(false)
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => finishHydrationLoader())
        } else {
          finishHydrationLoader()
        }
      } else {
        finishHydrationLoader()
      }
    })

    return () => {
      cancelled = true
      finishHydrationLoader()
    }
  }, [authSession.token, authSession.activeOrganizationId, onWorkspaceHydrationStarted])

  const handleUpdateQuotesSynced = (updater: Quote[] | ((prev: Quote[]) => Quote[])) => {
    const prev = quotesRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    quotesRef.current = next
    setQuotes(next)
    runApiSync(syncQuotesDiffApi(prev, next), 'Error al sincronizar cotizaciones')
  }

  const handleUpdateOrdersSynced = (updater: SalesOrder[] | ((prev: SalesOrder[]) => SalesOrder[])) => {
    const prev = ordersRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    ordersRef.current = next
    setOrders(next)
    runApiSync(syncOrdersDiffApi(prev, next), 'Error al sincronizar pedidos')
  }

  const handleUpdatePurchaseOrdersSynced = (
    updater: PurchaseOrder[] | ((prev: PurchaseOrder[]) => PurchaseOrder[])
  ) => {
    const prev = purchaseOrdersRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    purchaseOrdersRef.current = next
    setPurchaseOrders(next)
    runApiSync(syncPurchaseOrdersDiffApi(prev, next), 'Error al sincronizar órdenes de compra')
  }

  const handleUpdateTransfersSynced = (
    updater: InventoryTransfer[] | ((prev: InventoryTransfer[]) => InventoryTransfer[])
  ) => {
    const prev = transfersRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    transfersRef.current = next
    setTransfers(next)
    runApiSync(syncTransfersDiffApi(prev, next), 'Error al sincronizar traslados')
  }

  const handleUpdateShipmentsSynced = (
    updater: ShipmentDelivery[] | ((prev: ShipmentDelivery[]) => ShipmentDelivery[])
  ) => {
    const prev = shipmentsRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    shipmentsRef.current = next
    setShipments(next)
    runApiSync(syncShipmentsDiffApi(prev, next), 'Error al sincronizar envíos')
  }

  const handleUpdateReceivablesSynced = (
    updater: InvoiceReceivable[] | ((prev: InvoiceReceivable[]) => InvoiceReceivable[])
  ) => {
    const prev = receivablesRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    receivablesRef.current = next
    setReceivables(next)
    runApiSync(syncReceivablesDiffApi(prev, next), 'Error al sincronizar cuentas por cobrar')
  }

  const handleUpdatePayablesSynced = (
    updater: BillPayable[] | ((prev: BillPayable[]) => BillPayable[])
  ) => {
    const prev = payablesRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    payablesRef.current = next
    setPayables(next)
    runApiSync(syncPayablesDiffApi(prev, next), 'Error al sincronizar cuentas por pagar')
  }

  const handleUpdateChartAccountsSynced = (
    updater: ChartAccount[] | ((prev: ChartAccount[]) => ChartAccount[])
  ) => {
    const prev = chartAccountsRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    chartAccountsRef.current = next
    setChartAccounts(next)
    runApiSync(syncChartAccountsDiffApi(prev, next), 'Error al sincronizar catálogo contable')
  }

  const handleResetTransactionalData = () => {
    clearTransactionalErpStorage()
    setQuotes(initialQuotes)
    setOrders(initialOrders)
    setCustomerReturns(initialCustomerReturns)
    setSupplierReturns(initialSupplierReturns)
    setProducts(initialProductsAndServices)
    setInventory(initialInventory)
    setTransfers(initialTransfers)
    setMovements(initialMovements)
    setPurchaseOrders(initialPurchaseOrders)
    setRequisitions(initialRequisitions)
    setShipments(initialShipments)
    setBankAccounts(initialBankAccounts)
    setReceivables(initialReceivables)
    setPayables(initialPayables)
    setExpenses(initialExpenses)
    setExpenseBudgets(initialExpenseBudgets)
    setRecurringExpenses(initialRecurringExpenses)
    setTransactions(initialTransactions)
    setChartAccounts(initialChartAccounts)
    setPayrollRuns(initialPayrollRuns)
    setEbpBatches(initialEbpBatches)
    setClientRecords(clients)
    setSupplierRecords(suppliers)
    setOpportunityRecords(opportunities)
    setActivityRecords(activities)
    setPresetCatalogSearchSku('')
    setPresetInventorySearchSku('')
    setPresetTransferItem(null)
    setPresetOrderToInvoice(null)
    setPresetInvoiceIdToView(null)
    setPresetOrderFolioToView(null)
    setNotice('')
    appendAuditLog({
      category: 'settings',
      crudOperation: 'UPDATE',
      entityType: 'Datos de demostración',
      action: 'Restablecimiento de datos transaccionales y directorios demo',
      detail: 'Se restauraron los registros iniciales de Ventas, Compras, Inventario, Finanzas, Gastos, Nómina y CRM conservando usuarios, roles y configuración.',
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.success(
      'Se restauraron los datos iniciales de demostración en todos los módulos operativos y comerciales.',
      'Datos restablecidos'
    )
  }

  const handleResetAllWorkspaceData = () => {
    skipDataPersistRef.current = true
    clearAllErpWorkspaceStorage()
    window.location.reload()
  }

  const handleBackendAccountRefreshed = async (result: AccountRefreshExecuteResult) => {
    clearTransactionalErpStorage()
    try {
      window.localStorage.removeItem(STORAGE_KEYS.audit)
    } catch {
      // ignore storage errors
    }

    quotesRef.current = []
    setQuotes([])
    ordersRef.current = []
    setOrders([])
    setCustomerReturns([])
    saveStoredCustomerReturns([])
    setSupplierReturns([])
    saveStoredSupplierReturns([])
    inventoryRef.current = []
    setInventory([])
    transfersRef.current = []
    setTransfers([])
    setMovements([])
    purchaseOrdersRef.current = []
    setPurchaseOrders([])
    setRequisitions([])
    shipmentsRef.current = []
    setShipments([])
    receivablesRef.current = []
    setReceivables([])
    payablesRef.current = []
    setPayables([])
    setExpenses([])
    setExpenseBudgets([])
    setRecurringExpenses([])
    setTransactions([])
    setPayrollRuns([])
    setEbpBatches([])
    setOpportunityRecords([])
    setActivityRecords([])

    setBankAccounts((prev) => prev.map((b) => ({ ...b, balance: 0 })))
    setChartAccounts((prev) => {
      const zeroed = prev.map((a) => ({ ...a, balance: 0 }))
      chartAccountsRef.current = zeroed
      return zeroed
    })

    setPresetCatalogSearchSku('')
    setPresetInventorySearchSku('')
    setPresetTransferItem(null)
    setPresetOrderToInvoice(null)
    setPresetInvoiceIdToView(null)
    setPresetOrderFolioToView(null)
    setNotice('')

    appendAuditLog({
      category: 'security',
      crudOperation: 'DELETE',
      entityType: 'Refresh de cuenta',
      action: 'Formateo completo de registros transaccionales (conservando datos maestros)',
      detail: `${result.totalDeletedRecords} registros eliminados · Factores: ${result.verifiedFactors.join(' + ')}`,
      user: result.executedBy.fullName,
      userId: result.executedBy.id,
    })

    if (authSession.token) {
      setIsHydratingWorkspace(true)
      try {
        const hydrated = await hydrateErpWorkspaceFromApi(hydrationContextRef.current)
        if (hydrated.subsidiaries) setSubsidiaries(hydrated.subsidiaries)
        if (hydrated.departments) setDepartments(hydrated.departments)
        if (hydrated.locations) {
          setLocations(hydrated.locations)
          if (!hydrated.warehouses) {
            setWarehouses(buildWarehousesFromLocations(hydrated.locations))
          }
        }
        if (hydrated.warehouses) setWarehouses(hydrated.warehouses)
        if (hydrated.returnWorkflows) {
          setReturnWorkflows(hydrated.returnWorkflows)
          saveStoredReturnWorkflows(hydrated.returnWorkflows)
        }
        if (hydrated.clients) setClientRecords(hydrated.clients)
        if (hydrated.suppliers) setSupplierRecords(hydrated.suppliers)
        if (hydrated.employees) setEmployees(hydrated.employees)
        if (hydrated.products) {
          productsRef.current = hydrated.products
          setProducts(hydrated.products)
        }
        if (hydrated.bankAccounts) setBankAccounts(hydrated.bankAccounts)
        if (hydrated.chartAccounts) {
          chartAccountsRef.current = hydrated.chartAccounts
          setChartAccounts(hydrated.chartAccounts)
        }
        if (hydrated.ebpPacks) setEbpPacks(hydrated.ebpPacks)
      } catch {
        // State is already cleanly reset locally
      } finally {
        setIsHydratingWorkspace(false)
      }
    }
  }

  const [csvImportModalEntity, setCsvImportModalEntity] = useState<CsvImportEntityKey | null>(null)

  const handleCsvImportSuccess = async (result: CsvImportExecuteResult) => {
    appendAuditLog({
      category: 'settings',
      crudOperation: 'CREATE',
      entityType: 'Importación CSV',
      action: `Importación CSV (${result.entityLabel})`,
      detail: `${result.fileName} · ${result.summary.created} creados, ${result.summary.updated} actualizados, ${result.summary.errors} errores`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })

    if (authSession.token) {
      setIsHydratingWorkspace(true)
      try {
        const hydrated = await hydrateErpWorkspaceFromApi(hydrationContextRef.current)
        if (hydrated.subsidiaries) setSubsidiaries(hydrated.subsidiaries)
        if (hydrated.departments) setDepartments(hydrated.departments)
        if (hydrated.locations) {
          setLocations(hydrated.locations)
          if (!hydrated.warehouses) {
            setWarehouses(buildWarehousesFromLocations(hydrated.locations))
          }
        }
        if (hydrated.warehouses) setWarehouses(hydrated.warehouses)
        if (hydrated.clients) setClientRecords(hydrated.clients)
        if (hydrated.suppliers) setSupplierRecords(hydrated.suppliers)
        if (hydrated.employees) setEmployees(hydrated.employees)
        if (hydrated.products) {
          productsRef.current = hydrated.products
          setProducts(hydrated.products)
        }
        if (hydrated.inventory) {
          inventoryRef.current = hydrated.inventory
          setInventory(hydrated.inventory)
        }
        if (hydrated.chartAccounts) {
          chartAccountsRef.current = hydrated.chartAccounts
          setChartAccounts(hydrated.chartAccounts)
        }
      } catch {
        // Keep current in-memory workspace if re-hydration fails
      } finally {
        setIsHydratingWorkspace(false)
      }
    }
  }
  const [createKind, setCreateKind] = useState<CreateKind | null>(null)
  const [createForm, setCreateForm] = useState({
    supplierCode: '',
    name: '',
    company: '',
    email: '',
    phone: '',
    title: '',
    time: '10:00',
    activityDate: CRM_TODAY_ISO,
    activityIcon: 'check' as 'send' | 'phone' | 'check',
    activityNotes: '',
    value: '',
    country: 'MX',
    addressStreet: '',
    addressColony: '',
    addressCity: '',
    addressState: '',
    addressZip: '',
    addressCountry: 'MX',
    addressIsShipping: true,
    addressIsBilling: true,
    addressesList: [] as ClientAddress[],
    rfc: '',
    bankName: 'BBVA México',
    clabe: '',
    accountNumber: '',
    defaultReference: '',
    bankPackValues: {} as Record<string, Record<string, string>>,
    currency: activeCurrency || 'MXN',
    paymentTerms: 'Contado',
    primarySubsidiaryId: '',
    additionalSubsidiaryIds: [] as string[],
    subOverrides: {} as Record<
      string,
      { currency?: string; paymentTerms?: string; localTaxId?: string; notes?: string }
    >,
  })
  const [clientForm, setClientForm] = useState({
    clientCode: '',
    name: '',
    company: '',
    email: '',
    phone: '',
    rfc: '',
    entityType: 'company' as 'company' | 'individual',
    status: 'Activo' as 'Activo' | 'Prospecto' | 'Inactivo',
    currency: activeCurrency || 'MXN',
    paymentTerms: 'Contado',
    city: '',
    state: '',
    country: 'MX',
    notes: '',
    addressStreet: '',
    addressColony: '',
    addressCity: '',
    addressState: '',
    addressZip: '',
    addressCountry: 'MX',
    addressIsShipping: true,
    addressIsBilling: true,
    addressesList: [] as ClientAddress[],
  })
  const [isSubmittingClient, setIsSubmittingClient] = useState(false)
  const [activeSetting, setActiveSetting] = useState('General')
  const [workspaceMeta, setWorkspaceMeta] = useState<{ workspaceName: string; avatarColor: string }>(() => {
    try {
      const saved = window.localStorage.getItem('aes_nexus_settings_general')
      if (saved) {
        const parsed = JSON.parse(saved)
        return {
          workspaceName: parsed.workspaceName || 'Brújula Estudio',
          avatarColor: parsed.avatarColor || '#456a61',
        }
      }
    } catch {
      // fallback
    }
    return { workspaceName: 'Brújula Estudio', avatarColor: '#456a61' }
  })
  const [orgLogoUrl, setOrgLogoUrl] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('aes_nexus_settings_org')
      if (saved) {
        const parsed = JSON.parse(saved)
        return typeof parsed.logoDataUrl === 'string' ? parsed.logoDataUrl : ''
      }
    } catch {
      // fallback
    }
    return ''
  })

  const [orgLogoError, setOrgLogoError] = useState(false)

  useEffect(() => {
    const syncOrgLogo = (e?: Event) => {
      try {
        const customDetail = (e as CustomEvent<{ logoDataUrl?: string }> | undefined)?.detail
        if (customDetail && typeof customDetail.logoDataUrl === 'string') {
          setOrgLogoError(false)
          setOrgLogoUrl(customDetail.logoDataUrl)
          return
        }
        const saved = window.localStorage.getItem('aes_nexus_settings_org')
        if (saved) {
          const parsed = JSON.parse(saved)
          setOrgLogoError(false)
          setOrgLogoUrl(typeof parsed.logoDataUrl === 'string' ? parsed.logoDataUrl : '')
        } else {
          setOrgLogoError(false)
          setOrgLogoUrl('')
        }
      } catch {
        setOrgLogoError(false)
        setOrgLogoUrl('')
      }
    }
    window.addEventListener('aes_nexus_org_changed', syncOrgLogo)
    window.addEventListener('storage', syncOrgLogo)
    return () => {
      window.removeEventListener('aes_nexus_org_changed', syncOrgLogo)
      window.removeEventListener('storage', syncOrgLogo)
    }
  }, [])
  const [accentTheme, setAccentTheme] = useState<AccentTheme>(() => {
    const savedTheme = window.localStorage.getItem('aes-nexus-accent')
    return accentOptions.some((option) => option.id === savedTheme) ? savedTheme as AccentTheme : 'green'
  })
  const [darkMode, setDarkMode] = useState(() => window.localStorage.getItem('aes-nexus-dark-mode') === 'true')

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
    document.body.classList.toggle('dark', darkMode)
  }, [darkMode])

  const notifyAccessDenied = (targetLabel: string) => {
    toast.warning(
      `Acceso restringido: tu rol actual no tiene permiso para entrar a "${targetLabel}".`,
      'Acceso restringido'
    )
  }

  const navigateTo = (page: string) => {
    if (
      page !== 'Inicio' &&
      page !== 'Centro de ayuda' &&
      !canAccessModule(
        page,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied(page)
      return
    }
    setActivePage(page)
    if (page === 'Ventas') {
      const first = getFirstAccessibleSection(
        'Ventas',
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
      setSalesSection((first as typeof salesSection) || 'Cotizaciones')
    }
    if (page === 'CRM') {
      const first = getFirstAccessibleSection(
        'CRM',
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
      setCrmSection(first || 'Resumen')
    }
    if (page === 'Compras') {
      const first = getFirstAccessibleSection(
        'Compras',
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
      setPurchasesSection((first as PurchasesSectionTab) || 'Resumen')
    }
    if (page === 'Operaciones') {
      const first = getFirstAccessibleSection(
        'Operaciones',
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
      setOperationsSection((first as typeof operationsSection) || 'Catálogo')
    }
    if (page === 'Finanzas') {
      const first = getFirstAccessibleSection(
        'Finanzas',
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
      setFinanceSection((first as typeof financeSection) || 'Cobros')
    }
    if (page === 'Gastos') {
      const first = getFirstAccessibleSection(
        'Gastos',
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
      setExpensesSection((first as ExpensesSectionTab) || 'Resumen y control')
    }
    if (page === 'Reportes') {
      const first = getFirstAccessibleSection(
        'Reportes',
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
      setReportsSection((first as ReportsSectionTab) || 'Resumen ejecutivo')
    }
    if (page === 'Administración') {
      const first = getFirstAccessibleSection(
        'Administración',
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
      setAdminSection((first as typeof adminSection) || 'Departamentos')
    }
    if (page === 'Configuración') {
      const first = getFirstAccessibleSection(
        'Configuración',
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
      if (first) setActiveSetting(first)
    }
    const route = pageRoutes[page] ?? '/app'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const navigateToReportsSection = (section: ReportsSectionTab) => {
    if (
      !canAccessSection(
        'Reportes',
        section,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied(`Reportes · ${section}`)
      return
    }
    setActivePage('Reportes')
    setReportsSection(section)
    const route =
      section === 'Estado de Resultados'
        ? '/reports/income-statement'
        : section === 'Finanzas y Tesorería'
        ? '/reports/financial'
        : section === 'CxP y Pagos EBP'
        ? '/reports/payables-ebp'
        : section === 'Ventas y CxC'
        ? '/reports/sales'
        : section === 'Compras e Inventario'
        ? '/reports/inventory'
        : section === 'Nómina y RRHH'
        ? '/reports/payroll'
        : '/reports'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const navigateToSettingSection = (setting: string) => {
    if (
      !canAccessSection(
        'Configuración',
        setting,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied(`Settings · ${setting}`)
      return
    }
    setActivePage('Configuración')
    setActiveSetting(setting)
    setNotice('')
    const route = pageRoutes['Configuración'] ?? '/settings'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const navigateToAdminSection = (section: AdminSectionTab) => {
    if (
      !canAccessSection(
        'Administración',
        section,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied(`Administración · ${section}`)
      return
    }
    setActivePage('Administración')
    setAdminSection(section)
    setSelectedSubsidiaryId(null)
    const route =
      section === 'Subsidiarias'
        ? '/admin/subsidiaries'
        : section === 'Ubicaciones'
        ? '/admin/locations'
        : section === 'Flujos de devoluciones'
        ? '/admin/return-workflows'
        : section === 'Resumen'
        ? '/admin/summary'
        : section === 'Historial de Auditoría'
        ? '/admin/audit'
        : '/admin'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const navigateToSubsidiaryDetail = (subsidiaryId: string | null) => {
    if (
      !canAccessSection(
        'Administración',
        'Subsidiarias',
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied('Administración · Subsidiarias')
      return
    }
    setActivePage('Administración')
    setAdminSection('Subsidiarias')
    setSelectedSubsidiaryId(subsidiaryId)
    const route = subsidiaryId
      ? `/admin/subsidiaries/${subsidiaryId === '__new__' ? 'nueva' : encodeURIComponent(subsidiaryId)}`
      : '/admin/subsidiaries'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const navigateToFinanceSection = (section: 'Cobros' | 'Pagos' | 'Pagos Bancarios' | 'Cuentas contables' | 'Resumen') => {
    if (
      !canAccessSection(
        'Finanzas',
        section,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied(`Finanzas · ${section}`)
      return
    }
    setActivePage('Finanzas')
    setFinanceSection(section)
    const route =
      section === 'Cuentas contables'
        ? '/finance/accounting'
        : section === 'Pagos Bancarios'
        ? '/finance/ebp'
        : section === 'Pagos'
        ? '/finance/payables'
        : section === 'Resumen'
        ? '/finance/summary'
        : '/finance'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const navigateToExpensesSection = (section: ExpensesSectionTab = 'Resumen y control') => {
    if (
      !canAccessSection(
        'Gastos',
        section,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied(`Gastos · ${section}`)
      return
    }
    setActivePage('Gastos')
    setExpensesSection(section)
    const route =
      section === 'Registro y pólizas'
        ? '/expenses/ledger'
        : section === 'Presupuestos y alertas'
          ? '/expenses/budgets'
          : section === 'Gastos recurrentes'
            ? '/expenses/recurring'
            : '/expenses'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const navigateToOperationsSection = (section: OperationsSectionTab) => {
    if (
      !canAccessSection(
        'Operaciones',
        section,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied(`Operaciones · ${section}`)
      return
    }
    setActivePage('Operaciones')
    setOperationsSection(section)
    const route =
      section === 'Inventario'
        ? '/operations/inventory'
        : section === 'Traslados'
        ? '/operations/transfers'
        : section === 'Compras'
        ? '/operations/purchases'
        : section === 'Entregas'
        ? '/operations/deliveries'
        : section === 'Resumen'
        ? '/operations/summary'
        : '/operations'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const navigateToPurchasesSection = (section: PurchasesSectionTab) => {
    if (
      !canAccessSection(
        'Compras',
        section,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied(`Compras · ${section}`)
      return
    }
    setActivePage('Compras')
    setPurchasesSection(section)
    const route =
      section === 'Requisiciones'
        ? '/purchases/requisitions'
        : section === 'Órdenes de compra'
        ? '/purchases/orders'
        : section === 'Recepciones'
        ? '/purchases/receptions'
        : section === 'Facturas'
        ? '/purchases/vendorbill'
        : section === 'Devoluciones'
        ? '/purchases/returns'
        : '/purchases'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const navigateToSalesSection = (section: SalesSectionTab) => {
    if (
      !canAccessSection(
        'Ventas',
        section,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied(`Ventas · ${section}`)
      return
    }
    setActivePage('Ventas')
    setSalesSection(section)
    const route =
      section === 'Cotizaciones'
        ? '/sales/quotes'
        : section === 'Pedidos'
        ? '/sales/orders'
        : section === 'Facturas'
        ? '/sales/invoices'
        : section === 'Devoluciones'
        ? '/sales/returns'
        : section === 'Resumen'
        ? '/sales/summary'
        : '/sales'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const navigateToCrmSection = (section: string) => {
    if (
      !canAccessSection(
        'CRM',
        section,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    ) {
      notifyAccessDenied(`CRM · ${section}`)
      return
    }
    setActivePage('CRM')
    setCrmSection(section)
    const route =
      section === 'Clientes'
        ? '/crm/customers'
        : section === 'Proveedores'
        ? '/crm/vendors'
        : section === 'Empleados'
        ? '/crm/employees'
        : section === 'Nómina'
        ? '/crm/payroll'
        : section === 'Oportunidades'
        ? '/crm/opportunities'
        : section === 'Actividades'
        ? '/crm/activities'
        : '/crm'
    if (window.location.pathname !== route) window.history.pushState({}, '', route)
  }

  const openCreate = (kind: CreateKind, presetActivityDate?: string) => {
    const targetSection =
      kind === 'client'
        ? 'Clientes'
        : kind === 'supplier'
        ? 'Proveedores'
        : kind === 'opportunity'
        ? 'Oportunidades'
        : 'Actividades'
    if (
      !canCreateInSection(
        'CRM',
        targetSection,
        activeSectionAccess,
        isFullAdmin,
        activeSessionProfile.isActive
      )
    ) {
      toast.warning(
        `Tu rol actual solo tiene nivel de consulta en CRM · ${targetSection} y no permite crear registros.`,
        'Permiso insuficiente'
      )
      return
    }
    const defaultEntityCountry = countryProfile.code === 'GLOBAL' ? 'US' : countryProfile.code
    const defaultEntityFields = getEntityCountryFields(defaultEntityCountry, countryProfile.code)
    const defaultPrimarySubId =
      subsidiaries.find((s) => s.active && s.isHolding)?.id ||
      subsidiaries.find((s) => s.active)?.id ||
      subsidiaries[0]?.id ||
      ''
    const defaultSupplierCurrency = activeOperatingCurrencies.some(
      (c) => c.code === activeCurrency
    )
      ? activeCurrency
      : activeOperatingCurrencies[0]?.code || 'MXN'
    setCreateKind(kind)
    setCreateForm({
      supplierCode: '',
      name: '',
      company: '',
      email: '',
      phone: '',
      title: '',
      time: '10:00',
      activityDate: presetActivityDate || CRM_TODAY_ISO,
      activityIcon: 'check',
      activityNotes: '',
      value: '',
      country: defaultEntityCountry,
      addressStreet: '',
      addressColony: '',
      addressCity: '',
      addressState: '',
      addressZip: '',
      addressCountry: defaultEntityCountry,
      addressIsShipping: true,
      addressIsBilling: true,
      addressesList: [],
      rfc: '',
      bankName: defaultEntityFields.bankSampleBanks[0] || '',
      clabe: '',
      accountNumber: '',
      defaultReference: '',
      bankPackValues: {},
      currency: defaultSupplierCurrency,
      paymentTerms: 'Contado',
      primarySubsidiaryId: kind === 'supplier' ? defaultPrimarySubId : '',
      additionalSubsidiaryIds: [],
      subOverrides: {},
    })
    setClientForm({
      clientCode: '',
      name: '',
      company: '',
      email: '',
      phone: '',
      rfc: '',
      entityType: 'company',
      status: 'Activo',
      currency:
        activeOperatingCurrencies.some((c) => c.code === activeCurrency)
          ? activeCurrency
          : activeOperatingCurrencies[0]?.code || 'MXN',
      paymentTerms: 'Contado',
      city: '',
      state: '',
      country: defaultEntityCountry,
      notes: '',
      addressStreet: '',
      addressColony: '',
      addressCity: '',
      addressState: '',
      addressZip: '',
      addressCountry: defaultEntityCountry,
      addressIsShipping: true,
      addressIsBilling: true,
      addressesList: [],
    })
  }

  const closeCreate = () => {
    if (isSubmittingClient) return
    setCreateKind(null)
  }

  const submitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (createKind === 'client') {
      setIsSubmittingClient(true)
      try {
        const fallbackCountry = countryProfile.code === 'GLOBAL' ? 'US' : countryProfile.code
        const clientAddresses: ClientAddress[] = [...clientForm.addressesList]
        if (clientForm.addressStreet.trim() || clientForm.addressCity.trim() || clientForm.addressZip.trim()) {
          clientAddresses.push({
            id: `addr_${Date.now()}`,
            street: clientForm.addressStreet.trim(),
            colony: clientForm.addressColony.trim(),
            city: clientForm.addressCity.trim(),
            state: clientForm.addressState.trim(),
            zipCode: clientForm.addressZip.trim(),
            country: clientForm.addressCountry || clientForm.country || fallbackCountry,
            isShipping: clientForm.addressIsShipping,
            isBilling: clientForm.addressIsBilling,
          })
        }

        const primaryAddr = clientAddresses[0]
        const resolvedClientCountry = clientForm.country || primaryAddr?.country || fallbackCountry
        const response = await createClientApi({
          clientCode: clientForm.clientCode,
          name: clientForm.name,
          company: clientForm.company,
          email: clientForm.email,
          phone: clientForm.phone,
          rfc: clientForm.rfc,
          entityType: clientForm.entityType,
          status: clientForm.status,
          currency: clientForm.currency,
          paymentTerms: clientForm.paymentTerms,
          city: primaryAddr?.city || clientForm.city,
          state: primaryAddr?.state || clientForm.state,
          country: resolvedClientCountry,
          notes: clientForm.notes,
          addresses: clientAddresses,
        })
        const clientData = response.data
        const newRecord: DirectoryRecord = {
          id: clientData.id,
          clientCode: clientData.clientCode || clientForm.clientCode.trim() || undefined,
          name: clientData.name,
          company: clientData.company,
          email: clientData.email,
          phone: clientData.phone,
          status: clientData.status,
          lastActivity: clientData.lastActivity,
          initials: clientData.initials,
          color: clientData.color,
          rfc: clientData.rfc,
          entityType: clientData.entityType,
          currency: clientData.currency,
          paymentTerms: clientData.paymentTerms,
          city: primaryAddr?.city || clientData.address?.city,
          state: primaryAddr?.state || clientData.address?.state,
          country: clientForm.country || primaryAddr?.country || clientData.address?.country || fallbackCountry,
          notes: clientForm.notes.trim() || undefined,
          addresses: clientAddresses,
        }
        setClientRecords((records) => [newRecord, ...records])
        const successMsg = response.isMock
          ? `Cliente “${newRecord.company}” registrado con sus direcciones.`
          : `Cliente “${newRecord.company}” registrado y sincronizado con el backend.`
        setNotice(successMsg)
        toast.success(successMsg, 'Cliente guardado')
        setCrmSection('Clientes')
        setCreateKind(null)
      } catch (error) {
        console.error('Error al registrar cliente:', error)
        setNotice('No fue posible procesar el alta del cliente.')
        toast.error('No fue posible procesar el alta del cliente. Inténtalo nuevamente.', 'Error al registrar')
      } finally {
        setIsSubmittingClient(false)
      }
      return
    }

    if (createKind === 'supplier') {
      const name = createForm.name.trim()
      const company = createForm.company.trim() || name
      const fallbackCountry = countryProfile.code === 'GLOBAL' ? 'US' : countryProfile.code
      const country = createForm.country.trim() || fallbackCountry

      const supplierAddresses: ClientAddress[] = [...createForm.addressesList]
      if (createForm.addressStreet.trim() || createForm.addressCity.trim() || createForm.addressZip.trim()) {
        supplierAddresses.push({
          id: `addr_${Date.now()}`,
          street: createForm.addressStreet.trim(),
          colony: createForm.addressColony.trim(),
          city: createForm.addressCity.trim(),
          state: createForm.addressState.trim(),
          zipCode: createForm.addressZip.trim(),
          country: createForm.addressCountry || country,
          isShipping: createForm.addressIsShipping,
          isBilling: createForm.addressIsBilling,
        })
      }

      const primarySubId = createForm.primarySubsidiaryId || undefined
      const extraSubIds = Array.from(
        new Set(createForm.additionalSubsidiaryIds.filter((id) => Boolean(id) && id !== primarySubId))
      )
      const builtAssignments: SupplierSubsidiaryAssignment[] = [
        ...(primarySubId ? [{ subsidiaryId: primarySubId, isPrimary: true }] : []),
        ...extraSubIds.map((subId) => {
          const ov = createForm.subOverrides[subId] || {}
          return {
            subsidiaryId: subId,
            isPrimary: false,
            ...(ov.currency?.trim() ? { currency: ov.currency.trim().toUpperCase() } : {}),
            ...(ov.paymentTerms?.trim() ? { paymentTerms: ov.paymentTerms.trim() } : {}),
            ...(ov.localTaxId?.trim() ? { localTaxId: ov.localTaxId.trim().toUpperCase() } : {}),
            ...(ov.notes?.trim() ? { notes: ov.notes.trim() } : {}),
          }
        }),
      ]
      const primarySubObj = subsidiaries.find((s) => s.id === primarySubId)
      const supplierCurrency = createForm.currency || 'MXN'
      const localSupplierKey = `sup_${Date.now()}`
      const newSupplier: DirectoryRecord = {
        id: localSupplierKey,
        supplierCode: createForm.supplierCode.trim() || undefined,
        name,
        company,
        email: createForm.email.trim(),
        phone: createForm.phone.trim(),
        status: 'Activo',
        lastActivity: 'Ahora',
        initials: name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase(),
        color: 'blue',
        country,
        city: supplierAddresses[0]?.city,
        state: supplierAddresses[0]?.state,
        addresses: supplierAddresses,
        rfc: createForm.rfc.trim().toUpperCase() || undefined,
        currency: supplierCurrency,
        paymentTerms: createForm.paymentTerms || 'Contado',
        subsidiaryId: primarySubId,
        subsidiaryName: primarySubObj?.name,
        additionalSubsidiaryIds: extraSubIds,
        subsidiaryAssignments: builtAssignments,
        bankName: createForm.bankName.trim() || undefined,
        clabe: createForm.clabe.trim() || undefined,
        accountNumber: createForm.accountNumber.trim() || undefined,
        defaultReference: createForm.defaultReference.trim() || undefined,
        bankPackValues: createForm.bankPackValues,
        bankAccounts:
          createForm.bankName.trim() || createForm.clabe.trim()
            ? [
                {
                  id: `sba_${Date.now()}`,
                  alias: createForm.bankName.trim()
                    ? `${createForm.bankName.trim()} Principal`
                    : 'Cuenta Principal',
                  bankName: createForm.bankName.trim(),
                  clabe: createForm.clabe.trim(),
                  accountNumber: createForm.accountNumber.trim() || undefined,
                  currency: supplierCurrency,
                  defaultReference: createForm.defaultReference.trim() || undefined,
                  isDefault: true,
                  active: true,
                  bankPackValues: createForm.bankPackValues || {},
                },
              ]
            : [],
      }
      setSupplierRecords((records) => [newSupplier, ...records])
      runApiSync(
        createVendorRecordApi(newSupplier).then((remoteId) => {
          if (remoteId && remoteId !== localSupplierKey) {
            setSupplierRecords((records) =>
              records.map((r) => (r.id === localSupplierKey ? { ...r, id: remoteId } : r))
            )
          }
        }),
        'Error al registrar proveedor'
      )
      const suppMsg = `Proveedor “${name}” creado en esta sesión con sus direcciones y subsidiarias.`
      setNotice(suppMsg)
      toast.success(suppMsg, 'Proveedor guardado')
      setCrmSection('Proveedores')
    }
    if (createKind === 'opportunity') {
      const company = createForm.company.trim()
      const value = Number(createForm.value) || 0
      const localOppId = `opp_${Date.now()}`
      const newOpp = {
        id: localOppId,
        company,
        person: createForm.name.trim() || 'Sin contacto',
        initials: company.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase(),
        color: 'blue',
        value,
        stage: 'Calificada',
        stageTone: 'green' as const,
        date: 'Ahora',
      }
      setOpportunityRecords((records) => [...records, newOpp])
      runApiSync(
        createOpportunityApi(newOpp).then((remoteId) => {
          if (remoteId && remoteId !== localOppId) {
            setOpportunityRecords((records) =>
              records.map((o) => (o.id === localOppId ? { ...o, id: remoteId } : o))
            )
          }
        }),
        'Error al guardar oportunidad'
      )
      const oppMsg = `Oportunidad de “${company}” creada con éxito.`
      setNotice(oppMsg)
      toast.success(oppMsg, 'Oportunidad creada')
      setCrmSection('Oportunidades')
    }
    if (createKind === 'activity') {
      const title = createForm.title.trim()
      const actDate = createForm.activityDate || CRM_TODAY_ISO
      const actIcon = createForm.activityIcon || 'check'
      const actTone: 'blue' | 'amber' | 'green' =
        actIcon === 'send' ? 'blue' : actIcon === 'phone' ? 'amber' : 'green'
      const localActId = `act_${Date.now()}`
      const newAct: CrmActivity = {
        id: localActId,
        title,
        company: createForm.company.trim() || 'Sin empresa',
        date: actDate,
        time: createForm.time,
        icon: actIcon,
        tone: actTone,
        status: 'Pendiente',
        owner: activeSessionProfile.name,
        notes: createForm.activityNotes.trim() || undefined,
      }
      setActivityRecords((records) => [...records, newAct])
      runApiSync(
        createActivityApi(newAct).then((remoteId) => {
          if (remoteId && remoteId !== localActId) {
            setActivityRecords((records) =>
              records.map((a) => (a.id === localActId ? { ...a, id: remoteId } : a))
            )
          }
        }),
        'Error al registrar actividad'
      )
      const actMsg = `Actividad “${title}” programada para el ${actDate} a las ${createForm.time}.`
      setNotice(actMsg)
      toast.success(actMsg, 'Actividad agendada')
      setCrmSection('Actividades')
    }
    closeCreate()
  }

  useEffect(() => {
    const handlePopState = () => {
      setActivePage(pageFromPath(window.location.pathname))
      setCrmSection(crmSectionFromPath(window.location.pathname))
      setSalesSection(salesSectionFromPath(window.location.pathname))
      setPurchasesSection(purchasesSectionFromPath(window.location.pathname))
      setOperationsSection(operationsSectionFromPath(window.location.pathname))
      setFinanceSection(financeSectionFromPath(window.location.pathname))
      setExpensesSection(expensesSectionFromPath(window.location.pathname))
      setReportsSection(reportsSectionFromPath(window.location.pathname))
      setAdminSection(adminSectionFromPath(window.location.pathname))
      setSelectedSubsidiaryId(subsidiaryIdFromPath(window.location.pathname))
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false)
  const [isSetupChecklistOpen, setIsSetupChecklistOpen] = useState(false)
  const [setupState, setSetupState] = useState<WorkspaceSetupPersistedState>(() =>
    loadWorkspaceSetupState()
  )

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setIsGlobalSearchOpen((prev) => !prev)
        return
      }
      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target as HTMLElement | null
        const tagName = target?.tagName?.toLowerCase() || ''
        const isEditable =
          tagName === 'input' ||
          tagName === 'textarea' ||
          tagName === 'select' ||
          Boolean(target?.isContentEditable)
        if (!isEditable && !isGlobalSearchOpen) {
          event.preventDefault()
          setIsGlobalSearchOpen(true)
        }
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [isGlobalSearchOpen])

  const orgStructureSignal = subsidiaries.length > 0 && departments.length > 0
  const commercialDirectorySignal =
    clientRecords.length > 0 && supplierRecords.length > 0 && bankAccounts.length > 0
  const salesPurchasesSignal =
    quotes !== initialQuotes ||
    orders !== initialOrders ||
    requisitions !== initialRequisitions ||
    purchaseOrders !== initialPurchaseOrders ||
    receivables !== initialReceivables ||
    clientRecords !== clients ||
    supplierRecords !== suppliers ||
    opportunityRecords !== opportunities ||
    activityRecords !== activities ||
    transfers !== initialTransfers ||
    inventory !== initialInventory
  const financeBudgetsSignal =
    expenses !== initialExpenses ||
    expenseBudgets !== initialExpenseBudgets ||
    recurringExpenses !== initialRecurringExpenses ||
    transactions !== initialTransactions ||
    payables !== initialPayables ||
    ebpBatches !== initialEbpBatches
  const governanceHelpSignal =
    activePage === 'Centro de ayuda' ||
    activePage === 'Configuración' ||
    darkMode ||
    accentTheme !== 'green' ||
    workspaceMeta.workspaceName !== 'Brújula Estudio' ||
    orgLogoUrl !== '' ||
    activeSessionId !== 'user:usr_1'

  useEffect(() => {
    const signalMap: Record<WorkspaceSetupStepId, boolean> = {
      org_structure: orgStructureSignal,
      commercial_directory: commercialDirectorySignal,
      sales_purchases: salesPurchasesSignal,
      finance_budgets: financeBudgetsSignal,
      governance_help: governanceHelpSignal,
    }
    setSetupState((prev) => {
      let changed = false
      const nextLatched = { ...prev.latchedMilestones }
      for (const stepId of Object.keys(signalMap) as WorkspaceSetupStepId[]) {
        if (signalMap[stepId] && !prev.latchedMilestones[stepId]) {
          nextLatched[stepId] = true
          changed = true
        }
      }
      if (!changed) return prev
      const updated: WorkspaceSetupPersistedState = {
        ...prev,
        latchedMilestones: nextLatched,
        updatedAt: new Date().toISOString(),
      }
      saveWorkspaceSetupState(updated)
      return updated
    })
  }, [
    orgStructureSignal,
    commercialDirectorySignal,
    salesPurchasesSignal,
    financeBudgetsSignal,
    governanceHelpSignal,
  ])

  const workspaceSetupSteps = useMemo<WorkspaceSetupStepView[]>(() => {
    const customBrand =
      workspaceMeta.workspaceName !== 'Brújula Estudio' || Boolean(orgLogoUrl)
    const resolveStep = (
      id: WorkspaceSetupStepId,
      liveSignal: boolean
    ): { autoCompleted: boolean; completed: boolean; isManualOverride: boolean } => {
      const autoCompleted = liveSignal || Boolean(setupState.latchedMilestones[id])
      const hasManual = typeof setupState.manualOverrides[id] === 'boolean'
      const completed = hasManual ? Boolean(setupState.manualOverrides[id]) : autoCompleted
      return {
        autoCompleted,
        completed,
        isManualOverride: hasManual && completed !== autoCompleted,
      }
    }

    const s1 = resolveStep('org_structure', orgStructureSignal)
    const s2 = resolveStep('commercial_directory', commercialDirectorySignal)
    const s3 = resolveStep('sales_purchases', salesPurchasesSignal)
    const s4 = resolveStep('finance_budgets', financeBudgetsSignal)
    const s5 = resolveStep('governance_help', governanceHelpSignal)

    return [
      {
        id: 'org_structure',
        order: 1,
        title: 'Identidad y estructura organizacional',
        description:
          'Define la marca de tu espacio, subsidiarias, departamentos y ubicaciones operativas.',
        evidenceText: `${subsidiaries.length} subsidiarias · ${departments.length} departamentos · ${locations.length} ubicaciones${customBrand ? ' · Marca personalizada' : ''}`,
        ...s1,
        targetLabel: 'Ir a Estructura',
      },
      {
        id: 'commercial_directory',
        order: 2,
        title: 'Directorio comercial y tesorería',
        description:
          `Mantén activos clientes, proveedores con ${countryProfile.bank.routingShortLabel} y tus cuentas bancarias de operación.`,
        evidenceText: `${clientRecords.length} clientes · ${supplierRecords.length} proveedores · ${bankAccounts.length} cuentas`,
        ...s2,
        targetLabel: 'Ir a CRM',
      },
      {
        id: 'sales_purchases',
        order: 3,
        title: 'Operación de Ventas o Compras',
        description:
          'Crea o actualiza una cotización, pedido, requisición, orden de compra o ficha CRM.',
        evidenceText: s3.autoCompleted
          ? `${quotes.length} cotizaciones · ${orders.length} pedidos · ${purchaseOrders.length} OC registradas`
          : 'Aún sin movimientos nuevos en Ventas, Compras o CRM',
        ...s3,
        targetLabel: 'Ir a Ventas',
      },
      {
        id: 'finance_budgets',
        order: 4,
        title: 'Control de gastos y presupuestos 80% / 95%',
        description:
          'Registra un gasto, ajusta un presupuesto mensual o programa una plantilla recurrente.',
        evidenceText: s4.autoCompleted
          ? `${expenses.length} pólizas · ${expenseBudgets.filter((b) => b.active).length} presupuestos activos`
          : 'Registra una póliza o configura umbrales en Gastos',
        ...s4,
        targetLabel: 'Ir a Presupuestos',
      },
      {
        id: 'governance_help',
        order: 5,
        title: 'Seguridad, preferencias o Centro de ayuda',
        description:
          'Personaliza tema/roles o consulta las guías y preguntas frecuentes en el Centro de ayuda.',
        evidenceText: s5.autoCompleted
          ? 'Preferencias, permisos o Centro de ayuda verificados'
          : 'Explora Configuración o el Centro de ayuda para completarlo',
        ...s5,
        targetLabel: 'Ir a Ayuda',
      },
    ]
  }, [
    setupState,
    orgStructureSignal,
    commercialDirectorySignal,
    salesPurchasesSignal,
    financeBudgetsSignal,
    governanceHelpSignal,
    subsidiaries.length,
    departments.length,
    locations.length,
    workspaceMeta.workspaceName,
    orgLogoUrl,
    clientRecords.length,
    supplierRecords.length,
    bankAccounts.length,
    quotes.length,
    orders.length,
    purchaseOrders.length,
    expenses.length,
    expenseBudgets,
  ])

  const completedSetupCount = useMemo(
    () => workspaceSetupSteps.filter((s) => s.completed).length,
    [workspaceSetupSteps]
  )
  const totalSetupCount = workspaceSetupSteps.length
  const remainingSetupCount = Math.max(0, totalSetupCount - completedSetupCount)
  const setupProgressPercent = Math.round((completedSetupCount / totalSetupCount) * 100)
  const isAllSetupComplete = completedSetupCount === totalSetupCount

  const prevSetupCompletedRef = useRef<number | null>(null)
  useEffect(() => {
    if (prevSetupCompletedRef.current === null) {
      prevSetupCompletedRef.current = completedSetupCount
      return
    }
    if (completedSetupCount > prevSetupCompletedRef.current) {
      if (completedSetupCount === totalSetupCount) {
        toast.success(
          '¡Tu espacio está 100% configurado! Todos los pasos de puesta en marcha se completaron.',
          'Espacio listo'
        )
      } else {
        toast.success(
          `Avance actualizado: ${completedSetupCount} de ${totalSetupCount} pasos completados (${setupProgressPercent}%).`,
          'Tu espacio avanza'
        )
      }
    }
    prevSetupCompletedRef.current = completedSetupCount
  }, [completedSetupCount, totalSetupCount, setupProgressPercent, toast])

  const handleToggleSetupStep = (stepId: WorkspaceSetupStepId) => {
    const target = workspaceSetupSteps.find((s) => s.id === stepId)
    if (!target) return
    const nextCompleted = !target.completed
    setSetupState((prev) => {
      const nextOverrides = { ...prev.manualOverrides }
      if (nextCompleted === target.autoCompleted) {
        delete nextOverrides[stepId]
      } else {
        nextOverrides[stepId] = nextCompleted
      }
      const updated: WorkspaceSetupPersistedState = {
        ...prev,
        manualOverrides: nextOverrides,
        updatedAt: new Date().toISOString(),
      }
      saveWorkspaceSetupState(updated)
      return updated
    })
  }

  const handleCompleteAllSetupSteps = () => {
    setSetupState((prev) => {
      const nextOverrides = { ...prev.manualOverrides }
      for (const step of workspaceSetupSteps) {
        if (!step.completed) {
          nextOverrides[step.id] = true
        }
      }
      const updated: WorkspaceSetupPersistedState = {
        ...prev,
        manualOverrides: nextOverrides,
        updatedAt: new Date().toISOString(),
      }
      saveWorkspaceSetupState(updated)
      return updated
    })
  }

  const handleResetSetupProgress = () => {
    const reset: WorkspaceSetupPersistedState = {
      ...DEFAULT_WORKSPACE_SETUP_STATE,
      latchedMilestones: {
        org_structure: orgStructureSignal,
        commercial_directory: commercialDirectorySignal,
      },
      updatedAt: new Date().toISOString(),
    }
    setSetupState(reset)
    saveWorkspaceSetupState(reset)
    toast.info('Seguimiento restablecido al estado base del espacio.', 'Checklist restablecido')
  }

  const handleNavigateSetupStep = (stepId: WorkspaceSetupStepId) => {
    setIsSetupChecklistOpen(false)
    setMenuOpen(false)
    if (stepId === 'org_structure') {
      navigateToAdminSection('Subsidiarias')
      return
    }
    if (stepId === 'commercial_directory') {
      navigateToCrmSection('Clientes')
      return
    }
    if (stepId === 'sales_purchases') {
      navigateToSalesSection('Cotizaciones')
      return
    }
    if (stepId === 'finance_budgets') {
      navigateToExpensesSection('Presupuestos y alertas')
      return
    }
    navigateTo('Centro de ayuda')
  }

  const globalSearchItems = useMemo<GlobalSearchItem[]>(() => {
    const list: GlobalSearchItem[] = []
    const canViewSec = (mod: string, sec: string) =>
      canAccessSection(
        mod,
        sec,
        activeCapabilities,
        isFullAdmin,
        activeSessionProfile.isActive,
        activeSectionAccess
      )
    const canCreateSec = (mod: string, sec: string) =>
      canCreateInSection(
        mod,
        sec,
        activeSectionAccess,
        isFullAdmin,
        activeSessionProfile.isActive
      )

    const moduleIconMap: Record<string, GlobalSearchIconKind> = {
      Inicio: 'home',
      CRM: 'crm',
      Ventas: 'sales',
      Compras: 'purchases',
      Operaciones: 'operations',
      Finanzas: 'finance',
      Gastos: 'expenses',
      Reportes: 'reports',
      Administración: 'admin',
      Configuración: 'settings',
      'Centro de ayuda': 'help',
    }

    const goModuleSection = (mod: string, sec: string) => {
      setMenuOpen(false)
      if (mod === 'CRM') {
        navigateToCrmSection(sec)
      } else if (mod === 'Ventas') {
        navigateToSalesSection(sec as SalesSectionTab)
      } else if (mod === 'Compras') {
        navigateToPurchasesSection(sec as PurchasesSectionTab)
      } else if (mod === 'Operaciones') {
        navigateToOperationsSection(
          sec as 'Inventario' | 'Traslados' | 'Compras' | 'Entregas' | 'Resumen'
        )
      } else if (mod === 'Finanzas') {
        navigateToFinanceSection(
          sec as 'Cobros' | 'Pagos' | 'Pagos Bancarios' | 'Cuentas contables' | 'Resumen'
        )
      } else if (mod === 'Gastos') {
        navigateToExpensesSection(sec as ExpensesSectionTab)
      } else if (mod === 'Reportes') {
        navigateToReportsSection(sec as ReportsSectionTab)
      } else if (mod === 'Administración') {
        navigateToAdminSection(sec as AdminSectionTab)
      } else if (mod === 'Configuración') {
        navigateToSettingSection(sec)
      }
    }

    // 1. Vistas principales y subsecciones (Módulos)
    list.push({
      id: 'nav:inicio',
      entityType: 'module',
      groupLabel: 'Módulos y vistas',
      title: 'Inicio · Tablero ejecutivo',
      subtitle: 'Resumen general, ingresos mensuales, entregas y accesos rápidos',
      meta: 'Inicio',
      keywords: 'modulo inicio dashboard home resumen ejecutivo kpis alertas',
      iconKind: 'home',
      priorityBoost: 95,
      onSelect: () => {
        setMenuOpen(false)
        navigateTo('Inicio')
      },
    })

    list.push({
      id: 'nav:help-center',
      entityType: 'module',
      groupLabel: 'Módulos y vistas',
      title: 'Centro de ayuda',
      subtitle: 'Guías paso a paso, flujos del sistema, FAQ, glosario y soporte',
      meta: 'Ayuda',
      keywords: 'modulo documentacion faq preguntas frecuentes soporte tickets manual',
      iconKind: 'help',
      priorityBoost: 60,
      onSelect: () => {
        setMenuOpen(false)
        navigateTo('Centro de ayuda')
      },
    })

    ;(Object.entries(SYSTEM_MODULE_SECTIONS) as Array<[string, readonly string[]]>).forEach(
      ([modName, subSections]) => {
        const accessibleSubs = subSections.filter((sec) => canViewSec(modName, sec))
        if (accessibleSubs.length === 0) return

        list.push({
          id: `nav:mod:${modName}`,
          entityType: 'module',
          groupLabel: 'Módulos y vistas',
          title: modName,
          subtitle: `Módulo ${modName} · ${accessibleSubs.slice(0, 4).join(', ')}`,
          meta: 'Módulo',
          keywords: `modulo ${modName} ${accessibleSubs.join(' ')}`,
          iconKind: moduleIconMap[modName] || 'home',
          priorityBoost: 85,
          onSelect: () => {
            setMenuOpen(false)
            navigateTo(modName)
          },
        })

        accessibleSubs.forEach((sec) => {
          const extraModuleKeywords =
            sec === 'Estado de Resultados'
              ? 'resultados pnl pyl margen bruto operativo neto punto equilibrio utilidad'
              : sec === 'Presupuestos y alertas'
              ? 'presupuesto alertas 80 95 limite umbral gasto'
              : sec === 'Pagos Bancarios'
              ? 'ebp dispersion layout clabe banco transferencia'
              : sec === 'Roles y permisos'
              ? 'rbac seguridad permisos accesos usuarios'
              : ''
          list.push({
            id: `nav:sec:${modName}:${sec}`,
            entityType: 'module',
            groupLabel: 'Módulos y vistas',
            title: `${modName} · ${sec}`,
            subtitle: `Abrir sección ${sec} dentro de ${modName}`,
            meta: modName,
            keywords: `modulo ${modName} ${sec} vista pestaña seccion ${extraModuleKeywords}`,
            iconKind: moduleIconMap[modName] || 'home',
            priorityBoost:
              sec === 'Estado de Resultados' || sec === 'Presupuestos y alertas' ? 88 : 72,
            onSelect: () => goModuleSection(modName, sec),
          })
        })
      }
    )

    // 2. Acciones rápidas
    if (canCreateSec('CRM', 'Clientes')) {
      list.push({
        id: 'action:new-client',
        entityType: 'module',
        groupLabel: 'Acciones rápidas',
        title: 'Nuevo cliente',
        subtitle: 'Abrir formulario de alta rápida de cliente y direcciones',
        meta: 'Crear',
        keywords: 'alta crear registrar nuevo cliente crm',
        iconKind: 'action',
        priorityBoost: 78,
        onSelect: () => {
          setMenuOpen(false)
          openCreate('client')
        },
      })
    }
    if (canCreateSec('CRM', 'Proveedores')) {
      list.push({
        id: 'action:new-supplier',
        entityType: 'module',
        groupLabel: 'Acciones rápidas',
        title: 'Nuevo proveedor',
        subtitle: `Registrar proveedor con ${countryProfile.taxId.shortLabel}, ${countryProfile.bank.routingShortLabel} y cuentas bancarias`,
        meta: 'Crear',
        keywords: `alta crear registrar nuevo proveedor ${countryProfile.bank.routingShortLabel.toLowerCase()} banco`,
        iconKind: 'action',
        priorityBoost: 74,
        onSelect: () => {
          setMenuOpen(false)
          openCreate('supplier')
        },
      })
    }
    if (canCreateSec('CRM', 'Oportunidades')) {
      list.push({
        id: 'action:new-opportunity',
        entityType: 'module',
        groupLabel: 'Acciones rápidas',
        title: 'Nueva oportunidad comercial',
        subtitle: 'Añadir trato o prospecto al pipeline de ventas',
        meta: 'Crear',
        keywords: 'alta crear nuevo pipeline trato prospecto venta oportunidad',
        iconKind: 'action',
        priorityBoost: 70,
        onSelect: () => {
          setMenuOpen(false)
          openCreate('opportunity')
        },
      })
    }
    if (canCreateSec('CRM', 'Actividades')) {
      list.push({
        id: 'action:new-activity',
        entityType: 'module',
        groupLabel: 'Acciones rápidas',
        title: 'Nueva actividad CRM',
        subtitle: 'Programar llamada, envío o seguimiento con cliente',
        meta: 'Crear',
        keywords: 'alta crear nuevo agenda llamada seguimiento tarea actividad',
        iconKind: 'action',
        priorityBoost: 68,
        onSelect: () => {
          setMenuOpen(false)
          openCreate('activity')
        },
      })
    }
    list.push({
      id: 'action:workspace-checklist',
      entityType: 'module',
      groupLabel: 'Acciones rápidas',
      title: 'Checklist: Tu espacio está listo',
      subtitle: `Progreso de implementación: ${completedSetupCount} de ${totalSetupCount} pasos completados`,
      meta: `${setupProgressPercent}%`,
      keywords: 'configuracion inicial onboarding checklist espacio listo',
      iconKind: 'action',
      priorityBoost: 66,
      onSelect: () => {
        setMenuOpen(false)
        setIsSetupChecklistOpen(true)
      },
    })
    list.push({
      id: 'action:toggle-theme',
      entityType: 'module',
      groupLabel: 'Acciones rápidas',
      title: darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro',
      subtitle: 'Alternar apariencia visual de todo el espacio de trabajo',
      meta: 'Tema',
      keywords: 'dark mode light mode oscuro claro apariencia tema',
      iconKind: 'settings',
      priorityBoost: 55,
      onSelect: () => {
        setDarkMode((prev) => {
          const next = !prev
          window.localStorage.setItem('aes-nexus-dark-mode', String(next))
          return next
        })
      },
    })

    // 3. CRM: Clientes y Proveedores (filtros propios) + Equipo
    if (canViewSec('CRM', 'Clientes')) {
      clientRecords.forEach((c, idx) => {
        list.push({
          id: `crm:client:${c.clientCode || idx}-${c.company}`,
          entityType: 'client',
          groupLabel: 'Clientes',
          title: c.company,
          subtitle: `${c.name} · ${c.email}${c.city ? ` · ${c.city}` : ''} · ${c.status}`,
          meta: c.clientCode || c.status,
          keywords: `${c.rfc || ''} ${c.phone} ${c.status} ${c.paymentTerms || ''} ${c.city || ''} cliente clientes crm`,
          iconKind: 'crm',
          priorityBoost: 45,
          onSelect: () => {
            setMenuOpen(false)
            navigateToCrmSection('Clientes')
            setDetailDirectory({ kind: 'client', record: c })
          },
        })
      })
    }

    if (canViewSec('CRM', 'Proveedores')) {
      supplierRecords.forEach((s, idx) => {
        const hasClabe = Boolean(s.clabe || s.bankAccounts?.some((ba) => ba.clabe))
        list.push({
          id: `crm:supplier:${s.supplierCode || idx}-${s.company}`,
          entityType: 'supplier',
          groupLabel: 'Proveedores',
          title: s.company,
          subtitle: `${s.name} · ${s.email}${s.bankName ? ` · ${s.bankName}` : ''} · ${s.status}`,
          meta: s.supplierCode || s.status,
          keywords: `${s.rfc || ''} ${s.clabe || ''} ${s.bankName || ''} ${hasClabe ? 'clabe cuenta bancaria' : ''} ${s.phone} ${s.status} proveedor proveedores crm`,
          iconKind: 'crm',
          priorityBoost: 44,
          onSelect: () => {
            setMenuOpen(false)
            navigateToCrmSection('Proveedores')
            setDetailDirectory({ kind: 'supplier', record: s })
          },
        })
      })
    }

    if (canViewSec('CRM', 'Empleados')) {
      employees.forEach((emp) => {
        list.push({
          id: `crm:emp:${emp.id}`,
          entityType: 'operations',
          groupLabel: 'Empleados',
          title: emp.fullName,
          subtitle: `${emp.roleTitle} · ${emp.departmentName} · ${emp.email}`,
          meta: emp.employeeCode,
          keywords: `${emp.rfc || ''} ${emp.status} empleado colaborador rrhh`,
          iconKind: 'crm',
          priorityBoost: 36,
          onSelect: () => {
            setMenuOpen(false)
            navigateToCrmSection('Empleados')
          },
        })
      })
    }

    if (canViewSec('CRM', 'Nómina')) {
      payrollRuns.forEach((run) => {
        list.push({
          id: `crm:payroll:${run.id}`,
          entityType: 'operations',
          groupLabel: 'Nómina',
          title: `${run.folio} · ${run.periodLabel}`,
          subtitle: `${run.frequency} · ${run.employeesCount} empleados · ${run.status}`,
          meta: money(run.totalNet),
          keywords: `${run.paymentDate} nomina dispersion`,
          iconKind: 'crm',
          priorityBoost: 32,
          onSelect: () => {
            setMenuOpen(false)
            navigateToCrmSection('Nómina')
          },
        })
      })
    }

    if (canViewSec('CRM', 'Oportunidades')) {
      opportunityRecords.forEach((opp, idx) => {
        list.push({
          id: `crm:opp:${idx}-${opp.company}`,
          entityType: 'operations',
          groupLabel: 'Oportunidades',
          title: opp.company,
          subtitle: `${opp.person} · Etapa: ${opp.stage} · ${opp.date}`,
          meta: money(opp.value),
          keywords: `oportunidad pipeline ${opp.stage}`,
          iconKind: 'crm',
          priorityBoost: 35,
          onSelect: () => {
            setMenuOpen(false)
            navigateToCrmSection('Oportunidades')
          },
        })
      })
    }

    if (canViewSec('CRM', 'Actividades')) {
      activityRecords.forEach((act, idx) => {
        list.push({
          id: `crm:act:${idx}-${act.title}`,
          entityType: 'operations',
          groupLabel: 'Actividades CRM',
          title: act.title,
          subtitle: `${act.company} · ${act.time}`,
          meta: 'Actividad',
          keywords: `${act.company} agenda seguimiento`,
          iconKind: 'crm',
          priorityBoost: 28,
          onSelect: () => {
            setMenuOpen(false)
            navigateToCrmSection('Actividades')
          },
        })
      })
    }

    // 4. Facturas (CxC y CxP)
    if (canViewSec('Ventas', 'Facturas') || canViewSec('Finanzas', 'Cobros')) {
      receivables.forEach((inv) => {
        list.push({
          id: `fin:cxc:${inv.id}`,
          entityType: 'invoice',
          groupLabel: 'Facturas de venta (CxC)',
          title: `${inv.folio} · ${inv.clientCompany}`,
          subtitle: `${inv.clientName} · ${inv.status} · Saldo ${money(inv.balance)} · Vence ${inv.dueDate}`,
          meta: money(inv.total),
          keywords: `${inv.folio} ${inv.orderFolio} ${inv.clientRfc || ''} ${inv.status} factura cxc cobro cfdi cliente`,
          iconKind: 'invoice',
          priorityBoost: 52,
          onSelect: () => {
            setMenuOpen(false)
            if (canViewSec('Ventas', 'Facturas')) {
              setPresetInvoiceIdToView(inv.id)
              navigateToSalesSection('Facturas')
            } else {
              navigateToFinanceSection('Cobros')
            }
          },
        })
      })
    }

    if (canViewSec('Finanzas', 'Pagos') || canViewSec('Compras', 'Facturas')) {
      payables.forEach((bill) => {
        list.push({
          id: `fin:cxp:${bill.id}`,
          entityType: 'invoice',
          groupLabel: 'Facturas de proveedor (CxP)',
          title: `${bill.folio} · ${bill.supplierCompany}`,
          subtitle: `${bill.status} · Saldo ${money(bill.balance)} · Vence ${bill.dueDate}`,
          meta: money(bill.total),
          keywords: `${bill.folio} ${bill.purchaseOrderFolio || ''} ${bill.status} factura cxp pagar proveedor`,
          iconKind: 'invoice',
          priorityBoost: 48,
          onSelect: () => {
            setMenuOpen(false)
            if (canViewSec('Finanzas', 'Pagos')) {
              navigateToFinanceSection('Pagos')
            } else {
              navigateToPurchasesSection('Facturas')
            }
          },
        })
      })
    }

    // 5. Ventas, compras, inventario, finanzas operativas y gastos
    if (canViewSec('Operaciones', 'Catálogo')) {
      syncedProducts.forEach((prod) => {
        const stockText =
          prod.type === 'product' ? ` · Stock ${prod.stock ?? 0} ${prod.unitOfMeasure}` : ''
        list.push({
          id: `comm:prod:${prod.id}`,
          entityType: 'operations',
          groupLabel: 'Catálogo de productos y servicios',
          title: prod.name,
          subtitle: `${prod.category} · ${money(prod.unitPrice)} / ${prod.unitOfMeasure} · ${prod.status}${stockText}`,
          meta: prod.sku,
          keywords: `${prod.description} ${prod.type} sku producto servicio catalogo`,
          iconKind: 'product',
          priorityBoost: 42,
          onSelect: () => {
            setMenuOpen(false)
            setPresetCatalogSearchSku(prod.sku)
            navigateToOperationsSection('Catálogo')
          },
        })
      })
    }

    if (canViewSec('Ventas', 'Cotizaciones')) {
      quotes.forEach((q) => {
        list.push({
          id: `comm:quote:${q.id}`,
          entityType: 'operations',
          groupLabel: 'Cotizaciones',
          title: `${q.folio} · ${q.clientCompany}`,
          subtitle: `${q.clientName} · ${q.status} · Vence ${q.expiryDate}`,
          meta: money(q.total),
          keywords: `${q.date} cotizacion presupuesto venta`,
          iconKind: 'sales',
          priorityBoost: 46,
          onSelect: () => {
            setMenuOpen(false)
            navigateToSalesSection('Cotizaciones')
          },
        })
      })
    }

    if (canViewSec('Ventas', 'Pedidos')) {
      orders.forEach((ord) => {
        list.push({
          id: `comm:order:${ord.id}`,
          entityType: 'operations',
          groupLabel: 'Pedidos de venta',
          title: `${ord.folio} · ${ord.clientCompany}`,
          subtitle: `${ord.clientName} · ${ord.status} · ${ord.date}`,
          meta: money(ord.total),
          keywords: `${ord.quoteFolio || ''} pedido orden venta`,
          iconKind: 'order',
          priorityBoost: 48,
          onSelect: () => {
            setMenuOpen(false)
            setPresetOrderFolioToView(ord.folio)
            navigateToSalesSection('Pedidos')
          },
        })
      })
    }

    if (canViewSec('Ventas', 'Devoluciones')) {
      customerReturns.forEach((ret) => {
        list.push({
          id: `comm:rma-cli:${ret.id}`,
          entityType: 'operations',
          groupLabel: 'Devoluciones de cliente (RMA)',
          title: `${ret.folio} · ${ret.clientCompany}`,
          subtitle: `Pedido ${ret.orderFolio} · ${ret.resolution} · ${ret.status}`,
          meta: money(ret.total),
          keywords: `${ret.reason} rma devolucion cliente`,
          iconKind: 'sales',
          priorityBoost: 34,
          onSelect: () => {
            setMenuOpen(false)
            navigateToSalesSection('Devoluciones')
          },
        })
      })
    }

    if (canViewSec('Compras', 'Requisiciones')) {
      requisitions.forEach((req) => {
        list.push({
          id: `comm:req:${req.id}`,
          entityType: 'operations',
          groupLabel: 'Requisiciones de compra',
          title: `${req.folio} · ${req.department}`,
          subtitle: `Solicita ${req.requestedBy} · ${req.warehouseName} · ${req.status}`,
          meta: money(req.estimatedTotal),
          keywords: `${req.priority} requisicion compra`,
          iconKind: 'purchases',
          priorityBoost: 36,
          onSelect: () => {
            setMenuOpen(false)
            navigateToPurchasesSection('Requisiciones')
          },
        })
      })
    }

    if (canViewSec('Compras', 'Órdenes de compra')) {
      purchaseOrders.forEach((po) => {
        list.push({
          id: `comm:po:${po.id}`,
          entityType: 'operations',
          groupLabel: 'Órdenes de compra',
          title: `${po.folio} · ${po.supplierCompany}`,
          subtitle: `${po.warehouseName} · ${po.status} · Entrega ${po.expectedDeliveryDate}`,
          meta: money(po.total),
          keywords: `${po.supplierContact} oc orden compra proveedor`,
          iconKind: 'purchases',
          priorityBoost: 46,
          onSelect: () => {
            setMenuOpen(false)
            navigateToPurchasesSection('Órdenes de compra')
          },
        })
      })
    }

    if (canViewSec('Compras', 'Devoluciones')) {
      supplierReturns.forEach((sret) => {
        list.push({
          id: `comm:rma-sup:${sret.id}`,
          entityType: 'operations',
          groupLabel: 'Devoluciones a proveedor',
          title: `${sret.folio} · ${sret.supplierCompany}`,
          subtitle: `OC ${sret.purchaseOrderFolio} · ${sret.resolution} · ${sret.status}`,
          meta: money(sret.total),
          keywords: `${sret.reason} rma devolucion proveedor`,
          iconKind: 'purchases',
          priorityBoost: 32,
          onSelect: () => {
            setMenuOpen(false)
            navigateToPurchasesSection('Devoluciones')
          },
        })
      })
    }

    if (canViewSec('Operaciones', 'Inventario')) {
      inventory.forEach((invItem) => {
        list.push({
          id: `comm:inv:${invItem.id}`,
          entityType: 'operations',
          groupLabel: 'Inventario por almacén',
          title: `${invItem.name} (${invItem.warehouseName})`,
          subtitle: `Stock: ${invItem.stock} ${invItem.unitOfMeasure} · Bin ${invItem.locationBin}`,
          meta: invItem.sku,
          keywords: `${invItem.category || ''} inventario almacen stock minimo existencia`,
          iconKind: 'operations',
          priorityBoost: 38,
          onSelect: () => {
            setMenuOpen(false)
            navigateToOperationsSection('Inventario')
          },
        })
      })
    }

    if (canViewSec('Operaciones', 'Entregas')) {
      shipments.forEach((ship) => {
        list.push({
          id: `comm:ship:${ship.id}`,
          entityType: 'operations',
          groupLabel: 'Entregas y logística',
          title: `${ship.folio} · ${ship.clientCompany}`,
          subtitle: `Pedido ${ship.orderFolio} · ${ship.carrier} (${ship.trackingNumber}) · ${ship.status}`,
          meta: ship.status,
          keywords: `${ship.address} guia envio entrega paqueteria`,
          iconKind: 'operations',
          priorityBoost: 34,
          onSelect: () => {
            setMenuOpen(false)
            navigateToOperationsSection('Entregas')
          },
        })
      })
    }

    if (canViewSec('Finanzas', 'Pagos Bancarios')) {
      ebpBatches.forEach((batch) => {
        list.push({
          id: `fin:ebp:${batch.id}`,
          entityType: 'operations',
          groupLabel: 'Pagos Bancarios (EBP)',
          title: `${batch.folio} · ${batch.packName}`,
          subtitle: `${batch.batchType} · ${batch.bankAccountName} · ${batch.operationsCount} ops · ${batch.status}`,
          meta: money(batch.totalAmount),
          keywords: `${batch.sourceFolio} ${batch.generatedFilename} layout ebp dispersion bancaria`,
          iconKind: 'bank',
          priorityBoost: 40,
          onSelect: () => {
            setMenuOpen(false)
            navigateToFinanceSection('Pagos Bancarios')
          },
        })
      })
    }

    if (canViewSec('Finanzas', 'Cuentas contables')) {
      chartAccounts.forEach((acc) => {
        list.push({
          id: `fin:acct:${acc.id}`,
          entityType: 'operations',
          groupLabel: 'Catálogo de cuentas contables',
          title: `${acc.code} · ${acc.name}`,
          subtitle: `${acc.type} · Naturaleza ${acc.nature} · ${acc.status}`,
          meta: money(acc.balance),
          keywords: `${acc.description || ''} poliza contabilidad cuenta`,
          iconKind: 'finance',
          priorityBoost: 36,
          onSelect: () => {
            setMenuOpen(false)
            navigateToFinanceSection('Cuentas contables')
          },
        })
      })
    }

    if (canViewSec('Finanzas', 'Resumen') || canViewSec('Finanzas', 'Cobros')) {
      bankAccounts.forEach((bank) => {
        list.push({
          id: `fin:bank:${bank.id}`,
          entityType: 'operations',
          groupLabel: 'Cuentas bancarias y tesorería',
          title: `${bank.bankName} (${bank.accountNumber})`,
          subtitle: `${bank.type} · ${countryProfile.bank.routingShortLabel} ${bank.clabe}`,
          meta: money(bank.balance),
          keywords: `${bank.currency} banco tesoreria clabe iban`,
          iconKind: 'bank',
          priorityBoost: 38,
          onSelect: () => {
            setMenuOpen(false)
            navigateToFinanceSection(
              canViewSec('Finanzas', 'Resumen') ? 'Resumen' : 'Cobros'
            )
          },
        })
      })
    }

    if (canViewSec('Gastos', 'Registro y pólizas')) {
      expenses.forEach((exp) => {
        list.push({
          id: `exp:rec:${exp.id}`,
          entityType: 'operations',
          groupLabel: 'Pólizas de gasto',
          title: `${exp.folio} · ${exp.beneficiary}`,
          subtitle: `${exp.description} · ${exp.category} · ${exp.status || 'Pagado'}`,
          meta: money(exp.total),
          keywords: `${exp.accountCode || ''} ${exp.departmentName || ''} gasto poliza`,
          iconKind: 'expenses',
          priorityBoost: 42,
          onSelect: () => {
            setMenuOpen(false)
            navigateToExpensesSection('Registro y pólizas')
          },
        })
      })
    }

    if (canViewSec('Gastos', 'Presupuestos y alertas')) {
      expenseBudgets.forEach((b) => {
        list.push({
          id: `exp:budget:${b.id}`,
          entityType: 'operations',
          groupLabel: 'Presupuestos de gasto',
          title: `${b.category || b.nature} (${b.nature})`,
          subtitle: `Presupuesto mensual · Alertas al ${b.warningThresholdPct}% / ${b.criticalThresholdPct ?? 95}%`,
          meta: money(b.monthlyLimit),
          keywords: `${b.departmentName || ''} presupuesto limite umbral 80 95`,
          iconKind: 'expenses',
          priorityBoost: 34,
          onSelect: () => {
            setMenuOpen(false)
            navigateToExpensesSection('Presupuestos y alertas')
          },
        })
      })
    }

    // 6. Estructura organizacional y Centro de ayuda
    if (canViewSec('Administración', 'Subsidiarias')) {
      subsidiaries.forEach((sub) => {
        list.push({
          id: `struct:sub:${sub.id}`,
          entityType: 'help',
          groupLabel: 'Subsidiarias y razones sociales',
          title: sub.name,
          subtitle: `${sub.legalName} · ${countryProfile.taxId.shortLabel} ${sub.taxId} · ${sub.country}`,
          meta: sub.code,
          keywords: `${sub.currency} subsidiaria empresa razon social`,
          iconKind: 'admin',
          priorityBoost: 36,
          onSelect: () => {
            setMenuOpen(false)
            navigateToSubsidiaryDetail(sub.id)
          },
        })
      })
    }

    if (canViewSec('Administración', 'Departamentos')) {
      departments.forEach((dep) => {
        list.push({
          id: `struct:dept:${dep.id}`,
          entityType: 'help',
          groupLabel: 'Departamentos',
          title: dep.name,
          subtitle: `Líder: ${dep.leader}${dep.costCenter ? ` · CC ${dep.costCenter}` : ''}`,
          meta: dep.code,
          keywords: `${dep.description || ''} departamento area`,
          iconKind: 'admin',
          priorityBoost: 28,
          onSelect: () => {
            setMenuOpen(false)
            navigateToAdminSection('Departamentos')
          },
        })
      })
    }

    if (canViewSec('Administración', 'Ubicaciones')) {
      locations.forEach((loc) => {
        list.push({
          id: `struct:loc:${loc.id}`,
          entityType: 'help',
          groupLabel: 'Ubicaciones y almacenes',
          title: loc.name,
          subtitle: `${loc.type} · ${loc.city}, ${loc.state}`,
          meta: loc.code,
          keywords: `${loc.address} sucursal bodega almacen`,
          iconKind: 'operations',
          priorityBoost: 28,
          onSelect: () => {
            setMenuOpen(false)
            navigateToAdminSection('Ubicaciones')
          },
        })
      })
    }

    HELP_ARTICLES.forEach((art) => {
      list.push({
        id: `help:art:${art.id}`,
        entityType: 'help',
        groupLabel: 'Guías del Centro de ayuda',
        title: art.title,
        subtitle: art.summary,
        meta: `${art.readTimeMin} min`,
        keywords: `${art.targetLabel} guia manual ayuda tutorial`,
        iconKind: 'help',
        priorityBoost: 24,
        onSelect: () => {
          setMenuOpen(false)
          navigateTo('Centro de ayuda')
        },
      })
    })

    HELP_FAQS.forEach((faq) => {
      list.push({
        id: `help:faq:${faq.id}`,
        entityType: 'help',
        groupLabel: 'Preguntas frecuentes (FAQ)',
        title: faq.question,
        subtitle: `${faq.moduleTag} · Nivel ${faq.complexity} · ${faq.visualCategory}`,
        meta: faq.moduleTag,
        keywords: `${faq.tags.join(' ')} ${faq.answer}`,
        iconKind: 'help',
        priorityBoost: 20,
        onSelect: () => {
          setMenuOpen(false)
          navigateTo('Centro de ayuda')
        },
      })
    })

    return list
  }, [
    activeCapabilities,
    activeSectionAccess,
    activeSessionProfile.isActive,
    activityRecords,
    bankAccounts,
    chartAccounts,
    clientRecords,
    completedSetupCount,
    customerReturns,
    darkMode,
    departments,
    ebpBatches,
    employees,
    expenseBudgets,
    expenses,
    inventory,
    isFullAdmin,
    locations,
    opportunityRecords,
    orders,
    payables,
    payrollRuns,
    purchaseOrders,
    quotes,
    receivables,
    requisitions,
    setupProgressPercent,
    shipments,
    subsidiaries,
    supplierRecords,
    supplierReturns,
    syncedProducts,
    totalSetupCount,
  ])

  const handleCreate = () => {
    openCreate('opportunity')
  }
  const getDirectoryCountryFilterEntry = (record: DirectoryRecord): { key: string; label: string } => {
    const raw = (record.country || record.addresses?.[0]?.country || '').trim()
    if (!raw) {
      return { key: '__unassigned__', label: 'Sin país especificado' }
    }
    const matched = findCountry(raw)
    if (matched) {
      return { key: matched.code, label: matched.name }
    }
    return { key: raw.toUpperCase(), label: raw }
  }

  const activeDirectoryCountryFilter =
    crmSection === 'Proveedores' ? supplierCountryFilter : clientCountryFilter
  const setActiveDirectoryCountryFilter = (value: string) => {
    if (crmSection === 'Proveedores') {
      setSupplierCountryFilter(value)
    } else {
      setClientCountryFilter(value)
    }
  }

  const directoryRecords = crmSection === 'Proveedores' ? supplierRecords : clientRecords

  const directoryCountryOptions = useMemo(() => {
    const buckets = new Map<string, { key: string; label: string; count: number }>()
    for (const record of directoryRecords) {
      const entry = getDirectoryCountryFilterEntry(record)
      const existing = buckets.get(entry.key)
      if (existing) {
        existing.count += 1
      } else {
        buckets.set(entry.key, { ...entry, count: 1 })
      }
    }
    if (activeDirectoryCountryFilter !== 'Todos' && !buckets.has(activeDirectoryCountryFilter)) {
      const fallbackLabel =
        activeDirectoryCountryFilter === '__unassigned__'
          ? 'Sin país especificado'
          : findCountry(activeDirectoryCountryFilter)?.name || activeDirectoryCountryFilter
      buckets.set(activeDirectoryCountryFilter, {
        key: activeDirectoryCountryFilter,
        label: fallbackLabel,
        count: 0,
      })
    }
    return Array.from(buckets.values()).sort((a, b) => {
      if (a.key === '__unassigned__') return 1
      if (b.key === '__unassigned__') return -1
      return a.label.localeCompare(b.label, 'es')
    })
  }, [directoryRecords, activeDirectoryCountryFilter])

  const hasActiveDirectoryFilters =
    clientQuery.trim() !== '' ||
    clientStatus !== 'Todos' ||
    activeDirectoryCountryFilter !== 'Todos' ||
    (crmSection === 'Proveedores' && supplierSubsidiaryFilter !== 'Todos')

  const resetDirectoryFilters = () => {
    setClientQuery('')
    setClientStatus('Todos')
    if (crmSection === 'Proveedores') {
      setSupplierCountryFilter('Todos')
      setSupplierSubsidiaryFilter('Todos')
    } else {
      setClientCountryFilter('Todos')
    }
  }

  const filteredDirectory = directoryRecords.filter((client) => {
    const query = clientQuery.trim().toLowerCase()
    const countryName = findCountry(client.country)?.name || ''
    const addressSearchText = (client.addresses || [])
      .map((addr) => {
        const addrCountryName = findCountry(addr.country)?.name || ''
        return `${addr.street || ''} ${addr.colony || ''} ${addr.city || ''} ${addr.state || ''} ${addr.zipCode || ''} ${addr.country || ''} ${addrCountryName}`
      })
      .join(' ')
    const allSubIds =
      crmSection === 'Proveedores'
        ? Array.from(
            new Set([
              ...(client.subsidiaryId ? [client.subsidiaryId] : []),
              ...(client.additionalSubsidiaryIds || []),
              ...(client.subsidiaryAssignments || []).map((a) => a.subsidiaryId),
            ])
          )
        : []
    const subSearchText =
      crmSection === 'Proveedores'
        ? allSubIds
            .map((id) => {
              const sub = subsidiaries.find((s) => s.id === id)
              const ov = (client.subsidiaryAssignments || []).find((a) => a.subsidiaryId === id)
              return `${sub?.code || ''} ${sub?.name || ''} ${ov?.localTaxId || ''}`
            })
            .join(' ')
        : ''
    const matchesQuery =
      !query ||
      `${client.clientCode || ''} ${client.supplierCode || ''} ${client.name} ${client.company} ${client.email} ${client.phone || ''} ${client.rfc || ''} ${client.city || ''} ${client.state || ''} ${client.country || ''} ${countryName} ${client.paymentTerms || ''} ${client.currency || ''} ${addressSearchText} ${subSearchText}`
        .toLowerCase()
        .includes(query)
    const matchesStatus = clientStatus === 'Todos' || client.status === clientStatus
    const matchesCountry =
      activeDirectoryCountryFilter === 'Todos' ||
      getDirectoryCountryFilterEntry(client).key === activeDirectoryCountryFilter
    const matchesSubsidiary =
      crmSection !== 'Proveedores' ||
      supplierSubsidiaryFilter === 'Todos' ||
      (supplierSubsidiaryFilter === '__unassigned__'
        ? allSubIds.length === 0
        : allSubIds.includes(supplierSubsidiaryFilter))
    return matchesQuery && matchesStatus && matchesCountry && matchesSubsidiary
  })

  const handleExportClientsCsv = () => {
    if (filteredDirectory.length === 0) {
      toast.warning('No hay clientes visibles para exportar con los filtros actuales.', 'Sin registros')
      return
    }
    const headers = [
      'clientCode',
      'entityType',
      'company',
      'name',
      'email',
      'phone',
      'rfc',
      'status',
      'country',
      'currency',
      'paymentTerms',
      'city',
      'state',
      'notes',
    ]
    const rows = filteredDirectory.map((c) => {
      const primaryAddr = c.addresses?.find((a) => a.isBilling) || c.addresses?.[0]
      return [
        c.clientCode || '',
        c.entityType || 'company',
        c.company || '',
        c.name || '',
        c.email || '',
        c.phone || '',
        c.rfc || '',
        c.status || 'Activo',
        c.country || 'MX',
        c.currency || 'MXN',
        c.paymentTerms || 'Contado',
        c.city || primaryAddr?.city || '',
        c.state || primaryAddr?.state || '',
        c.notes || '',
      ]
    })
    const today = new Date().toISOString().slice(0, 10)
    const fileName = `clientes_utf8_${today}.csv`
    buildAndDownloadUtf8Csv(fileName, headers, rows, 'comma')
    appendAuditLog({
      category: 'sales',
      crudOperation: 'CREATE',
      entityType: 'Clientes',
      action: 'Exportación CSV de clientes',
      detail: `${filteredDirectory.length} registros exportados en ${fileName} (UTF-8)`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.success(
      `${filteredDirectory.length} clientes exportados en formato CSV UTF-8.`,
      'Exportación completada'
    )
  }

  const handleExportVendorsCsv = () => {
    if (filteredDirectory.length === 0) {
      toast.warning('No hay proveedores visibles para exportar con los filtros actuales.', 'Sin registros')
      return
    }
    const headers = [
      'vendorCode',
      'entityType',
      'company',
      'name',
      'email',
      'phone',
      'rfc',
      'category',
      'status',
      'country',
      'currency',
      'paymentTerms',
      'primarySubsidiaryCode',
      'notes',
    ]
    const rows = filteredDirectory.map((v) => {
      const subCode = v.subsidiaryId
        ? subsidiaries.find((s) => s.id === v.subsidiaryId)?.code || ''
        : ''
      const categoryVal = (v as DirectoryRecord & { category?: string }).category || ''
      return [
        v.supplierCode || '',
        v.entityType || 'company',
        v.company || '',
        v.name || '',
        v.email || '',
        v.phone || '',
        v.rfc || '',
        categoryVal,
        v.status || 'Activo',
        v.country || 'MX',
        v.currency || 'MXN',
        v.paymentTerms || 'Contado',
        subCode,
        v.notes || '',
      ]
    })
    const today = new Date().toISOString().slice(0, 10)
    const fileName = `proveedores_utf8_${today}.csv`
    buildAndDownloadUtf8Csv(fileName, headers, rows, 'comma')
    appendAuditLog({
      category: 'sales',
      crudOperation: 'CREATE',
      entityType: 'Proveedores',
      action: 'Exportación CSV de proveedores',
      detail: `${filteredDirectory.length} registros exportados en ${fileName} (UTF-8)`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.success(
      `${filteredDirectory.length} proveedores exportados en formato CSV UTF-8.`,
      'Exportación completada'
    )
  }

  const handleExportOpportunitiesCsv = () => {
    if (opportunityRecords.length === 0) {
      toast.warning('No hay oportunidades registradas para exportar.', 'Sin registros')
      return
    }
    const headers = ['company', 'person', 'stage', 'value', 'date']
    const rows = opportunityRecords.map((opp) => [
      opp.company || '',
      opp.person || '',
      opp.stage || '',
      Number.isFinite(opp.value) ? opp.value.toFixed(2) : '0.00',
      opp.date || '',
    ])
    const today = new Date().toISOString().slice(0, 10)
    const fileName = `oportunidades_utf8_${today}.csv`
    buildAndDownloadUtf8Csv(fileName, headers, rows, 'comma')
    appendAuditLog({
      category: 'sales',
      crudOperation: 'CREATE',
      entityType: 'Oportunidades',
      action: 'Exportación CSV de oportunidades',
      detail: `${opportunityRecords.length} registros exportados en ${fileName} (UTF-8)`,
      user: activeSessionProfile.name,
      userId: activeActorUserId,
    })
    toast.success(
      `${opportunityRecords.length} oportunidades exportadas en formato CSV UTF-8.`,
      'Exportación completada'
    )
  }

  return (
    <div className="app-frame" data-accent={accentTheme} data-theme={darkMode ? 'dark' : 'light'}>
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-row">
          <div className="brand-mark"><span>A</span><i /></div>
          <span className="brand-name">AES <span>Nexus</span></span>
          <button className="icon-button sidebar-close" aria-label="Cerrar menú" onClick={() => setMenuOpen(false)}><X size={18} /></button>
        </div>

        <button
          className="workspace-switch"
          onClick={() => {
            const firstSetting = getFirstAccessibleSection(
              'Configuración',
              activeCapabilities,
              isFullAdmin,
              activeSessionProfile.isActive,
              activeSectionAccess
            )
            if (!firstSetting) {
              notifyAccessDenied('Configuración')
              return
            }
            navigateToSettingSection(
              canAccessSection(
                'Configuración',
                'General',
                activeCapabilities,
                isFullAdmin,
                activeSessionProfile.isActive,
                activeSectionAccess
              )
                ? 'General'
                : firstSetting
            )
            setMenuOpen(false)
          }}
        >
          {orgLogoUrl && !orgLogoError ? (
            <img
              className="workspace-logo-img"
              src={orgLogoUrl}
              alt={workspaceMeta.workspaceName || 'Logo de la empresa'}
              onError={() => setOrgLogoError(true)}
            />
          ) : (
            <span
              className="workspace-avatar"
              style={{ backgroundColor: workspaceMeta.avatarColor, color: '#ffffff' }}
            >
              {(
                workspaceMeta.workspaceName
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join('') || 'BE'
              ).toUpperCase()}
            </span>
          )}
          <span className="workspace-copy">
            <strong>{workspaceMeta.workspaceName || 'Brújula Estudio'}</strong>
            <small>{t('nav.planInitial')}</small>
          </span>
          <ChevronDown size={15} />
        </button>

        <button
          type="button"
          className="search-box search-box-trigger"
          aria-label={t('nav.searchPlaceholder')}
          onClick={() => {
            setIsGlobalSearchOpen(true)
            setMenuOpen(false)
          }}
        >
          <Search size={15} />
          <span className="search-box-placeholder">{t('nav.searchPlaceholder')}</span>
          <kbd>⌘ K</kbd>
        </button>

        <nav className="side-nav" aria-label="Navegación principal">
          {sections.map((section) => {
            const visibleItems = section.items.filter(({ name }) =>
              canAccessModule(
                name,
                activeCapabilities,
                isFullAdmin,
                activeSessionProfile.isActive,
                activeSectionAccess
              )
            )
            if (visibleItems.length === 0) return null
            return (
              <div className="nav-section" key={section.labelKey}>
                <p className="nav-label">{t(section.labelKey)}</p>
                {visibleItems.map(({ name, labelKey, icon: Icon, count }) => (
                  <button
                    key={name}
                    className={`nav-item ${activePage === name ? 'active' : ''}`}
                    aria-current={activePage === name ? 'page' : undefined}
                    onClick={() => {
                      navigateTo(name)
                      setNotice('')
                      setMenuOpen(false)
                    }}
                  >
                    <Icon size={17} strokeWidth={1.8} />
                    <span>{t(labelKey)}</span>
                    {count && <em>{count}</em>}
                  </button>
                ))}
              </div>
            )
          })}
        </nav>

        <div className="sidebar-spacer" />
        {!isAllSetupComplete && setupProgressPercent < 100 && (
          <button
            type="button"
            className="progress-card"
            onClick={() => setIsSetupChecklistOpen(true)}
            aria-label={`${t('nav.progressTitle')}: ${t('nav.progressStepsDynamic', { completed: completedSetupCount, total: totalSetupCount })}`}
          >
            <div className="progress-heading">
              <span className="progress-heading-label">
                <Sparkles size={15} />
                <span>{t('nav.progressTitle')}</span>
              </span>
              <strong className="progress-pct">{setupProgressPercent}%</strong>
            </div>
            <p>
              {completedSetupCount >= 3
                ? t(
                    remainingSetupCount === 1
                      ? 'nav.progressBodyAlmost'
                      : 'nav.progressBodyAlmostPlural',
                    { remaining: remainingSetupCount }
                  )
                : t('nav.progressBody')}
            </p>
            <div className="progress-track">
              <span style={{ width: `${setupProgressPercent}%` }} />
            </div>
            <small className="progress-meta-row">
              <span>
                {t('nav.progressStepsDynamic', {
                  completed: completedSetupCount,
                  total: totalSetupCount,
                })}
              </span>
              <span className="progress-checklist-link">{t('nav.progressViewChecklist')}</span>
            </small>
          </button>
        )}
        <button
          type="button"
          className={`nav-item quiet ${activePage === 'Centro de ayuda' ? 'active' : ''}`}
          aria-current={activePage === 'Centro de ayuda' ? 'page' : undefined}
          onClick={() => {
            navigateTo('Centro de ayuda')
            setNotice('')
            setMenuOpen(false)
          }}
        >
          <CircleHelp size={17} />
          <span>{t('nav.help')}</span>
        </button>
        {canAccessModule(
          'Configuración',
          activeCapabilities,
          isFullAdmin,
          activeSessionProfile.isActive,
          activeSectionAccess
        ) && (
          <button
            className={`nav-item quiet ${activePage === 'Configuración' ? 'active' : ''}`}
            aria-current={activePage === 'Configuración' ? 'page' : undefined}
            onClick={() => {
              navigateTo('Configuración')
              setNotice('')
              setMenuOpen(false)
            }}
          >
            <Settings2 size={17} />
            <span>{t('nav.settings')}</span>
          </button>
        )}
        <div className="profile-switcher-wrap" ref={profileMenuRef}>
          {isProfileMenuOpen && (
            <div className="profile-switcher-popover" role="menu" aria-label="Cambiar rol o usuario activo">
              <div className="profile-switcher-header">
                <strong>Iniciar sesión / Cambiar rol</strong>
                <span>Selecciona un rol o perfil para ajustar permisos</span>
              </div>

              <div className="profile-switcher-group">
                <span className="profile-switcher-group-title">Roles del sistema (Cambio rápido)</span>
                {roleDefinitions.map((role) => {
                  const isCurrentRole = activeSessionProfile.activeRoleId === role.id
                  return (
                    <button
                      key={`quick-role-${role.id}`}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isCurrentRole}
                      className={`profile-switcher-item ${isCurrentRole ? 'active' : ''}`}
                      onClick={() => handleSwitchActiveRole(role.id)}
                    >
                      <span className="profile-switcher-avatar role-chip-avatar">
                        <ShieldCheck size={12} />
                      </span>
                      <div className="profile-switcher-copy">
                        <strong>{role.name}</strong>
                        <small>{role.capabilities.length} permisos habilitados</small>
                      </div>
                      {isCurrentRole && <Check size={14} className="profile-switcher-check" />}
                    </button>
                  )
                })}
                <button
                  type="button"
                  role="menuitem"
                  className="profile-switcher-open-login-btn"
                  onClick={() => {
                    setIsProfileMenuOpen(false)
                    setRoleLoginDialogMode('modal')
                  }}
                >
                  <LogIn size={12} /> Elegir usuario y rol de inicio...
                </button>
              </div>

              <div className="profile-switcher-group">
                <span className="profile-switcher-group-title">Usuarios de acceso (Settings)</span>
                {workspaceUsers.map((usr) => {
                  const key = `user:${usr.id}`
                  const isCurrent = activeSessionProfile.key === key
                  const validRoleIds = new Set(roleDefinitions.map((r) => r.id))
                  const userRoles = getWorkspaceUserRoleIds(usr, validRoleIds)
                  const roleLabel =
                    userRoles.length > 0
                      ? userRoles.map(getRoleDisplayName).join(', ')
                      : 'Sin rol asignado'
                  return (
                    <button
                      key={key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isCurrent}
                      className={`profile-switcher-item ${isCurrent ? 'active' : ''}`}
                      onClick={() =>
                        handleSelectSessionProfile(
                          key,
                          usr.name,
                          usr.status === 'active' ? roleLabel : 'Suspendido'
                        )
                      }
                    >
                      <span className="profile-switcher-avatar">{usr.avatarInitials}</span>
                      <div className="profile-switcher-copy">
                        <strong>{usr.name}</strong>
                        <small>
                          {roleLabel}
                          {usr.status === 'suspended' ? ' · Suspendido' : ''}
                        </small>
                      </div>
                      {isCurrent && <Check size={14} className="profile-switcher-check" />}
                    </button>
                  )
                })}
              </div>

              <div className="profile-switcher-group">
                <span className="profile-switcher-group-title">Empleados con acceso (CRM · Usuarios)</span>
                {(() => {
                  const validIds = new Set(roleDefinitions.map((r) => r.id))
                  const userEmployees = employees.filter((emp) => isEmployeeSystemUser(emp, validIds))
                  if (userEmployees.length === 0) {
                    return (
                      <div className="profile-switcher-empty">
                        Ningún empleado tiene rol de acceso asignado.
                      </div>
                    )
                  }
                  return userEmployees.map((emp) => {
                    const key = `emp:${emp.id}`
                    const isCurrent = activeSessionProfile.key === key
                    const rolesText = emp.roles
                      .filter((id) => validIds.has(id))
                      .map(getRoleDisplayName)
                      .join(', ')
                    return (
                      <button
                        key={key}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isCurrent}
                        className={`profile-switcher-item ${isCurrent ? 'active' : ''}`}
                        onClick={() =>
                          handleSelectSessionProfile(
                            key,
                            emp.fullName,
                            emp.status === 'Inactivo' ? 'Inactivo' : rolesText
                          )
                        }
                      >
                        <span className="profile-switcher-avatar">{emp.initials}</span>
                        <div className="profile-switcher-copy">
                          <strong>{emp.fullName}</strong>
                          <small>
                            {rolesText}
                            {emp.status === 'Inactivo' ? ' · Inactivo' : ''}
                          </small>
                        </div>
                        {isCurrent && <Check size={14} className="profile-switcher-check" />}
                      </button>
                    )
                  })
                })()}
              </div>

              <div className="profile-switcher-group">
                {activeSessionId !== 'auth:current' && (
                  <button
                    type="button"
                    role="menuitem"
                    className="profile-switcher-open-login-btn"
                    onClick={() => {
                      setActiveSessionId('auth:current')
                      setIsProfileMenuOpen(false)
                      toast.info(`Sesión restaurada a ${authSession.user.fullName}.`, 'Cuenta autenticada')
                    }}
                  >
                    <UserCheck size={12} /> Volver a mi cuenta ({authSession.user.fullName})
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="profile-switcher-open-login-btn"
                  onClick={() => {
                    setIsProfileMenuOpen(false)
                    onLogout()
                  }}
                >
                  <LogOut size={12} /> Cerrar sesión
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            className={`profile-row profile-row-btn ${isProfileMenuOpen ? 'open' : ''}`}
            aria-expanded={isProfileMenuOpen}
            aria-haspopup="menu"
            onClick={() => setIsProfileMenuOpen((prev) => !prev)}
            title="Cambiar usuario activo para validar permisos"
          >
            <div className="profile-avatar">{activeSessionProfile.initials}</div>
            <div className="profile-copy">
              <strong>{activeSessionProfile.name}</strong>
              <small>{activeSessionProfile.subtitle}</small>
            </div>
            <MoreHorizontal size={18} />
          </button>
        </div>
      </aside>

      {menuOpen && <button className="mobile-scrim" aria-label="Cerrar menú" onClick={() => setMenuOpen(false)} />}

      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Abrir menú" onClick={() => setMenuOpen(true)}><Menu size={19} /></button>
          <div className="breadcrumbs"><span>AES Nexus</span><span className="crumb-slash">/</span><strong>{activePage === 'Inicio' ? t('nav.home') : activePage === 'CRM' ? t('nav.crm') : activePage === 'Ventas' ? t('nav.sales') : activePage === 'Compras' ? t('nav.purchases') : activePage === 'Operaciones' ? t('nav.operations') : activePage === 'Finanzas' ? t('nav.finance') : activePage === 'Gastos' ? t('nav.expenses') : activePage === 'Reportes' ? t('nav.reports') : activePage === 'Administración' ? t('nav.admin') : activePage === 'Configuración' ? t('nav.settings') : activePage === 'Centro de ayuda' ? t('nav.help') : activePage}</strong>{activePage === 'CRM' ? <> <span className="crumb-slash">/</span> <span>{crmSection === 'Clientes' ? t('tabs.crm.clients') : crmSection === 'Proveedores' ? t('tabs.crm.suppliers') : crmSection === 'Empleados' ? t('tabs.crm.employees') : crmSection === 'Nómina' ? t('tabs.crm.payroll') : crmSection === 'Oportunidades' ? t('tabs.crm.opportunities') : crmSection === 'Actividades' ? t('tabs.crm.activities') : t('tabs.crm.summary')}</span> </> : activePage === 'Ventas' ? <> <span className="crumb-slash">/</span> <span>{salesSection === 'Cotizaciones' ? t('tabs.sales.quotes') : salesSection === 'Pedidos' ? t('tabs.sales.orders') : salesSection === 'Facturas' ? t('tabs.sales.invoices') : salesSection === 'Devoluciones' ? t('tabs.sales.returns') : t('tabs.sales.summary')}</span> </> : activePage === 'Compras' ? <> <span className="crumb-slash">/</span> <span>{purchasesSection === 'Requisiciones' ? t('tabs.purchases.requisitions') : purchasesSection === 'Órdenes de compra' ? t('tabs.purchases.orders') : purchasesSection === 'Recepciones' ? t('tabs.purchases.receptions') : purchasesSection === 'Facturas' ? t('tabs.purchases.invoices') : purchasesSection === 'Devoluciones' ? t('tabs.purchases.returns') : t('tabs.purchases.summary')}</span> </> : activePage === 'Operaciones' ? <> <span className="crumb-slash">/</span> <span>{operationsSection === 'Inventario' ? t('tabs.ops.inventory') : operationsSection === 'Catálogo' ? t('tabs.ops.catalog') : operationsSection === 'Traslados' ? t('tabs.ops.transfers') : operationsSection === 'Compras' ? t('tabs.ops.purchases') : operationsSection === 'Entregas' ? t('tabs.ops.deliveries') : t('tabs.ops.summary')}</span> </> : activePage === 'Finanzas' ? <> <span className="crumb-slash">/</span> <span>{financeSection === 'Cobros' ? t('tabs.fin.receivables') : financeSection === 'Pagos' ? t('tabs.fin.payables') : financeSection === 'Pagos Bancarios' ? t('tabs.fin.ebp') : financeSection === 'Cuentas contables' ? t('tabs.fin.accounting') : t('tabs.fin.summary')}</span> </> : activePage === 'Gastos' ? <> <span className="crumb-slash">/</span> <span>{expensesSection === 'Registro y pólizas' ? t('tabs.expenses.ledger') : expensesSection === 'Presupuestos y alertas' ? t('tabs.expenses.budgets') : expensesSection === 'Gastos recurrentes' ? t('tabs.expenses.recurring') : t('tabs.expenses.summary')}</span> </> : activePage === 'Reportes' ? <> <span className="crumb-slash">/</span> <span>{reportsSection === 'Estado de Resultados' ? t('tabs.reports.incomeStatement') : reportsSection === 'Finanzas y Tesorería' ? t('tabs.reports.financial') : reportsSection === 'CxP y Pagos EBP' ? t('tabs.reports.payablesEbp') : reportsSection === 'Ventas y CxC' ? t('tabs.reports.sales') : reportsSection === 'Compras e Inventario' ? t('tabs.reports.inventory') : reportsSection === 'Nómina y RRHH' ? t('tabs.reports.payroll') : t('tabs.reports.executive')}</span> </> : activePage === 'Administración' ? <> <span className="crumb-slash">/</span> <span>{adminSection === 'Subsidiarias' ? t('tabs.admin.subsidiaries') : adminSection === 'Departamentos' ? t('tabs.admin.departments') : adminSection === 'Ubicaciones' ? t('tabs.admin.locations') : adminSection === 'Flujos de devoluciones' ? t('tabs.admin.returnWorkflows') : adminSection === 'Historial de Auditoría' ? t('tabs.admin.audit') : t('tabs.admin.summary')}</span> {adminSection === 'Subsidiarias' && selectedSubsidiaryId ? <> <span className="crumb-slash">/</span> <span>{selectedSubsidiaryId === '__new__' ? 'Nueva subsidiaria' : subsidiaries.find((s) => s.id === selectedSubsidiaryId)?.code || selectedSubsidiaryId}</span> </> : null} </> : null}</div>
          <div className="topbar-actions">
            <span className="demo-pill"><i /> {t('topbar.demo')}</span>

            <div className="notification-center-anchor" ref={notificationCenterRef}>
              <button
                type="button"
                className={`icon-button notification-button ${isNotificationCenterOpen ? 'active' : ''} ${lowStockItems.length > 0 && pushEnabled ? 'has-critical-alert' : unreadSystemNotifsCount > 0 && pushEnabled ? 'has-system-unread' : ''}`}
                aria-label={`${t('topbar.notifTitle')}: ${lowStockItems.length + unreadSystemNotifsCount}`}
                aria-expanded={isNotificationCenterOpen}
                onClick={() => setIsNotificationCenterOpen((prev) => !prev)}
                title={t('topbar.notifTitle')}
              >
                <Bell size={18} />
                {(lowStockItems.length > 0 || unreadSystemNotifsCount > 0) && pushEnabled ? (
                  <span
                    className={`notification-count-badge ${lowStockItems.length === 0 ? 'badge-info' : ''}`}
                    title={`${lowStockItems.length} alertas de stock · ${unreadSystemNotifsCount} avisos sin leer`}
                  >
                    {lowStockItems.length + unreadSystemNotifsCount}
                  </span>
                ) : (
                  <i />
                )}
              </button>

              {/* Dropdown del Centro de Notificaciones Superior */}
              {isNotificationCenterOpen && (
                <div className="notification-center-dropdown" role="region" aria-label={t('topbar.notifTitle')}>
                  <div className="notif-dropdown-header">
                    <div className="notif-header-title-box">
                      <BellRing size={15} style={{ color: '#456a61' }} />
                      <strong>{t('topbar.notifTitle')}</strong>
                    </div>
                    <div className="notif-header-meta">
                      <span className={`notif-push-status-tag ${pushEnabled ? 'active' : 'inactive'}`}>
                        {pushEnabled ? t('topbar.pushActive') : t('topbar.pushPaused')}
                      </span>
                      <button
                        type="button"
                        className="icon-button"
                        style={{ width: '24px', height: '24px' }}
                        aria-label="Cerrar centro de notificaciones"
                        onClick={() => setIsNotificationCenterOpen(false)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="notif-dropdown-scroll">
                    {/* Alerta Persistente de Stock Crítico */}
                    {lowStockItems.length > 0 ? (
                      <div className="notif-persistent-alert-box">
                        <div className="notif-persistent-badge-row">
                          <span className="notif-persistent-badge">
                            <span className="notif-persistent-dot" />
                            Alerta Persistente
                          </span>
                          <span style={{ fontSize: '8px', color: '#9c2e1d', fontWeight: 700 }}>
                            Stock Crítico · Reorden
                          </span>
                        </div>
                        <h4>
                          <AlertTriangle size={14} /> {lowStockItems.length} producto(s) por debajo del umbral mínimo
                        </h4>
                        <p className="notif-persistent-desc">
                          Se detectaron existencias por debajo del límite de seguridad. Esta advertencia permanecerá activa en este centro de notificaciones hasta que se reabastezca el almacén o se modifique el umbral del SKU.
                        </p>

                        <div className="notif-persistent-items-list">
                          {lowStockItems.slice(0, 3).map((item) => (
                            <div key={item.id} className="notif-persistent-item-card">
                              <div className="notif-item-left">
                                <div className="notif-item-sku-row">
                                  <code>{item.sku}</code>
                                  <strong className="notif-item-name">{item.name}</strong>
                                </div>
                                <span className="notif-item-wh">{item.warehouseName}</span>
                              </div>
                              <div className="notif-item-right">
                                <span className="notif-item-stock-val">
                                  {item.stock} {item.unitOfMeasure}
                                </span>
                                <span className="notif-item-min-val">
                                  Mín. {item.minStock} {item.unitOfMeasure}
                                </span>
                              </div>
                            </div>
                          ))}
                          {lowStockItems.length > 3 && (
                            <div style={{ fontSize: '8.5px', color: '#8c7f7d', textAlign: 'center', padding: '2px 0' }}>
                              +{lowStockItems.length - 3} producto(s) adicional(es) en umbral crítico...
                            </div>
                          )}
                        </div>

                        <div className="notif-persistent-actions">
                          <button
                            type="button"
                            className="button button-primary"
                            onClick={() => handleOpenStockConfigFromNotif('thresholds')}
                          >
                            <SlidersHorizontal size={12} /> Ajustar umbrales
                          </button>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => {
                              setIsNotificationCenterOpen(false)
                              navigateToOperationsSection('Inventario')
                            }}
                          >
                            <ArrowRight size={12} /> Ver en Inventario
                          </button>
                          <button
                            type="button"
                            className="button button-ghost"
                            onClick={() => {
                              setIsNotificationCenterOpen(false)
                              navigateToPurchasesSection('Requisiciones')
                            }}
                          >
                            <ShoppingCart size={12} /> Compras
                          </button>
                        </div>
                        <span className="notif-pin-footnote">
                          📌 Alerta persistente fijada: Activa de forma continua mientras existan productos bajo su umbral mínimo.
                        </span>
                      </div>
                    ) : (
                      <div className="notif-safe-box">
                        <CheckCircle2 size={16} />
                        <div>
                          <strong>Niveles de inventario seguros</strong>
                          <p>Todos los SKUs cuentan con existencias por encima de su umbral mínimo de seguridad.</p>
                        </div>
                      </div>
                    )}

                    {/* Avisos del Sistema conectados en tiempo real a Operaciones, Finanzas y Ventas */}
                    <div className="notif-section-header-row">
                      <span className="notif-section-label">
                        Avisos del Sistema ({activeSystemNotifications.length})
                      </span>
                      <div className="notif-section-bulk-actions">
                        {unreadSystemNotifsCount > 0 && (
                          <button
                            type="button"
                            className="notif-bulk-action-btn"
                            onClick={markAllSystemNotifsRead}
                            title="Marcar todos los avisos visibles como leídos"
                          >
                            <CheckCheck size={12} /> Marcar leídas
                          </button>
                        )}
                        {readSystemNotifsCount > 0 && (
                          <button
                            type="button"
                            className="notif-bulk-action-btn clear"
                            onClick={clearReadSystemNotifs}
                            title="Ocultar y limpiar todas las notificaciones leídas"
                          >
                            <X size={11} /> Limpiar leídas ({readSystemNotifsCount})
                          </button>
                        )}
                        {dismissedSystemNotifsCount > 0 && readSystemNotifsCount === 0 && (
                          <button
                            type="button"
                            className="notif-bulk-action-btn"
                            onClick={restoreDismissedSystemNotifs}
                            title="Mostrar avisos descartados que aún siguen pendientes"
                          >
                            <RotateCcw size={11} /> Restaurar ({dismissedSystemNotifsCount})
                          </button>
                        )}
                      </div>
                    </div>

                    {activeSystemNotifications.length === 0 ? (
                      <div className="notif-system-empty">
                        <CheckCircle2 size={15} />
                        <div>
                          <strong>
                            {liveSystemNotifications.length === 0
                              ? 'Sin alertas operativas pendientes'
                              : 'Avisos limpios'}
                          </strong>
                          <p>
                            {liveSystemNotifications.length === 0
                              ? 'Todos los envíos, facturas y pedidos están resueltos al día.'
                              : `Todos los avisos resueltos o leídos fueron limpiados.`}
                          </p>
                        </div>
                        {dismissedSystemNotifsCount > 0 && (
                          <button
                            type="button"
                            className="notif-bulk-action-btn"
                            onClick={restoreDismissedSystemNotifs}
                          >
                            <RotateCcw size={11} /> Ver ({dismissedSystemNotifsCount})
                          </button>
                        )}
                      </div>
                    ) : (
                      activeSystemNotifications.map((notice) => {
                        const isRead = notifPrefState.read[notice.id] === notice.fingerprint
                        const IconComp =
                          notice.targetModule === 'Compras'
                            ? ShoppingCart
                            : notice.targetModule === 'Operaciones'
                            ? notice.targetSection === 'Entregas'
                              ? Truck
                              : Package
                            : notice.targetModule === 'Finanzas'
                            ? Receipt
                            : notice.targetModule === 'Reportes'
                            ? BarChart3
                            : FileText
                        const handleOpenNoticeTarget = () => {
                          markSystemNotifRead(notice.id, notice.fingerprint, true)
                          setIsNotificationCenterOpen(false)
                          if (notice.targetModule === 'Compras') {
                            navigateToPurchasesSection(
                              notice.targetSection as PurchasesSectionTab
                            )
                          } else if (notice.targetModule === 'Operaciones') {
                            navigateToOperationsSection(
                              notice.targetSection as OperationsSectionTab
                            )
                          } else if (notice.targetModule === 'Finanzas') {
                            if (notice.targetSection === 'Gastos') {
                              navigateToExpensesSection('Registro y pólizas')
                            } else {
                              navigateToFinanceSection(
                                notice.targetSection as
                                  | 'Cobros'
                                  | 'Pagos'
                                  | 'Pagos Bancarios'
                                  | 'Cuentas contables'
                                  | 'Resumen'
                              )
                            }
                          } else if (notice.targetModule === 'Reportes') {
                            navigateToReportsSection(
                              (notice.targetSection as ReportsSectionTab) || 'Estado de Resultados'
                            )
                          } else {
                            navigateToSalesSection(
                              notice.targetSection as SalesSectionTab
                            )
                          }
                        }

                        return (
                          <div
                            key={notice.id}
                            className={`notif-general-item ${isRead ? 'is-read' : 'is-unread'}`}
                          >
                            <div className={`notif-general-icon ${notice.tone}`}>
                              <IconComp size={14} />
                            </div>
                            <div className="notif-general-content">
                              <div className="notif-general-title-row">
                                <span className="notif-general-title">
                                  {!isRead && <span className="notif-unread-dot" aria-label="No leída" />}
                                  {notice.title}
                                </span>
                                <div className="notif-item-controls">
                                  <button
                                    type="button"
                                    className={`notif-item-mini-btn ${isRead ? 'active' : ''}`}
                                    onClick={() =>
                                      markSystemNotifRead(notice.id, notice.fingerprint, !isRead)
                                    }
                                    title={isRead ? 'Marcar como no leída' : 'Marcar como leída'}
                                    aria-label={isRead ? 'Marcar como no leída' : 'Marcar como leída'}
                                  >
                                    <Check size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    className="notif-item-mini-btn dismiss"
                                    onClick={() =>
                                      dismissSystemNotif(notice.id, notice.fingerprint)
                                    }
                                    title="Descartar aviso"
                                    aria-label="Descartar aviso"
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              </div>
                              <div className="notif-general-desc">{notice.desc}</div>
                              <div className="notif-general-meta-row">
                                <span className="notif-general-time">{notice.meta}</span>
                                <button
                                  type="button"
                                  className="notif-inline-nav-link"
                                  onClick={handleOpenNoticeTarget}
                                >
                                  {notice.actionLabel} &rarr;
                                </button>
                              </div>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>

                  <div className="notif-dropdown-footer">
                    <div className="notif-quick-push-toggle">
                      <label className="toggle-switch-wrap" title={pushEnabled ? 'Pausar notificaciones push' : 'Activar notificaciones push'}>
                        <input
                          type="checkbox"
                          checked={pushEnabled}
                          onChange={() => handleTogglePush()}
                        />
                        <span className="toggle-slider" />
                      </label>
                      <div className="notif-quick-push-toggle-label">
                        <strong>Notificaciones Push</strong>
                        <small>{pushEnabled ? 'Alertas persistentes activas' : 'Pausadas'}</small>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn-open-config-from-notif"
                      onClick={() => handleOpenStockConfigFromNotif('thresholds')}
                    >
                      Ajustes de stock &rarr;
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="topbar-role-anchor" ref={topbarRoleMenuRef}>
              <button
                type="button"
                className={`topbar-role-trigger ${isTopbarRoleMenuOpen ? 'open' : ''}`}
                aria-expanded={isTopbarRoleMenuOpen}
                aria-haspopup="menu"
                aria-label={`Sesión activa: ${activeSessionProfile.name} (${activeSessionProfile.subtitle}). Abrir menú para cambiar rol`}
                onClick={() => setIsTopbarRoleMenuOpen((prev) => !prev)}
                title="Seleccionar o cambiar el rol de inicio de sesión"
              >
                <span className="top-avatar">{activeSessionProfile.initials}</span>
                <span className="topbar-role-meta">
                  <strong>{activeSessionProfile.name}</strong>
                  <small>{activeSessionProfile.subtitle}</small>
                </span>
                <ChevronDown size={14} className="topbar-role-chevron" />
              </button>

              {isTopbarRoleMenuOpen && (
                <div
                  className="topbar-role-popover"
                  role="menu"
                  aria-label="Menú de selección y cambio de rol"
                >
                  <div className="topbar-role-popover-head">
                    <div>
                      <strong>{activeSessionProfile.name}</strong>
                      <span>Rol activo: {activeSessionProfile.subtitle}</span>
                    </div>
                  </div>

                  <div className="topbar-role-popover-section">
                    <span className="topbar-role-section-label">Cambiar rol de sesión</span>
                    {roleDefinitions.map((role) => {
                      const isSelected = activeSessionProfile.activeRoleId === role.id
                      return (
                        <button
                          key={role.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isSelected}
                          className={`topbar-role-option ${isSelected ? 'active' : ''}`}
                          onClick={() => handleSwitchActiveRole(role.id)}
                        >
                          <div className="topbar-role-option-copy">
                            <strong>{role.name}</strong>
                            <small>{role.capabilities.length} permisos · {role.description}</small>
                          </div>
                          {isSelected && <Check size={14} className="topbar-role-check" />}
                        </button>
                      )
                    })}
                  </div>

                  <div className="topbar-role-popover-footer">
                    {activeSessionId !== 'auth:current' && (
                      <button
                        type="button"
                        role="menuitem"
                        className="topbar-role-footer-btn"
                        onClick={() => {
                          setIsTopbarRoleMenuOpen(false)
                          setActiveSessionId('auth:current')
                          toast.info(`Sesión restaurada a ${authSession.user.fullName}.`, 'Cuenta autenticada')
                        }}
                      >
                        <UserCheck size={13} /> Volver a mi cuenta autenticada
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="topbar-role-footer-btn"
                      onClick={() => {
                        setIsTopbarRoleMenuOpen(false)
                        setRoleLoginDialogMode('modal')
                      }}
                    >
                      <LogIn size={13} /> Elegir usuario y rol de inicio...
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="topbar-role-footer-btn danger"
                      onClick={() => {
                        setIsTopbarRoleMenuOpen(false)
                        onLogout()
                      }}
                    >
                      <LogOut size={13} /> Cerrar sesión
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="page-content">
          {(() => {
            const activeSectionName =
              activePage === 'Configuración'
                ? activeSetting
                : activePage === 'CRM'
                ? crmSection
                : activePage === 'Ventas'
                ? salesSection
                : activePage === 'Operaciones'
                ? operationsSection
                : activePage === 'Finanzas'
                ? financeSection
                : activePage === 'Gastos'
                ? expensesSection
                : activePage === 'Reportes'
                ? reportsSection
                : activePage === 'Administración'
                ? adminSection
                : 'Inicio'
            const isSectionAllowed =
              activePage === 'Inicio' ||
              activePage === 'Centro de ayuda' ||
              canAccessSection(
                activePage,
                activeSectionName,
                activeCapabilities,
                isFullAdmin,
                activeSessionProfile.isActive,
                activeSectionAccess
              )
            if (!isSectionAllowed) {
              const requiredCaps = getRequiredCapabilities(activePage, activeSectionName)
              return (
                <section className="restricted-access-card" role="alert" aria-live="polite">
                  <div className="restricted-access-icon">
                    <LockKeyhole size={24} />
                  </div>
                  <div className="restricted-access-copy">
                    <div className="eyebrow">
                      <span className="eyebrow-line" /> CONTROL DE ACCESO POR ROL
                    </div>
                    <h2>Acceso restringido a {activePage} &rsaquo; {activeSectionName}</h2>
                    <p>
                      El perfil activo <strong>{activeSessionProfile.name}</strong> ({activeSessionProfile.subtitle}) no cuenta con los permisos necesarios para abrir esta sección del sistema.
                    </p>
                    {requiredCaps.length > 0 && (
                      <div className="restricted-req-list">
                        <span>Permisos requeridos (al menos uno):</span>
                        <div className="restricted-req-chips">
                          {requiredCaps.map((capId) => (
                            <span key={capId} className="restricted-req-chip">
                              <ShieldAlert size={11} /> {CAPABILITY_LABELS_ES[capId]}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="restricted-actions">
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => navigateTo('Inicio')}
                      >
                        Volver al inicio <ArrowRight size={14} />
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => setRoleLoginDialogMode('modal')}
                      >
                        <UserCheck size={14} /> Cambiar rol / Iniciar sesión
                      </button>
                    </div>
                  </div>
                </section>
              )
            }
            return null
          })()}
          {!(
            activePage === 'Inicio' ||
            activePage === 'Centro de ayuda' ||
            canAccessSection(
              activePage,
              activePage === 'Configuración'
                ? activeSetting
                : activePage === 'CRM'
                ? crmSection
                : activePage === 'Ventas'
                ? salesSection
                : activePage === 'Operaciones'
                ? operationsSection
                : activePage === 'Finanzas'
                ? financeSection
                : activePage === 'Gastos'
                ? expensesSection
                : activePage === 'Reportes'
                ? reportsSection
                : activePage === 'Administración'
                ? adminSection
                : 'Inicio',
              activeCapabilities,
              isFullAdmin,
              activeSessionProfile.isActive,
              activeSectionAccess
            )
          ) ? null : activePage === 'Configuración' ? (
            <SettingsSection
              activeSetting={activeSetting}
              onSelectSetting={(setting) => {
                if (
                  !canAccessSection(
                    'Configuración',
                    setting,
                    activeCapabilities,
                    isFullAdmin,
                    activeSessionProfile.isActive,
                    activeSectionAccess
                  )
                ) {
                  notifyAccessDenied(`Settings · ${setting}`)
                  return
                }
                setActiveSetting(setting)
                setNotice('')
              }}
              accentTheme={accentTheme}
              onSelectAccentTheme={(themeId) => {
                setAccentTheme(themeId as AccentTheme)
                window.localStorage.setItem('aes-nexus-accent', themeId)
              }}
              darkMode={darkMode}
              onToggleDarkMode={() => {
                const nextMode = !darkMode
                setDarkMode(nextMode)
                window.localStorage.setItem('aes-nexus-dark-mode', String(nextMode))
                toast.info(nextMode ? 'Modo oscuro activado.' : 'Modo claro activado.', 'Tema visual')
              }}
              accentOptions={accentOptions}
              warehouses={warehouses}
              locations={locations}
              onAddLocation={handleAddLocation}
              onRemoveLocation={handleRemoveLocation}
              onNavigateAdminLocations={() => navigateToAdminSection('Ubicaciones')}
              onWorkspaceMetaChange={setWorkspaceMeta}
              receivablesCount={receivables.length}
              activeCapabilities={activeCapabilities}
              activeSectionAccess={activeSectionAccess}
              isFullAdmin={isFullAdmin}
              isAccountActive={activeSessionProfile.isActive}
              inventory={inventory}
              products={syncedProducts}
              onUpdateInventory={handleUpdateInventorySynced}
              categoryThresholds={categoryStockThresholds}
              onUpdateCategoryThresholds={handleUpdateCategoryThresholds}
              currentUserName={activeSessionProfile.name}
              currentUserId={activeActorUserId}
              isHydratingWorkspace={isHydratingWorkspace}
              onResetTransactionalData={handleResetTransactionalData}
              onResetAllWorkspaceData={handleResetAllWorkspaceData}
              onAccountRefreshed={handleBackendAccountRefreshed}
              onCsvImportSuccess={handleCsvImportSuccess}
            />
          ) : activePage === 'CRM' ? (
            isHydratingWorkspace ? (
              <ModulePageSkeleton variant="crm" title={t('module.crm.title')} tabsCount={7} />
            ) : (
            <section className="crm-page" aria-labelledby="crm-title">
              <div className="crm-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> AES NEXUS · H2 PILOTO COMERCIAL</div><h1 id="crm-title">{t('module.crm.title')}</h1><p>{t('module.crm.subtitle')}</p></div></div>
              {notice && <div className="notice" role="status">{notice}<button aria-label={t('common.close')} onClick={() => setNotice('')}><X size={15} /></button></div>}
              <nav className="crm-tabs" aria-label="Secciones de CRM">
                {canAccessSection('CRM', 'Resumen', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button className={crmSection === 'Resumen' ? 'active' : ''} onClick={() => navigateToCrmSection('Resumen')}>{t('tabs.crm.summary')}</button>
                )}
                {canAccessSection('CRM', 'Clientes', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button className={crmSection === 'Clientes' ? 'active' : ''} onClick={() => navigateToCrmSection('Clientes')}>{t('tabs.crm.clients')} <span>{clientRecords.length}</span></button>
                )}
                {canAccessSection('CRM', 'Proveedores', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button className={crmSection === 'Proveedores' ? 'active' : ''} onClick={() => navigateToCrmSection('Proveedores')}>{t('tabs.crm.suppliers')} <span>{supplierRecords.length}</span></button>
                )}
                {canAccessSection('CRM', 'Empleados', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button className={crmSection === 'Empleados' ? 'active' : ''} onClick={() => navigateToCrmSection('Empleados')}>{t('tabs.crm.employees')} <span>{employees.length}</span></button>
                )}
                {canAccessSection('CRM', 'Nómina', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button className={crmSection === 'Nómina' ? 'active' : ''} onClick={() => navigateToCrmSection('Nómina')}>{t('tabs.crm.payroll')} <span>{payrollRuns.length}</span></button>
                )}
                {canAccessSection('CRM', 'Oportunidades', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button className={crmSection === 'Oportunidades' ? 'active' : ''} onClick={() => navigateToCrmSection('Oportunidades')}>{t('tabs.crm.opportunities')} <span>{opportunityRecords.length}</span></button>
                )}
                {canAccessSection('CRM', 'Actividades', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button className={crmSection === 'Actividades' ? 'active' : ''} onClick={() => navigateToCrmSection('Actividades')}>{t('tabs.crm.activities')} <span>{activityRecords.length}</span></button>
                )}
              </nav>
              {crmSection === 'Empleados' ? (
                <CrmEmployees
                  employees={employees}
                  departments={departments}
                  locations={locations}
                  subsidiaries={subsidiaries}
                  installedPacks={ebpPacks}
                  onImportCsv={
                    canCreateInSection(
                      'CRM',
                      'Empleados',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? () => setCsvImportModalEntity('employees')
                      : undefined
                  }
                  onAddEmployee={(emp) => {
                    setEmployees((prev) => [emp, ...prev])
                    void runApiSync(
                      createEmployeeApi(emp).then((remoteId) => {
                        if (remoteId) {
                          setEmployees((prev) =>
                            prev.map((e) => (e.id === emp.id ? { ...e, id: remoteId } : e))
                          )
                        }
                      }),
                      'Error al crear empleado'
                    )
                    appendAuditLog({
                      category: 'users',
                      action: 'Alta de empleado',
                      detail: `${emp.fullName} (${emp.employeeCode}) · ${
                        isEmployeeSystemUser(emp)
                          ? `Usuario del sistema · Roles: ${(emp.roles || []).join(', ')}`
                          : 'Solo empleado (sin acceso)'
                      }`,
                      user: activeSessionProfile.name,
                    })
                  }}
                  onUpdateEmployee={(updated) => {
                    setEmployees((prev) => prev.map((e) => (e.id === updated.id ? updated : e)))
                    void runApiSync(updateEmployeeApi(updated), 'Error al actualizar empleado')
                    appendAuditLog({
                      category: 'users',
                      action: 'Actualización de empleado y acceso',
                      detail: `${updated.fullName} (${updated.employeeCode}) · ${
                        isEmployeeSystemUser(updated)
                          ? `Usuario del sistema · Roles: ${(updated.roles || []).join(', ')}`
                          : 'Solo empleado (sin acceso)'
                      }`,
                      user: activeSessionProfile.name,
                    })
                  }}
                  onDeleteEmployee={
                    canDeleteInSection(
                      'CRM',
                      'Empleados',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (employeeId) => {
                          const target = employees.find((e) => e.id === employeeId)
                          setEmployees((prev) => prev.filter((e) => e.id !== employeeId))
                          void runApiSync(deleteEmployeeApi(employeeId), 'Error al eliminar empleado')
                          if (target) {
                            appendAuditLog({
                              category: 'users',
                              action: 'Eliminación de empleado',
                              detail: `${target.fullName} (${target.employeeCode})`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Empleado “${target.fullName}” eliminado del directorio.`)
                            toast.info(
                              `Empleado “${target.fullName}” eliminado del directorio.`,
                              'Empleado eliminado'
                            )
                          }
                        }
                      : undefined
                  }
                  onNavigateSettingsRoles={
                    canAccessSection(
                      'Configuración',
                      'Roles y permisos',
                      activeCapabilities,
                      isFullAdmin,
                      activeSessionProfile.isActive,
                      activeSectionAccess
                    )
                      ? () => navigateToSettingSection('Roles y permisos')
                      : undefined
                  }
                />
              ) : crmSection === 'Nómina' ? (
                <CrmPayroll
                  employees={employees}
                  payrollRuns={payrollRuns}
                  bankAccounts={bankAccounts}
                  subsidiaries={subsidiaries}
                  onAddPayrollRun={(run) => {
                    setPayrollRuns((prev) => [run, ...prev])
                    void runApiSync(
                      createPayrollRunApi(run).then((remoteId) => {
                        if (remoteId) {
                          setPayrollRuns((prev) =>
                            prev.map((r) => (r.id === run.id ? { ...r, id: remoteId } : r))
                          )
                        }
                      }),
                      'Error al crear nómina'
                    )
                  }}
                  onUpdatePayrollRun={(updated) => {
                    setPayrollRuns((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
                    void runApiSync(updatePayrollRunApi(updated), 'Error al actualizar nómina')
                  }}
                  onDeletePayrollRun={
                    canDeleteInSection(
                      'CRM',
                      'Nómina',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (runId) => {
                          const target = payrollRuns.find((r) => r.id === runId)
                          setPayrollRuns((prev) => prev.filter((r) => r.id !== runId))
                          void runApiSync(deletePayrollRunApi(runId), 'Error al eliminar nómina')
                          if (target) {
                            appendAuditLog({
                              category: 'finance',
                              action: 'Eliminación de periodo de nómina',
                              detail: `${target.folio} · ${target.periodLabel}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Periodo de nómina ${target.folio} eliminado.`)
                            toast.info(
                              `Periodo de nómina ${target.folio} eliminado.`,
                              'Nómina eliminada'
                            )
                          }
                        }
                      : undefined
                  }
                  onPayPayrollRun={handlePayPayrollRun}
                  onOpenEbpWizard={openEbpWizardForPayrollRun}
                />
              ) : crmSection === 'Oportunidades' ? <>
                <div className="crm-section-heading"><div><div className="panel-kicker">SEGUIMIENTO COMERCIAL</div><h2>Oportunidades</h2><p>Da seguimiento a las conversaciones que pueden convertirse en negocio.</p></div><div className="crm-section-heading-actions"><button type="button" className="button button-secondary" onClick={handleExportOpportunitiesCsv} title={`Exportar ${opportunityRecords.length} oportunidades a CSV UTF-8`}><Download size={14} /> Exportar CSV</button>{canCreateInSection('CRM', 'Oportunidades', activeSectionAccess, isFullAdmin, activeSessionProfile.isActive) && <button className="button button-primary" onClick={() => openCreate('opportunity')}><Plus size={15} /> Nueva oportunidad</button>}<span className="demo-pill"><i /> DATOS DEMO</span></div></div>
                <div className="opportunity-summary"><article><span className="kpi-icon"><Target size={17} /></span><div><strong>{opportunityRecords.length}</strong><small>Abiertas</small></div></article><article><span className="kpi-icon icon-sand"><BriefcaseBusiness size={17} /></span><div><strong>{money(opportunityRecords.reduce((total, opportunity) => total + opportunity.value, 0))}</strong><small>Valor del pipeline</small></div></article><article><span className="kpi-icon icon-green"><ArrowUpRight size={17} /></span><div><strong>32%</strong><small>Tasa de conversión</small></div></article></div>
                <div className="opportunities-board"><div className="opportunities-board-heading"><h3>Pipeline reciente</h3>{canCreateInSection('CRM', 'Oportunidades', activeSectionAccess, isFullAdmin, activeSessionProfile.isActive) && <button className="button button-secondary" onClick={() => openCreate('opportunity')}><Plus size={14} /> Nueva oportunidad</button>}</div><div className="opportunities-list">{opportunityRecords.map((opportunity, oppIdx) => <article className="opportunity-row" key={`${opportunity.company}-${opportunity.date}-${oppIdx}`}><div className={`company-avatar ${opportunity.color}`}>{opportunity.initials}</div><div className="opportunity-main"><strong>{opportunity.company}</strong><span>{opportunity.person}</span></div><span className={`stage-badge stage-${opportunity.stageTone}`}><i />{opportunity.stage}</span><strong className="opportunity-value">{money(opportunity.value)}</strong><span className="date-cell">{opportunity.date}</span>{canEditInSection('CRM', 'Oportunidades', activeSectionAccess, isFullAdmin, activeSessionProfile.isActive) && <button className="button-icon-action" aria-label={`Editar oportunidad ${opportunity.company}`} title="Editar o eliminar oportunidad" onClick={() => { setConfirmDeleteOpp(false); setEditingOpportunity({ index: oppIdx, company: opportunity.company, person: opportunity.person, value: String(opportunity.value), stage: opportunity.stage, date: toIsoDate(opportunity.date, true) }) }}><Edit3 size={12} /> Editar</button>}</article>)}</div></div>
              </> : crmSection === 'Actividades' ? (
                <CrmActivitiesSection
                  activities={activityRecords}
                  canCreate={canCreateInSection(
                    'CRM',
                    'Actividades',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )}
                  canEdit={canEditInSection(
                    'CRM',
                    'Actividades',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )}
                  onOpenCreate={(presetDate) => openCreate('activity', presetDate)}
                  onOpenEdit={(actIdx, activity) => {
                    setConfirmDeleteAct(false)
                    setEditingActivity({
                      index: actIdx,
                      title: activity.title,
                      company: activity.company,
                      date: activity.date || CRM_TODAY_ISO,
                      time: activity.time,
                      icon: activity.icon,
                      tone: (activity.tone as 'blue' | 'amber' | 'green') || 'green',
                      status: activity.status || 'Pendiente',
                      notes: activity.notes || '',
                    })
                  }}
                  onToggleComplete={(actIdx) => {
                    const target = activityRecords[actIdx]
                    if (!target) return
                    const nextStatus: CrmActivityStatus =
                      target.status === 'Completada' ? 'Pendiente' : 'Completada'
                    const nextActivity: CrmActivity = { ...target, status: nextStatus }
                    setActivityRecords((prev) =>
                      prev.map((item, idx) => (idx === actIdx ? nextActivity : item))
                    )
                    void runApiSync(
                      updateActivityApi(nextActivity),
                      'Error al actualizar actividad'
                    )
                    toast.success(
                      nextStatus === 'Completada'
                        ? `Actividad “${target.title}” marcada como completada.`
                        : `Actividad “${target.title}” reabierta como pendiente.`,
                      nextStatus === 'Completada' ? 'Actividad completada' : 'Actividad reabierta'
                    )
                  }}
                  onExportAudit={(count, fileName) => {
                    appendAuditLog({
                      category: 'sales',
                      crudOperation: 'CREATE',
                      entityType: 'Actividades',
                      action: 'Exportación CSV de actividades',
                      detail: `${count} registros exportados en ${fileName} (UTF-8)`,
                      user: activeSessionProfile.name,
                      userId: activeActorUserId,
                    })
                  }}
                />
              ) : crmSection === 'Clientes' || crmSection === 'Proveedores' ? <>
                <div className="crm-section-heading"><div><div className="panel-kicker">DIRECTORIO COMERCIAL</div><h2>{crmSection}</h2><p>{crmSection === 'Clientes' ? 'Personas y empresas con una relación comercial en tu espacio.' : 'Empresas y contactos que suministran productos o servicios a tu organización.'}</p></div><div className="crm-section-heading-actions"><button type="button" className="button button-secondary" onClick={crmSection === 'Clientes' ? handleExportClientsCsv : handleExportVendorsCsv} title={`Exportar ${filteredDirectory.length} ${crmSection.toLowerCase()} visibles a archivo CSV UTF-8`}><Download size={14} /> Exportar CSV</button>{canCreateInSection('CRM', crmSection, activeSectionAccess, isFullAdmin, activeSessionProfile.isActive) && (<><button type="button" className="button button-secondary" onClick={() => setCsvImportModalEntity(crmSection === 'Clientes' ? 'clients' : 'vendors')}><Upload size={14} /> Importar CSV</button>{crmSection === 'Clientes' ? <button className="button button-primary" onClick={() => openCreate('client')}><Plus size={15} /> Nuevo cliente</button> : <button className="button button-primary" onClick={() => openCreate('supplier')}><Plus size={15} /> Nuevo proveedor</button>}</>)}<span className="demo-pill"><i /> DATOS DEMO</span></div></div>
                <div className="clients-toolbar">
                  <label className="clients-search">
                    <Search size={15} />
                    <input
                      aria-label={crmSection === 'Proveedores' ? 'Buscar proveedores' : 'Buscar clientes'}
                      value={clientQuery}
                      onChange={(event) => setClientQuery(event.target.value)}
                      placeholder={
                        crmSection === 'Proveedores'
                          ? `Buscar por código, proveedor, correo, teléfono, ciudad, ${countryProfile.taxId.shortLabel} o subsidiaria`
                          : `Buscar por código, nombre, empresa, correo, teléfono, ciudad o ${countryProfile.taxId.shortLabel}`
                      }
                    />
                    {clientQuery && (
                      <button
                        type="button"
                        className="clients-search-clear"
                        onClick={() => setClientQuery('')}
                        aria-label="Limpiar búsqueda"
                        title="Limpiar búsqueda"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </label>
                  <select
                    aria-label="Filtrar por estado"
                    value={clientStatus}
                    onChange={(event) => setClientStatus(event.target.value)}
                  >
                    <option value="Todos">Todos los estados</option>
                    <option value="Activo">Activo</option>
                    <option value="Prospecto">Prospecto</option>
                    <option value="Inactivo">Inactivo</option>
                  </select>
                  <select
                    aria-label={
                      crmSection === 'Proveedores'
                        ? 'Filtrar proveedores por país'
                        : 'Filtrar clientes por país'
                    }
                    value={activeDirectoryCountryFilter}
                    onChange={(event) => setActiveDirectoryCountryFilter(event.target.value)}
                  >
                    <option value="Todos">Todos los países</option>
                    {directoryCountryOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label} ({opt.count})
                      </option>
                    ))}
                  </select>
                  {crmSection === 'Proveedores' && subsidiaries.length > 0 && (
                    <select
                      aria-label="Filtrar proveedores por subsidiaria"
                      value={supplierSubsidiaryFilter}
                      onChange={(event) => setSupplierSubsidiaryFilter(event.target.value)}
                    >
                      <option value="Todos">Todas las subsidiarias</option>
                      {subsidiaries.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {sub.code} · {sub.name}
                        </option>
                      ))}
                      <option value="__unassigned__">Sin subsidiaria asignada</option>
                    </select>
                  )}
                  {hasActiveDirectoryFilters && (
                    <button
                      type="button"
                      className="clients-clear-btn"
                      onClick={resetDirectoryFilters}
                      title="Restablecer filtros de búsqueda"
                    >
                      <RotateCcw size={13} /> Limpiar filtros
                    </button>
                  )}
                </div>
                <div className="clients-summary">
                  <span>
                    <strong>{filteredDirectory.length}</strong> de {crmSection === 'Clientes' ? clientRecords.length : supplierRecords.length} registros visibles
                  </span>
                  <span>
                    {activeDirectoryCountryFilter !== 'Todos'
                      ? `País: ${directoryCountryOptions.find((o) => o.key === activeDirectoryCountryFilter)?.label || activeDirectoryCountryFilter}`
                      : 'Última actualización: hace unos momentos'}
                  </span>
                </div>
                <div className="clients-table-wrap"><table className="clients-table"><thead><tr><th>{crmSection === 'Clientes' ? 'CLIENTE / EMPRESA' : 'PROVEEDOR'}</th><th>CONTACTO</th><th>ESTADO</th><th>ÚLTIMA ACTIVIDAD</th><th style={{ textAlign: 'right' }}>ACCIONES</th></tr></thead><tbody>{filteredDirectory.map((client) => {
  const countryObj = findCountry(client.country)
  const rowEntityFields = getEntityCountryFields(client.country, countryProfile.code)
  const rowAddrFields = getEntityCountryFields(
    client.addresses?.[0]?.country || client.country,
    countryProfile.code
  )
  return (
    <tr key={client.email}>
      <td>
        <div className="company-cell">
          <div className={`company-avatar ${client.color}`}>{client.initials}</div>
          <div>
            <div className="emp-name-row">
              <strong>{client.company}</strong>
              {(crmSection === 'Clientes' ? client.clientCode : client.supplierCode) && (
                <span className="emp-code-pill">
                  {crmSection === 'Clientes' ? client.clientCode : client.supplierCode}
                </span>
              )}
            </div>
            <span>
              {client.name} {client.rfc ? `· ${rowEntityFields.taxIdShortLabel}: ${client.rfc}` : ''}
              {countryObj && (
                <>
                  {' · '}
                  <CountryFlag
                    code={countryObj.code}
                    className="d2-flag-icon"
                    style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: 4, width: 14, height: 10 }}
                  />
                  {countryObj.name}
                </>
              )}
            </span>
            {client.addresses && client.addresses.length > 0 && (
              <span className="client-address-snippet">
                <MapPin size={10} className="address-pin-icon" />
                <span>
                  {[
                    client.addresses[0].street,
                    client.addresses[0].colony
                      ? `${rowAddrFields.districtShortLabel} ${client.addresses[0].colony}`
                      : '',
                    client.addresses[0].city || client.addresses[0].state,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
                {client.addresses[0].isShipping && <span className="address-mini-tag shipping">Envío</span>}
                {client.addresses[0].isBilling && <span className="address-mini-tag billing">Facturación</span>}
                {client.addresses.length > 1 && <span className="address-more-tag">+{client.addresses.length - 1}</span>}
              </span>
            )}
            {crmSection === 'Proveedores' && (() => {
              const primarySub = subsidiaries.find((s) => s.id === client.subsidiaryId)
              const extraSubIds = (client.additionalSubsidiaryIds || []).filter(
                (id) => id !== client.subsidiaryId
              )
              const extraSubObjs = extraSubIds
                .map((id) => subsidiaries.find((s) => s.id === id))
                .filter((s): s is SubsidiaryRecord => Boolean(s))
              const tooltipParts = [
                primarySub
                  ? `Principal: ${primarySub.code} · ${primarySub.name} (${primarySub.country})`
                  : null,
                ...extraSubObjs.map((sub) => {
                  const ov = (client.subsidiaryAssignments || []).find(
                    (a) => a.subsidiaryId === sub.id
                  )
                  const details = [
                    ov?.currency,
                    ov?.paymentTerms,
                    ov?.localTaxId ? `ID ${ov.localTaxId}` : null,
                    ov?.notes,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                  return `Adicional: ${sub.code} · ${sub.name}${details ? ` (${details})` : ''}`
                }),
              ].filter(Boolean)
              return (
                <div
                  className="emp-sub-badges"
                  style={{ marginTop: 4 }}
                  title={tooltipParts.join(' | ') || 'Sin subsidiaria asignada'}
                >
                  {primarySub ? (
                    <span className="emp-sub-badge is-primary">
                      Principal: {primarySub.code}
                    </span>
                  ) : (
                    <span className="emp-sub-badge is-muted">Sin subsidiaria</span>
                  )}
                  {extraSubIds.length > 0 && (
                    <span className="emp-sub-badge is-extra">
                      +{extraSubIds.length}{' '}
                      {extraSubIds.length === 1 ? 'adicional' : 'adicionales'}
                    </span>
                  )}
                </div>
              )
            })()}
            {crmSection === 'Proveedores' && client.clabe && (
              <span className="client-address-snippet mono" style={{ marginTop: 2 }}>
                <span>{client.bankName || 'Banco'} · {rowEntityFields.bankRoutingShortLabel} {client.clabe}</span>
              </span>
            )}
          </div>
        </div>
      </td>
      <td><div className="client-contact"><span>{client.email}</span><small>{client.phone}</small></div></td>
      <td><span className={`client-status status-${client.status.toLowerCase()}`}><i />{client.status}</span></td>
      <td className="date-cell">{client.lastActivity}</td>
      <td style={{ textAlign: 'right' }}>
        <div className="emp-row-actions">
          <button
            type="button"
            className="button-icon-action"
            onClick={() =>
              setDetailDirectory({
                kind: crmSection === 'Proveedores' ? 'supplier' : 'client',
                record: client,
              })
            }
            title={`Ver ficha completa del ${crmSection === 'Proveedores' ? 'proveedor' : 'cliente'}`}
          >
            <Eye size={12} /> Ficha
          </button>
          {canEditInSection(
            'CRM',
            crmSection,
            activeSectionAccess,
            isFullAdmin,
            activeSessionProfile.isActive
          ) &&
            (crmSection === 'Proveedores' ? (
              <>
                <button
                  type="button"
                  className="button-icon-action"
                  onClick={() =>
                    setEditingDirectory({
                      kind: 'supplier',
                      originalEmail: client.email,
                      originalCompany: client.company,
                      record: JSON.parse(JSON.stringify(client)),
                    })
                  }
                  title="Editar datos del proveedor"
                >
                  <Edit3 size={12} /> Editar
                </button>
                <button
                  type="button"
                  className="button-icon-action"
                  onClick={() => setEditingSupplierBank(JSON.parse(JSON.stringify(client)))}
                  title="Configurar datos bancarios y packs EBP del proveedor"
                >
                  <Landmark size={12} /> Datos bancarios
                </button>
              </>
            ) : (
              <button
                type="button"
                className="button-icon-action"
                onClick={() =>
                  setEditingDirectory({
                    kind: 'client',
                    originalEmail: client.email,
                    originalCompany: client.company,
                    record: JSON.parse(JSON.stringify(client)),
                  })
                }
                title="Editar datos del cliente"
              >
                <Edit3 size={12} /> Editar
              </button>
            ))}
        </div>
      </td>
    </tr>
  )
})}</tbody></table>{filteredDirectory.length === 0 && <div className="clients-empty"><Users size={20} /><strong>No encontramos {crmSection.toLowerCase()}</strong><span>Prueba con otro término de búsqueda, estado o país.</span>{hasActiveDirectoryFilters && <button type="button" className="button button-secondary" onClick={resetDirectoryFilters} style={{ marginTop: 6 }}><RotateCcw size={13} /> Restablecer filtros</button>}</div>}</div>
              </> : (
                <div className="crm-overview-grid">
                  {canAccessSection('CRM', 'Clientes', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                    <article className="crm-overview-card crm-overview-highlight">
                      <span className="kpi-icon"><Users size={17} /></span>
                      <div>
                        <strong>{clientRecords.length}</strong>
                        <span>
                          Clientes y prospectos · {clientRecords.filter((c) => c.status === 'Activo').length} activos
                        </span>
                      </div>
                      <button className="text-link" onClick={() => navigateToCrmSection('Clientes')}>
                        Ver clientes <ArrowRight size={13} />
                      </button>
                    </article>
                  )}

                  {canAccessSection('CRM', 'Proveedores', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                    <article className="crm-overview-card">
                      <span className="kpi-icon icon-blue"><BriefcaseBusiness size={17} /></span>
                      <div>
                        <strong>{supplierRecords.length}</strong>
                        <span>
                          Proveedores registrados · {supplierRecords.filter((s) => Boolean(s.clabe)).length} con {countryProfile.bank.routingShortLabel} EBP
                        </span>
                      </div>
                      <button className="text-link" onClick={() => navigateToCrmSection('Proveedores')}>
                        Ver proveedores <ArrowRight size={13} />
                      </button>
                    </article>
                  )}

                  {canAccessSection('CRM', 'Empleados', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                    <article className="crm-overview-card">
                      <span className="kpi-icon icon-green"><Users size={17} /></span>
                      <div>
                        <strong>{employees.filter((e) => e.status === 'Activo').length}</strong>
                        <span>Empleados activos de {employees.length} registrados</span>
                      </div>
                      <button className="text-link" onClick={() => navigateToCrmSection('Empleados')}>
                        Ver empleados <ArrowRight size={13} />
                      </button>
                    </article>
                  )}

                  {canAccessSection('CRM', 'Nómina', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                    <article className="crm-overview-card">
                      <span className="kpi-icon icon-amber"><WalletCards size={17} /></span>
                      <div>
                        <strong>{payrollRuns.length}</strong>
                        <span>
                          Periodos de nómina · {money(payrollRuns.reduce((sum, r) => sum + r.totalNet, 0))} neto
                        </span>
                      </div>
                      <button className="text-link" onClick={() => navigateToCrmSection('Nómina')}>
                        Ver nómina <ArrowRight size={13} />
                      </button>
                    </article>
                  )}

                  {canAccessSection('CRM', 'Oportunidades', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                    <article className="crm-overview-card">
                      <span className="kpi-icon icon-lilac"><Target size={17} /></span>
                      <div>
                        <strong>{opportunityRecords.length}</strong>
                        <span>
                          Oportunidades abiertas · {money(opportunityRecords.reduce((sum, o) => sum + o.value, 0))}
                        </span>
                      </div>
                      <button className="text-link" onClick={() => navigateToCrmSection('Oportunidades')}>
                        Ver pipeline <ArrowRight size={13} />
                      </button>
                    </article>
                  )}

                  {canAccessSection('CRM', 'Actividades', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                    <article className="crm-overview-card">
                      <span className="kpi-icon icon-sand"><Clock3 size={17} /></span>
                      <div>
                        <strong>{activityRecords.length}</strong>
                        <span>Actividades programadas esta semana</span>
                      </div>
                      <button className="text-link" onClick={() => navigateToCrmSection('Actividades')}>
                        Ver agenda <ArrowRight size={13} />
                      </button>
                    </article>
                  )}
                </div>
              )}
            </section>
            )
          ) : activePage === 'Ventas' ? (
            isHydratingWorkspace ? (
              <ModulePageSkeleton variant="sales" title={t('module.sales.title')} tabsCount={6} />
            ) : (
            <section className="crm-page sales-page" aria-labelledby="sales-title">
              <div className="crm-heading">
                <div>
                  <div className="eyebrow"><span className="eyebrow-line" /> AES NEXUS · H2 PILOTO COMERCIAL</div>
                  <h1 id="sales-title">{t('module.sales.title')}</h1>
                  <p>{t('module.sales.subtitle')}</p>
                </div>
              </div>
              {notice && <div className="notice" role="status">{notice}<button aria-label={t('common.close')} onClick={() => setNotice('')}><X size={15} /></button></div>}
              <nav className="crm-tabs" aria-label="Secciones de Ventas">
                {canAccessSection('Ventas', 'Cotizaciones', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={salesSection === 'Cotizaciones' ? 'active' : ''}
                    onClick={() => navigateToSalesSection('Cotizaciones')}
                  >
                    {t('tabs.sales.quotes')} <span>{quotes.length}</span>
                  </button>
                )}
                {canAccessSection('Ventas', 'Pedidos', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={salesSection === 'Pedidos' ? 'active' : ''}
                    onClick={() => navigateToSalesSection('Pedidos')}
                  >
                    {t('tabs.sales.orders')} <span>{orders.length}</span>
                  </button>
                )}
                {canAccessSection('Ventas', 'Facturas', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={salesSection === 'Facturas' ? 'active' : ''}
                    onClick={() => navigateToSalesSection('Facturas')}
                  >
                    {t('tabs.sales.invoices')} <span>{receivables.length}</span>
                  </button>
                )}
                {canAccessSection('Ventas', 'Devoluciones', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={salesSection === 'Devoluciones' ? 'active' : ''}
                    onClick={() => navigateToSalesSection('Devoluciones')}
                  >
                    {t('tabs.sales.returns')} <span>{customerReturns.length}</span>
                  </button>
                )}
                {canAccessSection('Ventas', 'Resumen', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={salesSection === 'Resumen' ? 'active' : ''}
                    onClick={() => navigateToSalesSection('Resumen')}
                  >
                    {t('tabs.sales.summary')}
                  </button>
                )}
              </nav>

              {salesSection === 'Cotizaciones' ? (
                <QuotesSection
                  quotes={quotes}
                  products={syncedProducts.filter((p) => p.availableForSale !== false)}
                  onUpdateQuotes={handleUpdateQuotesSynced}
                  onConvertToOrder={handleConvertToOrder}
                  onDeleteQuote={
                    canDeleteInSection(
                      'Ventas',
                      'Cotizaciones',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (quoteId) => {
                          const target = quotes.find((q) => q.id === quoteId)
                          setQuotes((prev) => prev.filter((q) => q.id !== quoteId))
                          void runApiSync(deleteQuoteApi(quoteId), 'Error al eliminar cotización')
                          if (target) {
                            appendAuditLog({
                              category: 'sales',
                              action: 'Eliminación de cotización',
                              detail: `${target.folio} · ${target.clientCompany}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Cotización ${target.folio} eliminada.`)
                            toast.info(`La cotización ${target.folio} fue eliminada.`, 'Cotización eliminada')
                          }
                        }
                      : undefined
                  }
                  clientNames={clientRecords.map((c, idx) => ({
                    id: `cli_${idx}_${c.company.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
                    name: c.name,
                    company: c.company,
                    email: c.email,
                    address: c.addresses?.[0]
                      ? `${c.addresses[0].street || ''}, ${c.addresses[0].city || ''}`
                      : undefined,
                  }))}
                />
              ) : salesSection === 'Pedidos' ? (
                <OrdersSection
                  orders={orders}
                  products={syncedProducts.filter((p) => p.availableForSale !== false)}
                  onUpdateOrders={handleUpdateOrdersSynced}
                  onCreateOrder={handleCreateSalesOrder}
                  bankAccounts={bankAccounts}
                  defaultCurrency={activeCurrency || countryProfile.defaultCurrency}
                  onDeleteOrder={
                    canDeleteInSection(
                      'Ventas',
                      'Pedidos',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (orderId) => {
                          const target = orders.find((o) => o.id === orderId)
                          setOrders((prev) => prev.filter((o) => o.id !== orderId))
                          void runApiSync(deleteOrderApi(orderId), 'Error al eliminar pedido')
                          if (target) {
                            appendAuditLog({
                              category: 'sales',
                              action: 'Eliminación de pedido de venta',
                              detail: `${target.folio} · ${target.clientCompany}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Pedido ${target.folio} eliminado.`)
                            toast.info(`El pedido ${target.folio} fue eliminado.`, 'Pedido eliminado')
                          }
                        }
                      : undefined
                  }
                  receivables={receivables}
                  onInvoiceOrder={(ord) => {
                    setPresetOrderToInvoice(ord)
                    navigateToSalesSection('Facturas')
                  }}
                  onViewInvoice={(inv) => {
                    setPresetInvoiceIdToView(inv.id)
                    navigateToSalesSection('Facturas')
                  }}
                  presetOrderFolioToView={presetOrderFolioToView}
                  onClearPresetOrderView={() => setPresetOrderFolioToView(null)}
                  clientNames={clientRecords.map((c, idx) => ({
                    id: `cli_${idx}_${c.company.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
                    name: c.name,
                    company: c.company,
                    email: c.email,
                    address: c.addresses?.[0]
                      ? `${c.addresses[0].street || ''}, ${c.addresses[0].city || ''}`
                      : undefined,
                    paymentTerms: c.paymentTerms,
                  }))}
                />
              ) : salesSection === 'Facturas' ? (
                <SalesInvoices
                  receivables={receivables}
                  orders={orders}
                  products={syncedProducts.filter((p) => p.availableForSale !== false)}
                  clientsList={clientRecords.map((c) => ({
                    company: c.company,
                    name: c.name,
                    email: c.email,
                    rfc: c.rfc,
                    paymentTerms: c.paymentTerms,
                    currency: c.currency,
                  }))}
                  bankAccounts={bankAccounts}
                  presetOrderToInvoice={presetOrderToInvoice}
                  onClearPresetOrder={() => setPresetOrderToInvoice(null)}
                  presetInvoiceIdToView={presetInvoiceIdToView}
                  onClearPresetInvoiceView={() => setPresetInvoiceIdToView(null)}
                  onCreateInvoice={handleCreateSalesInvoice}
                  onDeleteInvoice={
                    canDeleteInSection(
                      'Ventas',
                      'Facturas',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (invoiceId) => {
                          const target = receivables.find((r) => r.id === invoiceId)
                          setReceivables((prev) => prev.filter((r) => r.id !== invoiceId))
                          void runApiSync(deleteSalesInvoiceApi(invoiceId), 'Error al eliminar factura')
                          if (target) {
                            setOrders((prevOrders) =>
                              prevOrders.map((ord) => ({
                                ...ord,
                                invoiceIds: ord.invoiceIds?.filter((id) => id !== target.id),
                                invoiceFolios: ord.invoiceFolios?.filter((f) => f !== target.folio),
                              }))
                            )
                            appendAuditLog({
                              category: 'sales',
                              action: 'Eliminación de factura de venta',
                              detail: `${target.folio} · ${target.clientCompany}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Factura ${target.folio} eliminada.`)
                            toast.info(`Factura ${target.folio} eliminada.`, 'Factura eliminada')
                          }
                        }
                      : undefined
                  }
                  onNavigateToFinanceReceivables={() => navigateToFinanceSection('Cobros')}
                  onNavigateToOrder={(orderFolio) => {
                    setPresetOrderFolioToView(orderFolio)
                    navigateToSalesSection('Pedidos')
                  }}
                />
              ) : salesSection === 'Devoluciones' ? (
                <SalesReturnsSection
                  returns={customerReturns}
                  orders={orders}
                  receivables={receivables}
                  warehouses={warehouses}
                  catalogProducts={syncedProducts
                    .filter((p) => p.availableForSale !== false)
                    .map((p) => ({
                      id: p.id,
                      sku: p.sku,
                      name: p.name,
                      price: p.unitPrice ?? 0,
                      taxRate: p.taxRate,
                      unitOfMeasure: p.unitOfMeasure,
                    }))}
                  currentUserName={activeSessionProfile.name}
                  userRoleIds={activeSessionProfile.roles}
                  isFullAdmin={isFullAdmin}
                  workflowConfig={returnWorkflows.customer}
                  canCreate={canCreateInSection(
                    'Ventas',
                    'Devoluciones',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )}
                  canEdit={canEditInSection(
                    'Ventas',
                    'Devoluciones',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )}
                  onCreateReturn={handleCreateCustomerReturn}
                  onAdvanceReturnStatus={handleAdvanceCustomerReturn}
                  onRequestApproval={handleRequestCustomerReturnApproval}
                  onApproveTransition={handleApproveCustomerReturnTransition}
                  onRejectApproval={handleRejectCustomerReturnApproval}
                  onUpdateReturnNotes={handleUpdateCustomerReturnDetails}
                  onDeleteReturn={
                    canDeleteInSection(
                      'Ventas',
                      'Devoluciones',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? handleDeleteCustomerReturn
                      : undefined
                  }
                  onNavigateFinanceReceivables={() => navigateToFinanceSection('Cobros')}
                  onNavigateOperationsInventory={() => navigateToOperationsSection('Inventario')}
                  onConfigureWorkflow={
                    canAccessSection(
                      'Administración',
                      'Flujos de devoluciones',
                      activeCapabilities,
                      isFullAdmin,
                      activeSessionProfile.isActive,
                      activeSectionAccess
                    )
                      ? () => navigateToAdminSection('Flujos de devoluciones')
                      : undefined
                  }
                />
              ) : (
                <SalesOverview
                  quotes={quotes}
                  orders={orders}
                  receivables={receivables}
                  products={syncedProducts.filter((p) => p.availableForSale !== false)}
                  onNavigateSection={(sec) => navigateToSalesSection(sec)}
                  onNavigateToCatalog={
                    canAccessSection(
                      'Operaciones',
                      'Catálogo',
                      activeCapabilities,
                      isFullAdmin,
                      activeSessionProfile.isActive,
                      activeSectionAccess
                    )
                      ? () => navigateToOperationsSection('Catálogo')
                      : undefined
                  }
                  onOpenNewQuote={() => navigateToSalesSection('Cotizaciones')}
                  onOpenNewOrder={() => navigateToSalesSection('Pedidos')}
                />
              )}
            </section>
            )
          ) : activePage === 'Compras' ? (
            isHydratingWorkspace ? (
              <ModulePageSkeleton variant="purchases" title={t('module.purchases.title')} tabsCount={6} />
            ) : (
            <section className="crm-page sales-page" aria-labelledby="purchases-title">
              <div className="crm-heading">
                <div>
                  <div className="eyebrow"><span className="eyebrow-line" /> AES NEXUS · COMPRAS Y ABASTECIMIENTO</div>
                  <h1 id="purchases-title">{t('module.purchases.title')}</h1>
                  <p>{t('module.purchases.subtitle')}</p>
                </div>
              </div>

              <section className="purchases-top-kpi-strip" aria-label="Indicadores clave de compras">
                {(() => {
                  const canGoOrders = canAccessSection('Compras', 'Órdenes de compra', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess)
                  const canGoInvoices = canAccessSection('Compras', 'Facturas', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess)
                  const canGoReceptions = canAccessSection('Compras', 'Recepciones', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess)

                  const OrderWrap = canGoOrders ? 'button' : 'div'
                  const InvoiceWrap = canGoInvoices ? 'button' : 'div'
                  const ReceptionWrap = canGoReceptions ? 'button' : 'div'

                  return (
                    <>
                      <OrderWrap
                        {...(canGoOrders
                          ? {
                              type: 'button' as const,
                              onClick: () => navigateToPurchasesSection('Órdenes de compra'),
                            }
                          : {})}
                        className={`purchases-top-kpi-item ${canGoOrders ? 'is-interactive' : ''}`}
                      >
                        <div className="purchases-top-kpi-head">
                          <span>Órdenes del mes actual</span>
                          <ShoppingCart size={14} className="purchases-top-kpi-icon" aria-hidden="true" />
                        </div>
                        <div className="purchases-top-kpi-value tabular-nums">
                          {purchasesTopKpis.monthlyOrdersCount}{' '}
                          <small>{purchasesTopKpis.monthlyOrdersCount === 1 ? 'orden' : 'órdenes'}</small>
                        </div>
                        <div className="purchases-top-kpi-sub tabular-nums">
                          <span>{purchasesTopKpis.monthLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>{money(purchasesTopKpis.monthlyOrdersTotal)} comprometido</span>
                        </div>
                      </OrderWrap>

                      <InvoiceWrap
                        {...(canGoInvoices
                          ? {
                              type: 'button' as const,
                              onClick: () => navigateToPurchasesSection('Facturas'),
                            }
                          : {})}
                        className={`purchases-top-kpi-item ${canGoInvoices ? 'is-interactive' : ''}`}
                      >
                        <div className="purchases-top-kpi-head">
                          <span>Valor en facturas recibidas</span>
                          <Receipt size={14} className="purchases-top-kpi-icon" aria-hidden="true" />
                        </div>
                        <div className="purchases-top-kpi-value tabular-nums">
                          {money(purchasesTopKpis.receivedInvoicesTotal)}
                        </div>
                        <div className="purchases-top-kpi-sub tabular-nums">
                          <span>
                            {purchasesTopKpis.receivedInvoicesCount}{' '}
                            {purchasesTopKpis.receivedInvoicesCount === 1 ? 'factura' : 'facturas'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Saldo {money(purchasesTopKpis.receivedInvoicesPending)}</span>
                        </div>
                      </InvoiceWrap>

                      <ReceptionWrap
                        {...(canGoReceptions
                          ? {
                              type: 'button' as const,
                              onClick: () => navigateToPurchasesSection('Recepciones'),
                            }
                          : {})}
                        className={`purchases-top-kpi-item ${canGoReceptions ? 'is-interactive' : ''} ${
                          purchasesTopKpis.pendingDeliveryCount > 0 ? 'has-pending' : ''
                        }`}
                      >
                        <div className="purchases-top-kpi-head">
                          <span>Órdenes con entregas pendientes</span>
                          <Truck size={14} className="purchases-top-kpi-icon" aria-hidden="true" />
                        </div>
                        <div className="purchases-top-kpi-value tabular-nums">
                          {purchasesTopKpis.pendingDeliveryCount}{' '}
                          <small>{purchasesTopKpis.pendingDeliveryCount === 1 ? 'orden' : 'órdenes'}</small>
                        </div>
                        <div className="purchases-top-kpi-sub tabular-nums">
                          <span>
                            {purchasesTopKpis.pendingDeliveryCount > 0
                              ? `${purchasesTopKpis.pendingDeliveryUnits} u. por recibir`
                              : 'Todas entregadas'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {purchasesTopKpis.pendingDeliveryCount > 0 ? 'En tránsito / andén' : 'Al día'}
                          </span>
                        </div>
                      </ReceptionWrap>
                    </>
                  )
                })()}
              </section>

              <nav className="crm-tabs" aria-label="Secciones de Compras">
                {canAccessSection('Compras', 'Resumen', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={purchasesSection === 'Resumen' ? 'active' : ''}
                    onClick={() => navigateToPurchasesSection('Resumen')}
                  >
                    {t('tabs.purchases.summary')}
                  </button>
                )}
                {canAccessSection('Compras', 'Requisiciones', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={purchasesSection === 'Requisiciones' ? 'active' : ''}
                    onClick={() => navigateToPurchasesSection('Requisiciones')}
                  >
                    {t('tabs.purchases.requisitions')} <span>{requisitions.length}</span>
                  </button>
                )}
                {canAccessSection('Compras', 'Órdenes de compra', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={purchasesSection === 'Órdenes de compra' ? 'active' : ''}
                    onClick={() => navigateToPurchasesSection('Órdenes de compra')}
                  >
                    {t('tabs.purchases.orders')} <span>{purchaseOrders.length}</span>
                  </button>
                )}
                {canAccessSection('Compras', 'Recepciones', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={purchasesSection === 'Recepciones' ? 'active' : ''}
                    onClick={() => navigateToPurchasesSection('Recepciones')}
                  >
                    {t('tabs.purchases.receptions')} <span>{purchaseOrders.filter((po) => po.status === 'Emitida' || po.status === 'Recepción parcial').length}</span>
                  </button>
                )}
                {canAccessSection('Compras', 'Facturas', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={purchasesSection === 'Facturas' ? 'active' : ''}
                    onClick={() => navigateToPurchasesSection('Facturas')}
                  >
                    {t('tabs.purchases.invoices')} <span>{payables.length}</span>
                  </button>
                )}
                {canAccessSection('Compras', 'Devoluciones', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={purchasesSection === 'Devoluciones' ? 'active' : ''}
                    onClick={() => navigateToPurchasesSection('Devoluciones')}
                  >
                    {t('tabs.purchases.returns')} <span>{supplierReturns.length}</span>
                  </button>
                )}
              </nav>

              {purchasesSection === 'Requisiciones' ? (
                <PurchasesRequisitions
                  requisitions={requisitions}
                  warehouses={warehouses}
                  inventory={effectiveInventory}
                  catalogProducts={syncedProducts
                    .filter((p) => p.availableForPurchase !== false)
                    .map((p) => ({
                      id: p.id,
                      sku: p.sku,
                      name: p.name,
                      cost: p.cost ?? 0,
                      unitOfMeasure: p.unitOfMeasure,
                    }))}
                  suppliers={supplierRecords.map((s) => ({
                    name: s.name,
                    company: s.company,
                    email: s.email,
                  }))}
                  departments={departments.map((d) => d.name)}
                  currentUserName={activeSessionProfile.name}
                  canApprovePurchases={
                    isFullAdmin ||
                    (activeCapabilities.has('approvePurchases') &&
                      canEditInSection(
                        'Compras',
                        'Requisiciones',
                        activeSectionAccess,
                        isFullAdmin,
                        activeSessionProfile.isActive
                      ))
                  }
                  onCreateRequisition={handleCreateRequisition}
                  onUpdateRequisitionStatus={handleUpdateRequisitionStatus}
                  onConvertToPurchaseOrder={handleConvertRequisitionToPo}
                  onDeleteRequisition={
                    canDeleteInSection(
                      'Compras',
                      'Requisiciones',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (reqId) => {
                          const target = requisitions.find((r) => r.id === reqId)
                          setRequisitions((prev) => prev.filter((r) => r.id !== reqId))
                          void runApiSync(deleteRequisitionApi(reqId), 'Error al eliminar requisición')
                          if (target) {
                            appendAuditLog({
                              category: 'inventory',
                              action: 'Eliminación de requisición de compra',
                              detail: `${target.folio} · ${target.department}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Requisición ${target.folio} eliminada.`)
                            toast.info(`Requisición ${target.folio} eliminada.`, 'Requisición eliminada')
                          }
                        }
                      : undefined
                  }
                  onNavigateToOrder={() => navigateToPurchasesSection('Órdenes de compra')}
                />
              ) : purchasesSection === 'Órdenes de compra' ? (
                <OperationsPurchases
                  purchaseOrders={purchaseOrders}
                  warehouses={warehouses}
                  suppliers={supplierRecords.map((s) => ({
                    name: s.name,
                    company: s.company,
                    email: s.email,
                  }))}
                  catalogProducts={syncedProducts
                    .filter((p) => p.availableForPurchase !== false)
                    .map((p) => ({
                      id: p.id,
                      sku: p.sku,
                      name: p.name,
                      cost: p.cost ?? 0,
                      unitOfMeasure: p.unitOfMeasure,
                    }))}
                  onUpdatePurchaseOrders={handleUpdatePurchaseOrdersSynced}
                  onUpdateInventory={handleUpdateInventorySynced}
                  inventory={inventory}
                  onAddMovement={handleAddMovement}
                  movementsCount={movements.length}
                  payables={payables}
                  onRegisterSupplierBillFromPO={handleRegisterSupplierBillFromPO}
                  onDeletePurchaseOrder={
                    canDeleteInSection(
                      'Compras',
                      'Órdenes de compra',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (poId) => {
                          const target = purchaseOrders.find((po) => po.id === poId)
                          setPurchaseOrders((prev) => prev.filter((po) => po.id !== poId))
                          void runApiSync(deletePurchaseOrderApi(poId), 'Error al eliminar orden de compra')
                          if (target) {
                            appendAuditLog({
                              category: 'inventory',
                              action: 'Eliminación de orden de compra',
                              detail: `${target.folio} · ${target.supplierCompany}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Orden de compra ${target.folio} eliminada.`)
                            toast.info(`Orden de compra ${target.folio} eliminada.`, 'Orden eliminada')
                          }
                        }
                      : undefined
                  }
                  canApprovePurchases={
                    isFullAdmin ||
                    (activeCapabilities.has('approvePurchases') &&
                      canEditInSection(
                        'Compras',
                        'Órdenes de compra',
                        activeSectionAccess,
                        isFullAdmin,
                        activeSessionProfile.isActive
                      ))
                  }
                />
              ) : purchasesSection === 'Recepciones' ? (
                <PurchasesReceptions
                  purchaseOrders={purchaseOrders}
                  inventory={inventory}
                  movements={movements}
                  canReceiveGoods={
                    isFullAdmin ||
                    (activeCapabilities.has('receiveGoods') &&
                      canEditInSection(
                        'Compras',
                        'Recepciones',
                        activeSectionAccess,
                        isFullAdmin,
                        activeSessionProfile.isActive
                      ))
                  }
                  onUpdatePurchaseOrders={handleUpdatePurchaseOrdersSynced}
                  onUpdateInventory={handleUpdateInventorySynced}
                  onAddMovement={handleAddMovement}
                />
              ) : purchasesSection === 'Facturas' ? (
                <PurchasesInvoices
                  payables={payables}
                  purchaseOrders={purchaseOrders}
                  suppliers={supplierRecords.map((s) => ({
                    name: s.name,
                    company: s.company,
                    email: s.email,
                  }))}
                  onCreateSupplierBill={handleCreateSupplierBill}
                  onDeleteSupplierBill={
                    canDeleteInSection(
                      'Compras',
                      'Facturas',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (billId) => {
                          const target = payables.find((b) => b.id === billId)
                          setPayables((prev) => prev.filter((b) => b.id !== billId))
                          void runApiSync(deleteSupplierBillApi(billId), 'Error al eliminar factura CxP')
                          if (target) {
                            appendAuditLog({
                              category: 'finance',
                              action: 'Eliminación de factura de proveedor (CxP)',
                              detail: `${target.folio} · ${target.supplierCompany}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Factura de proveedor ${target.folio} eliminada.`)
                            toast.info(`Factura ${target.folio} eliminada.`, 'Factura eliminada')
                          }
                        }
                      : undefined
                  }
                  onNavigateToFinancePayables={() => navigateToFinanceSection('Pagos')}
                  onOpenEbpBatchFromBills={openEbpWizardForVendorBills}
                />
              ) : purchasesSection === 'Devoluciones' ? (
                <PurchasesReturnsSection
                  returns={supplierReturns}
                  purchaseOrders={purchaseOrders}
                  payables={payables}
                  warehouses={warehouses}
                  catalogProducts={syncedProducts
                    .filter((p) => p.availableForPurchase !== false)
                    .map((p) => ({
                      id: p.id,
                      sku: p.sku,
                      name: p.name,
                      cost: p.cost ?? 0,
                      unitOfMeasure: p.unitOfMeasure,
                    }))}
                  currentUserName={activeSessionProfile.name}
                  userRoleIds={activeSessionProfile.roles}
                  isFullAdmin={isFullAdmin}
                  workflowConfig={returnWorkflows.supplier}
                  canCreate={canCreateInSection(
                    'Compras',
                    'Devoluciones',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )}
                  canEdit={canEditInSection(
                    'Compras',
                    'Devoluciones',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )}
                  onCreateReturn={handleCreateSupplierReturn}
                  onAdvanceReturnStatus={handleAdvanceSupplierReturn}
                  onRequestApproval={handleRequestSupplierReturnApproval}
                  onApproveTransition={handleApproveSupplierReturnTransition}
                  onRejectApproval={handleRejectSupplierReturnApproval}
                  onUpdateReturnDetails={handleUpdateSupplierReturnDetails}
                  onDeleteReturn={
                    canDeleteInSection(
                      'Compras',
                      'Devoluciones',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? handleDeleteSupplierReturn
                      : undefined
                  }
                  onNavigateFinancePayables={() => navigateToFinanceSection('Pagos')}
                  onNavigatePurchaseOrders={() => navigateToPurchasesSection('Órdenes de compra')}
                  onConfigureWorkflow={
                    canAccessSection(
                      'Administración',
                      'Flujos de devoluciones',
                      activeCapabilities,
                      isFullAdmin,
                      activeSessionProfile.isActive,
                      activeSectionAccess
                    )
                      ? () => navigateToAdminSection('Flujos de devoluciones')
                      : undefined
                  }
                />
              ) : (
                <PurchasesOverview
                  requisitions={requisitions}
                  purchaseOrders={purchaseOrders}
                  inventory={effectiveInventory}
                  payables={payables}
                  departments={departments.filter((d) => d.active).map((d) => d.name)}
                  onNavigateSection={(sec) => navigateToPurchasesSection(sec)}
                  onQuickReplenishFromStock={() => navigateToPurchasesSection('Requisiciones')}
                  onNavigateFinancePayables={() => navigateToFinanceSection('Pagos')}
                />
              )}
            </section>
            )
          ) : activePage === 'Operaciones' ? (
            isHydratingWorkspace ? (
              <ModulePageSkeleton variant="operations" title={t('module.operations.title')} tabsCount={5} />
            ) : (
            <section className="sales-page" aria-labelledby="operations-title">
              <div className="crm-heading">
                <div>
                  <div className="eyebrow"><span className="eyebrow-line" /> AES NEXUS · OPERACIONES Y LOGÍSTICA</div>
                  <h1 id="operations-title">{t('module.operations.title')}</h1>
                  <p>{t('module.operations.subtitle')}</p>
                </div>
              </div>

              <nav className="crm-tabs" aria-label="Secciones de Operaciones">
                {canAccessSection('Operaciones', 'Catálogo', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={operationsSection === 'Catálogo' ? 'active' : ''}
                    onClick={() => navigateToOperationsSection('Catálogo')}
                  >
                    {t('tabs.ops.catalog')} <span>{syncedProducts.length}</span>
                  </button>
                )}
                {canAccessSection('Operaciones', 'Inventario', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={operationsSection === 'Inventario' ? 'active' : ''}
                    onClick={() => navigateToOperationsSection('Inventario')}
                  >
                    {t('tabs.ops.inventory')} <span>{inventory.length}</span>
                  </button>
                )}
                {canAccessSection('Operaciones', 'Traslados', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={operationsSection === 'Traslados' ? 'active' : ''}
                    onClick={() => navigateToOperationsSection('Traslados')}
                  >
                    {t('tabs.ops.transfers')} <span>{transfers.length}</span>
                  </button>
                )}
                {canAccessSection('Operaciones', 'Compras', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={operationsSection === 'Compras' ? 'active' : ''}
                    onClick={() => navigateToOperationsSection('Compras')}
                  >
                    {t('tabs.ops.purchases')} <span>{purchaseOrders.length}</span>
                  </button>
                )}
                {canAccessSection('Operaciones', 'Entregas', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={operationsSection === 'Entregas' ? 'active' : ''}
                    onClick={() => navigateToOperationsSection('Entregas')}
                  >
                    {t('tabs.ops.deliveries')} <span>{shipments.length}</span>
                  </button>
                )}
                {canAccessSection('Operaciones', 'Resumen', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={operationsSection === 'Resumen' ? 'active' : ''}
                    onClick={() => navigateToOperationsSection('Resumen')}
                  >
                    {t('tabs.ops.summary')}
                  </button>
                )}
              </nav>

              {operationsSection === 'Inventario' ? (
                <OperationsInventory
                  warehouses={warehouses}
                  inventory={inventory}
                  products={syncedProducts}
                  transfers={transfers}
                  movements={movements}
                  categoryThresholds={categoryStockThresholds}
                  productCategoryMap={productCategoryMap}
                  initialSearchQuery={presetInventorySearchSku}
                  onClearInitialSearch={() => setPresetInventorySearchSku('')}
                  onOpenCategoryThresholds={
                    canAccessSection(
                      'Configuración',
                      'Umbrales de stock',
                      activeCapabilities,
                      isFullAdmin,
                      activeSessionProfile.isActive,
                      activeSectionAccess
                    )
                      ? () => navigateToSettingSection('Umbrales de stock')
                      : undefined
                  }
                  onNavigateToCatalog={
                    canAccessSection(
                      'Operaciones',
                      'Catálogo',
                      activeCapabilities,
                      isFullAdmin,
                      activeSessionProfile.isActive,
                      activeSectionAccess
                    )
                      ? (sku) => {
                          if (sku) setPresetCatalogSearchSku(sku)
                          navigateToOperationsSection('Catálogo')
                        }
                      : undefined
                  }
                  onUpdateInventory={handleUpdateInventorySynced}
                  onUpdateTransfers={handleUpdateTransfersSynced}
                  onAddMovement={handleAddMovement}
                  onImportCsv={
                    canCreateInSection(
                      'Operaciones',
                      'Inventario',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? () => setCsvImportModalEntity('inventory')
                      : undefined
                  }
                  onDeleteInventoryItem={
                    canDeleteInSection(
                      'Operaciones',
                      'Inventario',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (itemId) => {
                          const target = inventory.find((it) => it.id === itemId)
                          handleUpdateInventorySynced((prev) => prev.filter((it) => it.id !== itemId))
                          void runApiSync(deleteInventoryItemApi(itemId), 'Error al eliminar inventario')
                          if (target) {
                            appendAuditLog({
                              category: 'inventory',
                              action: 'Eliminación de registro de inventario',
                              detail: `${target.sku} · ${target.name} (${target.warehouseName})`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Registro ${target.sku} eliminado de ${target.warehouseName}.`)
                            toast.info(`Registro ${target.sku} eliminado de ${target.warehouseName}.`, 'Inventario eliminado')
                          }
                        }
                      : undefined
                  }
                  onDeleteTransfer={
                    canDeleteInSection(
                      'Operaciones',
                      'Traslados',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (transferId) => {
                          const target = transfers.find((t) => t.id === transferId)
                          setTransfers((prev) => prev.filter((t) => t.id !== transferId))
                          void runApiSync(deleteTransferApi(transferId), 'Error al eliminar traslado')
                          if (target) {
                            appendAuditLog({
                              category: 'inventory',
                              action: 'Eliminación de traslado entre almacenes',
                              detail: `${target.folio} · ${target.sourceWarehouseName} → ${target.targetWarehouseName}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Traslado ${target.folio} eliminado.`)
                            toast.info(`Traslado ${target.folio} eliminado.`, 'Traslado eliminado')
                          }
                        }
                      : undefined
                  }
                  onStartTransfer={(item) => {
                    if (item) setPresetTransferItem(item)
                    navigateToOperationsSection('Traslados')
                  }}
                />
              ) : operationsSection === 'Catálogo' ? (
                <ProductsAndServices
                  items={syncedProducts}
                  inventory={effectiveInventory}
                  warehouses={warehouses}
                  initialSearchQuery={presetCatalogSearchSku}
                  onClearInitialSearch={() => setPresetCatalogSearchSku('')}
                  canCreate={canCreateInSection(
                    'Operaciones',
                    'Catálogo',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )}
                  canEdit={canEditInSection(
                    'Operaciones',
                    'Catálogo',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )}
                  canDelete={canDeleteInSection(
                    'Operaciones',
                    'Catálogo',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )}
                  onCreateItem={handleCreateCatalogItem}
                  onUpdateItem={handleUpdateCatalogItem}
                  onDuplicateItem={handleDuplicateCatalogItem}
                  onToggleStatus={handleToggleCatalogStatus}
                  onDeleteItem={handleDeleteCatalogItem}
                  onImportCsv={
                    canCreateInSection(
                      'Operaciones',
                      'Catálogo',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? () => setCsvImportModalEntity('products')
                      : undefined
                  }
                  onNavigateToInventory={(sku) => {
                    if (sku) setPresetInventorySearchSku(sku)
                    navigateToOperationsSection('Inventario')
                  }}
                />
              ) : operationsSection === 'Traslados' ? (
                <OperationsTransfers
                  warehouses={warehouses}
                  inventory={inventory}
                  transfers={transfers}
                  movementsCount={movements.length}
                  presetItem={presetTransferItem}
                  onClearPresetItem={() => setPresetTransferItem(null)}
                  onUpdateInventory={handleUpdateInventorySynced}
                  onUpdateTransfers={handleUpdateTransfersSynced}
                  onAddMovement={handleAddMovement}
                  onDeleteTransfer={
                    canDeleteInSection(
                      'Operaciones',
                      'Traslados',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (transferId) => {
                          const target = transfers.find((t) => t.id === transferId)
                          setTransfers((prev) => prev.filter((t) => t.id !== transferId))
                          void runApiSync(deleteTransferApi(transferId), 'Error al eliminar traslado')
                          if (target) {
                            appendAuditLog({
                              category: 'inventory',
                              action: 'Eliminación de traslado entre almacenes',
                              detail: `${target.folio} · ${target.sourceWarehouseName} → ${target.targetWarehouseName}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Traslado ${target.folio} eliminado.`)
                            toast.info(`Traslado ${target.folio} eliminado.`, 'Traslado eliminado')
                          }
                        }
                      : undefined
                  }
                />
              ) : operationsSection === 'Compras' ? (
                <OperationsPurchases
                  purchaseOrders={purchaseOrders}
                  warehouses={warehouses}
                  suppliers={supplierRecords.map((s) => ({
                    name: s.name,
                    company: s.company,
                    email: s.email,
                  }))}
                  catalogProducts={syncedProducts
                    .filter((p) => p.availableForPurchase !== false)
                    .map((p) => ({
                      id: p.id,
                      sku: p.sku,
                      name: p.name,
                      cost: p.cost ?? 0,
                      unitOfMeasure: p.unitOfMeasure,
                    }))}
                  onUpdatePurchaseOrders={handleUpdatePurchaseOrdersSynced}
                  onUpdateInventory={handleUpdateInventorySynced}
                  inventory={inventory}
                  onAddMovement={handleAddMovement}
                  movementsCount={movements.length}
                  payables={payables}
                  onRegisterSupplierBillFromPO={handleRegisterSupplierBillFromPO}
                  onOpenFullPurchasesModule={() => navigateToPurchasesSection('Resumen')}
                  onDeletePurchaseOrder={
                    canDeleteInSection(
                      'Operaciones',
                      'Compras',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (poId) => {
                          const target = purchaseOrders.find((po) => po.id === poId)
                          setPurchaseOrders((prev) => prev.filter((po) => po.id !== poId))
                          void runApiSync(deletePurchaseOrderApi(poId), 'Error al eliminar orden de compra')
                          if (target) {
                            appendAuditLog({
                              category: 'inventory',
                              action: 'Eliminación de orden de compra',
                              detail: `${target.folio} · ${target.supplierCompany}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Orden de compra ${target.folio} eliminada.`)
                            toast.info(`Orden de compra ${target.folio} eliminada.`, 'Orden eliminada')
                          }
                        }
                      : undefined
                  }
                  canApprovePurchases={
                    isFullAdmin ||
                    (activeCapabilities.has('approvePurchases') &&
                      canEditInSection(
                        'Operaciones',
                        'Compras',
                        activeSectionAccess,
                        isFullAdmin,
                        activeSessionProfile.isActive
                      ))
                  }
                />
              ) : operationsSection === 'Entregas' ? (
                <OperationsDeliveries
                  shipments={shipments}
                  onUpdateShipments={handleUpdateShipmentsSynced}
                  onDeleteShipment={
                    canDeleteInSection(
                      'Operaciones',
                      'Entregas',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (shipmentId) => {
                          const target = shipments.find((s) => s.id === shipmentId)
                          setShipments((prev) => prev.filter((s) => s.id !== shipmentId))
                          void runApiSync(deleteShipmentApi(shipmentId), 'Error al eliminar envío')
                          if (target) {
                            appendAuditLog({
                              category: 'inventory',
                              action: 'Eliminación de despacho y entrega',
                              detail: `${target.folio} · ${target.clientCompany}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Despacho ${target.folio} eliminado.`)
                            toast.info(`Despacho ${target.folio} eliminado.`, 'Despacho eliminado')
                          }
                        }
                      : undefined
                  }
                  salesOrderFolios={orders.map((o) => o.folio)}
                />
              ) : (
                <OperationsOverview
                  warehouses={warehouses}
                  inventory={effectiveInventory}
                  movements={movements}
                  purchaseOrders={purchaseOrders}
                  shipments={shipments}
                  orders={orders}
                  products={syncedProducts}
                  onNavigateSection={(sec) => navigateToOperationsSection(sec)}
                  onNavigatePurchases={() => navigateToPurchasesSection('Órdenes de compra')}
                />
              )}
            </section>
            )
          ) : activePage === 'Finanzas' ? (
            isHydratingWorkspace ? (
              <ModulePageSkeleton variant="finance" title={t('module.finance.title')} tabsCount={5} />
            ) : (
            <section className="sales-page" aria-labelledby="finance-title">
              <div className="crm-heading">
                <div>
                  <div className="eyebrow"><span className="eyebrow-line" /> AES NEXUS · FINANZAS Y TESORERÍA</div>
                  <h1 id="finance-title">{t('module.finance.title')}</h1>
                  <p>{t('module.finance.subtitle')}</p>
                </div>
              </div>

              <nav className="crm-tabs" aria-label="Secciones de Finanzas">
                {canAccessSection('Finanzas', 'Cobros', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={financeSection === 'Cobros' ? 'active' : ''}
                    onClick={() => navigateToFinanceSection('Cobros')}
                  >
                    {t('tabs.fin.receivables')} <span>{receivables.length}</span>
                  </button>
                )}
                {canAccessSection('Finanzas', 'Pagos', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={financeSection === 'Pagos' ? 'active' : ''}
                    onClick={() => navigateToFinanceSection('Pagos')}
                  >
                    {t('tabs.fin.payables')} <span>{payables.length}</span>
                  </button>
                )}
                {canAccessSection('Finanzas', 'Pagos Bancarios', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={financeSection === 'Pagos Bancarios' ? 'active' : ''}
                    onClick={() => navigateToFinanceSection('Pagos Bancarios')}
                  >
                    {t('tabs.fin.ebp')} <span>{ebpBatches.length}</span>
                  </button>
                )}
                {canAccessSection('Finanzas', 'Cuentas contables', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={financeSection === 'Cuentas contables' ? 'active' : ''}
                    onClick={() => navigateToFinanceSection('Cuentas contables')}
                  >
                    {t('tabs.fin.accounting')} <span>{chartAccounts.length}</span>
                  </button>
                )}
                {canAccessSection('Finanzas', 'Resumen', activeCapabilities, isFullAdmin, activeSessionProfile.isActive, activeSectionAccess) && (
                  <button
                    className={financeSection === 'Resumen' ? 'active' : ''}
                    onClick={() => navigateToFinanceSection('Resumen')}
                  >
                    {t('tabs.fin.summary')}
                  </button>
                )}
              </nav>

              {financeSection === 'Cobros' ? (
                <FinanceReceivables
                  receivables={receivables}
                  bankAccounts={bankAccounts}
                  clientsList={clientRecords.map((c) => ({
                    company: c.company,
                    name: c.name,
                    email: c.email,
                    rfc: c.rfc,
                  }))}
                  onUpdateReceivables={handleUpdateReceivablesSynced}
                  onDeleteReceivable={
                    canDeleteInSection(
                      'Finanzas',
                      'Cobros',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (invoiceId) => {
                          const target = receivables.find((r) => r.id === invoiceId)
                          setReceivables((prev) => prev.filter((r) => r.id !== invoiceId))
                          void runApiSync(deleteReceivableApi(invoiceId), 'Error al eliminar cobro')
                          if (target) {
                            setOrders((prevOrders) =>
                              prevOrders.map((ord) => ({
                                ...ord,
                                invoiceIds: ord.invoiceIds?.filter((id) => id !== target.id),
                                invoiceFolios: ord.invoiceFolios?.filter((f) => f !== target.folio),
                              }))
                            )
                            appendAuditLog({
                              category: 'finance',
                              action: 'Eliminación de cuenta por cobrar (CxC)',
                              detail: `${target.folio} · ${target.clientCompany}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Factura ${target.folio} eliminada de Cobros.`)
                            toast.info(`Factura ${target.folio} eliminada de Cuentas por cobrar.`, 'Registro eliminado')
                          }
                        }
                      : undefined
                  }
                  onAddTransaction={handleAddTransaction}
                  onUpdateBankAccountBalance={handleUpdateBankAccountBalance}
                />
              ) : financeSection === 'Pagos' ? (
                <FinancePayables
                  payables={payables}
                  bankAccounts={bankAccounts}
                  suppliersList={supplierRecords.map((s) => ({
                    company: s.company,
                    name: s.name,
                    email: s.email,
                  }))}
                  onUpdatePayables={handleUpdatePayablesSynced}
                  onDeletePayable={
                    canDeleteInSection(
                      'Finanzas',
                      'Pagos',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (billId) => {
                          const target = payables.find((b) => b.id === billId)
                          setPayables((prev) => prev.filter((b) => b.id !== billId))
                          void runApiSync(deletePayableApi(billId), 'Error al eliminar pago CxP')
                          if (target) {
                            appendAuditLog({
                              category: 'finance',
                              action: 'Eliminación de cuenta por pagar (CxP)',
                              detail: `${target.folio} · ${target.supplierCompany}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Cuenta por pagar ${target.folio} eliminada.`)
                            toast.info(`Cuenta por pagar ${target.folio} eliminada.`, 'Registro eliminado')
                          }
                        }
                      : undefined
                  }
                  onAddTransaction={handleAddTransaction}
                  onUpdateBankAccountBalance={handleUpdateBankAccountBalance}
                  onOpenEbpBatchFromBills={openEbpWizardForVendorBills}
                />
              ) : financeSection === 'Pagos Bancarios' ? (
                <FinanceEbp
                  packs={ebpPacks}
                  batches={ebpBatches}
                  bankAccounts={bankAccounts}
                  employees={employees}
                  suppliers={supplierRecords.map((s) => ({
                    name: s.name,
                    company: s.company,
                    email: s.email,
                    rfc: s.rfc,
                    currency: s.currency,
                    bankName: s.bankName,
                    clabe: s.clabe,
                    accountNumber: s.accountNumber,
                    defaultReference: s.defaultReference,
                    bankPackValues: s.bankPackValues,
                    bankAccounts: s.bankAccounts,
                  }))}
                  payrollRuns={payrollRuns}
                  payables={payables}
                  onUpdatePacks={handleUpdateEbpPacks}
                  onCreateBatch={(batch) => {
                    setEbpBatches((prev) => [batch, ...prev])
                    void runApiSync(
                      createEbpBatchApi(batch).then((remoteId) => {
                        if (remoteId) {
                          setEbpBatches((prev) =>
                            prev.map((b) => (b.id === batch.id ? { ...b, id: remoteId } : b))
                          )
                        }
                      }),
                      'Error al crear lote EBP'
                    )
                  }}
                  onDeleteBatch={
                    canDeleteInSection(
                      'Finanzas',
                      'Pagos Bancarios',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (batchId) => {
                          const target = ebpBatches.find((b) => b.id === batchId)
                          setEbpBatches((prev) => prev.filter((b) => b.id !== batchId))
                          void runApiSync(deleteEbpBatchApi(batchId), 'Error al eliminar lote EBP')
                          if (target) {
                            appendAuditLog({
                              category: 'finance',
                              action: 'Eliminación de lote de dispersión EBP',
                              detail: `${target.folio} · ${target.generatedFilename}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Lote bancario ${target.folio} eliminado.`)
                            toast.info(`Lote bancario ${target.folio} eliminado.`, 'Lote eliminado')
                          }
                        }
                      : undefined
                  }
                  onApplyBatchInFinance={handleApplyEbpBatchInFinance}
                  onUpdateBankAccountPackValues={handleUpdateBankAccountPackValues}
                  onUpdateSupplierBankAccounts={handleUpdateSupplierBankAccounts}
                />
              ) : financeSection === 'Cuentas contables' ? (
                <FinanceAccounting
                  accounts={chartAccounts}
                  onUpdateAccounts={handleUpdateChartAccountsSynced}
                  onImportCsv={
                    canCreateInSection(
                      'Finanzas',
                      'Cuentas contables',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? () => setCsvImportModalEntity('chart_accounts')
                      : undefined
                  }
                  onDeleteAccount={
                    canDeleteInSection(
                      'Finanzas',
                      'Cuentas contables',
                      activeSectionAccess,
                      isFullAdmin,
                      activeSessionProfile.isActive
                    )
                      ? (accountId) => {
                          const target = chartAccounts.find((a) => a.id === accountId)
                          setChartAccounts((prev) => prev.filter((a) => a.id !== accountId))
                          void runApiSync(deleteChartAccountApi(accountId), 'Error al eliminar cuenta contable')
                          if (target) {
                            appendAuditLog({
                              category: 'finance',
                              action: 'Eliminación de cuenta contable',
                              detail: `[${target.code}] ${target.name}`,
                              user: activeSessionProfile.name,
                            })
                            setNotice(`Cuenta contable ${target.code} eliminada.`)
                            toast.info(`Cuenta contable [${target.code}] ${target.name} eliminada.`, 'Cuenta eliminada')
                          }
                        }
                      : undefined
                  }
                />
              ) : (
                <FinanceOverview
                  bankAccounts={bankAccounts}
                  receivables={receivables}
                  payables={payables}
                  expenses={expenses}
                  transactions={transactions}
                  chartAccounts={chartAccounts}
                  orders={orders}
                  inventory={inventory}
                  payrollRuns={payrollRuns}
                  onNavigateSection={(sec) => navigateToFinanceSection(sec)}
                  onNavigateExpenses={() => navigateToExpensesSection('Registro y pólizas')}
                  onNavigateIncomeStatement={() => navigateToReportsSection('Estado de Resultados')}
                />
              )}
            </section>
            )
          ) : activePage === 'Gastos' ? (
            isHydratingWorkspace ? (
              <ModulePageSkeleton variant="expenses" title={t('module.expenses.title')} tabsCount={4} />
            ) : (
            <section className="sales-page" aria-labelledby="expenses-module-title">
              <FinanceCompanyExpenses
                mode="module"
                activeSection={expensesSection}
                allowedSections={([
                  'Resumen y control',
                  'Registro y pólizas',
                  'Presupuestos y alertas',
                  'Gastos recurrentes',
                ] as ExpensesSectionTab[]).filter((sec) =>
                  canAccessSection(
                    'Gastos',
                    sec,
                    activeCapabilities,
                    isFullAdmin,
                    activeSessionProfile.isActive,
                    activeSectionAccess
                  )
                )}
                onSelectSection={navigateToExpensesSection}
                expenses={expenses}
                bankAccounts={bankAccounts}
                departments={departments}
                locations={locations}
                chartAccounts={chartAccounts}
                budgets={expenseBudgets}
                recurringTemplates={recurringExpenses}
                activeUserName={activeSessionProfile.name}
                canCreate={canCreateInSection(
                  'Gastos',
                  expensesSection,
                  activeSectionAccess,
                  isFullAdmin,
                  activeSessionProfile.isActive
                )}
                canEdit={canEditInSection(
                  'Gastos',
                  expensesSection,
                  activeSectionAccess,
                  isFullAdmin,
                  activeSessionProfile.isActive
                )}
                onAddExpense={handleAddExpense}
                onUpdateExpense={handleUpdateExpense}
                onUpdateExpenseStatus={handleUpdateExpenseStatus}
                onDeleteExpense={
                  canDeleteInSection(
                    'Gastos',
                    expensesSection,
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )
                    ? (expenseId) => {
                        const target = expenses.find((ex) => ex.id === expenseId)
                        setExpenses((prev) => prev.filter((ex) => ex.id !== expenseId))
                        void runApiSync(deleteExpenseApi(expenseId), 'Error al eliminar gasto')
                        if (target) {
                          appendAuditLog({
                            category: 'finance',
                            action: 'Eliminación de gasto',
                            detail: `${target.folio} · ${target.description}`,
                            user: activeSessionProfile.name,
                          })
                          setNotice(`Gasto ${target.folio} eliminado.`)
                          toast.info(`Gasto ${target.folio} eliminado.`, 'Gasto eliminado')
                        }
                      }
                    : undefined
                }
                onAddTransaction={handleAddTransaction}
                onUpdateBankAccountBalance={handleUpdateBankAccountBalance}
                onSaveBudget={handleSaveExpenseBudget}
                onToggleBudget={handleToggleExpenseBudget}
                onAddRecurringTemplate={handleAddRecurringExpense}
                onUpdateRecurringTemplate={handleUpdateRecurringExpense}
                onDeleteRecurringTemplate={handleDeleteRecurringExpense}
                onToggleRecurringTemplate={handleToggleRecurringExpense}
                onGenerateRecurringExpense={handleGenerateRecurringExpense}
                onGenerateRecurringBatch={handleGenerateRecurringBatch}
                onExportAudit={(reportName, rowCount) => {
                  appendAuditLog({
                    category: 'finance',
                    action: 'Exportación de histórico de gastos',
                    detail: `${reportName} · ${rowCount} registros`,
                    user: activeSessionProfile.name,
                  })
                }}
              />
            </section>
            )
          ) : activePage === 'Reportes' ? (
            isHydratingWorkspace ? (
              <ModulePageSkeleton variant="reports" title="Reportes" tabsCount={6} />
            ) : (
            <ReportsSection
              activeTab={reportsSection}
              allowedTabs={([
                'Resumen ejecutivo',
                'Estado de Resultados',
                'Finanzas y Tesorería',
                'CxP y Pagos EBP',
                'Ventas y CxC',
                'Compras e Inventario',
                'Nómina y RRHH',
              ] as ReportsSectionTab[]).filter((sec) =>
                canAccessSection(
                  'Reportes',
                  sec,
                  activeCapabilities,
                  isFullAdmin,
                  activeSessionProfile.isActive,
                  activeSectionAccess
                )
              )}
              onSelectTab={navigateToReportsSection}
              bankAccounts={bankAccounts}
              receivables={receivables}
              payables={payables}
              expenses={expenses}
              transactions={transactions}
              chartAccounts={chartAccounts}
              ebpBatches={ebpBatches}
              quotes={quotes}
              orders={orders}
              purchaseOrders={purchaseOrders}
              requisitions={requisitions}
              inventory={inventory}
              movements={movements}
              warehouses={warehouses}
              locations={locations}
              employees={employees}
              payrollRuns={payrollRuns}
              departments={departments}
              suppliers={supplierRecords.map((s) => ({
                company: s.company,
                rfc: s.rfc,
                currency: s.currency,
                bankName: s.bankName,
                clabe: s.clabe,
                accountNumber: s.accountNumber,
                defaultReference: s.defaultReference,
                bankPackValues: s.bankPackValues,
                bankAccounts: s.bankAccounts,
              }))}
              clientsCount={clientRecords.length}
              onNavigateModule={navigateTo}
              onExportAudit={(reportName, rowCount) =>
                appendAuditLog({
                  category: 'finance',
                  action: 'Exportación de reporte CSV',
                  detail: `Reporte “${reportName}” exportado con ${rowCount} registro(s).`,
                  user: activeSessionProfile.name,
                })
              }
            />
            )
          ) : activePage === 'Administración' ? (
            isHydratingWorkspace ? (
              <ModulePageSkeleton variant="admin" title="Administración" tabsCount={6} />
            ) : (
            <AdministrationSection
              subsidiaries={subsidiaries}
              departments={departments}
              locations={locations}
              employees={employees}
              suppliers={supplierRecords}
              warehouses={warehouses}
              purchaseOrders={purchaseOrders}
              requisitions={requisitions}
              payables={payables}
              returnWorkflows={returnWorkflows}
              customerReturns={customerReturns}
              supplierReturns={supplierReturns}
              onUpdateReturnWorkflows={handleUpdateReturnWorkflows}
              onNavigateReturns={(kind) =>
                kind === 'customer'
                  ? navigateToSalesSection('Devoluciones')
                  : navigateToPurchasesSection('Devoluciones')
              }
              onAddSubsidiary={handleAddSubsidiary}
              onUpdateSubsidiaries={handleUpdateSubsidiaries}
              onDeleteSubsidiary={handleDeleteSubsidiary}
              onAddDepartment={handleAddDepartment}
              onAddLocation={handleAddLocation}
              onUpdateDepartments={handleUpdateDepartments}
              onDeleteDepartment={handleDeleteDepartment}
              onUpdateLocations={handleUpdateLocations}
              onDeleteLocation={handleDeleteAdminLocation}
              adminSection={adminSection}
              onNavigateSection={navigateToAdminSection}
              selectedSubsidiaryId={selectedSubsidiaryId}
              onSelectSubsidiary={navigateToSubsidiaryDetail}
              allowedSections={(
                [
                  'Subsidiarias',
                  'Departamentos',
                  'Ubicaciones',
                  'Flujos de devoluciones',
                  'Resumen',
                  'Historial de Auditoría',
                ] as AdminSectionTab[]
              ).filter((sec) =>
                canAccessSection(
                  'Administración',
                  sec,
                  activeCapabilities,
                  isFullAdmin,
                  activeSessionProfile.isActive,
                  activeSectionAccess
                )
              )}
              currentUserName={activeSessionProfile.name}
              canCreateInTab={(tab) =>
                canCreateInSection(
                  'Administración',
                  tab,
                  activeSectionAccess,
                  isFullAdmin,
                  activeSessionProfile.isActive
                )
              }
              canEditInTab={(tab) =>
                canEditInSection(
                  'Administración',
                  tab,
                  activeSectionAccess,
                  isFullAdmin,
                  activeSessionProfile.isActive
                )
              }
              canDeleteInTab={(tab) =>
                canDeleteInSection(
                  'Administración',
                  tab,
                  activeSectionAccess,
                  isFullAdmin,
                  activeSessionProfile.isActive
                )
              }
              onImportCsv={(entityKey) => setCsvImportModalEntity(entityKey)}
            />
            )
          ) : activePage === 'Centro de ayuda' ? (
            <HelpCenterSection
              activeUserName={activeSessionProfile.name}
              activeUserSubtitle={activeSessionProfile.subtitle}
              onAuditTicket={(action, detail) => {
                appendAuditLog({
                  category: 'settings',
                  crudOperation: 'CREATE',
                  entityType: 'Ticket Centro de ayuda',
                  action,
                  detail,
                  user: activeSessionProfile.name,
                  userId: activeActorUserId,
                })
              }}
              onNavigateTarget={(target: HelpModuleTarget) => {
                if (target.page === 'Inicio') {
                  navigateTo('Inicio')
                  return
                }
                if (target.page === 'CRM') {
                  if (
                    target.section &&
                    !canAccessSection(
                      'CRM',
                      target.section,
                      activeCapabilities,
                      isFullAdmin,
                      activeSessionProfile.isActive,
                      activeSectionAccess
                    )
                  ) {
                    notifyAccessDenied(`CRM · ${target.section}`)
                    return
                  }
                  navigateTo('CRM')
                  if (target.section) setCrmSection(target.section)
                  return
                }
                if (target.page === 'Ventas') {
                  navigateToSalesSection(target.section)
                  return
                }
                if (target.page === 'Compras') {
                  navigateToPurchasesSection(target.section)
                  return
                }
                if (target.page === 'Operaciones') {
                  navigateToOperationsSection(target.section)
                  return
                }
                if (target.page === 'Finanzas') {
                  navigateToFinanceSection(target.section)
                  return
                }
                if (target.page === 'Gastos') {
                  navigateToExpensesSection(target.section)
                  return
                }
                if (target.page === 'Reportes') {
                  navigateToReportsSection(target.section)
                  return
                }
                if (target.page === 'Administración') {
                  navigateToAdminSection(target.section)
                  return
                }
                if (target.page === 'Configuración') {
                  navigateToSettingSection(target.section)
                }
              }}
            />
          ) : activePage === 'Inicio' ? (
            isHydratingWorkspace ? (
              <ModulePageSkeleton variant="dashboard" title="Resumen Ejecutivo" />
            ) : (
            <ExecutiveDashboard
              orders={orders}
              quotes={quotes}
              inventory={inventory}
              categoryThresholds={categoryStockThresholds}
              productCategoryMap={productCategoryMap}
              onOpenCategoryThresholds={
                canAccessSection(
                  'Configuración',
                  'Umbrales de stock',
                  activeCapabilities,
                  isFullAdmin,
                  activeSessionProfile.isActive,
                  activeSectionAccess
                )
                  ? () => navigateToSettingSection('Umbrales de stock')
                  : undefined
              }
              purchaseOrders={purchaseOrders}
              requisitions={requisitions}
              shipments={shipments}
              onUpdateInventory={handleUpdateInventorySynced}
              isStockConfigOpen={isStockConfigOpen}
              onOpenStockConfig={() => setIsStockConfigOpen(true)}
              onCloseStockConfig={() => setIsStockConfigOpen(false)}
              initialStockConfigTab={stockConfigTab}
              receivables={receivables}
              payables={payables}
              expenses={expenses}
              bankAccounts={bankAccounts}
              chartAccounts={chartAccounts}
              opportunities={opportunityRecords}
              activities={activityRecords}
              activeUserName={activeSessionProfile.name}
              activeUserRolesSummary={activeSessionProfile.subtitle}
              isFullAdmin={isFullAdmin}
              capabilities={activeCapabilities}
              isAccountActive={activeSessionProfile.isActive}
              onNavigateSales={navigateToSalesSection}
              onNavigatePurchases={navigateToPurchasesSection}
              onNavigateOperations={navigateToOperationsSection}
              onNavigateFinance={navigateToFinanceSection}
              onNavigateExpenses={navigateToExpensesSection}
              onNavigateCrm={(sec) => {
                navigateTo('CRM')
                if (sec) setCrmSection(sec)
              }}
              onOpenCreateOpportunity={handleCreate}
            />
            )
          ) : (
            (() => {
              const detail = moduleDetails[activePage as keyof typeof moduleDetails]
              const Icon = detail?.icon ?? FolderKanban
              return <section className="module-page" aria-labelledby="module-title">
                <div className="module-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> AES NEXUS · MÓDULO</div><h1 id="module-title">{activePage}</h1><p>{detail?.description ?? 'Este espacio reúne las herramientas de trabajo de tu organización.'}</p></div><span className="module-phase">{detail?.phase ?? 'En preparación'}</span></div>
                <article className="module-overview"><div className="module-icon"><Icon size={21} /></div><div><div className="panel-kicker">ESTRUCTURA DEL MÓDULO</div><h2>Un espacio para trabajar con claridad</h2><p>Esta es la base de navegación de AES Nexus. Sus funciones se construirán por fases y se conectarán a servicios y datos cuando el alcance esté validado.</p></div></article>
                <div className="module-area-grid">{(detail?.areas ?? ['Información de la organización', 'Personas y accesos', 'Preferencias del espacio']).map((area, index) => <article className="module-area" key={area}><span className="module-area-index">0{index + 1}</span><div><h3>{area}</h3><p>Área prevista para este módulo.</p></div><span className="module-area-status">Planeado</span></article>)}</div>
                <button className="button button-secondary" onClick={() => navigateTo('Inicio')}>Volver al inicio <ArrowRight size={15} /></button>
              </section>
            })()
          )}
        </div>
      </main>
      {createKind && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCreate() }}>
        <section className="create-modal" role="dialog" aria-modal="true" aria-labelledby="create-modal-title">
          <div className="create-modal-heading">
            <div>
              <div className="panel-kicker">AES NEXUS · CRM</div>
              <h2 id="create-modal-title">
                {createKind === 'client' ? 'Nuevo cliente comercial' : createKind === 'supplier' ? 'Nuevo proveedor' : createKind === 'opportunity' ? 'Nueva oportunidad' : 'Nueva actividad'}
              </h2>
              <p>
                {createKind === 'client'
                  ? 'Registra la entidad comercial y contacto. Se reflejará de inmediato en tu directorio.'
                  : 'Completa los datos básicos. Se guardarán sólo durante esta sesión demo.'}
              </p>
            </div>
            <button className="icon-button" aria-label="Cerrar formulario" disabled={isSubmittingClient} onClick={closeCreate}><X size={18} /></button>
          </div>
          <form onSubmit={submitCreate}>
            {createKind === 'client' && (() => {
              const clientEntityFields = getEntityCountryFields(clientForm.country, countryProfile.code)
              const clientCountryName =
                findCountry(clientForm.country)?.name || clientEntityFields.countryName
              const clientAddressFields = getEntityCountryFields(
                clientForm.addressCountry || clientForm.country,
                countryProfile.code
              )
              return (
              <>
                <div className="form-section-divider">Datos generales y fiscales</div>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Código de cliente</span>
                    <input
                      className="mono"
                      value={clientForm.clientCode}
                      onChange={(event) => setClientForm({ ...clientForm, clientCode: event.target.value })}
                      placeholder="Ej. CLI-006 o ID sistema previo"
                      title="Código externo o de catálogo para trazabilidad e identificación al migrar desde otro sistema"
                    />
                  </label>
                  <label className="form-field">
                    <span>Tipo de entidad</span>
                    <select
                      value={clientForm.entityType}
                      onChange={(event) => setClientForm({ ...clientForm, entityType: event.target.value as 'company' | 'individual' })}
                    >
                      <option value="company">{clientEntityFields.entityTypeLabels.company}</option>
                      <option value="individual">{clientEntityFields.entityTypeLabels.individual}</option>
                    </select>
                  </label>
                </div>

                <label className="form-field">
                  <span>Razón Social / Empresa *</span>
                  <input
                    required
                    autoFocus
                    value={clientForm.company}
                    onChange={(event) => setClientForm({ ...clientForm, company: event.target.value })}
                    placeholder="Ej. Distribuidora del Norte S.A. de C.V."
                  />
                </label>

                <div className="form-grid">
                  <label className="form-field">
                    <span>Contacto principal *</span>
                    <input
                      required
                      value={clientForm.name}
                      onChange={(event) => setClientForm({ ...clientForm, name: event.target.value })}
                      placeholder="Ej. Alejandro Valdés"
                    />
                  </label>
                  <label className="form-field">
                    <span>{clientEntityFields.taxIdLabel} ({clientCountryName})</span>
                    <input
                      value={clientForm.rfc}
                      onChange={(event) => setClientForm({ ...clientForm, rfc: event.target.value.toUpperCase() })}
                      placeholder={`Ej. ${clientEntityFields.taxIdPlaceholder}`}
                      maxLength={24}
                    />
                  </label>
                </div>

                <div className="form-section-divider">Contacto y comunicación</div>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Correo electrónico *</span>
                    <input
                      type="email"
                      required
                      value={clientForm.email}
                      onChange={(event) => setClientForm({ ...clientForm, email: event.target.value })}
                      placeholder={clientEntityFields.contactEmailPlaceholder}
                    />
                  </label>
                  <label className="form-field">
                    <span>Teléfono</span>
                    <input
                      type="tel"
                      value={clientForm.phone}
                      onChange={(event) => setClientForm({ ...clientForm, phone: event.target.value })}
                      placeholder={clientEntityFields.phonePlaceholder}
                    />
                  </label>
                </div>

                <div className="form-section-divider">Condiciones comerciales</div>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Estado inicial</span>
                    <select
                      value={clientForm.status}
                      onChange={(event) => setClientForm({ ...clientForm, status: event.target.value as any })}
                    >
                      <option value="Activo">Activo</option>
                      <option value="Prospecto">Prospecto</option>
                      <option value="Inactivo">Inactivo</option>
                    </select>
                  </label>
                  <CountryDropdown
                    countries={countries}
                    value={clientForm.country}
                    onChange={(code) =>
                      setClientForm((prev) => ({
                        ...prev,
                        country: code,
                        addressCountry: prev.addressCountry === prev.country ? code : prev.addressCountry,
                      }))
                    }
                    disabled={isSubmittingClient}
                    placeholder="Seleccionar país"
                    id="client-country"
                    label="País *"
                  />
                </div>

                <div className="form-grid">
                  <label className="form-field">
                    <span>Condiciones de pago</span>
                    <select
                      value={clientForm.paymentTerms}
                      onChange={(event) => setClientForm({ ...clientForm, paymentTerms: event.target.value })}
                    >
                      <option value="Contado">Contado</option>
                      <option value="Crédito 15 días">Crédito 15 días</option>
                      <option value="Crédito 30 días">Crédito 30 días</option>
                      <option value="Crédito 60 días">Crédito 60 días</option>
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Moneda preferida</span>
                    <select
                      value={
                        activeOperatingCurrencies.some((c) => c.code === clientForm.currency)
                          ? clientForm.currency
                          : activeOperatingCurrencies[0]?.code || activeCurrency
                      }
                      onChange={(event) => setClientForm({ ...clientForm, currency: event.target.value })}
                    >
                      {activeOperatingCurrencies.map((cur) => (
                        <option key={cur.code} value={cur.code}>
                          {cur.code} · {cur.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="form-section-divider">Direcciones</div>

                {clientForm.addressesList.length > 0 && (
                  <div className="address-cards-stack">
                    {clientForm.addressesList.map((addr, idx) => {
                      const addrFields = getEntityCountryFields(
                        addr.country || clientForm.country,
                        countryProfile.code
                      )
                      return (
                      <div className="address-card-item" key={addr.id || idx}>
                        <div className="address-card-info">
                          <div className="address-card-street">
                            <MapPin size={12} className="address-pin-icon" />
                            <strong>{addr.street || 'Sin calle'}</strong>
                            {addr.colony ? `, ${addrFields.districtShortLabel} ${addr.colony}` : ''}
                            {addr.city ? `, ${addr.city}` : ''}
                            {addr.state ? `, ${addr.state}` : ''}
                            {addr.zipCode ? ` ${addrFields.postalShortLabel} ${addr.zipCode}` : ''}
                          </div>
                          <div className="address-card-badges">
                            {addr.isShipping && <span className="address-badge shipping">Envío</span>}
                            {addr.isBilling && <span className="address-badge billing">Facturación</span>}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="address-remove-btn"
                          title="Eliminar dirección"
                          onClick={() => {
                            setClientForm({
                              ...clientForm,
                              addressesList: clientForm.addressesList.filter((_, i) => i !== idx),
                            })
                            toast.info('Dirección eliminada de la lista temporal.', 'Dirección eliminada')
                          }}
                        >
                          <X size={13} />
                        </button>
                      </div>
                      )
                    })}
                  </div>
                )}

                <label className="form-field">
                  <span>Calle y número</span>
                  <input
                    value={clientForm.addressStreet}
                    onChange={(event) => setClientForm({ ...clientForm, addressStreet: event.target.value })}
                    placeholder={clientAddressFields.streetPlaceholder}
                  />
                </label>

                <div className="form-grid">
                  <label className="form-field">
                    <span>{clientAddressFields.districtLabel}</span>
                    <input
                      value={clientForm.addressColony}
                      onChange={(event) => setClientForm({ ...clientForm, addressColony: event.target.value })}
                      placeholder={clientAddressFields.districtPlaceholder}
                    />
                  </label>
                  <label className="form-field">
                    <span>{clientAddressFields.postalLabel}</span>
                    <input
                      value={clientForm.addressZip}
                      onChange={(event) => setClientForm({ ...clientForm, addressZip: event.target.value })}
                      placeholder={clientAddressFields.postalPlaceholder}
                    />
                  </label>
                </div>

                <div className="form-grid">
                  <label className="form-field">
                    <span>Ciudad</span>
                    <input
                      value={clientForm.addressCity}
                      onChange={(event) => setClientForm({ ...clientForm, addressCity: event.target.value })}
                      placeholder={clientAddressFields.cityPlaceholder}
                    />
                  </label>
                  <label className="form-field">
                    <span>{clientAddressFields.stateLabel}</span>
                    <input
                      value={clientForm.addressState}
                      onChange={(event) => setClientForm({ ...clientForm, addressState: event.target.value })}
                      placeholder={clientAddressFields.statePlaceholder}
                    />
                  </label>
                </div>

                <CountryDropdown
                  countries={countries}
                  value={clientForm.addressCountry}
                  onChange={(code) => setClientForm({ ...clientForm, addressCountry: code })}
                  disabled={isSubmittingClient}
                  placeholder="Seleccionar país de la dirección"
                  id="client-address-country"
                  label="País de la dirección"
                />

                <div className="address-checkboxes-box">
                  <span className="checkboxes-legend">Tipo de dirección</span>
                  <div className="address-checkboxes-row">
                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        checked={clientForm.addressIsShipping}
                        onChange={(event) => setClientForm({ ...clientForm, addressIsShipping: event.target.checked })}
                      />
                      <span>Dirección de envío</span>
                    </label>
                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        checked={clientForm.addressIsBilling}
                        onChange={(event) => setClientForm({ ...clientForm, addressIsBilling: event.target.checked })}
                      />
                      <span>Dirección de facturación</span>
                    </label>
                  </div>
                  <small className="checkboxes-hint">Puedes marcar ambas casillas si esta dirección se utiliza para envío y facturación.</small>
                </div>

                <button
                  type="button"
                  className="button-add-address"
                  onClick={() => {
                    if (!clientForm.addressStreet.trim() && !clientForm.addressCity.trim() && !clientForm.addressZip.trim()) {
                      setNotice('Ingresa al menos la calle o ciudad para registrar la dirección en la lista.')
                      toast.warning('Ingresa al menos la calle o ciudad para registrar la dirección en la lista.', 'Dirección incompleta')
                      return
                    }
                    const fallbackCountry = countryProfile.code === 'GLOBAL' ? 'US' : countryProfile.code
                    const newAddr: ClientAddress = {
                      id: `addr_${Date.now()}`,
                      street: clientForm.addressStreet.trim(),
                      colony: clientForm.addressColony.trim(),
                      city: clientForm.addressCity.trim(),
                      state: clientForm.addressState.trim(),
                      zipCode: clientForm.addressZip.trim(),
                      country: clientForm.addressCountry || clientForm.country || fallbackCountry,
                      isShipping: clientForm.addressIsShipping,
                      isBilling: clientForm.addressIsBilling,
                    }
                    setClientForm({
                      ...clientForm,
                      addressesList: [...clientForm.addressesList, newAddr],
                      addressStreet: '',
                      addressColony: '',
                      addressCity: '',
                      addressState: '',
                      addressZip: '',
                      addressCountry: clientForm.country || fallbackCountry,
                      addressIsShipping: true,
                      addressIsBilling: true,
                    })
                    toast.success('Dirección guardada en la lista temporal.', 'Dirección agregada')
                  }}
                >
                  <Plus size={13} /> Guardar esta dirección y agregar otra
                </button>

                <label className="form-field">
                  <span>Notas y acuerdos comerciales</span>
                  <textarea
                    value={clientForm.notes}
                    onChange={(event) => setClientForm({ ...clientForm, notes: event.target.value })}
                    placeholder="Acuerdos especiales, línea de crédito estimada o referencias de la relación comercial..."
                  />
                </label>
              </>
              )
            })()}

            {createKind === 'supplier' && (() => {
              const supplierEntityFields = getEntityCountryFields(createForm.country, countryProfile.code)
              const supplierCountryName =
                findCountry(createForm.country)?.name || supplierEntityFields.countryName
              const supplierAddressFields = getEntityCountryFields(
                createForm.addressCountry || createForm.country,
                countryProfile.code
              )
              return (
              <>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Código de proveedor</span>
                    <input
                      className="mono"
                      value={createForm.supplierCode}
                      onChange={(event) => setCreateForm({ ...createForm, supplierCode: event.target.value })}
                      placeholder="Ej. PRV-005 o ID sistema previo"
                      title="Código externo o de catálogo para trazabilidad e identificación al migrar desde otro sistema"
                    />
                  </label>
                  <label className="form-field">
                    <span>Nombre del contacto *</span>
                    <input
                      required
                      autoFocus
                      value={createForm.name}
                      onChange={(event) => setCreateForm({ ...createForm, name: event.target.value })}
                      placeholder="Ej. Laura Méndez"
                    />
                  </label>
                </div>
                <label className="form-field"><span>Empresa *</span><input required value={createForm.company} onChange={(event) => setCreateForm({ ...createForm, company: event.target.value })} placeholder="Ej. Suministros del Centro" /></label>
                <div className="form-grid">
                  <label className="form-field"><span>Correo *</span><input type="email" required value={createForm.email} onChange={(event) => setCreateForm({ ...createForm, email: event.target.value })} placeholder={supplierEntityFields.contactEmailPlaceholder} /></label>
                  <label className="form-field"><span>Teléfono</span><input value={createForm.phone} onChange={(event) => setCreateForm({ ...createForm, phone: event.target.value })} placeholder={supplierEntityFields.phonePlaceholder} /></label>
                </div>
                <div className="form-grid">
                  <CountryDropdown
                    countries={countries}
                    value={createForm.country}
                    onChange={(code) =>
                      setCreateForm((prev) => {
                        const prevDefaultBank =
                          getEntityCountryFields(prev.country, countryProfile.code).bankSampleBanks[0] || ''
                        const nextDefaultBank =
                          getEntityCountryFields(code, countryProfile.code).bankSampleBanks[0] || ''
                        return {
                          ...prev,
                          country: code,
                          addressCountry: prev.addressCountry === prev.country ? code : prev.addressCountry,
                          bankName:
                            !prev.bankName || prev.bankName === prevDefaultBank
                              ? nextDefaultBank
                              : prev.bankName,
                        }
                      })
                    }
                    disabled={isSubmittingClient}
                    placeholder="Seleccionar país"
                    id="supplier-country"
                    label="País *"
                  />
                  <label className="form-field">
                    <span>Moneda predeterminada</span>
                    <select
                      value={
                        activeOperatingCurrencies.some((c) => c.code === createForm.currency)
                          ? createForm.currency
                          : activeOperatingCurrencies[0]?.code || 'MXN'
                      }
                      onChange={(e) => setCreateForm({ ...createForm, currency: e.target.value })}
                    >
                      {activeOperatingCurrencies.map((cur) => (
                        <option key={cur.code} value={cur.code}>
                          {cur.code} · {cur.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="form-field">
                  <span>Condiciones de pago predeterminadas</span>
                  <select
                    value={createForm.paymentTerms}
                    onChange={(e) => setCreateForm({ ...createForm, paymentTerms: e.target.value })}
                  >
                    <option value="Contado">Contado</option>
                    <option value="Crédito 15 días">Crédito 15 días</option>
                    <option value="Crédito 30 días">Crédito 30 días</option>
                    <option value="Crédito 60 días">Crédito 60 días</option>
                  </select>
                </label>

                {subsidiaries.length > 0 && (
                  <>
                    <div className="form-section-divider">
                      Subsidiarias habilitadas (operación multi-entidad)
                    </div>
                    <label className="form-field">
                      <span>Subsidiaria principal</span>
                      <select
                        value={createForm.primarySubsidiaryId}
                        onChange={(e) => {
                          const nextPrimary = e.target.value
                          setCreateForm((prev) => {
                            const nextOverrides = { ...prev.subOverrides }
                            if (nextPrimary) delete nextOverrides[nextPrimary]
                            return {
                              ...prev,
                              primarySubsidiaryId: nextPrimary,
                              additionalSubsidiaryIds: prev.additionalSubsidiaryIds.filter(
                                (id) => id !== nextPrimary
                              ),
                              subOverrides: nextOverrides,
                            }
                          })
                        }}
                      >
                        <option value="">Sin subsidiaria principal asignada</option>
                        {subsidiaries.map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {sub.code} · {sub.name} ({sub.country} · {sub.currency})
                            {sub.isHolding ? ' · Matriz' : ''}
                            {!sub.active ? ' · Inactiva' : ''}
                          </option>
                        ))}
                      </select>
                    </label>

                    {subsidiaries.filter((s) => s.id !== createForm.primarySubsidiaryId).length > 0 && (
                      <div className="emp-sub-assignments-block">
                        <div className="emp-roles-selector-header">
                          <span>Subsidiarias adicionales autorizadas</span>
                          <div className="emp-roles-selector-meta">
                            <small className="tabular-nums">
                              {createForm.additionalSubsidiaryIds.length} adicional(es)
                            </small>
                          </div>
                        </div>
                        <p className="emp-sub-assignments-hint">
                          Habilita este proveedor para operar con otras subsidiarias o países sin duplicar su registro maestro.
                        </p>
                        <div className="emp-sub-grid">
                          {subsidiaries
                            .filter((sub) => sub.id !== createForm.primarySubsidiaryId)
                            .map((sub) => {
                              const checked = createForm.additionalSubsidiaryIds.includes(sub.id)
                              const ov = createForm.subOverrides[sub.id] || {}
                              return (
                                <div
                                  key={sub.id}
                                  className={`emp-sub-card ${checked ? 'checked' : ''}`}
                                >
                                  <label className="emp-sub-card-check">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => {
                                        setCreateForm((prev) => {
                                          const exists = prev.additionalSubsidiaryIds.includes(sub.id)
                                          const nextIds = exists
                                            ? prev.additionalSubsidiaryIds.filter((id) => id !== sub.id)
                                            : [...prev.additionalSubsidiaryIds, sub.id]
                                          const nextOverrides = { ...prev.subOverrides }
                                          if (exists) delete nextOverrides[sub.id]
                                          return {
                                            ...prev,
                                            additionalSubsidiaryIds: nextIds,
                                            subOverrides: nextOverrides,
                                          }
                                        })
                                      }}
                                    />
                                    <div className="emp-role-check-copy">
                                      <strong>
                                        {sub.code} · {sub.name}
                                      </strong>
                                      <small>
                                        {sub.country} · {sub.currency}
                                        {!sub.active ? ' · Inactiva' : ''}
                                      </small>
                                    </div>
                                  </label>
                                  {checked && (
                                    <div className="sup-sub-override-fields">
                                      <div className="sup-sub-override-row">
                                        <select
                                          className="emp-sub-reason-input"
                                          value={ov.currency || ''}
                                          onChange={(e) =>
                                            setCreateForm((prev) => ({
                                              ...prev,
                                              subOverrides: {
                                                ...prev.subOverrides,
                                                [sub.id]: {
                                                  ...prev.subOverrides[sub.id],
                                                  currency: e.target.value,
                                                },
                                              },
                                            }))
                                          }
                                          aria-label={`Moneda específica para ${sub.name}`}
                                        >
                                          <option value="">Moneda: heredar ({createForm.currency})</option>
                                          {activeOperatingCurrencies.map((cur) => (
                                            <option key={cur.code} value={cur.code}>
                                              Moneda: {cur.code}
                                            </option>
                                          ))}
                                        </select>
                                        <select
                                          className="emp-sub-reason-input"
                                          value={ov.paymentTerms || ''}
                                          onChange={(e) =>
                                            setCreateForm((prev) => ({
                                              ...prev,
                                              subOverrides: {
                                                ...prev.subOverrides,
                                                [sub.id]: {
                                                  ...prev.subOverrides[sub.id],
                                                  paymentTerms: e.target.value,
                                                },
                                              },
                                            }))
                                          }
                                          aria-label={`Condiciones de pago para ${sub.name}`}
                                        >
                                          <option value="">Pago: heredar ({createForm.paymentTerms})</option>
                                          <option value="Contado">Contado</option>
                                          <option value="Crédito 15 días">Crédito 15 días</option>
                                          <option value="Crédito 30 días">Crédito 30 días</option>
                                          <option value="Crédito 60 días">Crédito 60 días</option>
                                        </select>
                                      </div>
                                      <input
                                        type="text"
                                        className="emp-sub-reason-input mono"
                                        maxLength={32}
                                        value={ov.localTaxId || ''}
                                        onChange={(e) =>
                                          setCreateForm((prev) => ({
                                            ...prev,
                                            subOverrides: {
                                              ...prev.subOverrides,
                                              [sub.id]: {
                                                ...prev.subOverrides[sub.id],
                                                localTaxId: e.target.value.toUpperCase(),
                                              },
                                            },
                                          }))
                                        }
                                        placeholder="ID fiscal local opcional (ej. NIF, RNC, EIN)"
                                        aria-label={`ID fiscal local en ${sub.name}`}
                                      />
                                      <input
                                        type="text"
                                        className="emp-sub-reason-input"
                                        maxLength={200}
                                        value={ov.notes || ''}
                                        onChange={(e) =>
                                          setCreateForm((prev) => ({
                                            ...prev,
                                            subOverrides: {
                                              ...prev.subOverrides,
                                              [sub.id]: {
                                                ...prev.subOverrides[sub.id],
                                                notes: e.target.value,
                                              },
                                            },
                                          }))
                                        }
                                        placeholder="Alcance o acuerdo específico (ej. entregas región norte)"
                                        aria-label={`Notas en ${sub.name}`}
                                      />
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                        </div>
                      </div>
                    )}
                  </>
                )}

                <div className="form-section-divider">Direcciones</div>

                {createForm.addressesList.length > 0 && (
                  <div className="address-cards-stack">
                    {createForm.addressesList.map((addr, idx) => {
                      const addrFields = getEntityCountryFields(
                        addr.country || createForm.country,
                        countryProfile.code
                      )
                      return (
                      <div className="address-card-item" key={addr.id || idx}>
                        <div className="address-card-info">
                          <div className="address-card-street">
                            <MapPin size={12} className="address-pin-icon" />
                            <strong>{addr.street || 'Sin calle'}</strong>
                            {addr.colony ? `, ${addrFields.districtShortLabel} ${addr.colony}` : ''}
                            {addr.city ? `, ${addr.city}` : ''}
                            {addr.state ? `, ${addr.state}` : ''}
                            {addr.zipCode ? ` ${addrFields.postalShortLabel} ${addr.zipCode}` : ''}
                          </div>
                          <div className="address-card-badges">
                            {addr.isShipping && <span className="address-badge shipping">Envío</span>}
                            {addr.isBilling && <span className="address-badge billing">Facturación</span>}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="address-remove-btn"
                          title="Eliminar dirección"
                          onClick={() => {
                            setCreateForm({
                              ...createForm,
                              addressesList: createForm.addressesList.filter((_, i) => i !== idx),
                            })
                            toast.info('Dirección eliminada de la lista temporal.', 'Dirección eliminada')
                          }}
                        >
                          <X size={13} />
                        </button>
                      </div>
                      )
                    })}
                  </div>
                )}

                <label className="form-field">
                  <span>Calle y número</span>
                  <input
                    value={createForm.addressStreet}
                    onChange={(event) => setCreateForm({ ...createForm, addressStreet: event.target.value })}
                    placeholder={supplierAddressFields.streetPlaceholder}
                  />
                </label>

                <div className="form-grid">
                  <label className="form-field">
                    <span>{supplierAddressFields.districtLabel}</span>
                    <input
                      value={createForm.addressColony}
                      onChange={(event) => setCreateForm({ ...createForm, addressColony: event.target.value })}
                      placeholder={supplierAddressFields.districtPlaceholder}
                    />
                  </label>
                  <label className="form-field">
                    <span>{supplierAddressFields.postalLabel}</span>
                    <input
                      value={createForm.addressZip}
                      onChange={(event) => setCreateForm({ ...createForm, addressZip: event.target.value })}
                      placeholder={supplierAddressFields.postalPlaceholder}
                    />
                  </label>
                </div>

                <div className="form-grid">
                  <label className="form-field">
                    <span>Ciudad</span>
                    <input
                      value={createForm.addressCity}
                      onChange={(event) => setCreateForm({ ...createForm, addressCity: event.target.value })}
                      placeholder={supplierAddressFields.cityPlaceholder}
                    />
                  </label>
                  <label className="form-field">
                    <span>{supplierAddressFields.stateLabel}</span>
                    <input
                      value={createForm.addressState}
                      onChange={(event) => setCreateForm({ ...createForm, addressState: event.target.value })}
                      placeholder={supplierAddressFields.statePlaceholder}
                    />
                  </label>
                </div>

                <CountryDropdown
                  countries={countries}
                  value={createForm.addressCountry}
                  onChange={(code) => setCreateForm({ ...createForm, addressCountry: code })}
                  disabled={isSubmittingClient}
                  placeholder="Seleccionar país de la dirección"
                  id="supplier-address-country"
                  label="País de la dirección"
                />

                <div className="address-checkboxes-box">
                  <span className="checkboxes-legend">Tipo de dirección</span>
                  <div className="address-checkboxes-row">
                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        checked={createForm.addressIsShipping}
                        onChange={(event) => setCreateForm({ ...createForm, addressIsShipping: event.target.checked })}
                      />
                      <span>Dirección de envío</span>
                    </label>
                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        checked={createForm.addressIsBilling}
                        onChange={(event) => setCreateForm({ ...createForm, addressIsBilling: event.target.checked })}
                      />
                      <span>Dirección de facturación</span>
                    </label>
                  </div>
                  <small className="checkboxes-hint">Puedes marcar ambas casillas si esta dirección se utiliza para envío y facturación.</small>
                </div>

                <button
                  type="button"
                  className="button-add-address"
                  onClick={() => {
                    if (!createForm.addressStreet.trim() && !createForm.addressCity.trim() && !createForm.addressZip.trim()) {
                      setNotice('Ingresa al menos la calle o ciudad para registrar la dirección en la lista.')
                      toast.warning('Ingresa al menos la calle o ciudad para registrar la dirección en la lista.', 'Dirección incompleta')
                      return
                    }
                    const fallbackCountry = countryProfile.code === 'GLOBAL' ? 'US' : countryProfile.code
                    const newAddr: ClientAddress = {
                      id: `addr_${Date.now()}`,
                      street: createForm.addressStreet.trim(),
                      colony: createForm.addressColony.trim(),
                      city: createForm.addressCity.trim(),
                      state: createForm.addressState.trim(),
                      zipCode: createForm.addressZip.trim(),
                      country: createForm.addressCountry || createForm.country || fallbackCountry,
                      isShipping: createForm.addressIsShipping,
                      isBilling: createForm.addressIsBilling,
                    }
                    setCreateForm({
                      ...createForm,
                      addressesList: [...createForm.addressesList, newAddr],
                      addressStreet: '',
                      addressColony: '',
                      addressCity: '',
                      addressState: '',
                      addressZip: '',
                      addressCountry: createForm.country || fallbackCountry,
                      addressIsShipping: true,
                      addressIsBilling: true,
                    })
                    toast.success('Dirección guardada en la lista temporal.', 'Dirección agregada')
                  }}
                >
                  <Plus size={13} /> Guardar esta dirección y agregar otra
                </button>

                <div className="form-section-divider">Datos bancarios para pagos electrónicos (EBP)</div>
                <div className="form-grid">
                  <label className="form-field">
                    <span>{supplierEntityFields.taxIdLabel} ({supplierCountryName})</span>
                    <input
                      value={createForm.rfc}
                      maxLength={24}
                      onChange={(e) => setCreateForm({ ...createForm, rfc: e.target.value.toUpperCase() })}
                      placeholder={`Ej. ${supplierEntityFields.taxIdPlaceholder}`}
                    />
                  </label>
                  <label className="form-field">
                    <span>Banco receptor</span>
                    <input
                      value={createForm.bankName}
                      onChange={(e) => setCreateForm({ ...createForm, bankName: e.target.value })}
                      placeholder={`Ej. ${supplierEntityFields.bankSampleBanks.slice(0, 2).join(' / ') || 'Banco principal'}`}
                    />
                  </label>
                </div>
                <div className="form-grid">
                  <label className="form-field">
                    <span>{supplierEntityFields.bankRoutingLabel} ({supplierEntityFields.bankRoutingFormatHint})</span>
                    <input
                      className="mono"
                      maxLength={supplierEntityFields.bankRoutingMaxLength}
                      value={createForm.clabe}
                      onChange={(e) => setCreateForm({ ...createForm, clabe: e.target.value })}
                      placeholder={supplierEntityFields.bankRoutingPlaceholder}
                    />
                  </label>
                  <label className="form-field">
                    <span>Referencia numérica predeterminada</span>
                    <input
                      value={createForm.defaultReference}
                      onChange={(e) => setCreateForm({ ...createForm, defaultReference: e.target.value })}
                      placeholder="Ej. 1049201"
                    />
                  </label>
                </div>
              </>
              )
            })()}
            {createKind === 'opportunity' && <><label className="form-field"><span>Empresa</span><input required autoFocus value={createForm.company} onChange={(event) => setCreateForm({ ...createForm, company: event.target.value })} placeholder="Ej. Estudio Horizonte" /></label><div className="form-grid"><label className="form-field"><span>Contacto</span><input value={createForm.name} onChange={(event) => setCreateForm({ ...createForm, name: event.target.value })} placeholder="Nombre del contacto" /></label><label className="form-field"><span>Valor estimado ({activeCurrency})</span><input type="number" min="0" value={createForm.value} onChange={(event) => setCreateForm({ ...createForm, value: event.target.value })} placeholder="25000" /></label></div></>}
            {createKind === 'activity' && (
              <>
                <label className="form-field">
                  <span>Actividad *</span>
                  <input
                    required
                    autoFocus
                    value={createForm.title}
                    onChange={(event) => setCreateForm({ ...createForm, title: event.target.value })}
                    placeholder="Ej. Confirmar reunión"
                  />
                </label>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Empresa</span>
                    <input
                      value={createForm.company}
                      onChange={(event) => setCreateForm({ ...createForm, company: event.target.value })}
                      placeholder="Empresa relacionada"
                    />
                  </label>
                  <label className="form-field">
                    <span>Tipo de seguimiento</span>
                    <select
                      value={createForm.activityIcon}
                      onChange={(event) =>
                        setCreateForm({
                          ...createForm,
                          activityIcon: event.target.value as 'send' | 'phone' | 'check',
                        })
                      }
                    >
                      <option value="check">Revisión / Reunión</option>
                      <option value="phone">Llamada de seguimiento</option>
                      <option value="send">Envío de propuesta / correo</option>
                    </select>
                  </label>
                </div>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Fecha *</span>
                    <input
                      type="date"
                      required
                      value={createForm.activityDate}
                      onChange={(event) =>
                        setCreateForm({ ...createForm, activityDate: event.target.value })
                      }
                    />
                  </label>
                  <label className="form-field">
                    <span>Hora *</span>
                    <input
                      type="time"
                      required
                      value={createForm.time}
                      onChange={(event) => setCreateForm({ ...createForm, time: event.target.value })}
                    />
                  </label>
                </div>
                <label className="form-field">
                  <span>Notas de seguimiento</span>
                  <textarea
                    rows={2}
                    value={createForm.activityNotes}
                    onChange={(event) =>
                      setCreateForm({ ...createForm, activityNotes: event.target.value })
                    }
                    placeholder="Puntos clave a tratar o acuerdos esperados..."
                  />
                </label>
              </>
            )}
            <div className="create-modal-actions">
              <button className="button button-secondary" type="button" disabled={isSubmittingClient} onClick={closeCreate}>Cancelar</button>
              <button className="button button-primary" type="submit" disabled={isSubmittingClient}>
                <Plus size={14} /> {isSubmittingClient ? 'Enviando petición...' : `Crear ${createKind === 'client' ? 'cliente' : createKind === 'supplier' ? 'proveedor' : createKind === 'opportunity' ? 'oportunidad' : 'actividad'}`}
              </button>
            </div>
          </form>
        </section>
      </div>}

      {/* Modal: Configurar múltiples detalles bancarios + Packs EBP del Proveedor */}
      {editingSupplierBank && (() => {
        const supplierBankFields = getEntityCountryFields(
          editingSupplierBank.country,
          countryProfile.code
        )
        const currentAccounts = normalizeSupplierBankAccounts({
          company: editingSupplierBank.company,
          currency: editingSupplierBank.currency || 'MXN',
          bankName: editingSupplierBank.bankName,
          clabe: editingSupplierBank.clabe,
          accountNumber: editingSupplierBank.accountNumber,
          defaultReference: editingSupplierBank.defaultReference,
          bankPackValues: editingSupplierBank.bankPackValues,
          bankAccounts: editingSupplierBank.bankAccounts,
        })
        const usedAccIds = new Set<string>()
        ebpBatches.forEach((b) => {
          b.lines.forEach((l) => {
            if (l.selectedBankAccountId) usedAccIds.add(l.selectedBankAccountId)
          })
        })

        return (
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setEditingSupplierBank(null)
            }}
          >
            <section className="create-modal modal-wide" role="dialog" aria-modal="true">
              <div className="create-modal-heading">
                <div>
                  <div className="panel-kicker">PROVEEDOR · DETALLES BANCARIOS EBP</div>
                  <h2>{editingSupplierBank.company}</h2>
                  <p>
                    Registra una o varias cuentas bancarias (con moneda y parámetros EBP propios) para pagar facturas individuales o consolidadas.
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Cerrar"
                  onClick={() => setEditingSupplierBank(null)}
                >
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const primaryAcc = getPreferredSupplierBankAccount(
                    currentAccounts,
                    editingSupplierBank.currency || 'MXN'
                  )
                  const updatedSupplier: DirectoryRecord = {
                    ...editingSupplierBank,
                    bankAccounts: currentAccounts,
                    bankName: primaryAcc?.bankName || undefined,
                    clabe: primaryAcc?.clabe || undefined,
                    accountNumber: primaryAcc?.accountNumber || undefined,
                    defaultReference: primaryAcc?.defaultReference || undefined,
                    bankPackValues: primaryAcc?.bankPackValues || {},
                    lastActivity: 'Ahora',
                  }
                  setSupplierRecords((prev) =>
                    prev.map((s) =>
                      s.email === editingSupplierBank.email && s.company === editingSupplierBank.company
                        ? updatedSupplier
                        : s
                    )
                  )
                  if (updatedSupplier.id) {
                    void runApiSync(
                      Promise.all([
                        updateVendorRecordApi(updatedSupplier),
                        syncSupplierBankAccountsApi(updatedSupplier.id, currentAccounts),
                      ]),
                      'Error al actualizar datos bancarios'
                    )
                  }
                  toast.success(
                    `Detalles bancarios de ${editingSupplierBank.company} (${currentAccounts.length} cuenta(s)) actualizados para lotes EBP.`,
                    'Proveedor actualizado'
                  )
                  setEditingSupplierBank(null)
                }}
              >
                <div className="form-grid" style={{ marginBottom: 12 }}>
                  <label className="form-field">
                    <span>{supplierBankFields.taxIdLabel} del proveedor</span>
                    <input
                      className="mono"
                      maxLength={24}
                      placeholder={supplierBankFields.taxIdPlaceholder}
                      value={editingSupplierBank.rfc || ''}
                      onChange={(e) =>
                        setEditingSupplierBank({
                          ...editingSupplierBank,
                          rfc: e.target.value.toUpperCase(),
                        })
                      }
                    />
                  </label>
                  <label className="form-field">
                    <span>Moneda comercial principal</span>
                    <select
                      value={
                        activeOperatingCurrencies.some(
                          (c) => c.code === (editingSupplierBank.currency || activeCurrency)
                        )
                          ? editingSupplierBank.currency || activeCurrency
                          : activeOperatingCurrencies[0]?.code || activeCurrency
                      }
                      onChange={(e) =>
                        setEditingSupplierBank({
                          ...editingSupplierBank,
                          currency: e.target.value,
                        })
                      }
                    >
                      {activeOperatingCurrencies.map((cur) => (
                        <option key={cur.code} value={cur.code}>
                          {cur.code} · {cur.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <SupplierBankAccountsManager
                  accounts={currentAccounts}
                  installedPacks={ebpPacks}
                  usedAccountIds={usedAccIds}
                  defaultCurrency={editingSupplierBank.currency || 'MXN'}
                  countryCode={editingSupplierBank.country}
                  onChange={(nextAccounts) =>
                    setEditingSupplierBank({
                      ...editingSupplierBank,
                      bankAccounts: nextAccounts,
                    })
                  }
                />

                <div className="create-modal-actions" style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setEditingSupplierBank(null)}
                  >
                    Cancelar
                  </button>
                  <button type="submit" className="button button-primary">
                    <Check size={14} /> Guardar detalles bancarios
                  </button>
                </div>
              </form>
            </section>
          </div>
        )
      })()}

      {/* Ficha de Cliente / Proveedor (mismo diseño que Ficha de Empleados) */}
      {detailDirectory && (() => {
        const isSup = detailDirectory.kind === 'supplier'
        const rec = detailDirectory.record
        const relatedDocs = isSup
          ? payables.filter((b) => b.supplierCompany.toLowerCase() === rec.company.toLowerCase())
          : receivables.filter((r) => r.clientCompany.toLowerCase() === rec.company.toLowerCase())
        const openBalance = relatedDocs.reduce((s, d) => s + d.balance, 0)
        const totalVolume = relatedDocs.reduce((s, d) => s + d.total, 0)

        return (
          <DirectorySheetModal
            kind={detailDirectory.kind}
            record={rec}
            installedPacks={ebpPacks}
            subsidiaries={subsidiaries}
            openBalance={openBalance}
            totalVolume={totalVolume}
            documentsCount={relatedDocs.length}
            onClose={() => setDetailDirectory(null)}
            onQuickStatusChange={(nextStatus) => {
              const updated = { ...rec, status: nextStatus, lastActivity: 'Ahora' }
              if (isSup) {
                setSupplierRecords((prev) =>
                  prev.map((s) =>
                    s.email === rec.email && s.company === rec.company ? updated : s
                  )
                )
                void runApiSync(updateVendorRecordApi(updated), 'Error al actualizar proveedor')
              } else {
                setClientRecords((prev) =>
                  prev.map((c) =>
                    c.email === rec.email && c.company === rec.company ? updated : c
                  )
                )
                void runApiSync(updateClientRecordApi(updated), 'Error al actualizar cliente')
              }
              setDetailDirectory({ kind: detailDirectory.kind, record: updated })
              toast.info(
                `Estado de ${rec.company} cambiado a ${nextStatus}.`,
                'Estado actualizado'
              )
            }}
            onEdit={() => {
              const snapshot = JSON.parse(JSON.stringify(rec)) as DirectoryRecord
              const kindCopy = detailDirectory.kind
              setDetailDirectory(null)
              setEditingDirectory({
                kind: kindCopy,
                originalEmail: rec.email,
                originalCompany: rec.company,
                record: snapshot,
              })
            }}
            onEditBank={
              isSup
                ? () => {
                    const snapshot = JSON.parse(JSON.stringify(rec)) as DirectoryRecord
                    setDetailDirectory(null)
                    setEditingSupplierBank(snapshot)
                  }
                : undefined
            }
          />
        )
      })()}

      {/* Modal: Editar ficha de Cliente o Proveedor */}
      {editingDirectory && (
        <DirectoryEditModal
          kind={editingDirectory.kind}
          record={editingDirectory.record}
          installedPacks={ebpPacks}
          subsidiaries={subsidiaries}
          onClose={() => setEditingDirectory(null)}
          onDelete={
            canDeleteInSection(
              'CRM',
              editingDirectory.kind === 'supplier' ? 'Proveedores' : 'Clientes',
              activeSectionAccess,
              isFullAdmin,
              activeSessionProfile.isActive
            )
              ? () => {
                  const targetName = editingDirectory.originalCompany
                  const targetId = editingDirectory.record.id
                  const isSup = editingDirectory.kind === 'supplier'
                  if (isSup) {
                    setSupplierRecords((prev) =>
                      prev.filter(
                        (s) =>
                          !(
                            s.email === editingDirectory.originalEmail &&
                            s.company === editingDirectory.originalCompany
                          )
                      )
                    )
                    void runApiSync(deleteVendorRecordApi(targetId), 'Error al eliminar proveedor')
                  } else {
                    setClientRecords((prev) =>
                      prev.filter(
                        (c) =>
                          !(
                            c.email === editingDirectory.originalEmail &&
                            c.company === editingDirectory.originalCompany
                          )
                      )
                    )
                    void runApiSync(deleteClientRecordApi(targetId), 'Error al eliminar cliente')
                  }
                  setEditingDirectory(null)
                  setDetailDirectory(null)
                  setNotice(
                    `${isSup ? 'Proveedor' : 'Cliente'} “${targetName}” eliminado del directorio.`
                  )
                  toast.info(
                    `${isSup ? 'Proveedor' : 'Cliente'} “${targetName}” eliminado del directorio.`,
                    isSup ? 'Proveedor eliminado' : 'Cliente eliminado'
                  )
                }
              : undefined
          }
          onSave={(updated) => {
            const mergedUpdated: DirectoryRecord = {
              ...updated,
              id: updated.id ?? editingDirectory.record.id,
            }
            if (editingDirectory.kind === 'supplier') {
              setSupplierRecords((prev) =>
                prev.map((s) =>
                  s.email === editingDirectory.originalEmail &&
                  s.company === editingDirectory.originalCompany
                    ? mergedUpdated
                    : s
                )
              )
              void runApiSync(updateVendorRecordApi(mergedUpdated), 'Error al actualizar proveedor')
            } else {
              setClientRecords((prev) =>
                prev.map((c) =>
                  c.email === editingDirectory.originalEmail &&
                  c.company === editingDirectory.originalCompany
                    ? mergedUpdated
                    : c
                )
              )
              void runApiSync(updateClientRecordApi(mergedUpdated), 'Error al actualizar cliente')
            }
            toast.success(
              `Ficha de ${mergedUpdated.company} actualizada correctamente.`,
              editingDirectory.kind === 'supplier' ? 'Proveedor actualizado' : 'Cliente actualizado'
            )
            setEditingDirectory(null)
          }}
        />
      )}

      {/* Modal: Editar ficha de Oportunidad */}
      {editingOpportunity && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditingOpportunity(null)
          }}
        >
          <section className="create-modal" role="dialog" aria-modal="true" aria-labelledby="edit-opp-title">
            <div className="create-modal-heading">
              <div>
                <div className="panel-kicker">CRM · OPORTUNIDAD COMERCIAL</div>
                <h2 id="edit-opp-title">Editar ficha de oportunidad</h2>
                <p>Actualiza la etapa comercial, valor estimado, contacto o elimina esta oportunidad.</p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Cerrar"
                onClick={() => setEditingOpportunity(null)}
              >
                <X size={16} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                const cleanCompany = editingOpportunity.company.trim()
                if (!cleanCompany) return
                const cleanValue = Math.max(0, Number(editingOpportunity.value) || 0)
                const stageTone: 'blue' | 'amber' | 'green' =
                  editingOpportunity.stage === 'Negociación'
                    ? 'amber'
                    : editingOpportunity.stage === 'Calificada' || editingOpportunity.stage === 'Ganada'
                    ? 'green'
                    : 'blue'
                const initials =
                  cleanCompany
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase() || '')
                    .join('') || 'OP'
                const existingOpp = opportunityRecords[editingOpportunity.index]
                const updatedOpp = existingOpp
                  ? {
                      ...existingOpp,
                      company: cleanCompany,
                      person: editingOpportunity.person.trim() || 'Sin contacto',
                      initials,
                      value: cleanValue,
                      stage: editingOpportunity.stage,
                      stageTone,
                      date: editingOpportunity.date.trim()
                        ? fromIsoToShortDate(editingOpportunity.date)
                        : existingOpp.date,
                    }
                  : null
                setOpportunityRecords((prev) =>
                  prev.map((item, idx) =>
                    idx === editingOpportunity.index && updatedOpp ? updatedOpp : item
                  )
                )
                if (updatedOpp) {
                  void runApiSync(updateOpportunityApi(updatedOpp), 'Error al actualizar oportunidad')
                }
                toast.success(
                  `Oportunidad de “${cleanCompany}” actualizada correctamente.`,
                  'Oportunidad actualizada'
                )
                setEditingOpportunity(null)
              }}
            >
              <label className="form-field">
                <span>Empresa *</span>
                <input
                  required
                  autoFocus
                  value={editingOpportunity.company}
                  onChange={(e) =>
                    setEditingOpportunity({ ...editingOpportunity, company: e.target.value })
                  }
                />
              </label>

              <div className="form-grid-2">
                <label className="form-field">
                  <span>Contacto</span>
                  <input
                    value={editingOpportunity.person}
                    onChange={(e) =>
                      setEditingOpportunity({ ...editingOpportunity, person: e.target.value })
                    }
                  />
                </label>
                <label className="form-field">
                  <span>Valor estimado (MXN)</span>
                  <input
                    type="number"
                    min={0}
                    value={editingOpportunity.value}
                    onChange={(e) =>
                      setEditingOpportunity({ ...editingOpportunity, value: e.target.value })
                    }
                  />
                </label>
              </div>

              <div className="form-grid-2">
                <label className="form-field">
                  <span>Etapa</span>
                  <select
                    value={editingOpportunity.stage}
                    onChange={(e) =>
                      setEditingOpportunity({ ...editingOpportunity, stage: e.target.value })
                    }
                  >
                    <option value="Calificada">Calificada</option>
                    <option value="Propuesta">Propuesta</option>
                    <option value="Negociación">Negociación</option>
                    <option value="Ganada">Ganada</option>
                    <option value="Perdida">Perdida</option>
                  </select>
                </label>
                <label className="form-field">
                  <span>Fecha / Seguimiento</span>
                  <input
                    type="date"
                    value={editingOpportunity.date}
                    onChange={(e) =>
                      setEditingOpportunity({ ...editingOpportunity, date: e.target.value })
                    }
                  />
                </label>
              </div>

              <div
                className={`create-modal-actions ${
                  canDeleteInSection(
                    'CRM',
                    'Oportunidades',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )
                    ? 'has-delete-action'
                    : ''
                }`}
              >
                {canDeleteInSection(
                  'CRM',
                  'Oportunidades',
                  activeSectionAccess,
                  isFullAdmin,
                  activeSessionProfile.isActive
                ) && (
                  <div className="modal-delete-slot">
                    {!confirmDeleteOpp ? (
                      <button
                        type="button"
                        className="button button-danger-outline"
                        onClick={() => setConfirmDeleteOpp(true)}
                      >
                        <Trash2 size={14} /> Eliminar oportunidad
                      </button>
                    ) : (
                      <div className="modal-delete-confirm">
                        <span>
                          ¿Eliminar a <strong>{editingOpportunity.company}</strong>?
                        </span>
                        <button
                          type="button"
                          className="button button-danger-solid"
                          onClick={() => {
                            const targetName = editingOpportunity.company
                            const targetIdx = editingOpportunity.index
                            const targetOppId = opportunityRecords[targetIdx]?.id
                            setOpportunityRecords((prev) =>
                              prev.filter((_, idx) => idx !== targetIdx)
                            )
                            void runApiSync(deleteOpportunityApi(targetOppId), 'Error al eliminar oportunidad')
                            setEditingOpportunity(null)
                            setConfirmDeleteOpp(false)
                            setNotice(`Oportunidad de “${targetName}” eliminada del pipeline.`)
                            toast.info(
                              `Oportunidad de “${targetName}” eliminada del pipeline.`,
                              'Oportunidad eliminada'
                            )
                          }}
                        >
                          <Trash2 size={13} /> Confirmar
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => setConfirmDeleteOpp(false)}
                        >
                          Conservar
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div className="modal-primary-actions-slot">
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setEditingOpportunity(null)}
                  >
                    Cancelar
                  </button>
                  <button type="submit" className="button button-primary">
                    <BadgeCheck size={14} /> Guardar cambios
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Modal: Editar ficha de Actividad */}
      {editingActivity && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditingActivity(null)
          }}
        >
          <section className="create-modal" role="dialog" aria-modal="true" aria-labelledby="edit-act-title">
            <div className="create-modal-heading">
              <div>
                <div className="panel-kicker">CRM · AGENDA COMERCIAL</div>
                <h2 id="edit-act-title">Editar ficha de actividad</h2>
                <p>Modifica el título, empresa, horario, tipo de seguimiento o elimina esta actividad.</p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Cerrar"
                onClick={() => setEditingActivity(null)}
              >
                <X size={16} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                const cleanTitle = editingActivity.title.trim()
                if (!cleanTitle) return
                const existingAct = activityRecords[editingActivity.index]
                const updatedAct: CrmActivity | null = existingAct
                  ? {
                      ...existingAct,
                      title: cleanTitle,
                      company: editingActivity.company.trim() || 'Sin empresa',
                      date: editingActivity.date || CRM_TODAY_ISO,
                      time: editingActivity.time,
                      icon: editingActivity.icon,
                      tone: editingActivity.tone,
                      status: editingActivity.status,
                      notes: editingActivity.notes.trim() || undefined,
                    }
                  : null
                setActivityRecords((prev) =>
                  prev.map((item, idx) =>
                    idx === editingActivity.index && updatedAct ? updatedAct : item
                  )
                )
                if (updatedAct) {
                  void runApiSync(updateActivityApi(updatedAct), 'Error al actualizar actividad')
                }
                toast.success(
                  `Actividad “${cleanTitle}” actualizada correctamente.`,
                  'Actividad actualizada'
                )
                setEditingActivity(null)
              }}
            >
              <label className="form-field">
                <span>Actividad *</span>
                <input
                  required
                  autoFocus
                  value={editingActivity.title}
                  onChange={(e) =>
                    setEditingActivity({ ...editingActivity, title: e.target.value })
                  }
                />
              </label>

              <div className="form-grid-2">
                <label className="form-field">
                  <span>Empresa relacionada</span>
                  <input
                    value={editingActivity.company}
                    onChange={(e) =>
                      setEditingActivity({ ...editingActivity, company: e.target.value })
                    }
                  />
                </label>
                <label className="form-field">
                  <span>Estado</span>
                  <select
                    value={editingActivity.status}
                    onChange={(e) =>
                      setEditingActivity({
                        ...editingActivity,
                        status: e.target.value as CrmActivityStatus,
                      })
                    }
                  >
                    <option value="Pendiente">Pendiente</option>
                    <option value="Completada">Completada</option>
                    <option value="Reprogramada">Reprogramada</option>
                  </select>
                </label>
              </div>

              <div className="form-grid-2">
                <label className="form-field">
                  <span>Fecha *</span>
                  <input
                    type="date"
                    required
                    value={editingActivity.date}
                    onChange={(e) =>
                      setEditingActivity({ ...editingActivity, date: e.target.value })
                    }
                  />
                </label>
                <label className="form-field">
                  <span>Hora *</span>
                  <input
                    type="time"
                    required
                    value={editingActivity.time}
                    onChange={(e) =>
                      setEditingActivity({ ...editingActivity, time: e.target.value })
                    }
                  />
                </label>
              </div>

              <label className="form-field">
                <span>Tipo de seguimiento</span>
                <select
                  value={editingActivity.icon}
                  onChange={(e) => {
                    const nextIcon = e.target.value
                    const nextTone: 'blue' | 'amber' | 'green' =
                      nextIcon === 'send' ? 'blue' : nextIcon === 'phone' ? 'amber' : 'green'
                    setEditingActivity({ ...editingActivity, icon: nextIcon, tone: nextTone })
                  }}
                >
                  <option value="send">Envío de propuesta / correo</option>
                  <option value="phone">Llamada de seguimiento</option>
                  <option value="check">Revisión / Tarea interna</option>
                </select>
              </label>

              <label className="form-field">
                <span>Notas de seguimiento</span>
                <textarea
                  rows={2}
                  value={editingActivity.notes}
                  onChange={(e) =>
                    setEditingActivity({ ...editingActivity, notes: e.target.value })
                  }
                  placeholder="Acuerdos, contexto o siguiente paso..."
                />
              </label>

              <div
                className={`create-modal-actions ${
                  canDeleteInSection(
                    'CRM',
                    'Actividades',
                    activeSectionAccess,
                    isFullAdmin,
                    activeSessionProfile.isActive
                  )
                    ? 'has-delete-action'
                    : ''
                }`}
              >
                {canDeleteInSection(
                  'CRM',
                  'Actividades',
                  activeSectionAccess,
                  isFullAdmin,
                  activeSessionProfile.isActive
                ) && (
                  <div className="modal-delete-slot">
                    {!confirmDeleteAct ? (
                      <button
                        type="button"
                        className="button button-danger-outline"
                        onClick={() => setConfirmDeleteAct(true)}
                      >
                        <Trash2 size={14} /> Eliminar actividad
                      </button>
                    ) : (
                      <div className="modal-delete-confirm">
                        <span>
                          ¿Eliminar <strong>{editingActivity.title}</strong>?
                        </span>
                        <button
                          type="button"
                          className="button button-danger-solid"
                          onClick={() => {
                            const targetTitle = editingActivity.title
                            const targetIdx = editingActivity.index
                            const targetActId = activityRecords[targetIdx]?.id
                            setActivityRecords((prev) =>
                              prev.filter((_, idx) => idx !== targetIdx)
                            )
                            void runApiSync(deleteActivityApi(targetActId), 'Error al eliminar actividad')
                            setEditingActivity(null)
                            setConfirmDeleteAct(false)
                            setNotice(`Actividad “${targetTitle}” eliminada de la agenda.`)
                            toast.info(
                              `Actividad “${targetTitle}” eliminada de la agenda.`,
                              'Actividad eliminada'
                            )
                          }}
                        >
                          <Trash2 size={13} /> Confirmar
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => setConfirmDeleteAct(false)}
                        >
                          Conservar
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div className="modal-primary-actions-slot">
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setEditingActivity(null)}
                  >
                    Cancelar
                  </button>
                  <button type="submit" className="button button-primary">
                    <BadgeCheck size={14} /> Guardar cambios
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Global EBP Batch Wizard Modal (launched from CRM Payroll, Purchases Invoices or Finance Payables) */}
      {globalEbpWizard.isOpen && (
        <EbpBatchWizardModal
          isOpen={globalEbpWizard.isOpen}
          batchType={globalEbpWizard.batchType}
          defaultAggregationMode={globalEbpWizard.defaultAggregationMode}
          sourceRefId={globalEbpWizard.sourceRefId}
          sourceFolio={globalEbpWizard.sourceFolio}
          candidates={globalEbpWizard.candidates}
          suppliers={supplierRecords.map((s) => ({
            name: s.name,
            company: s.company,
            email: s.email,
            rfc: s.rfc,
            currency: s.currency,
            bankName: s.bankName,
            clabe: s.clabe,
            accountNumber: s.accountNumber,
            defaultReference: s.defaultReference,
            bankPackValues: s.bankPackValues,
            bankAccounts: s.bankAccounts,
          }))}
          usedSupplierBankAccountIds={usedSupplierBankAccountIds}
          packs={ebpPacks}
          bankAccounts={bankAccounts}
          existingBatchesCount={ebpBatches.length}
          onClose={() => setGlobalEbpWizard((prev) => ({ ...prev, isOpen: false }))}
          onUpdateBankAccountPackValues={handleUpdateBankAccountPackValues}
          onUpdateSupplierBankAccounts={handleUpdateSupplierBankAccounts}
          onCreateBatch={(batch) => {
            setEbpBatches((prev) => [batch, ...prev])
            void runApiSync(
              createEbpBatchApi(batch).then((remoteId) => {
                if (remoteId) {
                  setEbpBatches((prev) =>
                    prev.map((b) => (b.id === batch.id ? { ...b, id: remoteId } : b))
                  )
                }
              }),
              'Error al crear lote EBP'
            )
            navigateToFinanceSection('Pagos Bancarios')
          }}
        />
      )}

      {roleLoginDialogMode && (
        <RoleSessionSelectorModal
          isOpen={true}
          mode={roleLoginDialogMode}
          roleDefinitions={roleDefinitions}
          workspaceUsers={workspaceUsers}
          currentUserId={activeSessionProfile.baseUserId}
          currentRoleId={activeSessionProfile.activeRoleId}
          onClose={() => setRoleLoginDialogMode(null)}
          onConfirmSession={({ userId, roleSelection }) =>
            handleSwitchActiveRole(roleSelection, userId)
          }
        />
      )}

      <GlobalSearchModal
        isOpen={isGlobalSearchOpen}
        items={globalSearchItems}
        onClose={() => setIsGlobalSearchOpen(false)}
        onNavigateTarget={(target: GlobalSearchTarget) => {
          setMenuOpen(false)
          if (target.module === 'Inicio') {
            navigateTo('Inicio')
          } else if (target.module === 'CRM') {
            if (target.action === 'new' && target.section === 'Clientes') {
              openCreate('client')
              return
            }
            navigateToCrmSection(target.section || 'Resumen')
          } else if (target.module === 'Ventas') {
            if (target.action === 'new' && target.section === 'Facturas') {
              navigateToSalesSection('Facturas')
              return
            }
            if (target.section === 'Facturas' && target.entityId) {
              setPresetInvoiceIdToView(target.entityId)
            }
            navigateToSalesSection((target.section as SalesSectionTab) || 'Resumen')
          } else if (target.module === 'Compras') {
            navigateToPurchasesSection((target.section as PurchasesSectionTab) || 'Resumen')
          } else if (target.module === 'Operaciones') {
            navigateToOperationsSection(
              (target.section as OperationsSectionTab) || 'Inventario'
            )
          } else if (target.module === 'Finanzas') {
            navigateToFinanceSection(
              (target.section as 'Cobros' | 'Pagos' | 'Pagos Bancarios' | 'Cuentas contables' | 'Resumen') ||
                'Cobros'
            )
          } else if (target.module === 'Gastos') {
            navigateToExpensesSection((target.section as ExpensesSectionTab) || 'Resumen y control')
          } else if (target.module === 'Reportes') {
            navigateToReportsSection((target.section as ReportsSectionTab) || 'Resumen ejecutivo')
          } else if (target.module === 'Administración') {
            navigateToAdminSection((target.section as AdminSectionTab) || 'Subsidiarias')
          } else if (target.module === 'Configuración') {
            navigateToSettingSection(target.section || 'General')
          } else if (target.module === 'Soporte' || target.module === 'Centro de ayuda') {
            navigateTo('Centro de ayuda')
          } else {
            navigateTo(target.module)
          }
        }}
      />

      <WorkspaceSetupModal
        isOpen={isSetupChecklistOpen}
        workspaceName={workspaceMeta.workspaceName}
        steps={workspaceSetupSteps}
        completedCount={completedSetupCount}
        totalCount={totalSetupCount}
        progressPercent={setupProgressPercent}
        onClose={() => setIsSetupChecklistOpen(false)}
        onToggleStep={handleToggleSetupStep}
        onNavigateStep={handleNavigateSetupStep}
        onCompleteAll={handleCompleteAllSetupSteps}
        onResetProgress={handleResetSetupProgress}
      />

      <CsvImportModal
        isOpen={csvImportModalEntity !== null}
        entityKey={csvImportModalEntity || 'clients'}
        onClose={() => setCsvImportModalEntity(null)}
        onImportSuccess={handleCsvImportSuccess}
      />
    </div>
  )
}

function AuthGate() {
  const [authSession, setAuthSession] = useState<AuthSession | null>(() =>
    getInMemoryAuthSession()
  )
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(
    () => !getInMemoryAuthSession()
  )
  const [redirectTarget, setRedirectTarget] = useState<string | null>(() => {
    const current = window.location.pathname || '/'
    return current !== '/' ? `${current}${window.location.search}` : null
  })

  useEffect(() => {
    return subscribeAuthSession((nextSession) => {
      setAuthSession(nextSession)
    })
  }, [])

  useEffect(() => {
    if (getInMemoryAuthSession()) {
      setIsRestoringSession(false)
      return
    }

    let cancelled = false
    void refreshAuthSession().finally(() => {
      if (!cancelled) {
        setIsRestoringSession(false)
      }
    })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!authSession?.expiresAt) return
    const msUntilRefresh = Math.max(10_000, authSession.expiresAt - Date.now() - 60_000)
    const timerId = window.setTimeout(() => {
      void refreshAuthSession()
    }, msUntilRefresh)
    return () => window.clearTimeout(timerId)
  }, [authSession?.token, authSession?.expiresAt])

  const onboardingPending = isSessionOnboardingPending(authSession)

  useEffect(() => {
    if (isRestoringSession) return

    if (!authSession) {
      if (window.location.pathname !== '/') {
        const attempted = `${window.location.pathname}${window.location.search}`
        setRedirectTarget(attempted)
        window.history.replaceState({}, '', '/')
      }
      return
    }

    if (onboardingPending) {
      if (window.location.pathname !== '/setup') {
        window.history.replaceState({}, '', '/setup')
      }
      return
    }

    if (
      window.location.pathname === '/' ||
      window.location.pathname === '' ||
      window.location.pathname === '/setup'
    ) {
      window.history.replaceState({}, '', '/app')
    }
  }, [authSession, isRestoringSession, onboardingPending])

  useEffect(() => {
    const handleGatePopState = () => {
      if (isRestoringSession) return
      const path = window.location.pathname || '/'
      if (!authSession) {
        if (path !== '/') {
          setRedirectTarget(`${path}${window.location.search}`)
          window.history.replaceState({}, '', '/')
        }
      } else if (onboardingPending) {
        if (path !== '/setup') {
          window.history.replaceState({}, '', '/setup')
        }
      } else if (path === '/' || path === '' || path === '/setup') {
        window.history.replaceState({}, '', '/app')
      }
    }

    window.addEventListener('popstate', handleGatePopState)
    return () => window.removeEventListener('popstate', handleGatePopState)
  }, [authSession, isRestoringSession, onboardingPending])

  const postLoginLoaderFinishRef = useRef<FinishBackendRequest | null>(null)
  const releasePostLoginLoader = useCallback(() => {
    if (postLoginLoaderFinishRef.current) {
      postLoginLoaderFinishRef.current()
      postLoginLoaderFinishRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!authSession || onboardingPending) {
      releasePostLoginLoader()
    }
  }, [authSession, onboardingPending, releasePostLoginLoader])

  useEffect(() => {
    return () => {
      releasePostLoginLoader()
    }
  }, [releasePostLoginLoader])

  const handleAuthenticated = (session: AuthSession) => {
    setInMemoryAuthSession(session)
    if (isSessionOnboardingPending(session)) {
      releasePostLoginLoader()
      window.history.replaceState({}, '', '/setup')
      setAuthSession(session)
      return
    }

    if (!postLoginLoaderFinishRef.current) {
      postLoginLoaderFinishRef.current = beginBackendRequest({
        title: 'Preparando tu panel...',
        detail: 'Redirigiendo y sincronizando los datos de tu empresa.',
        kind: 'auth',
        minVisibleMs: 320,
      })
    }

    const target =
      redirectTarget &&
      redirectTarget !== '/' &&
      redirectTarget !== '' &&
      redirectTarget !== '/setup'
        ? redirectTarget
        : '/app'
    setRedirectTarget(null)
    window.history.pushState({}, '', target)
    setAuthSession(session)
  }

  const handleLogout = () => {
    releasePostLoginLoader()
    setRedirectTarget(null)
    setAuthSession(null)
    void logoutFromServer()
    window.history.pushState({}, '', '/')
  }

  if (isRestoringSession) {
    return (
      <div className="login-page">
        <div className="login-shell">
          <section className="login-card" aria-busy="true" aria-label="Restaurando sesión">
            <div className="login-brand">
              <div className="brand-mark" aria-hidden="true">
                <span>A</span>
                <i />
              </div>
              <div className="brand-name">
                AES <span>Nexus</span>
              </div>
            </div>
            <div className="login-skeleton">
              <div className="login-skeleton-line wide" />
              <div className="login-skeleton-line" />
              <div className="login-skeleton-line" />
              <div className="login-skeleton-btn" />
            </div>
          </section>
        </div>
      </div>
    )
  }

  if (!authSession) {
    return (
      <LoginView
        onAuthenticated={handleAuthenticated}
        redirectedFromPath={redirectTarget}
      />
    )
  }

  if (onboardingPending) {
    return (
      <AccountSetupWizard
        existingSession={authSession}
        onLogout={handleLogout}
        onCompleted={handleAuthenticated}
      />
    )
  }

  return (
    <AppContent
      authSession={authSession}
      onLogout={handleLogout}
      onWorkspaceHydrationStarted={releasePostLoginLoader}
    />
  )
}

export default function App() {
  return (
    <ToastProvider>
      <I18nProvider>
        <AuthGate />
        <BackendRequestLoader />
      </I18nProvider>
    </ToastProvider>
  )
}
