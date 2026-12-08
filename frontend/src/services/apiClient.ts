import { getInMemoryAuthSession, refreshAuthSession } from './authService'
import { beginBackendRequest, describeBackendRequest } from './requestLoaderStore'

const API_BASE_URL =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) || '/api/v1'

export class ApiRequestError extends Error {
  readonly status: number
  readonly code?: string
  readonly fieldErrors?: Record<string, string[]>

  constructor(
    message: string,
    status: number,
    code?: string,
    fieldErrors?: Record<string, string[]>
  ) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.fieldErrors = fieldErrors
  }
}

export interface ApiRequestOptions extends RequestInit {
  idempotencyKey?: string
  silentLoader?: boolean
  loaderTitle?: string
  loaderDetail?: string
}

export function getApiBaseUrl(): string {
  return API_BASE_URL
}

export function createIdempotencyKey(prefix = 'ui'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const session = getInMemoryAuthSession()
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Client-App': 'aes-nexus-frontend',
    ...(extra ?? {}),
  }

  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`
  }

  if (session?.activeOrganizationId) {
    headers['X-Organization-Id'] = session.activeOrganizationId
  }

  return headers
}

function isAuthLifecyclePath(path: string): boolean {
  return (
    path.includes('/auth/login') ||
    path.includes('/auth/bootstrap-admin') ||
    path.includes('/auth/refresh') ||
    path.includes('/auth/logout')
  )
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    idempotencyKey,
    silentLoader,
    loaderTitle,
    loaderDetail,
    headers: customHeaders,
    ...fetchOptions
  } = options
  const url = path.startsWith('http')
    ? path
    : `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`

  const method = (fetchOptions.method || 'GET').toUpperCase()
  const isSilentLoader = silentLoader ?? (method === 'GET' && !loaderTitle)
  const meta = describeBackendRequest(path, method)
  const finishLoader = isSilentLoader
    ? null
    : beginBackendRequest({
        ...meta,
        ...(loaderTitle ? { title: loaderTitle } : {}),
        ...(loaderDetail ? { detail: loaderDetail } : {}),
      })

  try {
    const currentSession = getInMemoryAuthSession()
    if (
      !isAuthLifecyclePath(path) &&
      currentSession?.expiresAt &&
      currentSession.expiresAt - Date.now() < 45_000
    ) {
      await refreshAuthSession()
    }

    const executeFetch = async () => {
      const mergedHeaders = buildAuthHeaders(
        fetchOptions.body ? { 'Content-Type': 'application/json' } : undefined
      )

      if (idempotencyKey) {
        mergedHeaders['Idempotency-Key'] = idempotencyKey
      }

      if (customHeaders) {
        Object.assign(mergedHeaders, customHeaders as Record<string, string>)
      }

      return fetch(url, {
        ...fetchOptions,
        credentials: 'include',
        headers: mergedHeaders,
      })
    }

    let response = await executeFetch()

    if (response.status === 401 && !isAuthLifecyclePath(path)) {
      const refreshed = await refreshAuthSession()
      if (refreshed?.token) {
        response = await executeFetch()
      }
    }

    if (response.status === 204) {
      return undefined as T
    }

    const contentType = response.headers.get('content-type') || ''
    const isJson = contentType.includes('json')
    const payload = isJson ? await response.json().catch(() => null) : null

    if (!response.ok) {
      const message =
        (typeof payload?.detail === 'string' && payload.detail) ||
        (typeof payload?.error?.message === 'string' && payload.error.message) ||
        (typeof payload?.message === 'string' && payload.message) ||
        `Error HTTP ${response.status}`
      const code =
        (typeof payload?.errorCode === 'string' && payload.errorCode) ||
        (typeof payload?.error?.code === 'string' && payload.error.code) ||
        undefined
      const fieldErrors =
        payload?.errors && typeof payload.errors === 'object'
          ? (payload.errors as Record<string, string[]>)
          : undefined
      throw new ApiRequestError(message, response.status, code, fieldErrors)
    }

    return payload as T
  } finally {
    finishLoader?.()
  }
}
