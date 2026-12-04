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
import type { CoreOrganizationRecord, CoreUserRecord } from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import {
  signJwtRefreshToken,
  signMfaChallengeToken,
  verifyJwtRefreshToken,
  verifyMfaChallengeToken,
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

const LEVEL_RANK: Record<SectionAccessLevel, number> = {
  none: 0,
  view: 1,
  create: 2,
  edit: 3,
  full: 4,
}

const MAX_LOGO_STRING_LEN = 3_000_000
const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60_000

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
    if (env.adminBootstrapPasscode) {
      const provided = Buffer.from(input.passcode || '', 'utf8')
      const expected = Buffer.from(env.adminBootstrapPasscode, 'utf8')
      if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
        throw new AppError(403, 'UNAUTHORIZED', 'Passcode de inicialización inválido.')
      }
    }

    const existing = await this.authRepo.findUserByEmail(input.email)
    if (existing) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Ya existe una cuenta registrada con ese correo electrónico.'
      )
    }

    const isFirstSystemInstall = !(await this.authRepo.hasAnyUser())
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
    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado o inactivo.')
    }

    const { organizationId: credOrgId, credential: cred } =
      await this.findUserCredentialInOrgs(user, [ctx.organizationId])
    const targetOrgId = credOrgId || ctx.organizationId

    if (!cred?.encryptedSecret) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'No hay una clave 2FA pendiente de verificación. Genera un nuevo código QR.'
      )
    }

    const plainSecret = decryptMfaSecret(cred.encryptedSecret)
    if (!verifyTotpCode(plainSecret, code)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'El código TOTP de 6 dígitos no coincide o expiró. Verifica la hora de tu dispositivo.'
      )
    }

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
        await this.authRepo.updateUserPasswordHash(user.id, upgradedHash)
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

    return this.buildPublicSessionPayload({
      user,
      orgs,
      token,
      refreshToken: refresh.token,
    })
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

    return this.buildPublicSessionPayload({
      user,
      orgs,
      token,
      refreshToken: refresh.token,
    })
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
      }
    }

    const user = await this.authRepo.findUserById(ctx.actorId)
    if (!user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado.')
    }
    const orgs = await this.authRepo.listOrganizationsForUser(user)
    const [roles, setupMap] = await Promise.all([
      this.authRepo.listRolesForUserInOrg(user.id, ctx.organizationId),
      this.authRepo.getOrganizationsSetupMap(orgs.map((o) => o.id)),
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
