import { ReportesRepository, type ReportFilterInput } from '../repositories/reportes.repository.ts'
import type { TenantContext } from '../types/common.ts'

export class ReportesService {
  private readonly repo = new ReportesRepository()

  getExecutiveSummary(ctx: TenantContext, filters: ReportFilterInput) {
    return this.repo.getExecutiveSummary(ctx.organizationId, filters)
  }

  getIncomeStatement(ctx: TenantContext, filters: ReportFilterInput) {
    return this.repo.getIncomeStatement(ctx.organizationId, filters)
  }

  getFinanceAndTreasury(ctx: TenantContext, filters: ReportFilterInput) {
    return this.repo.getFinanceAndTreasury(ctx.organizationId, filters)
  }

  getPayablesAndEbp(ctx: TenantContext, filters: ReportFilterInput) {
    return this.repo.getPayablesAndEbp(ctx.organizationId, filters)
  }

  getSalesAndReceivables(ctx: TenantContext, filters: ReportFilterInput) {
    return this.repo.getSalesAndReceivables(ctx.organizationId, filters)
  }

  getPurchasesAndInventory(ctx: TenantContext, filters: ReportFilterInput) {
    return this.repo.getPurchasesAndInventory(ctx.organizationId, filters)
  }

  getPayrollAndHr(ctx: TenantContext, filters: ReportFilterInput) {
    return this.repo.getPayrollAndHr(ctx.organizationId, filters)
  }
}
