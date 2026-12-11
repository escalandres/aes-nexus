import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'
import { beginBackendRequest, describeBackendRequest } from './requestLoaderStore'

const API_BASE_URL =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) || '/api/v1'

export interface AuthOrganization {
  id: string
  slug: string
  name: string
  status: string
  reportingCurrency: string
  setupCompleted?: boolean
  externalId?: string | null
  externalSource?: string | null
  externalSyncedAt?: string | null
}

export interface AuthUser {
  id: string
  email: string
  fullName: string
  avatarInitials: string
  mfaEnrolled?: boolean
  isAccountGeneralAdmin?: boolean
  externalId?: string | null
  externalSource?: string | null
  externalSyncedAt?: string | null
}

export interface AuthContextMe {
  userId?: string
  email?: string
  name?: string
  avatarInitials?: string
  mfaEnrolled?: boolean
  isAccountGeneralAdmin?: boolean
  activeOrganizationId: string
  organizations?: AuthOrganization[]
  activeRoleIds: string[]
  effectiveSectionPermissions?: Record<string, Record<string, 'none' | 'view' | 'create' | 'edit' | 'full'>>
}

export interface AuthSession {
  token: string
  expiresAt?: number
  requiresOnboarding?: boolean
  user: AuthUser
  organizations: AuthOrganization[]
  activeOrganizationId: string
  activeRoleIds: string[]
  isAccountGeneralAdmin?: boolean
}

export interface BootstrapStatusResponse {
  requiresBootstrap: boolean
  hasAdmin?: boolean
  hasCompany?: boolean
  initialSetupCompleted?: boolean
  passcodeRequired: boolean
  emailResetAvailable?: boolean
}

export interface PasswordResetRequestResponse {
  sent: boolean
  emailConfigured: boolean
  expiresInMinutes: number
  message: string
}

export interface PasswordResetCompleteResponse {
  ok: boolean
  message: string
}

export interface RegenerateRecoveryCodesResponse {
  recoveryCodes: string[]
  recoveryCodesRemaining: number
}

export interface LoginPayload {
  email: string
  password: string
}

export interface MfaMethodsSummary {
  totp: boolean
  fido2: boolean
}

export interface PasswordChangeRequiredChallenge {
  requiresPasswordChange: true
  passwordChangeToken: string
  email: string
  fullName: string
  reason: 'password_expired'
  maxAgeDays: number
}

export type LoginResult =
  | {
      requiresMfa: true
      mfaChallengeToken: string
      email: string
      fullName: string
      mfaMethods: MfaMethodsSummary
    }
  | {
      requiresMfa: false
      requiresPasswordChange: true
      passwordChangeToken: string
      email: string
      fullName: string
      reason: 'password_expired'
      maxAgeDays: number
    }
  | {
      requiresMfa: false
      requiresPasswordChange?: false
      session: AuthSession
    }

export type MfaStepResult =
  | PasswordChangeRequiredChallenge
  | {
      requiresPasswordChange?: false
      session: AuthSession
    }

export interface BootstrapAdminPayload {
  email: string
  fullName: string
  password: string
  passcode?: string
}

export interface MfaSetupPayload {
  qrDataUrl: string
  manualSecret: string
  otpauthUri: string
  issuer: string
  accountName: string
}

export interface Fido2KeySummary {
  id: string
  label: string
  deviceType: 'singleDevice' | 'multiDevice'
  backedUp: boolean
  createdAt: string
  lastUsedAt: string | null
}

export interface MfaStatusResponse {
  mfaEnrolled: boolean
  hasTotp: boolean
  fido2Keys: Fido2KeySummary[]
  recoveryCodesRemaining: number
}

export interface VerifyFido2RegistrationResponse {
  verified: boolean
  mfaEnrolled: boolean
  credential: Fido2KeySummary
  recoveryCodes: string[]
}

export interface InstallStartResponse {
  session: AuthSession
  mfaSetup: MfaSetupPayload
}

export interface VerifyInstallMfaResponse {
  verified: boolean
  mfaEnrolled: boolean
  recoveryCodes: string[]
}

