import crypto from 'node:crypto'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { env } from '../config/env.ts'
import { DEFAULT_ORG_ID, type CoreOrganizationRecord, type CoreUserRecord } from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import {
  signJwtRefreshToken,
  signMfaChallengeToken,
  signPasswordChangeToken,
  verifyJwtRefreshToken,
  verifyMfaChallengeToken,
  verifyPasswordChangeToken,
} from '../middlewares/jwtAuth.ts'
import { signSessionToken } from '../middlewares/tenantAuth.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import {
  AuthRepository,
  type StoredFido2Credential,
  type StoredMfaCredential,
} from '../repositories/auth.repository.ts'
import type { RoleSectionPermissions, SectionAccessLevel, TenantContext } from '../types/common.ts'
import { validateIpAllowlist } from '../utils/ipAllowlist.ts'
import { hashPassword, verifyPassword } from '../utils/passwordHash.ts'
import {
  buildOtpAuthUri,
  decryptMfaSecret,
  encryptMfaSecret,
  generateQrDataUrl,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from '../utils/totp.ts'
import { assertSafeExternalUrl } from '../utils/urlSecurity.ts'
import {
  base64UrlToUint8Array,
  uint8ArrayToBase64Url,
  type WebAuthnContext,
} from '../utils/webauthn.ts'
import { notificacionesService } from './notificaciones.service.ts'

const LEVEL_RANK: Record<SectionAccessLevel, number> = {
  none: 0,
  view: 1,
  create: 2,
  edit: 3,
  full: 4,
}

const MAX_LOGO_STRING_LEN = 3_000_000
const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60_000
const PASSWORD_RESET_TTL_MS = 15 * 60_000
const PASSWORD_RESET_REQUEST_COOLDOWN_MS = 45_000
const MFA_RESET_MAX_FAILURES = 5
const MFA_RESET_LOCKOUT_MS = 15 * 60_000
const PASSWORD_EXPIRY_DAYS = 90
const PASSWORD_EXPIRY_MS = PASSWORD_EXPIRY_DAYS * 24 * 60 * 60 * 1000

const passwordResetCooldowns = new Map<string, number>()
const mfaResetFailures = new Map<string, { count: number; lockedUntil: number }>()
const installMfaFailures = new Map<string, { count: number; lockedUntil: number }>()
const installPasscodeFailures = new Map<string, { count: number; lockedUntil: number }>()

function generateEmailResetCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.randomBytes(8)
  let raw = ''
  for (let i = 0; i < 8; i += 1) {
    raw += alphabet[bytes[i] % alphabet.length]
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`
}

function hashEmailResetCode(rawCode: string): string {
  const normalized = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  return crypto.createHmac('sha256', env.jwtSecret).update(`pw-reset:${normalized}`).digest('hex')
}

function escapeEmailHtml(value: string): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function recordFailureInMap(
  map: Map<string, { count: number; lockedUntil: number }>,
  key: string
): void {
  const now = Date.now()
  const prev = map.get(key)
  const nextCount = prev && prev.lockedUntil <= now ? prev.count + 1 : 1
  if (nextCount >= MFA_RESET_MAX_FAILURES) {
    map.set(key, {
      count: nextCount,
      lockedUntil: now + MFA_RESET_LOCKOUT_MS,
    })
  } else {
    map.set(key, {
      count: nextCount,
      lockedUntil: 0,
    })
  }
}

function recordMfaResetFailure(normalizedEmail: string): void {
  recordFailureInMap(mfaResetFailures, normalizedEmail)
}

function assertNotLocked(
  map: Map<string, { count: number; lockedUntil: number }>,
  key: string,
  message: string
): void {
  const lock = map.get(key)
  if (lock && lock.lockedUntil > Date.now()) {
    throw new AppError(429, 'RATE_LIMIT_EXCEEDED', message)
  }
}

function sanitizeLogoDataUrl(raw?: string): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  if (trimmed.length > MAX_LOGO_STRING_LEN) {
    throw new AppError(422, 'VALIDATION_ERROR', 'El logotipo excede el tamaño máximo permitido (2 MB).')
  }

  if (trimmed.startsWith('https://')) {
    return assertSafeExternalUrl(trimmed)
  }

  const rasterMatch = trimmed.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i)
  if (rasterMatch) {
    return trimmed
  }

  const svgMatch = trimmed.match(/^data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)$/i)
  if (svgMatch) {
    const decoded = Buffer.from(svgMatch[1], 'base64').toString('utf8')
    if (
      /<script\b/i.test(decoded) ||
      /on[a-z]+\s*=/i.test(decoded) ||
      /javascript:/i.test(decoded) ||
      /<foreignObject\b/i.test(decoded)
    ) {
      throw new AppError(422, 'VALIDATION_ERROR', 'El archivo SVG contiene contenido potencialmente inseguro.')
    }
    return trimmed
  }

  throw new AppError(
    422,
    'VALIDATION_ERROR',
    'Formato de logotipo inválido. Usa PNG, JPG, WEBP, SVG seguro o una URL HTTPS pública.'
  )
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'utf8')
  const b = Buffer.from(bHex, 'utf8')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function hasTotpVerified(cred: StoredMfaCredential | null | undefined): boolean {
  if (!cred?.encryptedSecret) return false
  if (typeof cred.totpVerified === 'boolean') return cred.totpVerified
  return Boolean(cred.enrolledAt)
}

function toPublicFido2Key(key: StoredFido2Credential) {
  return {
    id: key.id,
    label: key.label,
    deviceType: key.deviceType || 'singleDevice',
    backedUp: Boolean(key.backedUp),
    createdAt: key.createdAt,
    lastUsedAt: key.lastUsedAt || null,
  }
}

export class AuthService {
  private readonly authRepo = new AuthRepository()
  private readonly auditRepo = new AuditRepository()

  private async buildMfaSetupPayload(email: string, secret: string) {
    const issuer = 'AES Nexus'
    const otpauthUri = buildOtpAuthUri({ secret, email, issuer })
    const qrDataUrl = await generateQrDataUrl(otpauthUri)
    return {
      qrDataUrl,
      manualSecret: secret,
      otpauthUri,
      issuer,
      accountName: email,
    }
  }

  private async buildPublicSessionPayload(params: {
    user: CoreUserRecord
    orgs: CoreOrganizationRecord[]
    token: string
    refreshToken: string
  }) {
    const setupMap = await this.authRepo.getOrganizationsSetupMap(params.orgs.map((o) => o.id))
    const mfaEnrolled = Boolean(params.user.mfaEnrolled)
    const primaryOrgSetupCompleted =
      params.orgs.length > 0 ? setupMap[params.orgs[0].id] !== false : true

    return {
      token: params.token,
      expiresInSeconds: env.jwtExpiresInSeconds,
      refreshToken: params.refreshToken,
      requiresOnboarding: !mfaEnrolled || !primaryOrgSetupCompleted,
      user: {
        id: params.user.id,
        email: params.user.email,
        fullName: params.user.fullName,
        avatarInitials: params.user.avatarInitials,
        mfaEnrolled,
        externalId: params.user.externalId,
        externalSource: params.user.externalSource,
        externalSyncedAt: params.user.externalSyncedAt,
      },
      organizations: params.orgs.map((o) => ({
        id: o.id,
        slug: o.slug,
        name: o.name,
        status: o.status,
        reportingCurrency: o.reportingCurrency,
        setupCompleted: setupMap[o.id] !== false,
        externalId: o.externalId,
        externalSource: o.externalSource,
        externalSyncedAt: o.externalSyncedAt,
      })),
    }
  }

  private async isPasswordExpired(user: CoreUserRecord): Promise<boolean> {
    const enforced = await this.authRepo.isPasswordExpiryEnforcedForUser(user.organizationIds)
    if (!enforced) return false
    const anchorIso = user.passwordChangedAt || user.updatedAt || user.createdAt
    const changedMs = Date.parse(anchorIso)
    if (!Number.isFinite(changedMs)) return false
    return Date.now() - changedMs >= PASSWORD_EXPIRY_MS
  }

  private async findUserCredentialInOrgs(user: CoreUserRecord, orgHintIds: string[] = []) {
    const candidateOrgIds = Array.from(
      new Set([...orgHintIds, ...user.organizationIds].filter(Boolean))
    )
    let pendingMatch: { organizationId: string; credential: StoredMfaCredential } | null = null

    for (const orgId of candidateOrgIds) {
      const cred = await this.authRepo.getUserMfaCredential(orgId, user.id)
      if (!cred) continue
      if (
        hasTotpVerified(cred) ||
        (cred.fido2Credentials && cred.fido2Credentials.length > 0) ||
        (cred.recoveryHashes && cred.recoveryHashes.length > 0)
      ) {
        return { organizationId: orgId, credential: cred }
      }
      if (!pendingMatch && (cred.encryptedSecret || cred.pendingWebAuthnChallenge)) {
        pendingMatch = { organizationId: orgId, credential: cred }
      }
    }

    if (pendingMatch) {
      return pendingMatch
    }
    return { organizationId: candidateOrgIds[0] || null, credential: null }
  }

  async getBootstrapStatus() {
    const [hasAnyUser, hasAdminUser, hasCompany] = await Promise.all([
      this.authRepo.hasAnyUser(),
      this.authRepo.hasAnyAdminUser(),
      this.authRepo.hasConstitutedCompany(),
    ])
    const hasAdmin = hasAdminUser || hasAnyUser
    const initialSetupCompleted = hasAdmin && hasCompany
    return {
      requiresBootstrap: !hasAnyUser,
      hasAdmin,
      hasCompany,
      initialSetupCompleted,
      passcodeRequired: Boolean(env.adminBootstrapPasscode),
      emailResetAvailable: Boolean(env.resendApiKey),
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
    if ((await this.authRepo.hasAnyUser()) || (await this.authRepo.hasConstitutedCompany())) {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'El administrador inicial ya fue configurado.')
    }

    if (env.adminBootstrapPasscode) {
      assertNotLocked(
        installPasscodeFailures,
        'bootstrap',
        'Demasiados intentos fallidos con el código de inicialización. Espera 15 minutos.'
      )
      const provided = Buffer.from(input.passcode || '', 'utf8')
      const expected = Buffer.from(env.adminBootstrapPasscode, 'utf8')
      if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
        recordFailureInMap(installPasscodeFailures, 'bootstrap')
        throw new AppError(403, 'UNAUTHORIZED', 'Passcode de inicialización inválido.')
      }
      installPasscodeFailures.delete('bootstrap')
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

    return this.buildPublicSessionPayload({
      user,
      orgs,
      token,
      refreshToken: refresh.token,
    })
  }

  async startInstallation(input: {
    email: string
    fullName: string
    password: string
    passcode?: string
  }) {
    if ((await this.authRepo.hasAnyUser()) || (await this.authRepo.hasConstitutedCompany())) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'La instalación inicial del administrador y la empresa ya fue iniciada o completada. Inicia sesión con una cuenta autorizada.'
      )
    }

    if (env.adminBootstrapPasscode) {
      assertNotLocked(
        installPasscodeFailures,
        'bootstrap',
        'Demasiados intentos fallidos con el código de inicialización. Espera 15 minutos.'
      )
      const provided = Buffer.from(input.passcode || '', 'utf8')
      const expected = Buffer.from(env.adminBootstrapPasscode, 'utf8')
      if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
        recordFailureInMap(installPasscodeFailures, 'bootstrap')
        throw new AppError(403, 'UNAUTHORIZED', 'Passcode de inicialización inválido.')
      }
      installPasscodeFailures.delete('bootstrap')
    }

    const existing = await this.authRepo.findUserByEmail(input.email)
    if (existing) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Ya existe una cuenta registrada con ese correo electrónico.'
      )
    }

    const isFirstSystemInstall = true
    const plainSecret = generateTotpSecret()
    const encryptedMfaSecret = encryptMfaSecret(plainSecret)

    const { user } = await this.authRepo.createInstallationAccount({
      email: input.email,
      fullName: input.fullName,
      password: input.password,
      encryptedMfaSecret,
      isFirstSystemInstall,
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
      entityType: 'Instalación de Cuenta',
      entityId: user.id,
      summary: `Inicio de instalación de cuenta administradora (${user.email}) en espera de vinculación 2FA y constitución.`,
    })

    const [sessionPayload, mfaSetup] = await Promise.all([
      this.buildPublicSessionPayload({
        user,
        orgs,
        token,
        refreshToken: refresh.token,
      }),
      this.buildMfaSetupPayload(user.email, plainSecret),
    ])

    return {
      ...sessionPayload,
      mfaSetup,
    }
  }

  async getMfaStatus(ctx: TenantContext) {
    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado o inactivo.')
    }
    const { credential } = await this.findUserCredentialInOrgs(user, [ctx.organizationId])
    return {
      mfaEnrolled: Boolean(user.mfaEnrolled),
      hasTotp: hasTotpVerified(credential),
      fido2Keys: (credential?.fido2Credentials || []).map(toPublicFido2Key),
      recoveryCodesRemaining: credential?.recoveryHashes?.length || 0,
    }
  }

  async getOrRegenerateInstallMfa(ctx: TenantContext, regenerate = false) {
    if (ctx.actorType !== 'user') {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Las llaves de API externas no pueden configurar la autenticación 2FA.'
      )
    }
    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado o inactivo.')
    }

    const { organizationId: credOrgId, credential: existingCred } =
      await this.findUserCredentialInOrgs(user, [ctx.organizationId])
    const targetOrgId = credOrgId || ctx.organizationId

    if (hasTotpVerified(existingCred)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'El autenticador TOTP ya se encuentra vinculado a esta cuenta.'
      )
    }

    let plainSecret = ''
    if (!regenerate && existingCred?.encryptedSecret) {
      try {
        plainSecret = decryptMfaSecret(existingCred.encryptedSecret)
      } catch {
        plainSecret = ''
      }
    }

    if (!plainSecret) {
      plainSecret = generateTotpSecret()
      await this.authRepo.saveUserMfaCredential(targetOrgId, user.id, {
        encryptedSecret: encryptMfaSecret(plainSecret),
        totpVerified: false,
        pendingAt: new Date().toISOString(),
      })
    }

    return this.buildMfaSetupPayload(user.email, plainSecret)
  }

  async verifyInstallMfa(ctx: TenantContext, code: string) {
    if (ctx.actorType !== 'user') {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Las llaves de API externas no pueden verificar credenciales 2FA.'
      )
    }
    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado o inactivo.')
    }

    assertNotLocked(
      installMfaFailures,
      user.id,
      'Demasiados intentos fallidos al verificar tu código 2FA. Espera 15 minutos antes de reintentar.'
    )

    const { organizationId: credOrgId, credential: cred } =
      await this.findUserCredentialInOrgs(user, [ctx.organizationId])
    const targetOrgId = credOrgId || ctx.organizationId

    if (hasTotpVerified(cred)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'El autenticador TOTP ya fue verificado previamente.'
      )
    }

    if (!cred?.encryptedSecret) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'No hay una clave 2FA pendiente de verificación. Genera un nuevo código QR.'
      )
    }

    const plainSecret = decryptMfaSecret(cred.encryptedSecret)
    if (!verifyTotpCode(plainSecret, code)) {
      recordFailureInMap(installMfaFailures, user.id)
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'El código TOTP de 6 dígitos no coincide o expiró. Verifica la hora de tu dispositivo.'
      )
    }

    installMfaFailures.delete(user.id)

    const hasExistingRecovery = Array.isArray(cred.recoveryHashes) && cred.recoveryHashes.length > 0
    const generated = hasExistingRecovery ? null : generateRecoveryCodes(6)

    await this.authRepo.saveUserMfaCredential(
      targetOrgId,
      user.id,
      {
        encryptedSecret: cred.encryptedSecret,
        totpVerified: true,
        recoveryHashes: generated ? generated.hashedCodes : cred.recoveryHashes,
        enrolledAt: cred.enrolledAt || new Date().toISOString(),
      },
      { markEnrolled: true }
    )

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'update',
      actorName: user.fullName,
      entityType: 'Autenticación 2FA',
      entityId: user.id,
      summary: `Vinculación 2FA (TOTP) verificada correctamente para ${user.email}.`,
    })

    return {
      verified: true,
      mfaEnrolled: true,
      recoveryCodes: generated ? generated.plainCodes : [],
    }
  }

  async getFido2RegistrationOptions(
    ctx: TenantContext,
    webauthnCtx: WebAuthnContext,
    input: { label?: string; authenticatorAttachment?: 'platform' | 'cross-platform' }
  ) {
    if (ctx.actorType !== 'user') {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Las llaves de API externas no pueden registrar credenciales FIDO2.'
      )
    }
    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado o inactivo.')
    }

    const { organizationId: credOrgId, credential: cred } = await this.findUserCredentialInOrgs(
      user,
      [ctx.organizationId]
    )
    const targetOrgId = credOrgId || ctx.organizationId
    const existingKeys = cred?.fido2Credentials || []

    const options = await generateRegistrationOptions({
      rpName: webauthnCtx.rpName,
      rpID: webauthnCtx.rpID,
      userName: user.email,
      userDisplayName: user.fullName,
      userID: new TextEncoder().encode(user.id),
      attestationType: 'none',
      excludeCredentials: existingKeys.map((k) => ({
        id: k.id,
        transports: k.transports as AuthenticatorTransport[] | undefined,
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred',
        ...(input.authenticatorAttachment
          ? { authenticatorAttachment: input.authenticatorAttachment }
          : {}),
      },
    })

    await this.authRepo.saveUserMfaCredential(targetOrgId, user.id, {
      pendingWebAuthnChallenge: {
        challenge: options.challenge,
        rpID: webauthnCtx.rpID,
        origin: webauthnCtx.expectedOrigin,
        expiresAt: new Date(Date.now() + WEBAUTHN_CHALLENGE_TTL_MS).toISOString(),
        label: input.label?.trim() || undefined,
      },
    })

    return { options, rpID: webauthnCtx.rpID }
  }

  async verifyFido2Registration(
    ctx: TenantContext,
    input: { credential: RegistrationResponseJSON; label?: string }
  ) {
    if (ctx.actorType !== 'user') {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Las llaves de API externas no pueden verificar credenciales FIDO2.'
      )
    }
    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado o inactivo.')
    }

    const cred = await this.authRepo.getUserMfaCredential(ctx.organizationId, user.id)
    const fallbackCredMatch = cred?.pendingWebAuthnChallenge
      ? { organizationId: ctx.organizationId, credential: cred }
      : await this.findUserCredentialInOrgs(user, [ctx.organizationId])

    const targetOrgId = fallbackCredMatch.organizationId || ctx.organizationId
    const targetCred = fallbackCredMatch.credential
    const pending = targetCred?.pendingWebAuthnChallenge

    if (!pending) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'No hay un registro FIDO2 pendiente. Inicia el registro nuevamente.'
      )
    }

    // Consume pending challenge immediately to prevent replay attacks
    await this.authRepo.saveUserMfaCredential(targetOrgId, user.id, {
      pendingWebAuthnChallenge: null,
    })

    if (Date.parse(pending.expiresAt) < Date.now()) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'El desafío FIDO2 expiró. Intenta registrar tu llave de nuevo.'
      )
    }

    let verification
    try {
      verification = await verifyRegistrationResponse({
        response: input.credential,
        expectedChallenge: pending.challenge,
        expectedOrigin: pending.origin,
        expectedRPID: pending.rpID,
        requireUserVerification: false,
      })
    } catch (err) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        err instanceof Error
          ? `No se pudo verificar la credencial FIDO2: ${err.message}`
          : 'No se pudo verificar la credencial FIDO2.'
      )
    }

    if (!verification.verified || !verification.registrationInfo) {
      throw new AppError(400, 'VALIDATION_ERROR', 'La verificación criptográfica FIDO2 falló.')
    }

    const { registrationInfo } = verification
    const existingKeys = targetCred?.fido2Credentials || []
    if (existingKeys.some((k) => k.id === registrationInfo.credential.id)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Esta llave de seguridad o passkey ya se encuentra vinculada a tu cuenta.'
      )
    }

    const now = new Date().toISOString()
    const resolvedLabel =
      input.label?.trim() ||
      pending.label ||
      (registrationInfo.credentialDeviceType === 'multiDevice'
        ? 'Passkey / Dispositivo'
        : 'Llave de Seguridad FIDO2')

    const newKey: StoredFido2Credential = {
      id: registrationInfo.credential.id,
      label: resolvedLabel,
      publicKeyB64: uint8ArrayToBase64Url(registrationInfo.credential.publicKey),
      counter: registrationInfo.credential.counter,
      transports: registrationInfo.credential.transports,
      deviceType: registrationInfo.credentialDeviceType,
      backedUp: registrationInfo.credentialBackedUp,
      createdAt: now,
      lastUsedAt: now,
    }

    const hasExistingRecovery =
      Array.isArray(targetCred?.recoveryHashes) && targetCred.recoveryHashes.length > 0
    const generated = hasExistingRecovery ? null : generateRecoveryCodes(6)

    await this.authRepo.saveUserMfaCredential(
      targetOrgId,
      user.id,
      {
        totpVerified: hasTotpVerified(targetCred),
        fido2Credentials: [...existingKeys, newKey],
        recoveryHashes: generated ? generated.hashedCodes : targetCred?.recoveryHashes || [],
        enrolledAt: targetCred?.enrolledAt || now,
        pendingWebAuthnChallenge: null,
      },
      { markEnrolled: true }
    )

    await this.auditRepo.append({
      organizationId: targetOrgId,
      category: 'security',
      operation: 'update',
      actorName: user.fullName,
      entityType: 'Autenticación FIDO2',
      entityId: user.id,
      summary: `Llave FIDO2 / Passkey '${newKey.label}' vinculada correctamente para ${user.email}.`,
    })

    return {
      verified: true,
      mfaEnrolled: true,
      credential: toPublicFido2Key(newKey),
      recoveryCodes: generated ? generated.plainCodes : [],
    }
  }

  async deleteFido2Credential(ctx: TenantContext, credentialId: string) {
    if (ctx.actorType !== 'user') {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Las llaves de API externas no pueden eliminar credenciales FIDO2.'
      )
    }
    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado o inactivo.')
    }

    const { organizationId: targetOrgId, credential: cred } = await this.findUserCredentialInOrgs(
      user,
      [ctx.organizationId]
    )
    if (!targetOrgId || !cred) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'No se encontró configuración FIDO2 para esta cuenta.')
    }

    const existingKeys = cred.fido2Credentials || []
    const targetKey = existingKeys.find((k) => k.id === credentialId)
    if (!targetKey) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'La llave de seguridad solicitada no existe.')
    }

    const remainingKeys = existingKeys.filter((k) => k.id !== credentialId)
    if (remainingKeys.length === 0 && !hasTotpVerified(cred)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No puedes eliminar tu única llave FIDO2 sin tener otra llave o autenticador TOTP activo.'
      )
    }

    await this.authRepo.saveUserMfaCredential(targetOrgId, user.id, {
      fido2Credentials: remainingKeys,
    })

    await this.auditRepo.append({
      organizationId: targetOrgId,
      category: 'security',
      operation: 'delete',
      actorName: user.fullName,
      entityType: 'Autenticación FIDO2',
      entityId: credentialId,
      summary: `Llave FIDO2 / Passkey '${targetKey.label}' revocada de ${user.email}.`,
    })

    return this.getMfaStatus(ctx)
  }

  async regenerateRecoveryCodes(
    ctx: TenantContext,
    input: { currentPassword?: string; totpCode?: string }
  ) {
    if (ctx.actorType !== 'user') {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Las llaves de API externas no pueden regenerar códigos de respaldo.'
      )
    }
    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado o inactivo.')
    }

    const { organizationId: targetOrgId, credential: cred } = await this.findUserCredentialInOrgs(
      user,
      [ctx.organizationId]
    )

    const totpActive = hasTotpVerified(cred)
    const fido2Active = Boolean(cred?.fido2Credentials && cred.fido2Credentials.length > 0)
    if (!targetOrgId || !cred || (!totpActive && !fido2Active)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Activa primero una app TOTP o una llave FIDO2 antes de generar códigos de respaldo.'
      )
    }

    let stepUpVerified = false
    if (input.totpCode?.trim()) {
      if (!totpActive || !cred.encryptedSecret) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Tu cuenta no tiene una app autenticadora TOTP activa. Confirma con tu contraseña actual.'
        )
      }
      const plainSecret = decryptMfaSecret(cred.encryptedSecret)
      stepUpVerified = verifyTotpCode(plainSecret, input.totpCode.trim())
    } else if (input.currentPassword) {
      let matchesEnvPasscode = false
      if (env.adminBootstrapPasscode && user.rolesByOrg[targetOrgId]?.includes('Administrador')) {
        const pBuf = Buffer.from(input.currentPassword, 'utf8')
        const eBuf = Buffer.from(env.adminBootstrapPasscode, 'utf8')
        matchesEnvPasscode = pBuf.length === eBuf.length && crypto.timingSafeEqual(pBuf, eBuf)
      }
      if (matchesEnvPasscode) {
        stepUpVerified = true
      } else {
        const pwCheck = await verifyPassword(input.currentPassword, user.passwordHash)
        stepUpVerified = pwCheck.valid
      }
    }

    if (!stepUpVerified) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Confirma tu contraseña actual o un código TOTP válido de 6 dígitos para regenerar los códigos de respaldo.'
      )
    }

    const generated = generateRecoveryCodes(6)
    await this.authRepo.saveUserMfaCredential(targetOrgId, user.id, {
      recoveryHashes: generated.hashedCodes,
    })

    await this.auditRepo.append({
      organizationId: targetOrgId,
      category: 'security',
      operation: 'update',
      actorName: user.fullName,
      entityType: 'Códigos de Respaldo 2FA',
      entityId: user.id,
      summary: `Regeneración de 6 códigos de respaldo 2FA para ${user.email} (códigos anteriores invalidados).`,
    })

    return {
      recoveryCodes: generated.plainCodes,
      recoveryCodesRemaining: generated.plainCodes.length,
    }
  }

  async saveInstallLocalization(
    ctx: TenantContext,
    input: {
      mainCountry: string
      reportingCurrency: string
      language: string
      timezone: string
      dateFormat: string
      numberFormat: string
      firstDayOfWeek: string
    }
  ) {
    if (ctx.actorType !== 'user' || !ctx.isFullAdmin) {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Solo un Administrador autorizado puede configurar la localización inicial.'
      )
    }

    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado.')
    }
    if (!user.mfaEnrolled) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Debes vincular y verificar el segundo factor 2FA (TOTP o FIDO2) antes de continuar.'
      )
    }

    const setupMap = await this.authRepo.getOrganizationsSetupMap([ctx.organizationId])
    if (setupMap[ctx.organizationId] === true) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'La constitución inicial de la empresa ya fue completada. Edita los parámetros regionales desde Configuración.'
      )
    }

    await this.authRepo.saveInstallLocalization(ctx.organizationId, input)
    return {
      saved: true,
      mainCountry: input.mainCountry,
      reportingCurrency: input.reportingCurrency,
    }
  }

  async completeCompanyInstallation(
    ctx: TenantContext,
    input: {
      workspaceName: string
      slug: string
      description: string
      mainCountry: string
      reportingCurrency: string
      primaryEmail: string
      phone: string
      website: string
      legalName: string
      rfc: string
      taxRegime: string
      legalRep: string
      fiscalStreet: string
      fiscalColony: string
      fiscalZip: string
      fiscalCity: string
      fiscalState: string
      fiscalCountry: string
      logoDataUrl?: string
      logoFileName?: string
      language: string
      timezone: string
      dateFormat: string
      numberFormat: string
      firstDayOfWeek: string
    }
  ) {
    if (ctx.actorType !== 'user' || !ctx.isFullAdmin) {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Solo un Administrador autorizado puede completar la constitución de la empresa.'
      )
    }

    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado o suspendido.')
    }
    if (!user.mfaEnrolled) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Debes completar la verificación 2FA antes de constituir la empresa.'
      )
    }

    const setupMap = await this.authRepo.getOrganizationsSetupMap([ctx.organizationId])
    if (setupMap[ctx.organizationId] === true) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'La empresa ya fue constituida anteriormente. Esta ruta de instalación quedó bloqueada.'
      )
    }

    const safeLogoDataUrl = sanitizeLogoDataUrl(input.logoDataUrl)
    const safeWebsite = input.website.trim() ? assertSafeExternalUrl(input.website) : ''

    await this.authRepo.completeCompanyInstallation(ctx.organizationId, {
      ...input,
      website: safeWebsite,
      logoDataUrl: safeLogoDataUrl,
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
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: user.fullName,
      entityType: 'Constitución de Empresa',
      entityId: ctx.organizationId,
      summary: `Constitución fiscal completada para '${input.legalName}' (${input.mainCountry} · ${input.reportingCurrency}).`,
    })

    return this.buildPublicSessionPayload({
      user,
      orgs,
      token,
      refreshToken: refresh.token,
    })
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
        await this.authRepo.updateUserPasswordHash(user.id, upgradedHash, {
          preservePasswordChangedAt: true,
        })
      }
    }

    if (user.mfaEnrolled) {
      const { credential } = await this.findUserCredentialInOrgs(user)
      const mfaChallengeToken = signMfaChallengeToken(user.id, user.organizationIds)
      return {
        requiresMfa: true as const,
        mfaChallengeToken,
        email: user.email,
        fullName: user.fullName,
        mfaMethods: {
          totp: hasTotpVerified(credential),
          fido2: Boolean(credential?.fido2Credentials && credential.fido2Credentials.length > 0),
        },
      }
    }

    if (!matchesEnvPasscode && (await this.isPasswordExpired(user))) {
      const passwordChangeToken = signPasswordChangeToken(user.id, user.organizationIds)
      return {
        requiresMfa: false as const,
        requiresPasswordChange: true as const,
        passwordChangeToken,
        email: user.email,
        fullName: user.fullName,
        reason: 'password_expired' as const,
        maxAgeDays: PASSWORD_EXPIRY_DAYS,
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
      requiresMfa: false as const,
      requiresPasswordChange: false as const,
      ...(await this.buildPublicSessionPayload({
        user,
        orgs,
        token,
        refreshToken: refresh.token,
      })),
    }
  }

  async verifyLoginMfa(input: { mfaChallengeToken: string; code: string }) {
    const challenge = verifyMfaChallengeToken(input.mfaChallengeToken)
    const user = await this.authRepo.findUserById(challenge.sub)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario inactivo o no encontrado.')
    }

    const { organizationId: matchedOrgId, credential: matchedCred } =
      await this.findUserCredentialInOrgs(user, challenge.orgIds)

    if (!matchedOrgId || !matchedCred) {
      throw new AppError(401, 'UNAUTHORIZED', 'No se encontró configuración 2FA para esta cuenta.')
    }

    let verified = false
    if (hasTotpVerified(matchedCred)) {
      const plainSecret = decryptMfaSecret(matchedCred.encryptedSecret)
      verified = verifyTotpCode(plainSecret, input.code)
    }

    if (!verified && Array.isArray(matchedCred.recoveryHashes) && matchedCred.recoveryHashes.length > 0) {
      const submittedHash = hashRecoveryCode(input.code)
      const matchIndex = matchedCred.recoveryHashes.findIndex((h) => timingSafeHexEqual(h, submittedHash))
      if (matchIndex !== -1) {
        verified = true
        const remaining = matchedCred.recoveryHashes.filter((_, idx) => idx !== matchIndex)
        await this.authRepo.saveUserMfaCredential(matchedOrgId, user.id, {
          recoveryHashes: remaining,
        })
      }
    }

    if (!verified) {
      throw new AppError(401, 'UNAUTHORIZED', 'Código 2FA o código de recuperación inválido.')
    }

    if (await this.isPasswordExpired(user)) {
      const passwordChangeToken = signPasswordChangeToken(user.id, user.organizationIds)
      return {
        requiresPasswordChange: true as const,
        passwordChangeToken,
        email: user.email,
        fullName: user.fullName,
        reason: 'password_expired' as const,
        maxAgeDays: PASSWORD_EXPIRY_DAYS,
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
      requiresPasswordChange: false as const,
      ...(await this.buildPublicSessionPayload({
        user,
        orgs,
        token,
        refreshToken: refresh.token,
      })),
    }
  }

  async getLoginFido2Options(mfaChallengeToken: string, webauthnCtx: WebAuthnContext) {
    const challenge = verifyMfaChallengeToken(mfaChallengeToken)
    const user = await this.authRepo.findUserById(challenge.sub)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario inactivo o no encontrado.')
    }

    const { organizationId: matchedOrgId, credential: matchedCred } =
      await this.findUserCredentialInOrgs(user, challenge.orgIds)

    const keys = matchedCred?.fido2Credentials || []
    if (!matchedOrgId || keys.length === 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Esta cuenta no tiene llaves de seguridad FIDO2 / Passkeys registradas.'
      )
    }

    const options = await generateAuthenticationOptions({
      rpID: webauthnCtx.rpID,
      allowCredentials: keys.map((k) => ({
        id: k.id,
        transports: k.transports as AuthenticatorTransport[] | undefined,
      })),
      userVerification: 'preferred',
    })

    await this.authRepo.saveUserMfaCredential(matchedOrgId, user.id, {
      pendingWebAuthnChallenge: {
        challenge: options.challenge,
        rpID: webauthnCtx.rpID,
        origin: webauthnCtx.expectedOrigin,
        expiresAt: new Date(Date.now() + WEBAUTHN_CHALLENGE_TTL_MS).toISOString(),
      },
    })

    return { options }
  }

  async verifyLoginFido2(input: {
    mfaChallengeToken: string
    credential: AuthenticationResponseJSON
  }) {
    const challenge = verifyMfaChallengeToken(input.mfaChallengeToken)
    const user = await this.authRepo.findUserById(challenge.sub)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario inactivo o no encontrado.')
    }

    const { organizationId: matchedOrgId, credential: matchedCred } =
      await this.findUserCredentialInOrgs(user, challenge.orgIds)

    const pending = matchedCred?.pendingWebAuthnChallenge
    if (!matchedOrgId || !matchedCred || !pending) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'No hay un desafío FIDO2 activo. Solicita uno nuevo e intenta otra vez.'
      )
    }

    // Consume challenge immediately
    await this.authRepo.saveUserMfaCredential(matchedOrgId, user.id, {
      pendingWebAuthnChallenge: null,
    })

    if (Date.parse(pending.expiresAt) < Date.now()) {
      throw new AppError(401, 'UNAUTHORIZED', 'El desafío FIDO2 expiró. Intenta nuevamente.')
    }

    const keys = matchedCred.fido2Credentials || []
    const matchedKey = keys.find((k) => k.id === input.credential.id)
    if (!matchedKey) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'La llave FIDO2 utilizada no pertenece a esta cuenta.'
      )
    }

    let verification
    try {
      verification = await verifyAuthenticationResponse({
        response: input.credential,
        expectedChallenge: pending.challenge,
        expectedOrigin: pending.origin,
        expectedRPID: pending.rpID,
        credential: {
          id: matchedKey.id,
          publicKey: base64UrlToUint8Array(matchedKey.publicKeyB64),
          counter: matchedKey.counter,
          transports: matchedKey.transports as AuthenticatorTransport[] | undefined,
        },
        requireUserVerification: false,
      })
    } catch (err) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        err instanceof Error
          ? `Verificación FIDO2 fallida: ${err.message}`
          : 'Firma FIDO2 inválida.'
      )
    }

    if (!verification.verified) {
      throw new AppError(401, 'UNAUTHORIZED', 'Autenticación FIDO2 rechazada.')
    }

    const now = new Date().toISOString()
    const updatedKeys = keys.map((k) =>
      k.id === matchedKey.id
        ? {
            ...k,
            counter: verification.authenticationInfo.newCounter,
            lastUsedAt: now,
          }
        : k
    )

    await this.authRepo.saveUserMfaCredential(matchedOrgId, user.id, {
      fido2Credentials: updatedKeys,
      pendingWebAuthnChallenge: null,
    })

    if (await this.isPasswordExpired(user)) {
      const passwordChangeToken = signPasswordChangeToken(user.id, user.organizationIds)
      return {
        requiresPasswordChange: true as const,
        passwordChangeToken,
        email: user.email,
        fullName: user.fullName,
        reason: 'password_expired' as const,
        maxAgeDays: PASSWORD_EXPIRY_DAYS,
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
      requiresPasswordChange: false as const,
      ...(await this.buildPublicSessionPayload({
        user,
        orgs,
        token,
        refreshToken: refresh.token,
      })),
    }
  }

  async changeExpiredPassword(input: { passwordChangeToken: string; newPassword: string }) {
    const challenge = verifyPasswordChangeToken(input.passwordChangeToken)
    const user = await this.authRepo.findUserById(challenge.sub)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario inactivo o no encontrado.')
    }

    if (user.passwordHash) {
      const sameCheck = await verifyPassword(input.newPassword, user.passwordHash)
      if (sameCheck.valid) {
        throw new AppError(
          422,
          'VALIDATION_ERROR',
          'La nueva contraseña debe ser diferente a tu contraseña anterior.'
        )
      }
    }

    const nextHash = await hashPassword(input.newPassword)
    await this.authRepo.updateUserPasswordHash(user.id, nextHash)
    await this.authRepo.revokeAllRefreshTokensForUser(user.id)

    const orgs = await this.authRepo.listOrganizationsForUser(user)
    const orgId = orgs[0]?.id || user.organizationIds[0] || DEFAULT_ORG_ID
    await this.auditRepo.append({
      organizationId: orgId,
      category: 'security',
      operation: 'update',
      actorName: user.fullName,
      entityType: 'Rotación de Contraseña',
      entityId: user.id,
      summary: `Contraseña actualizada por política de vigencia de ${PASSWORD_EXPIRY_DAYS} días (${user.email}).`,
    })

    const token = signSessionToken(user.id, user.organizationIds)
    const refresh = signJwtRefreshToken(user.id, user.organizationIds)
    await this.authRepo.registerRefreshToken({
      id: refresh.tokenId,
      familyId: refresh.familyId,
      userId: user.id,
      rawToken: refresh.token,
      expiresAt: refresh.expiresAtIso,
    })

    return this.buildPublicSessionPayload({
      user,
      orgs,
      token,
      refreshToken: refresh.token,
    })
  }

  async requestPasswordReset(input: { email: string }) {
    const normalizedEmail = input.email.trim().toLowerCase()
    const emailConfigured = Boolean(env.resendApiKey)

    const genericResponse = {
      sent: true,
      emailConfigured,
      expiresInMinutes: 15,
      message: emailConfigured
        ? 'Si existe una cuenta activa asociada a ese correo, enviamos un código de verificación válido por 15 minutos.'
        : 'El servicio de correo automático no está configurado en el servidor. Utiliza la verificación con App Autenticadora (2FA) o un código de respaldo.',
    }

    if (!emailConfigured) {
      return genericResponse
    }

    const now = Date.now()
    const lastRequestedAt = passwordResetCooldowns.get(normalizedEmail) || 0
    if (now - lastRequestedAt < PASSWORD_RESET_REQUEST_COOLDOWN_MS) {
      return genericResponse
    }
    passwordResetCooldowns.set(normalizedEmail, now)

    const user = await this.authRepo.findUserByEmail(normalizedEmail)
    if (!user || user.status !== 'active') {
      return genericResponse
    }

    const orgs = await this.authRepo.listOrganizationsForUser(user)
    const orgId = orgs[0]?.id || user.organizationIds[0] || DEFAULT_ORG_ID
    const orgName = orgs[0]?.name || 'AES Nexus ERP'

    const plainCode = generateEmailResetCode()
    const codeHash = hashEmailResetCode(plainCode)
    const expiresAt = new Date(now + PASSWORD_RESET_TTL_MS).toISOString()

    await this.authRepo.createPasswordResetChallenge({
      userId: user.id,
      codeHash,
      expiresAt,
      maxAttempts: 5,
      organizationId: orgId,
    })

    const safeName = escapeEmailHtml(user.fullName)
    const safeOrg = escapeEmailHtml(orgName)
    const safeCode = escapeEmailHtml(plainCode)

    const subject = `Código de recuperación de contraseña · ${orgName}`
    const html = `<!DOCTYPE html>
<html lang="es">
  <body style="margin:0;padding:0;background:#f0f1ed;font-family:Inter,Arial,sans-serif;color:#202a28;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="540" cellspacing="0" cellpadding="0" style="max-width:540px;background:#ffffff;border:1px solid #e3e5df;border-radius:14px;overflow:hidden;">
            <tr>
              <td style="padding:24px 28px;border-bottom:1px solid #eff1ed;background:#f8f9f6;">
                <p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.9px;color:#456a61;text-transform:uppercase;">AES NEXUS · SEGURIDAD</p>
                <h1 style="margin:0;font-size:20px;line-height:1.25;color:#26322e;">Recuperación de contraseña</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 28px;">
                <p style="margin:0 0 12px;font-size:14px;line-height:1.55;color:#36423b;">Hola <strong>${safeName}</strong>,</p>
                <p style="margin:0 0 18px;font-size:13.5px;line-height:1.6;color:#525f58;">
                  Recibimos una solicitud para restablecer la contraseña de tu cuenta en <strong>${safeOrg}</strong>. Ingresa el siguiente código de verificación de un solo uso en la pantalla de acceso:
                </p>
                <div style="margin:0 0 18px;padding:16px 20px;background:#f2f7f4;border:1px solid #d9e5de;border-radius:10px;text-align:center;">
                  <span style="display:inline-block;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:26px;font-weight:700;letter-spacing:4px;color:#22312c;">${safeCode}</span>
                </div>
                <p style="margin:0 0 10px;font-size:12.5px;line-height:1.5;color:#66726b;">
                  Este código expira en <strong>15 minutos</strong> y admite un máximo de 5 intentos.
                </p>
                <p style="margin:0;font-size:12px;line-height:1.5;color:#828d86;">
                  Si no solicitaste este cambio, puedes ignorar este mensaje; tu contraseña actual seguirá activa.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
    const text = `AES Nexus · Recuperación de contraseña\n\nHola ${user.fullName},\n\nUsa este código de un solo uso para restablecer tu contraseña en ${orgName}:\n\n${plainCode}\n\nEl código expira en 15 minutos.`

    await notificacionesService.sendEmailViaResend(orgId, {
      to: [user.email],
      subject,
      html,
      text,
      eventType: 'password_reset_code',
      metadata: {
        userId: user.id,
      },
    })

    await this.auditRepo.append({
      organizationId: orgId,
      category: 'security',
      operation: 'create',
      actorName: user.fullName,
      entityType: 'Recuperación de Contraseña',
      entityId: user.id,
      summary: `Solicitud de código de recuperación de contraseña por correo para ${user.email}.`,
    })

    return genericResponse
  }

  async confirmPasswordResetWithEmailCode(input: {
    email: string
    code: string
    newPassword: string
  }) {
    const normalizedEmail = input.email.trim().toLowerCase()
    const user = await this.authRepo.findUserByEmail(normalizedEmail)
    if (!user || user.status !== 'active') {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Código de recuperación inválido, expirado o bloqueado por intentos fallidos.'
      )
    }

    const newPasswordHash = await hashPassword(input.newPassword)
    const outcome = await this.authRepo.consumeOrIncrementPasswordResetChallenge({
      userId: user.id,
      submittedCodeHash: hashEmailResetCode(input.code),
      newPasswordHash,
      organizationIds: user.organizationIds,
    })

    if (!outcome.ok) {
      if (outcome.reason === 'invalid_code' && outcome.attemptsRemaining > 0) {
        throw new AppError(
          401,
          'UNAUTHORIZED',
          `El código de recuperación no es válido. Te quedan ${outcome.attemptsRemaining} intento(s).`
        )
      }
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Código de recuperación inválido, expirado o bloqueado por intentos fallidos.'
      )
    }

    const orgId = user.organizationIds[0] || DEFAULT_ORG_ID
    await this.auditRepo.append({
      organizationId: orgId,
      category: 'security',
      operation: 'update',
      actorName: user.fullName,
      entityType: 'Restablecimiento de Contraseña',
      entityId: user.id,
      summary: `Contraseña restablecida mediante código de verificación por correo (${user.email}).`,
    })

    return {
      ok: true,
      message: 'Contraseña actualizada correctamente. Ya puedes iniciar sesión con tu nueva clave.',
    }
  }

  async resetPasswordWithMfa(input: {
    email: string
    mfaCode: string
    newPassword: string
  }) {
    const normalizedEmail = input.email.trim().toLowerCase()
    const now = Date.now()
    const lockRecord = mfaResetFailures.get(normalizedEmail)
    if (lockRecord && lockRecord.lockedUntil > now) {
      throw new AppError(
        429,
        'RATE_LIMIT_EXCEEDED',
        'Demasiados intentos fallidos para restablecer esta cuenta. Espera unos minutos antes de reintentar.'
      )
    }

    const genericFailMessage =
      'No fue posible validar tu identidad. Verifica tu correo y el código de tu app autenticadora o código de respaldo.'

    const user = await this.authRepo.findUserByEmail(normalizedEmail)
    if (!user || user.status !== 'active' || !user.mfaEnrolled) {
      recordMfaResetFailure(normalizedEmail)
      throw new AppError(401, 'UNAUTHORIZED', genericFailMessage)
    }

    const { organizationId: matchedOrgId, credential: matchedCred } =
      await this.findUserCredentialInOrgs(user)

    if (!matchedOrgId || !matchedCred) {
      recordMfaResetFailure(normalizedEmail)
      throw new AppError(401, 'UNAUTHORIZED', genericFailMessage)
    }

    let verified = false
    let verificationMethod = 'TOTP'

    if (hasTotpVerified(matchedCred)) {
      const plainSecret = decryptMfaSecret(matchedCred.encryptedSecret)
      verified = verifyTotpCode(plainSecret, input.mfaCode)
    }

    if (!verified && Array.isArray(matchedCred.recoveryHashes) && matchedCred.recoveryHashes.length > 0) {
      const submittedHash = hashRecoveryCode(input.mfaCode)
      const matchIndex = matchedCred.recoveryHashes.findIndex((h) => timingSafeHexEqual(h, submittedHash))
      if (matchIndex !== -1) {
        verified = true
        verificationMethod = 'Código de respaldo'
        const remaining = matchedCred.recoveryHashes.filter((_, idx) => idx !== matchIndex)
        await this.authRepo.saveUserMfaCredential(matchedOrgId, user.id, {
          recoveryHashes: remaining,
        })
      }
    }

    if (!verified) {
      recordMfaResetFailure(normalizedEmail)
      throw new AppError(401, 'UNAUTHORIZED', genericFailMessage)
    }

    mfaResetFailures.delete(normalizedEmail)

    const newPasswordHash = await hashPassword(input.newPassword)
    await this.authRepo.updateUserPasswordHash(user.id, newPasswordHash)
    await this.authRepo.revokeAllRefreshTokensForUser(user.id)

    await this.auditRepo.append({
      organizationId: matchedOrgId,
      category: 'security',
      operation: 'update',
      actorName: user.fullName,
      entityType: 'Restablecimiento de Contraseña',
      entityId: user.id,
      summary: `Contraseña restablecida mediante verificación 2FA (${verificationMethod}) para ${user.email}.`,
    })

    return {
      ok: true,
      message: 'Contraseña actualizada correctamente. Ya puedes iniciar sesión con tu nueva clave.',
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

    return this.buildPublicSessionPayload({
      user,
      orgs,
      token,
      refreshToken: nextRefresh.token,
    })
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
        isAccountGeneralAdmin: false,
      }
    }

    const [user, roles, generalAdminId] = await Promise.all([
      this.authRepo.findUserById(ctx.actorId),
      this.authRepo.listRolesForOrgByIds(ctx.organizationId, ctx.roleIds || []),
      this.authRepo.getAccountGeneralAdminUserId(ctx.organizationId),
    ])
    if (!user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado.')
    }
    const [orgs, setupMap] = await Promise.all([
      this.authRepo.listOrganizationsForUser(user),
      this.authRepo.getOrganizationsSetupMap(user.organizationIds),
    ])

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
      mfaEnrolled: Boolean(user.mfaEnrolled),
      isAccountGeneralAdmin: Boolean(
        generalAdminId &&
          user.id === generalAdminId &&
          (ctx.roleIds || []).includes('Administrador')
      ),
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
        setupCompleted: setupMap[o.id] !== false,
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
