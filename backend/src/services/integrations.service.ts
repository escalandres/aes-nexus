import { AppError } from '../errors/AppError.ts'
import { ActivityRepository } from '../repositories/activity.repository.ts'
import { AdminRepository } from '../repositories/admin.repository.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { ClientsRepository } from '../repositories/clients.repository.ts'
import { CompraRepository } from '../repositories/compra.repository.ts'
import { ConfiguracionRepository } from '../repositories/configuracion.repository.ts'
import { EmpleadoRepository } from '../repositories/empleado.repository.ts'
import { EmpresaRepository } from '../repositories/empresa.repository.ts'
import { ExternalMappingsRepository } from '../repositories/externalMappings.repository.ts'
import { FinanzasRepository } from '../repositories/finanzas.repository.ts'
import { GastosRepository } from '../repositories/gastos.repository.ts'
import { InventarioRepository } from '../repositories/inventario.repository.ts'
import { OperacionesRepository } from '../repositories/operaciones.repository.ts'
import { OpportunityRepository } from '../repositories/opportunity.repository.ts'
import { PayrollRepository } from '../repositories/payroll.repository.ts'
import { ProductoRepository } from '../repositories/producto.repository.ts'
import { SalesRepository } from '../repositories/sales.repository.ts'
import { SupplierBankAccountRepository } from '../repositories/supplierBankAccount.repository.ts'
import { VendorsRepository } from '../repositories/vendors.repository.ts'
import type { IntegrableEntityType, TenantContext } from '../types/common.ts'

export function resolveExternalFields(
  ctx: TenantContext,
  input: { externalId?: string | null; externalSource?: string | null }
): { externalId: string | null; externalSource: string | null; externalSyncedAt: string | null } {
  const externalId = input.externalId?.trim() || null
  const rawSource = input.externalSource?.trim().toLowerCase() || ctx.externalSystemHeader || null

  if (externalId && !rawSource) {
    throw new AppError(
      422,
      'EXTERNAL_SOURCE_REQUIRED',
      'Debe especificar externalSource (o encabezado X-External-System) cuando envía externalId.'
    )
  }

  return {
    externalId,
    externalSource: externalId ? rawSource : rawSource,
    externalSyncedAt: externalId ? new Date().toISOString() : null,
  }
}

export class IntegrationsService {
  private readonly mappingsRepo = new ExternalMappingsRepository()
  private readonly clientsRepo = new ClientsRepository()
  private readonly vendorsRepo = new VendorsRepository()
  private readonly bankAccountsRepo = new SupplierBankAccountRepository()
  private readonly payrollRepo = new PayrollRepository()
  private readonly opportunitiesRepo = new OpportunityRepository()
  private readonly activitiesRepo = new ActivityRepository()
  private readonly salesRepo = new SalesRepository()
  private readonly adminRepo = new AdminRepository()
  private readonly empresaRepo = new EmpresaRepository()
  private readonly empleadoRepo = new EmpleadoRepository()
  private readonly productoRepo = new ProductoRepository()
  private readonly compraRepo = new CompraRepository()
  private readonly inventarioRepo = new InventarioRepository()
  private readonly opsRepo = new OperacionesRepository()
  private readonly finanzasRepo = new FinanzasRepository()
  private readonly gastosRepo = new GastosRepository()
  private readonly configuracionRepo = new ConfiguracionRepository()
  private readonly auditRepo = new AuditRepository()