export interface InstallLocalizationPayload {
  mainCountry: string
  reportingCurrency: string
  language: 'es-MX' | 'es-ES' | 'en-US' | 'pt-BR'
  timezone: string
  dateFormat: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD'
  numberFormat: 'comma_dot' | 'dot_comma'
  firstDayOfWeek: 'monday' | 'sunday'
}

export interface CompleteCompanyInstallationPayload extends InstallLocalizationPayload {
  workspaceName: string
  slug: string
  description: string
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
}

// Strict in-memory session storage only (access token never persisted to localStorage/sessionStorage)
let inMemoryAuthSession: AuthSession | null = null
let inFlightRefreshPromise: Promise<AuthSession | null> | null = null
const authSessionListeners = new Set<(session: AuthSession | null) => void>()

function notifyAuthSessionListeners(): void {
  for (const listener of authSessionListeners) {
    try {
      listener(inMemoryAuthSession)
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeAuthSession(
  listener: (session: AuthSession | null) => void
): () => void {
  authSessionListeners.add(listener)
  return () => {
    authSessionListeners.delete(listener)
  }
}

export function getInMemoryAuthSession(): AuthSession | null {
  return inMemoryAuthSession
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryAuthSession?.token ?? null
}

export function setInMemoryAuthSession(session: AuthSession | null): void {
  inMemoryAuthSession = session
  notifyAuthSessionListeners()
}

export function clearInMemoryAuthSession(): void {
  inMemoryAuthSession = null
  notifyAuthSessionListeners()
}

export function isSessionOnboardingPending(session: AuthSession | null): boolean {
  if (!session) return false
  if (session.user.mfaEnrolled === false) return true
  const activeOrg =
    session.organizations.find((o) => o.id === session.activeOrganizationId) ||
    session.organizations[0]
  if (activeOrg && activeOrg.setupCompleted === false) return true
  return Boolean(session.requiresOnboarding)
}

export function isFido2SupportedInBrowser(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    window.isSecureContext
  )
}

export function formatWebAuthnError(err: unknown): string {
  if (err instanceof DOMException || (err && typeof err === 'object' && 'name' in err)) {
    const name = String((err as { name?: unknown }).name || '')
    const msg = err instanceof Error ? err.message : ''
    if (name === 'NotAllowedError') {
      if (/permissions policy|not enabled in this document/i.test(msg)) {
        return 'El marco embebido actual restringe WebAuthn/FIDO2. Abre la app en una pestaña independiente o utiliza la app autenticadora QR.'
      }
      return 'Operación FIDO2 cancelada o expiró el tiempo de espera del dispositivo.'
    }
    if (name === 'SecurityError') {
      return 'El navegador bloqueó FIDO2 por contexto/política de seguridad. Ábrelo en una pestaña directa HTTPS o usa TOTP.'
    }
    if (name === 'InvalidStateError') {
      return 'Esta llave de seguridad o passkey ya se encuentra registrada para esta cuenta.'
    }
    if (name === 'NotSupportedError') {
      return 'Tu navegador o dispositivo no soporta el tipo de llave FIDO2 seleccionado.'
    }
    if (name === 'AbortError') {
      return 'La solicitud FIDO2 fue cancelada.'
    }
  }
  return err instanceof Error && err.message
    ? err.message
    : 'No fue posible completar la operación con la llave FIDO2.'
}

function extractMessageFromJson(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback
  const obj = payload as Record<string, unknown>
  if (typeof obj.detail === 'string' && obj.detail.trim()) {
    return obj.detail
  }
  const errObj = obj.error && typeof obj.error === 'object' ? (obj.error as Record<string, unknown>) : null
  if (errObj && typeof errObj.message === 'string' && errObj.message.trim()) {
    return errObj.message
  }
  if (typeof obj.message === 'string' && obj.message.trim()) {
    return obj.message
  }
  if (errObj && Array.isArray(errObj.details) && errObj.details.length > 0) {
    const firstIssue = errObj.details[0] as Record<string, unknown> | undefined
    if (typeof firstIssue?.message === 'string' && firstIssue.message.trim()) {
      return firstIssue.message
    }
  }
  return fallback
}

async function parseJsonResponseSafely<T>(response: Response, fallbackError: string): Promise<T> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  const rawText = await response.text()
  const trimmed = rawText.trimStart()
  const looksLikeHtml = contentType.includes('text/html') || trimmed.startsWith('<')

  let parsed: unknown = null
  if (rawText && !looksLikeHtml) {
    try {
      parsed = JSON.parse(rawText)
    } catch {
      parsed = null
    }
  }

  if (!response.ok) {
    if (looksLikeHtml) {
      throw new Error(
        'El servidor está reiniciando o devolvió una página HTML temporal. Espera un segundo e intenta de nuevo.'
      )
    }
    throw new Error(extractMessageFromJson(parsed, fallbackError))
  }

  if (looksLikeHtml || parsed === null) {
    throw new Error(
      'El servidor devolvió una respuesta HTML inesperada en lugar de JSON. Recarga la página e intenta de nuevo.'
    )
  }

  return parsed as T
}

function isTransientGatewayOrHtmlResponse(response: Response): boolean {
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    return true
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  return contentType.includes('text/html')
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

function resolveEffectiveSession(sessionOverride?: AuthSession | null): AuthSession | null {
  if (sessionOverride && inMemoryAuthSession) {
    if (
      sessionOverride.user.id === inMemoryAuthSession.user.id &&
      (inMemoryAuthSession.expiresAt || 0) >= (sessionOverride.expiresAt || 0)
    ) {
      return inMemoryAuthSession
    }
    return sessionOverride
  }
  return sessionOverride || inMemoryAuthSession
}

async function fetchAuthJson<T>(
  path: string,
  init: RequestInit,
  fallbackError: string,
  opts?: { requireAuth?: boolean; sessionOverride?: AuthSession | null; silentLoader?: boolean }
): Promise<T> {
  const requireAuth = Boolean(opts?.requireAuth)
  const silentLoader = Boolean(opts?.silentLoader)
  const finishLoader = silentLoader
    ? null
    : beginBackendRequest(describeBackendRequest(path, init.method || 'GET'))

  try {
    const buildHeaders = () => {
      const baseHeaders: Record<string, string> = {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      }
      if (init.body) {
        baseHeaders['Content-Type'] = 'application/json'
      }
      if (requireAuth) {
        Object.assign(baseHeaders, getRequiredAuthHeaders(opts?.sessionOverride))
      }
      if (init.headers && typeof init.headers === 'object' && !Array.isArray(init.headers)) {
        Object.assign(baseHeaders, init.headers as Record<string, string>)
      }
      return baseHeaders
    }

    if (requireAuth) {
      const current = resolveEffectiveSession(opts?.sessionOverride)
      if (current?.expiresAt && current.expiresAt - Date.now() < 45_000) {
        await refreshAuthSession()
      }
    }

    const execute = async () =>
      fetch(`${API_BASE_URL}${path}`, {
        ...init,
        credentials: 'include',
        headers: buildHeaders(),
      })

    let response = await execute()

    // Retry briefly if nginx/proxy serves warmup HTML or 502/503/504 during server boot
    for (let attempt = 0; attempt < 2 && isTransientGatewayOrHtmlResponse(response); attempt += 1) {
      await sleepMs(750)
      response = await execute()
    }

    if (requireAuth && response.status === 401) {
      const refreshed = await refreshAuthSession()
      if (refreshed?.token) {
        response = await execute()
      }
    }

    return parseJsonResponseSafely<T>(response, fallbackError)
  } finally {
    finishLoader?.()
  }
}

export async function fetchBootstrapStatus(): Promise<BootstrapStatusResponse> {
  return fetchAuthJson<BootstrapStatusResponse>(
    '/auth/bootstrap-status',
    { method: 'GET' },
    'No se pudo verificar el estado de autenticación del servidor.',
    { silentLoader: true }
  )
}

export async function fetchCurrentAuthContext(
  token: string,
  organizationId: string
): Promise<AuthContextMe> {
  return fetchAuthJson<AuthContextMe>(
    '/auth/me',
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Organization-Id': organizationId,
      },
    },
    'No fue posible validar la sesión activa.',
    { silentLoader: true }
  )
}

