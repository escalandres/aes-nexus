import { apiRequest, createIdempotencyKey, getApiBaseUrl } from './apiClient'
import { getInMemoryAuthToken } from './authService'

/**
 * Servicio de Clientes para AES Nexus (CRM/ERP).
 *
 * Se comunica con /api/v1/crm/customers cuando hay sesión autenticada,
 * propagando errores reales de validación o RBAC, y conserva fallback local
 * únicamente cuando no existe sesión de API activa.
 */

export interface ClientAddress {
  id?: string
  street?: string
  colony?: string
  city?: string
  state?: string
  zipCode?: string
  country?: string
  isShipping?: boolean
  isBilling?: boolean
}

export interface ClientRecord {
  id: string
  clientCode?: string
  name: string
  company: string
  email: string
  phone: string
  status: 'Activo' | 'Prospecto' | 'Inactivo'
  lastActivity: string
  initials: string
  color: string
  rfc?: string
  entityType?: 'company' | 'individual'
  currency?: string
  paymentTerms?: string
  address?: ClientAddress
  addresses?: ClientAddress[]
  notes?: string
  createdAt?: string
}

export interface CreateClientDTO {
  clientCode?: string
  name: string
  company: string
  email: string
  phone?: string
  rfc?: string
  entityType?: 'company' | 'individual'
  status?: 'Activo' | 'Prospecto' | 'Inactivo'
  currency?: string
  paymentTerms?: string
  city?: string
  state?: string
  country?: string
  notes?: string
  addresses?: ClientAddress[]
}

export interface ClientApiResponse<T> {
  success: boolean
  data: T
  isMock: boolean
  message: string
  statusHttp?: number
}

const API_BASE_URL = getApiBaseUrl()

/**
 * Genera iniciales y color para la tarjeta visual del cliente
 */
export function generateClientAvatar(name: string, company: string): { initials: string; color: string } {
  const reference = (company || name || 'CL').trim()
  const parts = reference.split(/\s+/).filter(Boolean)
  const initials =
    parts.length >= 2
      ? (parts[0][0] + parts[1][0]).toUpperCase()
      : reference.slice(0, 2).toUpperCase()

  const colors = ['lilac', 'peach', 'sage', 'blue', 'amber']
  const colorIndex =
    Math.abs(reference.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0)) % colors.length
  return { initials, color: colors[colorIndex] }
}

interface BackendClientEntity {
  id: string
  clientCode?: string | null
  entityType?: 'company' | 'individual'
  company: string
  name: string
  email: string
  phone?: string | null
  rfc?: string | null
  status?: 'Activo' | 'Prospecto' | 'Inactivo'
  country?: string | null
  currency?: string | null
  paymentTerms?: string | null
  city?: string | null
  state?: string | null
  notes?: string | null
  addresses?: ClientAddress[]
  updatedAt?: string
  createdAt?: string
}

function mapBackendClientToRecord(entity: BackendClientEntity): ClientRecord {
  const { initials, color } = generateClientAvatar(entity.name, entity.company)
  const addresses = Array.isArray(entity.addresses) ? entity.addresses : []
  const primaryAddress = addresses[0] || {
    city: entity.city || undefined,
    state: entity.state || undefined,
    country: entity.country || undefined,
  }
  return {
    id: entity.id,
    clientCode: entity.clientCode || undefined,
    name: entity.name,
    company: entity.company,
    email: entity.email,
    phone: entity.phone || 'Sin teléfono',
    status: entity.status || 'Activo',
    lastActivity: 'Sincronizado',
    initials,
    color,
    rfc: entity.rfc || undefined,
    entityType: entity.entityType || 'company',
    currency:
      typeof entity.currency === 'string' && /^[A-Z]{3}$/i.test(entity.currency.trim())
        ? entity.currency.trim().toUpperCase()
        : 'MXN',
    paymentTerms: entity.paymentTerms || 'Contado',
    address: primaryAddress,
    addresses,
    notes: entity.notes || undefined,
    createdAt: entity.createdAt,
  }
}

