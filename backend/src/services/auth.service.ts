import crypto from 'node:crypto'
import { env } from '../config/env.ts'
import { AppError } from '../errors/AppError.ts'
import { signJwtRefreshToken, verifyJwtRefreshToken } from '../middlewares/jwtAuth.ts'
import { signSessionToken } from '../middlewares/tenantAuth.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { AuthRepository } from '../repositories/auth.repository.ts'
import type { RoleSectionPermissions, SectionAccessLevel, TenantContext } from '../types/common.ts'
import { validateIpAllowlist } from '../utils/ipAllowlist.ts'
import { hashPassword, verifyPassword } from '../utils/passwordHash.ts'
import { assertSafeExternalUrl } from '../utils/urlSecurity.ts'

const LEVEL_RANK: Record<SectionAccessLevel, number> = {
  none: 0,
  view: 1,
  create: 2,
  edit: 3,
  full: 4,
}

export class AuthService {
  private readonly authRepo = new AuthRepository()
  private readonly auditRepo = new AuditRepository()

  async getBootstrapStatus() {
    const hasAdmin = await this.authRepo.hasAnyUser()
    return {
      requiresBootstrap: !hasAdmin,
      passcodeRequired: Boolean(env.adminBootstrapPasscode),
    }
  }

  async bootstrapAdmin(input: {
    email: string
    fullName: string
    password: string
    passcode?: string
    externalId?: string | null
    externalSource?: string | null
  }) {
    if (await this.authRepo.hasAnyUser()) {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'El administrador inicial ya fue configurado.')
    }