async function hydrateAuthSession(raw: {
  token: string
  expiresInSeconds?: number
  requiresOnboarding?: boolean
  user: AuthUser
  organizations: AuthOrganization[]
}): Promise<AuthSession> {
  const previousOrgId = inMemoryAuthSession?.activeOrganizationId
  const hasPreviousOrg =
    previousOrgId && raw.organizations.some((org) => org.id === previousOrgId)
  const activeOrganizationId =
    (hasPreviousOrg ? previousOrgId : raw.organizations[0]?.id) ||
    '00000000-0000-4000-8000-000000000001'
  let activeRoleIds: string[] = ['Administrador']
  let organizations = raw.organizations
  let user = raw.user
  let isAccountGeneralAdmin = Boolean(raw.user?.isAccountGeneralAdmin)

  try {
    const me = await fetchCurrentAuthContext(raw.token, activeOrganizationId)
    if (Array.isArray(me.activeRoleIds) && me.activeRoleIds.length > 0) {
      activeRoleIds = me.activeRoleIds
    }
    if (Array.isArray(me.organizations) && me.organizations.length > 0) {
      organizations = me.organizations
    }
    if (typeof me.mfaEnrolled === 'boolean') {
      user = { ...user, mfaEnrolled: me.mfaEnrolled }
    }
    if (typeof me.isAccountGeneralAdmin === 'boolean') {
      isAccountGeneralAdmin = me.isAccountGeneralAdmin
      user = { ...user, isAccountGeneralAdmin: me.isAccountGeneralAdmin }
    }
  } catch {
    // Preserve baseline context from auth response if /me enrichment is unavailable
  }

  const ttlSeconds =
    typeof raw.expiresInSeconds === 'number' && raw.expiresInSeconds > 0
      ? raw.expiresInSeconds
      : 900

  const activeOrg =
    organizations.find((o) => o.id === activeOrganizationId) || organizations[0]
  const requiresOnboarding =
    user.mfaEnrolled === false ||
    activeOrg?.setupCompleted === false ||
    Boolean(raw.requiresOnboarding && activeOrg?.setupCompleted !== true)

  const session: AuthSession = {
    token: raw.token,
    expiresAt: Date.now() + ttlSeconds * 1000,
    requiresOnboarding,
    user,
    organizations,
    activeOrganizationId,
    activeRoleIds,
    isAccountGeneralAdmin,
  }
  setInMemoryAuthSession(session)
  return session
}

