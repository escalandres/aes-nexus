import type { SubsidiaryEntity } from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { EmpresaRepository } from '../repositories/empresa.repository.ts'
import { ExternalMappingsRepository } from '../repositories/externalMappings.repository.ts'
import type { PaginationQuery, TenantContext } from '../types/common.ts'
import { resolveExternalFields } from './integrations.service.ts'

export const MAX_SUBSIDIARY_HIERARCHY_LEVEL = 3

export interface CreateEmpresaInput {
  code: string
  legalName: string
  tradeName: string
  taxId: string
  country: string
  currency?: string
  status?: 'Activa' | 'Inactiva'
  isHeadquarters?: boolean
  parentSubsidiaryId?: string | null
  linkedDepartmentIds?: string[]
  linkedLocationIds?: string[]
  externalId?: string | null
  externalSource?: string | null
}

export interface UpdateEmpresaInput {
  code?: string
  legalName?: string
  tradeName?: string
  taxId?: string
  country?: string
  currency?: string
  status?: 'Activa' | 'Inactiva'
  isHeadquarters?: boolean
  parentSubsidiaryId?: string | null
  linkedDepartmentIds?: string[]
  linkedLocationIds?: string[]
  externalId?: string | null
  externalSource?: string | null
}

function resolveSubsidiaryLevel(
  targetId: string,
  byId: Map<string, SubsidiaryEntity>,
  hqId: string | null
): number {
  const visited = new Set<string>()
  let level = 1
  let cursor = byId.get(targetId)
  while (cursor && !cursor.isHeadquarters && level <= 5) {
    if (visited.has(cursor.id)) break
    visited.add(cursor.id)
    const nextParentId = cursor.parentSubsidiaryId || (hqId && hqId !== cursor.id ? hqId : null)
    if (!nextParentId || !byId.has(nextParentId)) break
    level += 1
    cursor = byId.get(nextParentId)
  }
  return level
}

function hasHierarchyCycle(
  subsidiaryId: string,
  candidateParentId: string,
  byId: Map<string, SubsidiaryEntity>
): boolean {
  const visited = new Set<string>([subsidiaryId])
  let cursorId: string | null = candidateParentId
  while (cursorId) {
    if (visited.has(cursorId)) return true
    visited.add(cursorId)
    const node = byId.get(cursorId)
    cursorId = node?.parentSubsidiaryId || null
  }
  return false
}

export class EmpresaService {
  private readonly empresaRepo = new EmpresaRepository()
  private readonly mappingsRepo = new ExternalMappingsRepository()
  private readonly auditRepo = new AuditRepository()

  async listEmpresas(ctx: TenantContext, query: PaginationQuery) {
    return this.empresaRepo.list(ctx.organizationId, query, ctx.requestId)
  }