    if (env.adminBootstrapPasscode) {
      const provided = Buffer.from(input.passcode || '', 'utf8')
      const expected = Buffer.from(env.adminBootstrapPasscode, 'utf8')
      if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
        throw new AppError(403, 'UNAUTHORIZED', 'Passcode de inicialización inválido.')
      }
    }

    const user = await this.authRepo.createInitialAdmin({
      email: input.email,
      fullName: input.fullName,
      password: input.password,
      externalId: input.externalId,
      externalSource: input.externalSource,
    })

    const orgs = await this.authRepo.listOrganizationsForUser(user)
    const token = signSessionToken(user.id, user.organizationIds)
    const refresh = signJwtRefreshToken(user.id, user.organizationIds)
    await this.authRepo.registerRefreshToken({
      id: refresh.tokenId,
      familyId: refresh.familyId,
      userId: user.id,
      rawToken: refresh.token,
      expiresAt: refresh.expiresAtIso,
    })

    await this.auditRepo.append({
      organizationId: orgs[0].id,
      category: 'security',
      operation: 'create',
      actorName: user.fullName,
      entityType: 'Usuario Administrador',
      entityId: user.id,
      summary: `Inicialización segura del administrador principal (${user.email}).`,
      externalId: user.externalId,
      externalSource: user.externalSource,
      externalSyncedAt: user.externalSyncedAt,
    })

    return {
      token,
      expiresInSeconds: env.jwtExpiresInSeconds,
      refreshToken: refresh.token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        avatarInitials: user.avatarInitials,
        externalId: user.externalId,
        externalSource: user.externalSource,
        externalSyncedAt: user.externalSyncedAt,
      },
      organizations: orgs.map((o) => ({
        id: o.id,
        slug: o.slug,
        name: o.name,
        status: o.status,
        reportingCurrency: o.reportingCurrency,
        externalId: o.externalId,
        externalSource: o.externalSource,
        externalSyncedAt: o.externalSyncedAt,
      })),
    }
  }

  async login(input: { email: string; password: string }) {
    const user = await this.authRepo.findUserByEmail(input.email)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Credenciales inválidas.')
    }

    let matchesEnvPasscode = false
    if (env.adminBootstrapPasscode && user.rolesByOrg[user.organizationIds[0]]?.includes('Administrador')) {
      const pBuf = Buffer.from(input.password, 'utf8')
      const eBuf = Buffer.from(env.adminBootstrapPasscode, 'utf8')
      matchesEnvPasscode = pBuf.length === eBuf.length && crypto.timingSafeEqual(pBuf, eBuf)
    }

    if (!matchesEnvPasscode) {
      const verification = await verifyPassword(input.password, user.passwordHash)
      if (!verification.valid) {
        throw new AppError(401, 'UNAUTHORIZED', 'Credenciales inválidas.')
      }
      if (verification.needsRehash) {
        const upgradedHash = await hashPassword(input.password)
        await this.authRepo.updateUserPasswordHash(user.id, upgradedHash)
      }
    }

    const orgs = await this.authRepo.listOrganizationsForUser(user)
    const token = signSessionToken(user.id, user.organizationIds)
    const refresh = signJwtRefreshToken(user.id, user.organizationIds)
    await this.authRepo.registerRefreshToken({
      id: refresh.tokenId,
      familyId: refresh.familyId,
      userId: user.id,
      rawToken: refresh.token,
      expiresAt: refresh.expiresAtIso,
    })

    return {
      token,
      expiresInSeconds: env.jwtExpiresInSeconds,
      refreshToken: refresh.token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        avatarInitials: user.avatarInitials,
        externalId: user.externalId,
        externalSource: user.externalSource,
        externalSyncedAt: user.externalSyncedAt,
      },
      organizations: orgs.map((o) => ({
        id: o.id,
        slug: o.slug,
        name: o.name,
        status: o.status,
        reportingCurrency: o.reportingCurrency,
        externalId: o.externalId,
        externalSource: o.externalSource,
        externalSyncedAt: o.externalSyncedAt,
      })),
    }
  }

  async refreshSession(rawRefreshToken: string | null) {
    if (!rawRefreshToken) {
      throw new AppError(401, 'UNAUTHORIZED', 'No existe una cookie de sesión activa.')
    }

    const payload = verifyJwtRefreshToken(rawRefreshToken)
    const user = await this.authRepo.findUserById(payload.sub)
    if (!user || user.status !== 'active') {
      await this.authRepo.revokeRefreshTokenFamily(payload.familyId)
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario inactivo o no encontrado.')
    }

    const orgs = (await this.authRepo.listOrganizationsForUser(user)).filter(
      (o) => o.status === 'active'
    )
    if (orgs.length === 0) {
      await this.authRepo.revokeRefreshTokenFamily(payload.familyId)
      throw new AppError(403, 'TENANT_MISMATCH', 'El usuario no tiene organizaciones activas.')
    }

    const nextRefresh = signJwtRefreshToken(user.id, user.organizationIds, payload.familyId)
    const rotated = await this.authRepo.rotateRefreshToken({
      currentTokenId: payload.jti,
      familyId: payload.familyId,
      userId: user.id,
      currentRawToken: rawRefreshToken,
      nextTokenId: nextRefresh.tokenId,
      nextRawToken: nextRefresh.token,
      nextExpiresAt: nextRefresh.expiresAtIso,
    })

    if (!rotated.ok) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        rotated.reason === 'reused'
          ? 'Se detectó reutilización del token de actualización; sesión cerrada por seguridad.'
          : 'La sesión de actualización fue revocada o es inválida.'
      )
    }

    const token = signSessionToken(user.id, user.organizationIds)

    return {
      token,
      expiresInSeconds: env.jwtExpiresInSeconds,
      refreshToken: nextRefresh.token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        avatarInitials: user.avatarInitials,
        externalId: user.externalId,
        externalSource: user.externalSource,
        externalSyncedAt: user.externalSyncedAt,
      },
      organizations: orgs.map((o) => ({
        id: o.id,
        slug: o.slug,
        name: o.name,
        status: o.status,
        reportingCurrency: o.reportingCurrency,
        externalId: o.externalId,
        externalSource: o.externalSource,
        externalSyncedAt: o.externalSyncedAt,
      })),
    }
  }

  async logout(rawRefreshToken: string | null): Promise<void> {
    if (!rawRefreshToken) return
    try {
      const payload = verifyJwtRefreshToken(rawRefreshToken)
      await this.authRepo.revokeRefreshTokenFamily(payload.familyId)
    } catch {
      // Clear cookie regardless of expired/invalid token
    }
  }

  async getCurrentContext(ctx: TenantContext) {
    if (ctx.actorType === 'api_key') {
      return {
        actorType: ctx.actorType,
        actorId: ctx.actorId,
        name: ctx.actorName,
        activeOrganizationId: ctx.organizationId,
        activeRoleIds: ctx.roleIds,
      }
    }

    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado.')
    }
    const orgs = await this.authRepo.listOrganizationsForUser(user)
    const roles = await this.authRepo.listRolesForUserInOrg(user.id, ctx.organizationId)

    const effectiveSectionPermissions: RoleSectionPermissions = {}
    for (const role of roles) {
      for (const [mod, sections] of Object.entries(role.sectionPermissions || {})) {
        if (!effectiveSectionPermissions[mod]) effectiveSectionPermissions[mod] = {}
        for (const [sec, level] of Object.entries(sections)) {
          const current = effectiveSectionPermissions[mod][sec] || 'none'
          if (LEVEL_RANK[level] > LEVEL_RANK[current]) {
            effectiveSectionPermissions[mod][sec] = level
          }
        }
      }
    }

    return {
      userId: user.id,
      email: user.email,
      name: user.fullName,
      avatarInitials: user.avatarInitials,
      externalId: user.externalId,
      externalSource: user.externalSource,
      externalSyncedAt: user.externalSyncedAt,
      activeOrganizationId: ctx.organizationId,
      organizations: orgs.map((o) => ({
        id: o.id,
        slug: o.slug,
        name: o.name,
        status: o.status,
        reportingCurrency: o.reportingCurrency,
        externalId: o.externalId,
        externalSource: o.externalSource,
        externalSyncedAt: o.externalSyncedAt,
      })),
      activeRoleIds: ctx.roleIds,
      effectiveSectionPermissions,
    }
  }

  async issueApiKey(
    ctx: TenantContext,
    input: {
      name: string
      externalSystem: string
      description?: string
      roleId: string
      environment: 'production' | 'sandbox'
      status?: 'active' | 'paused' | 'revoked'
      webhookCallbackUrl?: string
      ipAllowlist?: string
      rateLimitPerMin?: number
      externalId?: string | null
    }
  ) {
    const safeCallbackUrl = input.webhookCallbackUrl?.trim()
      ? assertSafeExternalUrl(input.webhookCallbackUrl)
      : ''
    const safeIpAllowlist = validateIpAllowlist(input.ipAllowlist)

    const { record, plainSecret } = await this.authRepo.createExternalApiKey({
      organizationId: ctx.organizationId,
      name: input.name,
      externalSystem: input.externalSystem,
      description: input.description,
      roleId: input.roleId,
      environment: input.environment,
      status: input.status,
      webhookCallbackUrl: safeCallbackUrl,
      ipAllowlist: safeIpAllowlist,
      rateLimitPerMin: input.rateLimitPerMin ?? 120,
      externalId: input.externalId,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'API Key Externa',
      entityId: record.id,
      summary: `Emisión de credencial API '${record.name}' (${record.keyPrefix}...) para sistema '${record.externalSystem}'.`,
      externalId: record.externalId,
      externalSource: record.externalSource,
      externalSyncedAt: record.externalSyncedAt,
    })

    return {
      id: record.id,
      organizationId: record.organizationId,
      name: record.name,
      externalSystem: record.externalSystem,
      systemType: record.externalSystem,
      description: record.description,
      environment: record.environment,
      roleId: record.roleId,
      keyPrefix: record.keyPrefix,
      apiKeySecret: plainSecret,
      status: record.status,
      webhookCallbackUrl: record.webhookCallbackUrl,
      ipAllowlist: record.ipAllowlist,
      rateLimitPerMin: record.rateLimitPerMin,
      requestsCount: record.requestsCount,
      lastUsedAt: record.lastUsedAt,
      recentLogs: record.recentLogs,
      externalId: record.externalId,
      externalSource: record.externalSource,
      externalSyncedAt: record.externalSyncedAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    }
  }
}