export async function loginWithPassword(payload: LoginPayload): Promise<LoginResult> {
  const finishLoader = beginBackendRequest(describeBackendRequest('/auth/login', 'POST'))
  let keepOpenForRedirect = false
  try {
    const data = await fetchAuthJson<
      | {
          requiresMfa: true
          mfaChallengeToken: string
          email: string
          fullName: string
          mfaMethods?: MfaMethodsSummary
        }
      | {
          requiresMfa?: false
          requiresPasswordChange: true
          passwordChangeToken: string
          email: string
          fullName: string
          reason: 'password_expired'
          maxAgeDays: number
        }
      | {
          requiresMfa?: false
          requiresPasswordChange?: false
          token: string
          expiresInSeconds?: number
          requiresOnboarding?: boolean
          user: AuthUser
          organizations: AuthOrganization[]
        }
    >(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({
          email: payload.email.trim(),
          password: payload.password,
        }),
      },
      'Correo o contraseña incorrectos.',
      { silentLoader: true }
    )

    if ('requiresMfa' in data && data.requiresMfa) {
      return {
        requiresMfa: true,
        mfaChallengeToken: data.mfaChallengeToken,
        email: data.email,
        fullName: data.fullName,
        mfaMethods: data.mfaMethods || { totp: true, fido2: false },
      }
    }

    if ('requiresPasswordChange' in data && data.requiresPasswordChange) {
      return {
        requiresMfa: false,
        requiresPasswordChange: true,
        passwordChangeToken: data.passwordChangeToken,
        email: data.email,
        fullName: data.fullName,
        reason: data.reason,
        maxAgeDays: data.maxAgeDays,
      }
    }

    const session = await hydrateAuthSession(data)
    keepOpenForRedirect = true
    return {
      requiresMfa: false,
      requiresPasswordChange: false,
      session,
    }
  } finally {
    finishLoader(keepOpenForRedirect ? { releaseDelayMs: 280 } : undefined)
  }
}