  async lookupByExternalId(
    ctx: TenantContext,
    entityType: IntegrableEntityType,
    externalSystem: string,
    externalId: string
  ) {
    const normSys = externalSystem.trim().toLowerCase()
    const mapping = await this.mappingsRepo.findByExternal(ctx.organizationId, entityType, normSys, externalId)
    if (mapping) {
      return {
        entityType: mapping.entityType,
        entityId: mapping.entityId,
        externalSystem: mapping.externalSystem,
        externalId: mapping.externalId,
        lastSyncedAt: mapping.lastSyncedAt,
      }
    }

    // Fallback check against native table columns (externalSource, externalId)
    let nativeMatch: { id: string; externalSyncedAt: string | null } | undefined
    if (entityType === 'client') {
      nativeMatch = await this.clientsRepo.findByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'supplier') {
      nativeMatch = await this.vendorsRepo.findByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'supplier_bank_account') {
      nativeMatch = await this.bankAccountsRepo.findByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'payroll_run') {
      nativeMatch = await this.payrollRepo.findByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'opportunity') {
      nativeMatch = await this.opportunitiesRepo.findByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'activity') {
      nativeMatch = await this.activitiesRepo.findByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'product') {
      nativeMatch =
        (await this.productoRepo.findByExternal(ctx.organizationId, normSys, externalId)) ||
        (await this.salesRepo.findCatalogByExternal(ctx.organizationId, normSys, externalId))
    } else if (entityType === 'employee') {
      nativeMatch = await this.empleadoRepo.findByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'purchase_requisition') {
      nativeMatch = await this.compraRepo.findRequisitionByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'purchase_order') {
      nativeMatch = await this.compraRepo.findByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'reception') {
      nativeMatch = await this.compraRepo.findReceptionByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'supplier_bill') {
      nativeMatch = await this.compraRepo.findBillByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'supplier_return') {
      nativeMatch = await this.compraRepo.findSupplierReturnByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'warehouse') {
      nativeMatch = await this.opsRepo.findWarehouseByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'inventory_item') {
      nativeMatch = await this.inventarioRepo.findByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'stock_movement') {
      nativeMatch = await this.opsRepo.findMovementByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'inventory_transfer') {
      nativeMatch = await this.opsRepo.findTransferByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'shipment') {
      nativeMatch = await this.opsRepo.findShipmentByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'quote') {
      nativeMatch = await this.salesRepo.findQuoteByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'sales_order') {
      nativeMatch = await this.salesRepo.findOrderByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'sales_invoice') {
      nativeMatch = await this.salesRepo.findInvoiceByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'customer_return') {
      nativeMatch = await this.salesRepo.findCustomerReturnByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'department') {
      nativeMatch = await this.adminRepo.findDepartmentByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'location') {
      nativeMatch = await this.adminRepo.findLocationByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'return_workflow') {
      nativeMatch = await this.adminRepo.findReturnWorkflowByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'subsidiary') {
      nativeMatch = await this.empresaRepo.findByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'bank_account') {
      nativeMatch = await this.finanzasRepo.findBankAccountByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'receivable') {
      nativeMatch = await this.finanzasRepo.findReceivableByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'payable') {
      nativeMatch = await this.finanzasRepo.findPayableByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'payment_transaction') {
      nativeMatch = await this.finanzasRepo.findTransactionByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'ebp_batch') {
      nativeMatch = await this.finanzasRepo.findEbpBatchByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'chart_account') {
      nativeMatch = await this.finanzasRepo.findChartAccountByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'expense') {
      nativeMatch = await this.gastosRepo.findExpenseByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'expense_budget') {
      nativeMatch = await this.gastosRepo.findBudgetByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'recurring_expense') {
      nativeMatch = await this.gastosRepo.findRecurringByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'workspace_user') {
      nativeMatch = await this.configuracionRepo.findUserByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'role_definition') {
      nativeMatch = await this.configuracionRepo.findRoleByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'category_stock_threshold') {
      nativeMatch = await this.configuracionRepo.findThresholdByExternal(ctx.organizationId, normSys, externalId)
    } else if (entityType === 'support_ticket') {
      nativeMatch = await this.configuracionRepo.findTicketByExternal(ctx.organizationId, normSys, externalId)
    }

    if (!nativeMatch) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `No existe registro '${entityType}' vinculado a ${normSys}:${externalId}.`
      )
    }

    return {
      entityType,
      entityId: nativeMatch.id,
      externalSystem: normSys,
      externalId,
      lastSyncedAt: nativeMatch.externalSyncedAt,
    }
  }

  async listMappings(ctx: TenantContext, entityType: IntegrableEntityType, entityId: string) {
    return this.mappingsRepo.listByEntity(ctx.organizationId, entityType, entityId)
  }

  async upsertMapping(
    ctx: TenantContext,
    input: {
      entityType: IntegrableEntityType
      entityId: string
      externalSystem: string
      externalId: string
      externalUrl?: string | null
      syncDirection?: 'inbound' | 'outbound' | 'bidirectional'
      payloadHash?: string | null
      metadata?: Record<string, unknown> | null
    }
  ) {
    const saved = await this.mappingsRepo.upsertMapping({
      organizationId: ctx.organizationId,
      ...input,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Mapeo ID Externo',
      entityId: saved.id,
      summary: `Vinculado ${saved.entityType} (${saved.entityId}) <-> ${saved.externalSystem}:${saved.externalId}.`,
      externalId: saved.externalId,
      externalSource: saved.externalSystem,
      externalSyncedAt: saved.lastSyncedAt,
    })

    return saved
  }

  async deleteMapping(ctx: TenantContext, mappingId: string) {
    const deleted = await this.mappingsRepo.deleteMapping(ctx.organizationId, mappingId)
    if (!deleted) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Mapeo externo no encontrado.')
    }
  }
}
