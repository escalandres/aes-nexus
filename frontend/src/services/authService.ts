import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'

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
}

export interface BootstrapStatusResponse {
  requiresBootstrap: boolean
  passcodeRequired: boolean
}

export interface LoginPayload {
  email: string
  password: string
}

export interface MfaMethodsSummary {
  totp: boolean
  fido2: boolean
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

async function extractErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const payload = await response.json()
    if (typeof payload?.error?.message === 'string' && payload.error.message.trim()) {
      return payload.error.message
    }
    if (typeof payload?.message === 'string' && payload.message.trim()) {
      return payload.message
    }
    if (Array.isArray(payload?.error?.details) && payload.error.details.length > 0) {
      const firstIssue = payload.error.details[0]
      if (typeof firstIssue?.message === 'string' && firstIssue.message.trim()) {
        return firstIssue.message
      }
    }
  } catch {
    // ignore non-JSON body
  }
  return fallback
}

export async function fetchBootstrapStatus(): Promise<BootstrapStatusResponse> {
  const response = await fetch(`${API_BASE_URL}/auth/bootstrap-status`, {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(
        response,
        'No se pudo verificar el estado de autenticación del servidor.'
      )
    )
  }
  return (await response.json()) as BootstrapStatusResponse
}

export async function fetchCurrentAuthContext(
  token: string,
  organizationId: string
): Promise<AuthContextMe> {
  const response = await fetch(`${API_BASE_URL}/auth/me`, {
    method: 'GET',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Organization-Id': organizationId,
    },
  })
  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'No fue posible validar la sesión activa.')
    )
  }
  return (await response.json()) as AuthContextMe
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
  }
  setInMemoryAuthSession(session)
  return session
}

export async function loginWithPassword(payload: LoginPayload): Promise<LoginResult> {
  const response = await fetch(`${API_BASE_URL}/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      email: payload.email.trim(),
      password: payload.password,
    }),
  })

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(
        response,
        response.status === 401
          ? 'Correo o contraseña incorrectos.'
          : 'No fue posible iniciar sesión. Intenta nuevamente.'
      )
    )
  }

  const data = (await response.json()) as
    | {
        requiresMfa: true
        mfaChallengeToken: string
        email: string
        fullName: string
        mfaMethods?: MfaMethodsSummary
      }
    | {
        requiresMfa?: false
        token: string
        expiresInSeconds?: number
        requiresOnboarding?: boolean
        user: AuthUser
        organizations: AuthOrganization[]
      }

  if (data.requiresMfa) {
    return {
      requiresMfa: true,
      mfaChallengeToken: data.mfaChallengeToken,
      email: data.email,
      fullName: data.fullName,
      mfaMethods: data.mfaMethods || { totp: true, fido2: false },
    }
  }

  const session = await hydrateAuthSession(data)
  return {
    requiresMfa: false,
    session,
  }
}

export async function verifyLoginMfa(payload: {
  mfaChallengeToken: string
  code: string
}): Promise<AuthSession> {
  const response = await fetch(`${API_BASE_URL}/auth/login/mfa`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      mfaChallengeToken: payload.mfaChallengeToken,
      code: payload.code.trim(),
    }),
  })

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Código 2FA inválido o expirado.')
    )
  }

  const data = (await response.json()) as {
    token: string
    expiresInSeconds?: number
    requiresOnboarding?: boolean
    user: AuthUser
    organizations: AuthOrganization[]
  }
  return hydrateAuthSession(data)
}

export async function authenticateWithFido2Login(
  mfaChallengeToken: string
): Promise<AuthSession> {
  if (!isFido2SupportedInBrowser()) {
    throw new Error(
      'Este navegador no soporta FIDO2 / WebAuthn en el contexto actual.'
    )
  }

  const optsRes = await fetch(`${API_BASE_URL}/auth/login/fido2/options`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({ mfaChallengeToken }),
  })

  if (!optsRes.ok) {
    throw new Error(
      await extractErrorMessage(
        optsRes,
        'No fue posible iniciar la verificación con llave FIDO2.'
      )
    )
  }

  const { options } = (await optsRes.json()) as {
    options: PublicKeyCredentialRequestOptionsJSON
  }

  let assertion
  try {
    assertion = await startAuthentication({ optionsJSON: options })
  } catch (err) {
    throw new Error(formatWebAuthnError(err))
  }

  const verifyRes = await fetch(`${API_BASE_URL}/auth/login/fido2/verify`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      mfaChallengeToken,
      credential: assertion,
    }),
  })

  if (!verifyRes.ok) {
    throw new Error(
      await extractErrorMessage(
        verifyRes,
        'La verificación criptográfica FIDO2 falló.'
      )
    )
  }

  const data = (await verifyRes.json()) as {
    token: string
    expiresInSeconds?: number
    requiresOnboarding?: boolean
    user: AuthUser
    organizations: AuthOrganization[]
  }
  return hydrateAuthSession(data)
}

export async function bootstrapInitialAdmin(
  payload: BootstrapAdminPayload
): Promise<AuthSession> {
  const response = await fetch(`${API_BASE_URL}/auth/bootstrap-admin`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      email: payload.email.trim(),
      fullName: payload.fullName.trim(),
      password: payload.password,
      ...(payload.passcode ? { passcode: payload.passcode } : {}),
    }),
  })

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(
        response,
        'No fue posible configurar el administrador inicial.'
      )
    )
  }

  const data = (await response.json()) as {
    token: string
    expiresInSeconds?: number
    requiresOnboarding?: boolean
    user: AuthUser
    organizations: AuthOrganization[]
  }
  return hydrateAuthSession(data)
}

export async function startAccountInstallation(
  payload: BootstrapAdminPayload
): Promise<InstallStartResponse> {
  const response = await fetch(`${API_BASE_URL}/auth/install/start`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      email: payload.email.trim(),
      fullName: payload.fullName.trim(),
      password: payload.password,
      ...(payload.passcode ? { passcode: payload.passcode } : {}),
    }),
  })

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(
        response,
        'No fue posible iniciar la instalación de la nueva cuenta.'
      )
    )
  }

  const data = (await response.json()) as {
    token: string
    expiresInSeconds?: number
    requiresOnboarding?: boolean
    user: AuthUser
    organizations: AuthOrganization[]
    mfaSetup: MfaSetupPayload
  }

  clearInMemoryAuthSession()
  const session = await hydrateAuthSession(data)
  return {
    session,
    mfaSetup: data.mfaSetup,
  }
}

function getRequiredAuthHeaders(sessionOverride?: AuthSession | null): Record<string, string> {
  const session = sessionOverride || inMemoryAuthSession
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
  const response = await fetch(`${API_BASE_URL}/auth/mfa/status`, {
    method: 'GET',
    credentials: 'include',
    headers: getRequiredAuthHeaders(sessionOverride),
  })
  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'No se pudo obtener el estado de 2FA.')
    )
  }
  return (await response.json()) as MfaStatusResponse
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

  const optsRes = await fetch(`${API_BASE_URL}/auth/mfa/fido2/register-options`, {
    method: 'POST',
    credentials: 'include',
    headers: getRequiredAuthHeaders(sessionOverride),
    body: JSON.stringify({
      ...(params.label?.trim() ? { label: params.label.trim() } : {}),
      ...(params.authenticatorAttachment
        ? { authenticatorAttachment: params.authenticatorAttachment }
        : {}),
    }),
  })

  if (!optsRes.ok) {
    throw new Error(
      await extractErrorMessage(
        optsRes,
        'No fue posible generar las opciones de registro FIDO2.'
      )
    )
  }

  const { options } = (await optsRes.json()) as {
    options: PublicKeyCredentialCreationOptionsJSON
  }

  let attestation
  try {
    attestation = await startRegistration({ optionsJSON: options })
  } catch (err) {
    throw new Error(formatWebAuthnError(err))
  }

  const verifyRes = await fetch(`${API_BASE_URL}/auth/mfa/fido2/register-verify`, {
    method: 'POST',
    credentials: 'include',
    headers: getRequiredAuthHeaders(sessionOverride),
    body: JSON.stringify({
      ...(params.label?.trim() ? { label: params.label.trim() } : {}),
      credential: attestation,
    }),
  })

  if (!verifyRes.ok) {
    throw new Error(
      await extractErrorMessage(
        verifyRes,
        'No se pudo verificar la llave FIDO2 registrada.'
      )
    )
  }

  const result = (await verifyRes.json()) as VerifyFido2RegistrationResponse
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
  const response = await fetch(
    `${API_BASE_URL}/auth/mfa/fido2/${encodeURIComponent(credentialId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers: getRequiredAuthHeaders(sessionOverride),
    }
  )

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(
        response,
        'No fue posible revocar la llave de seguridad FIDO2.'
      )
    )
  }

  return (await response.json()) as MfaStatusResponse
}