export async function verifyLoginMfa(payload: {
  mfaChallengeToken: string
  code: string
}): Promise<MfaStepResult> {
  const finishLoader = beginBackendRequest(describeBackendRequest('/auth/login/mfa', 'POST'))
  let keepOpenForRedirect = false
  try {
    const data = await fetchAuthJson<
      | PasswordChangeRequiredChallenge
      | {
          requiresPasswordChange?: false
          token: string
          expiresInSeconds?: number
          requiresOnboarding?: boolean
          user: AuthUser
          organizations: AuthOrganization[]
        }
    >(
      '/auth/login/mfa',
      {
        method: 'POST',
        body: JSON.stringify({
          mfaChallengeToken: payload.mfaChallengeToken,
          code: payload.code.trim(),
        }),
      },
      'Código 2FA inválido o expirado.',
      { silentLoader: true }
    )
    if ('requiresPasswordChange' in data && data.requiresPasswordChange) {
      return data
    }
    const session = await hydrateAuthSession(data)
    keepOpenForRedirect = true
    return {
      requiresPasswordChange: false,
      session,
    }
  } finally {
    finishLoader(keepOpenForRedirect ? { releaseDelayMs: 280 } : undefined)
  }
}

export async function authenticateWithFido2Login(
  mfaChallengeToken: string
): Promise<MfaStepResult> {
  if (!isFido2SupportedInBrowser()) {
    throw new Error(
      'Este navegador no soporta FIDO2 / WebAuthn en el contexto actual.'
    )
  }

  const { options } = await fetchAuthJson<{
    options: PublicKeyCredentialRequestOptionsJSON
  }>(
    '/auth/login/fido2/options',
    {
      method: 'POST',
      body: JSON.stringify({ mfaChallengeToken }),
    },
    'No fue posible iniciar la verificación con llave FIDO2.'
  )

  let assertion
  try {
    assertion = await startAuthentication({ optionsJSON: options })
  } catch (err) {
    throw new Error(formatWebAuthnError(err))
  }

  const finishLoader = beginBackendRequest(
    describeBackendRequest('/auth/login/fido2/verify', 'POST')
  )
  let keepOpenForRedirect = false
  try {
    const data = await fetchAuthJson<
      | PasswordChangeRequiredChallenge
      | {
          requiresPasswordChange?: false
          token: string
          expiresInSeconds?: number
          requiresOnboarding?: boolean
          user: AuthUser
          organizations: AuthOrganization[]
        }
    >(
      '/auth/login/fido2/verify',
      {
        method: 'POST',
        body: JSON.stringify({
          mfaChallengeToken,
          credential: assertion,
        }),
      },
      'La verificación criptográfica FIDO2 falló.',
      { silentLoader: true }
    )
    if ('requiresPasswordChange' in data && data.requiresPasswordChange) {
      return data
    }
    const session = await hydrateAuthSession(data)
    keepOpenForRedirect = true
    return {
      requiresPasswordChange: false,
      session,
    }
  } finally {
    finishLoader(keepOpenForRedirect ? { releaseDelayMs: 280 } : undefined)
  }
}

export async function changeExpiredPassword(payload: {
  passwordChangeToken: string
  newPassword: string
}): Promise<AuthSession> {
  const finishLoader = beginBackendRequest(
    describeBackendRequest('/auth/password-expired/change', 'POST')
  )
  let keepOpenForRedirect = false
  try {
    const data = await fetchAuthJson<{
      token: string
      expiresInSeconds?: number
      requiresOnboarding?: boolean
      user: AuthUser
      organizations: AuthOrganization[]
    }>(
      '/auth/password-expired/change',
      {
        method: 'POST',
        body: JSON.stringify({
          passwordChangeToken: payload.passwordChangeToken,
          newPassword: payload.newPassword,
        }),
      },
      'No fue posible actualizar la contraseña expirada.',
      { silentLoader: true }
    )
    const session = await hydrateAuthSession(data)
    keepOpenForRedirect = true
    return session
  } finally {
    finishLoader(keepOpenForRedirect ? { releaseDelayMs: 280 } : undefined)
  }
}