  async getEmpresa(ctx: TenantContext, id: string) {
    const empresa = await this.empresaRepo.findById(ctx.organizationId, id)
    if (!empresa) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Empresa no encontrada.')
    }
    return empresa
  }

  async getEmpresaByExternal(ctx: TenantContext, externalSource: string, externalId: string) {
    const empresa = await this.empresaRepo.findByExternal(ctx.organizationId, externalSource, externalId)
    if (!empresa) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `Empresa no encontrada para ${externalSource.toLowerCase()}:${externalId}.`
      )
    }
    return empresa
  }

  private resolveValidatedParentOnCreate(
    allSubs: SubsidiaryEntity[],
    hq: SubsidiaryEntity | undefined,
    isHeadquarters: boolean,
    requestedParentId: string | null | undefined
  ): string | null {
    if (isHeadquarters) {
      if (requestedParentId) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          'La subsidiaria matriz es la raíz de nivel 1 y no puede depender de otra subsidiaria.'
        )
      }
      return null
    }

    const byId = new Map(allSubs.map((s) => [s.id, s]))
    const hqId = hq?.id || allSubs[0]?.id || null
    const candidateParentId = requestedParentId || hqId
    if (!candidateParentId) return null

    const parent = byId.get(candidateParentId)
    if (!parent) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        'La subsidiaria superior seleccionada no existe o fue eliminada.'
      )
    }

    const parentLevel = resolveSubsidiaryLevel(parent.id, byId, hqId)
    if (parentLevel >= MAX_SUBSIDIARY_HIERARCHY_LEVEL) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `La jerarquía admite un máximo de ${MAX_SUBSIDIARY_HIERARCHY_LEVEL} niveles (Matriz → Regional/Sub-holding → Filial). “${parent.tradeName || parent.legalName}” ya está en nivel ${parentLevel}.`
      )
    }

    return parent.id
  }

  private resolveValidatedParentOnUpdate(
    allSubs: SubsidiaryEntity[],
    existing: SubsidiaryEntity,
    hq: SubsidiaryEntity | undefined,
    requestedParentId: string | null | undefined
  ): string | null | undefined {
    if (requestedParentId === undefined) {
      return existing.isHeadquarters ? null : undefined
    }

    if (existing.isHeadquarters) {
      if (requestedParentId !== null) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          'La subsidiaria matriz es la raíz de nivel 1 y no puede depender de otra subsidiaria.'
        )
      }
      return null
    }

    const byId = new Map(allSubs.map((s) => [s.id, s]))
    const hqId = hq?.id || allSubs.find((s) => s.id !== existing.id)?.id || null
    const candidateParentId = requestedParentId || hqId
    if (!candidateParentId) return null

    if (candidateParentId === existing.id) {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Una subsidiaria no puede depender de sí misma.')
    }

    const parent = byId.get(candidateParentId)
    if (!parent) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        'La subsidiaria superior seleccionada no existe o fue eliminada.'
      )
    }

    if (hasHierarchyCycle(existing.id, parent.id, byId)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No es posible asignar esa dependencia porque generaría una referencia circular.'
      )
    }

    const parentLevel = resolveSubsidiaryLevel(parent.id, byId, hqId)
    if (parentLevel >= MAX_SUBSIDIARY_HIERARCHY_LEVEL) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `La jerarquía admite un máximo de ${MAX_SUBSIDIARY_HIERARCHY_LEVEL} niveles. “${parent.tradeName || parent.legalName}” ya se encuentra en nivel ${parentLevel}.`
      )
    }

    const hasChildren = allSubs.some(
      (s) => s.id !== existing.id && (s.parentSubsidiaryId || (hqId && !s.isHeadquarters ? hqId : null)) === existing.id
    )
    if (hasChildren && parentLevel + 1 >= MAX_SUBSIDIARY_HIERARCHY_LEVEL) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No puedes mover esta subsidiaria a nivel 3 mientras tenga filiales dependientes; reasigna primero sus filiales.'
      )
    }

    return parent.id
  }

  async createEmpresa(ctx: TenantContext, input: CreateEmpresaInput) {
    const code = input.code.trim().toUpperCase()
    const duplicateCode = await this.empresaRepo.findByCode(ctx.organizationId, code)
    if (duplicateCode) {
      throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe una empresa con el código '${code}'.`)
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const duplicateExt = await this.empresaRepo.findByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (duplicateExt) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una empresa registrada para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const allSubs = await this.empresaRepo.listAllActive(ctx.organizationId)
    const existingHq =
      allSubs.find((s) => s.isHeadquarters && s.code.trim().toUpperCase() === 'MATRIZ') ||
      allSubs.find((s) => s.isHeadquarters)
    const activeSubsidiariesCount = allSubs.length

    let resolvedIsHeadquarters = false
    if (activeSubsidiariesCount === 0 && !existingHq) {
      resolvedIsHeadquarters = input.isHeadquarters ?? true
    } else if (input.isHeadquarters === true) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Solo puede existir una subsidiaria matriz (${
          existingHq?.tradeName || existingHq?.legalName || 'creada al configurar la empresa'
        }). Las nuevas subsidiarias no pueden marcarse como matriz.`
      )
    }

    const resolvedParentSubsidiaryId = this.resolveValidatedParentOnCreate(
      allSubs,
      existingHq,
      resolvedIsHeadquarters,
      input.parentSubsidiaryId
    )

    const created = await this.empresaRepo.create(ctx.organizationId, {
      code,
      legalName: input.legalName.trim(),
      tradeName: input.tradeName.trim(),
      taxId: input.taxId.trim().toUpperCase(),
      country: input.country.trim(),
      currency: input.currency ?? 'MXN',
      status: input.status ?? 'Activa',
      isHeadquarters: resolvedIsHeadquarters,
      parentSubsidiaryId: resolvedParentSubsidiaryId,
      linkedDepartmentIds: input.linkedDepartmentIds ?? [],
      linkedLocationIds: input.linkedLocationIds ?? [],
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'subsidiary',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Empresa',
      entityId: created.id,
      summary: `Alta de empresa '${created.tradeName}' (${created.code})${ext.externalId ? ` [${ext.externalSource}:${ext.externalId}]` : ''}.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateEmpresa(ctx: TenantContext, id: string, input: UpdateEmpresaInput) {
    const existing = await this.getEmpresa(ctx, id)

    if (input.code !== undefined) {
      const normalizedCode = input.code.trim().toUpperCase()
      const codeCollision = await this.empresaRepo.findByCode(ctx.organizationId, normalizedCode)
      if (codeCollision && codeCollision.id !== id) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `El código '${normalizedCode}' pertenece a otra empresa.`)
      }
    }

    let extPatch: { externalId?: string | null; externalSource?: string | null; externalSyncedAt?: string | null } = {}
    if (input.externalId !== undefined || input.externalSource !== undefined) {
      if (input.externalId === null) {
        extPatch = {
          externalId: null,
          externalSource: input.externalSource ?? null,
          externalSyncedAt: null,
        }
      } else {
        const ext = resolveExternalFields(ctx, {
          externalId: input.externalId ?? existing.externalId,
          externalSource: input.externalSource ?? existing.externalSource,
        })
        if (ext.externalId && ext.externalSource) {
          const collision = await this.empresaRepo.findByExternal(
            ctx.organizationId,
            ext.externalSource,
            ext.externalId
          )
          if (collision && collision.id !== id) {
            throw new AppError(
              409,
              'DUPLICATE_EXTERNAL_ID',
              `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otra empresa.`
            )
          }
          await this.mappingsRepo.upsertMapping({
            organizationId: ctx.organizationId,
            entityType: 'subsidiary',
            entityId: id,
            externalSystem: ext.externalSource,
            externalId: ext.externalId,
            syncDirection: 'bidirectional',
          })
        }
        extPatch = ext
      }
    }

    const allSubs = await this.empresaRepo.listAllActive(ctx.organizationId)
    const existingHq =
      allSubs.find((s) => s.isHeadquarters && s.code.trim().toUpperCase() === 'MATRIZ') ||
      allSubs.find((s) => s.isHeadquarters) ||
      allSubs[0]

    if (input.isHeadquarters !== undefined) {
      if (existing.isHeadquarters && input.isHeadquarters === false) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          'La subsidiaria matriz fue creada al configurar la empresa y no puede dejar de ser la matriz principal.'
        )
      }
      if (!existing.isHeadquarters && input.isHeadquarters === true && existingHq && existingHq.id !== id) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Solo puede existir una subsidiaria matriz (${
            existingHq.tradeName || existingHq.legalName
          }), creada en primer lugar al configurar la empresa.`
        )
      }
    }

    const resolvedParent = this.resolveValidatedParentOnUpdate(
      allSubs,
      existing,
      existingHq,
      input.parentSubsidiaryId
    )

    const updated = await this.empresaRepo.update(ctx.organizationId, id, {
      ...(input.code !== undefined ? { code: input.code.trim().toUpperCase() } : {}),
      ...(input.legalName !== undefined ? { legalName: input.legalName.trim() } : {}),
      ...(input.tradeName !== undefined ? { tradeName: input.tradeName.trim() } : {}),
      ...(input.taxId !== undefined ? { taxId: input.taxId.trim().toUpperCase() } : {}),
      ...(input.country !== undefined ? { country: input.country.trim() } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.isHeadquarters !== undefined ? { isHeadquarters: input.isHeadquarters } : {}),
      ...(resolvedParent !== undefined ? { parentSubsidiaryId: resolvedParent } : {}),
      ...(input.linkedDepartmentIds !== undefined ? { linkedDepartmentIds: input.linkedDepartmentIds } : {}),
      ...(input.linkedLocationIds !== undefined ? { linkedLocationIds: input.linkedLocationIds } : {}),
      ...extPatch,
    })

    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Empresa no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Empresa',
      entityId: id,
      summary: `Actualización de empresa '${updated.tradeName}' (${updated.code}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async deleteEmpresa(ctx: TenantContext, id: string) {
    const existing = await this.getEmpresa(ctx, id)
    if (existing.isHeadquarters) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No es posible eliminar la subsidiaria matriz principal creada al configurar la empresa.'
      )
    }
    const childrenCount = await this.empresaRepo.countActiveChildren(ctx.organizationId, id)
    if (childrenCount > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No es posible eliminar '${existing.tradeName}' porque tiene ${childrenCount} filial(es) dependiente(s). Reasigna o elimina primero sus filiales.`
      )
    }

    await this.empresaRepo.softDelete(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Empresa',
      entityId: id,
      summary: `Baja lógica de empresa '${existing.tradeName}' (${existing.code}).`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }
}