/**
 * Envía la petición HTTP POST al backend para dar de alta a un cliente en el CRM.
 */
export async function createClientApi(dto: CreateClientDTO): Promise<ClientApiResponse<ClientRecord>> {
  const endpoint = `${API_BASE_URL}/crm/customers`
  const { initials, color } = generateClientAvatar(dto.name, dto.company)

  const payload = {
    clientCode: dto.clientCode?.trim() || undefined,
    entityType: dto.entityType || 'company',
    company: dto.company.trim() || dto.name.trim(),
    name: dto.name.trim(),
    email: dto.email.trim(),
    phone: dto.phone?.trim() || '',
    rfc: dto.rfc?.trim().toUpperCase() || undefined,
    status: dto.status || 'Activo',
    country: dto.country?.trim() || undefined,
    currency: dto.currency || 'MXN',
    paymentTerms: (dto.paymentTerms || 'Contado') as
      | 'Contado'
      | 'Crédito 15 días'
      | 'Crédito 30 días'
      | 'Crédito 60 días',
    city: dto.city?.trim() || undefined,
    state: dto.state?.trim() || undefined,
    notes: dto.notes?.trim() || undefined,
    addresses: (dto.addresses || []).map((addr) => ({
      id: addr.id,
      street: addr.street || undefined,
      colony: addr.colony || undefined,
      city: addr.city || undefined,
      state: addr.state || undefined,
      zipCode: addr.zipCode || undefined,
      country: addr.country || dto.country || 'MX',
      isShipping: Boolean(addr.isShipping),
      isBilling: Boolean(addr.isBilling),
    })),
  }

  if (getInMemoryAuthToken()) {
    const response = await apiRequest<BackendClientEntity | { data: BackendClientEntity }>(
      '/crm/customers',
      {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('cli'),
        body: JSON.stringify(payload),
      }
    )
    const entity = 'data' in response ? response.data : response
    return {
      success: true,
      data: mapBackendClientToRecord(entity),
      isMock: false,
      message: 'Cliente creado y sincronizado con el backend exitosamente.',
      statusHttp: 201,
    }
  }

  const localClient: ClientRecord = {
    id: `cli_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    clientCode: dto.clientCode?.trim() || undefined,
    name: dto.name.trim(),
    company: dto.company.trim() || dto.name.trim(),
    email: dto.email.trim(),
    phone: dto.phone?.trim() || 'Sin teléfono',
    status: dto.status || 'Activo',
    lastActivity: 'Ahora',
    initials,
    color,
    rfc: dto.rfc?.trim().toUpperCase(),
    entityType: dto.entityType || 'company',
    currency: dto.currency || 'MXN',
    paymentTerms: dto.paymentTerms || 'Contado',
    address:
      dto.addresses && dto.addresses.length > 0
        ? dto.addresses[0]
        : {
            city: dto.city?.trim(),
            state: dto.state?.trim(),
            country: dto.country?.trim() || 'México',
          },
    addresses: dto.addresses || [],
    notes: dto.notes?.trim(),
    createdAt: new Date().toISOString(),
  }

  return {
    success: true,
    data: localClient,
    isMock: true,
    message: `Petición HTTP a "${endpoint}" preparada. Registrado en la sesión local.`,
  }
}

/**
 * Obtiene la lista de clientes desde el backend o fallback local.
 */
export async function getClientsApi(): Promise<ClientApiResponse<ClientRecord[]>> {
  if (getInMemoryAuthToken()) {
    const response = await apiRequest<{ data: BackendClientEntity[] } | BackendClientEntity[]>(
      '/crm/customers?page=1&pageSize=200',
      { method: 'GET' }
    )
    const rows = Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : []
    return {
      success: true,
      data: rows.map(mapBackendClientToRecord),
      isMock: false,
      message: 'Clientes cargados del servidor.',
    }
  }

  return {
    success: true,
    data: [],
    isMock: true,
    message: 'Operando en modo local/demo.',
  }
}