export async function requestPasswordReset(
  email: string
): Promise<PasswordResetRequestResponse> {
  return fetchAuthJson<PasswordResetRequestResponse>(
    '/auth/password-reset/request',
    {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    },
    'No fue posible procesar la solicitud de recuperación.'
  )
}

export async function confirmPasswordResetWithCode(payload: {
  email: string
  code: string
  newPassword: string
}): Promise<PasswordResetCompleteResponse> {
  return fetchAuthJson<PasswordResetCompleteResponse>(
    '/auth/password-reset/confirm',
    {
      method: 'POST',
      body: JSON.stringify({
        email: payload.email.trim(),
        code: payload.code.trim(),
        newPassword: payload.newPassword,
      }),
    },
    'El código de recuperación es inválido o ha expirado.'
  )
}

export async function resetPasswordWithMfa(payload: {
  email: string
  mfaCode: string
  newPassword: string
}): Promise<PasswordResetCompleteResponse> {
  return fetchAuthJson<PasswordResetCompleteResponse>(
    '/auth/password-reset/mfa',
    {
      method: 'POST',
      body: JSON.stringify({
        email: payload.email.trim(),
        mfaCode: payload.mfaCode.trim(),
        newPassword: payload.newPassword,
      }),
    },
    'No fue posible validar el código 2FA para restablecer la contraseña.'
  )
}

export async function bootstrapInitialAdmin(
  payload: BootstrapAdminPayload
): Promise<AuthSession> {
  const finishLoader = beginBackendRequest(
    describeBackendRequest('/auth/bootstrap-admin', 'POST')
  )
  let keepOpenForRedirect = false
  try {
    const data = await fetchAuthJson<{
      token: string
      expiresInSeconds?: number
      requiresOnboarding?: boolean
      user: AuthUser
      organizations: AuthOrganization[]
    }>(
      '/auth/bootstrap-admin',
      {
        method: 'POST',
        body: JSON.stringify({
          email: payload.email.trim(),
          fullName: payload.fullName.trim(),
          password: payload.password,
          ...(payload.passcode ? { passcode: payload.passcode } : {}),
        }),
      },
      'No fue posible configurar el administrador inicial.',
      { silentLoader: true }
    )
    const session = await hydrateAuthSession(data)
    keepOpenForRedirect = true
    return session
  } finally {
    finishLoader(keepOpenForRedirect ? { releaseDelayMs: 280 } : undefined)
  }
}

export async function startAccountInstallation(
  payload: BootstrapAdminPayload
): Promise<InstallStartResponse> {
  const data = await fetchAuthJson<{
    token: string
    expiresInSeconds?: number
    requiresOnboarding?: boolean
    user: AuthUser
    organizations: AuthOrganization[]
    mfaSetup: MfaSetupPayload
  }>(
    '/auth/install/start',
    {
      method: 'POST',
      body: JSON.stringify({
        email: payload.email.trim(),
        fullName: payload.fullName.trim(),
        password: payload.password,
        ...(payload.passcode ? { passcode: payload.passcode } : {}),
      }),
    },
    'No fue posible iniciar la instalación de la nueva cuenta.'
  )

  clearInMemoryAuthSession()
  const session = await hydrateAuthSession(data)
  return {
    session,
    mfaSetup: data.mfaSetup,
  }
}