export async function fetchOrRegenerateMfaSetup(
  regenerate = false,
  sessionOverride?: AuthSession | null
): Promise<MfaSetupPayload> {
  const response = await fetch(`${API_BASE_URL}/auth/install/mfa-setup`, {
    method: 'POST',
    credentials: 'include',
    headers: getRequiredAuthHeaders(sessionOverride),
    body: JSON.stringify({ regenerate }),
  })

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'No fue posible generar la clave QR 2FA.')
    )
  }

  return (await response.json()) as MfaSetupPayload
}

export async function verifyInstallMfa(
  code: string,
  sessionOverride?: AuthSession | null
): Promise<VerifyInstallMfaResponse> {
  const response = await fetch(`${API_BASE_URL}/auth/install/verify-mfa`, {
    method: 'POST',
    credentials: 'include',
    headers: getRequiredAuthHeaders(sessionOverride),
    body: JSON.stringify({ code: code.trim() }),
  })

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'El código TOTP ingresado no es válido.')
    )
  }

  const result = (await response.json()) as VerifyInstallMfaResponse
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
  const response = await fetch(`${API_BASE_URL}/auth/install/localization`, {
    method: 'PUT',
    credentials: 'include',
    headers: getRequiredAuthHeaders(sessionOverride),
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(
        response,
        'No fue posible guardar el país y la moneda principal.'
      )
    )
  }

  const result = (await response.json()) as {
    saved: boolean
    mainCountry: string
    reportingCurrency: string
  }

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
  const response = await fetch(`${API_BASE_URL}/auth/install/complete-company`, {
    method: 'POST',
    credentials: 'include',
    headers: getRequiredAuthHeaders(sessionOverride),
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(
        response,
        'No fue posible completar la constitución de la empresa.'
      )
    )
  }

  const data = (await response.json()) as {
    token: string
    expiresInSeconds?: number
    requiresOnboarding?: boolean
    user: AuthUser
    organizations: AuthOrganization[]
  }
  return hydrateAuthSession(data)
}

export async function refreshAuthSession(): Promise<AuthSession | null> {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise
  }

  inFlightRefreshPromise = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Client-App': 'aes-nexus-frontend',
        },
      })

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          clearInMemoryAuthSession()
        }
        return null
      }

      const data = (await response.json()) as {
        token: string
        expiresInSeconds?: number
        requiresOnboarding?: boolean
        user: AuthUser
        organizations: AuthOrganization[]
      }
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
  }
}
