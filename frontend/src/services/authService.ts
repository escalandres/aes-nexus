const API_BASE_URL =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) || '/api/v1'

export interface AuthOrganization {
  id: string
  slug: string
  name: string
  status: string
  reportingCurrency: string
  externalId?: string | null
  externalSource?: string | null
  externalSyncedAt?: string | null
}

export interface AuthUser {
  id: string
  email: string
  fullName: string
  avatarInitials: string
  externalId?: string | null
  externalSource?: string | null
  externalSyncedAt?: string | null
}

export interface AuthContextMe {
  userId?: string
  email?: string
  name?: string
  avatarInitials?: string
  activeOrganizationId: string
  organizations?: AuthOrganization[]
  activeRoleIds: string[]
  effectiveSectionPermissions?: Record<string, Record<string, 'none' | 'view' | 'create' | 'edit' | 'full'>>
}

export interface AuthSession {
  token: string
  expiresAt?: number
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

export interface BootstrapAdminPayload {
  email: string
  fullName: string
  password: string
  passcode?: string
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

  try {
    const me = await fetchCurrentAuthContext(raw.token, activeOrganizationId)
    if (Array.isArray(me.activeRoleIds) && me.activeRoleIds.length > 0) {
      activeRoleIds = me.activeRoleIds
    }
    if (Array.isArray(me.organizations) && me.organizations.length > 0) {
      organizations = me.organizations
    }
  } catch {
    // Preserve baseline context from auth response if /me enrichment is unavailable
  }

  const ttlSeconds =
    typeof raw.expiresInSeconds === 'number' && raw.expiresInSeconds > 0
      ? raw.expiresInSeconds
      : 900

  const session: AuthSession = {
    token: raw.token,
    expiresAt: Date.now() + ttlSeconds * 1000,
    user: raw.user,
    organizations,
    activeOrganizationId,
    activeRoleIds,
  }
  setInMemoryAuthSession(session)
  return session
}

export async function loginWithPassword(payload: LoginPayload): Promise<AuthSession> {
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

  const data = (await response.json()) as {
    token: string
    expiresInSeconds?: number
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