function getRequiredAuthHeaders(sessionOverride?: AuthSession | null): Record<string, string> {
  const session = resolveEffectiveSession(sessionOverride)
  if (!session?.token) {
    throw new Error('La sesión de instalación expiró. Inicia el proceso nuevamente.')
  }
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${session.token}`,
    'X-Organization-Id': session.activeOrganizationId,
    'X-Requested-With': 'XMLHttpRequest',
  }
}

export async function fetchMfaStatus(
  sessionOverride?: AuthSession | null
): Promise<MfaStatusResponse> {
  return fetchAuthJson<MfaStatusResponse>(
    '/auth/mfa/status',
    { method: 'GET' },
    'No se pudo obtener el estado de 2FA.',
    { requireAuth: true, sessionOverride, silentLoader: true }
  )
}

export async function registerFido2Credential(
  params: {
    label?: string
    authenticatorAttachment?: 'platform' | 'cross-platform'
  },
  sessionOverride?: AuthSession | null
): Promise<VerifyFido2RegistrationResponse> {
  if (!isFido2SupportedInBrowser()) {
    throw new Error(
      'Este navegador no soporta FIDO2 / WebAuthn en el contexto actual.'
    )
  }

  const { options } = await fetchAuthJson<{
    options: PublicKeyCredentialCreationOptionsJSON
  }>(
    '/auth/mfa/fido2/register-options',
    {
      method: 'POST',
      body: JSON.stringify({
        ...(params.label?.trim() ? { label: params.label.trim() } : {}),
        ...(params.authenticatorAttachment
          ? { authenticatorAttachment: params.authenticatorAttachment }
          : {}),
      }),
    },
    'No fue posible generar las opciones de registro FIDO2.',
    { requireAuth: true, sessionOverride }
  )

  let attestation
  try {
    attestation = await startRegistration({ optionsJSON: options })
  } catch (err) {
    throw new Error(formatWebAuthnError(err))
  }

  const result = await fetchAuthJson<VerifyFido2RegistrationResponse>(
    '/auth/mfa/fido2/register-verify',
    {
      method: 'POST',
      body: JSON.stringify({
        ...(params.label?.trim() ? { label: params.label.trim() } : {}),
        credential: attestation,
      }),
    },
    'No se pudo verificar la llave FIDO2 registrada.',
    { requireAuth: true, sessionOverride }
  )

  if (inMemoryAuthSession && result.verified) {
    setInMemoryAuthSession({
      ...inMemoryAuthSession,
      user: {
        ...inMemoryAuthSession.user,
        mfaEnrolled: true,
      },
    })
  }
  return result
}

export async function deleteFido2Credential(
  credentialId: string,
  sessionOverride?: AuthSession | null
): Promise<MfaStatusResponse> {
  return fetchAuthJson<MfaStatusResponse>(
    `/auth/mfa/fido2/${encodeURIComponent(credentialId)}`,
    { method: 'DELETE' },
    'No fue posible revocar la llave de seguridad FIDO2.',
    { requireAuth: true, sessionOverride }
  )
}

export async function regenerateRecoveryCodes(
  payload: { currentPassword?: string; totpCode?: string },
  sessionOverride?: AuthSession | null
): Promise<RegenerateRecoveryCodesResponse> {
  return fetchAuthJson<RegenerateRecoveryCodesResponse>(
    '/auth/mfa/recovery-codes/regenerate',
    {
      method: 'POST',
      body: JSON.stringify({
        ...(payload.currentPassword ? { currentPassword: payload.currentPassword } : {}),
        ...(payload.totpCode?.trim() ? { totpCode: payload.totpCode.trim() } : {}),
      }),
    },
    'No fue posible regenerar los códigos de respaldo.',
    { requireAuth: true, sessionOverride }
  )
}

export async function fetchOrRegenerateMfaSetup(
  regenerate = false,
  sessionOverride?: AuthSession | null
): Promise<MfaSetupPayload> {
  return fetchAuthJson<MfaSetupPayload>(
    '/auth/install/mfa-setup',
    {
      method: 'POST',
      body: JSON.stringify({ regenerate }),
    },
    'No fue posible generar la clave QR 2FA.',
    { requireAuth: true, sessionOverride }
  )
}

export async function verifyInstallMfa(
  code: string,
  sessionOverride?: AuthSession | null
): Promise<VerifyInstallMfaResponse> {
  const result = await fetchAuthJson<VerifyInstallMfaResponse>(
    '/auth/install/verify-mfa',
    {
      method: 'POST',
      body: JSON.stringify({ code: code.trim() }),
    },
    'El código TOTP ingresado no es válido.',
    { requireAuth: true, sessionOverride }
  )

  if (inMemoryAuthSession && result.verified) {
    setInMemoryAuthSession({
      ...inMemoryAuthSession,
      user: {
        ...inMemoryAuthSession.user,
        mfaEnrolled: true,
      },
    })
  }
  return result
}

export async function saveInstallLocalization(
  payload: InstallLocalizationPayload,
  sessionOverride?: AuthSession | null
): Promise<{ saved: boolean; mainCountry: string; reportingCurrency: string }> {
  const result = await fetchAuthJson<{
    saved: boolean
    mainCountry: string
    reportingCurrency: string
  }>(
    '/auth/install/localization',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    'No fue posible guardar el país y la moneda principal.',
    { requireAuth: true, sessionOverride }
  )

  if (inMemoryAuthSession) {
    setInMemoryAuthSession({
      ...inMemoryAuthSession,
      organizations: inMemoryAuthSession.organizations.map((org) =>
        org.id === inMemoryAuthSession!.activeOrganizationId
          ? { ...org, reportingCurrency: payload.reportingCurrency }
          : org
      ),
    })
  }

  return result
}

export async function completeCompanyInstallation(
  payload: CompleteCompanyInstallationPayload,
  sessionOverride?: AuthSession | null
): Promise<AuthSession> {
  const data = await fetchAuthJson<{
    token: string
    expiresInSeconds?: number
    requiresOnboarding?: boolean
    user: AuthUser
    organizations: AuthOrganization[]
  }>(
    '/auth/install/complete-company',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'No fue posible completar la constitución de la empresa.',
    { requireAuth: true, sessionOverride, silentLoader: true }
  )
  return hydrateAuthSession(data)
}

export async function refreshAuthSession(): Promise<AuthSession | null> {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise
  }

  inFlightRefreshPromise = (async () => {
    try {
      const executeRefresh = () =>
        fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-Client-App': 'aes-nexus-frontend',
          },
        })

      let response = await executeRefresh()
      for (let attempt = 0; attempt < 2 && isTransientGatewayOrHtmlResponse(response); attempt += 1) {
        await sleepMs(750)
        response = await executeRefresh()
      }

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          clearInMemoryAuthSession()
        }
        return null
      }

      const data = await parseJsonResponseSafely<{
        token: string
        expiresInSeconds?: number
        requiresOnboarding?: boolean
        user: AuthUser
        organizations: AuthOrganization[]
      }>(response, 'No fue posible renovar la sesión.')
      if (!data?.token || !data?.user) {
        clearInMemoryAuthSession()
        return null
      }
      return await hydrateAuthSession(data)
    } catch {
      return null
    } finally {
      inFlightRefreshPromise = null
    }
  })()

  return inFlightRefreshPromise
}

export async function logoutFromServer(): Promise<void> {
  const finishLoader = beginBackendRequest(describeBackendRequest('/auth/logout', 'POST'))
  try {
    await fetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Client-App': 'aes-nexus-frontend',
      },
    })
  } catch {
    // Always clear client session even if network fails
  } finally {
    clearInMemoryAuthSession()
    finishLoader()
  }
}

export async function signAccountRefreshFido2Challenge(
  sessionOverride?: AuthSession | null
): Promise<Record<string, unknown>> {
  if (!isFido2SupportedInBrowser()) {
    throw new Error(
      'Este navegador o contexto no soporta FIDO2 / Passkeys. Usa tu código TOTP de 6 dígitos.'
    )
  }

  const { options } = await fetchAuthJson<{
    options: PublicKeyCredentialRequestOptionsJSON
  }>(
    '/configuracion/account-refresh/fido2-options',
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
    'No fue posible generar el desafío criptográfico FIDO2.',
    { requireAuth: true, sessionOverride }
  )

  try {
    const assertion = await startAuthentication({ optionsJSON: options })
    return assertion as unknown as Record<string, unknown>
  } catch (err) {
    throw new Error(formatWebAuthnError(err))
  }
}
