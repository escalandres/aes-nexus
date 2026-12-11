export type BackendLoaderKind = 'auth' | 'create' | 'update' | 'delete' | 'sync' | 'company'

export interface BackendRequestMeta {
  title: string
  detail: string
  kind: BackendLoaderKind
  minVisibleMs?: number
}

export interface RequestLoaderSnapshot {
  visible: boolean
  title: string
  detail: string
  kind: BackendLoaderKind
  pendingCount: number
}

interface ActiveEntry {
  id: number
  title: string
  detail: string
  kind: BackendLoaderKind
  priority: number
  minVisibleMs: number
  createdAt: number
}

const KIND_PRIORITY: Record<BackendLoaderKind, number> = {
  company: 6,
  auth: 5,
  delete: 4,
  create: 3,
  update: 2,
  sync: 1,
}

let nextRequestId = 1
const activeEntries = new Map<number, ActiveEntry>()
const listeners = new Set<(snapshot: RequestLoaderSnapshot) => void>()

let visibleSince = 0
let currentVisible = false
let hideTimerId: number | null = null
let safetyTimerId: number | null = null
let lastDisplayed: { title: string; detail: string; kind: BackendLoaderKind } = {
  title: 'Procesando solicitud...',
  detail: 'Comunicando con el servidor de AES Nexus.',
  kind: 'sync',
}

function clearTimers(): void {
  if (typeof window === 'undefined') return
  if (hideTimerId !== null) {
    window.clearTimeout(hideTimerId)
    hideTimerId = null
  }
  if (safetyTimerId !== null) {
    window.clearTimeout(safetyTimerId)
    safetyTimerId = null
  }
}

function pickPrimaryEntry(): { title: string; detail: string; kind: BackendLoaderKind } {
  let best: ActiveEntry | null = null
  for (const entry of activeEntries.values()) {
    if (
      !best ||
      entry.priority > best.priority ||
      (entry.priority === best.priority && entry.createdAt >= best.createdAt)
    ) {
      best = entry
    }
  }
  if (best) {
    lastDisplayed = {
      title: best.title,
      detail: best.detail,
      kind: best.kind,
    }
  }
  return lastDisplayed
}

export function getRequestLoaderSnapshot(): RequestLoaderSnapshot {
  const primary = pickPrimaryEntry()
  return {
    visible: currentVisible,
    title: primary.title,
    detail: primary.detail,
    kind: primary.kind,
    pendingCount: activeEntries.size,
  }
}

function emit(): void {
  const snapshot = getRequestLoaderSnapshot()
  for (const listener of listeners) {
    try {
      listener(snapshot)
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeRequestLoader(
  listener: (snapshot: RequestLoaderSnapshot) => void
): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export type FinishBackendRequest = (options?: { releaseDelayMs?: number }) => void

export function beginBackendRequest(meta: BackendRequestMeta): FinishBackendRequest {
  const id = nextRequestId++
  const kind = meta.kind
  const defaultMin = kind === 'sync' ? 280 : 420
  const entry: ActiveEntry = {
    id,
    title: meta.title,
    detail: meta.detail,
    kind,
    priority: KIND_PRIORITY[kind],
    minVisibleMs: meta.minVisibleMs ?? defaultMin,
    createdAt: Date.now(),
  }

  activeEntries.set(id, entry)

  if (typeof window !== 'undefined' && hideTimerId !== null) {
    window.clearTimeout(hideTimerId)
    hideTimerId = null
  }

  if (!currentVisible) {
    currentVisible = true
    visibleSince = Date.now()
  }

  // Safety watchdog so stale entries never trap the UI if a promise hangs indefinitely
  if (typeof window !== 'undefined') {
    if (safetyTimerId !== null) {
      window.clearTimeout(safetyTimerId)
    }
    safetyTimerId = window.setTimeout(() => {
      activeEntries.clear()
      currentVisible = false
      visibleSince = 0
      clearTimers()
      emit()
    }, 60_000)
  }

  emit()

  let closed = false
  return (options?: { releaseDelayMs?: number }) => {
    if (closed) return
    closed = true

    const finished = activeEntries.get(id)
    activeEntries.delete(id)

    if (activeEntries.size > 0) {
      emit()
      return
    }

    const elapsed = Date.now() - visibleSince
    const minMs = finished?.minVisibleMs ?? 320
    const releaseDelayMs = Math.max(0, options?.releaseDelayMs ?? 0)
    const remaining = Math.max(releaseDelayMs, minMs - elapsed)

    if (typeof window === 'undefined' || remaining === 0) {
      currentVisible = false
      visibleSince = 0
      clearTimers()
      emit()
      return
    }

    hideTimerId = window.setTimeout(() => {
      hideTimerId = null
      if (activeEntries.size === 0) {
        currentVisible = false
        visibleSince = 0
        clearTimers()
        emit()
      }
    }, remaining)
  }
}

function resolveModuleContext(path: string): string {
  const clean = path.toLowerCase()
  if (clean.includes('/sales/quotes')) return 'cotizaciones comerciales'
  if (clean.includes('/sales/orders')) return 'pedidos de venta'
  if (clean.includes('/sales/returns')) return 'devoluciones de venta'
  if (clean.includes('/sales/catalog')) return 'catálogo de productos y servicios'
  if (clean.includes('/compras/requisitions')) return 'requisiciones de compra'
  if (clean.includes('/compras/orders')) return 'órdenes de compra'
  if (clean.includes('/compras/returns')) return 'devoluciones a proveedor'
  if (clean.includes('/operaciones/warehouses')) return 'almacenes operativos'
  if (clean.includes('/operaciones/inventory')) return 'inventario y existencias'
  if (clean.includes('/operaciones/movements')) return 'movimientos de almacén'
  if (clean.includes('/operaciones/transfers')) return 'traspasos entre almacenes'
  if (clean.includes('/operaciones/shipments')) return 'envíos y logística'
  if (clean.includes('/crm/customers')) return 'directorio de clientes'
  if (clean.includes('/crm/vendors')) return 'directorio de proveedores'
  if (clean.includes('/crm/supplier-bank-accounts')) return 'cuentas bancarias de proveedor'
  if (clean.includes('/crm/opportunities')) return 'oportunidades CRM'
  if (clean.includes('/crm/activities')) return 'actividades comerciales'
  if (clean.includes('/crm/payroll') || clean.includes('/empleados')) return 'nómina y empleados'
  if (clean.includes('/finanzas/receivables')) return 'cuentas por cobrar'
  if (clean.includes('/finanzas/payables')) return 'cuentas por pagar'
  if (clean.includes('/finanzas/transactions')) return 'movimientos financieros'
  if (clean.includes('/finanzas/bank-accounts')) return 'cuentas bancarias'
  if (clean.includes('/finanzas/chart-accounts')) return 'catálogo contable'
  if (clean.includes('/finanzas/ebp')) return 'lotes y paquetes EBP'
  if (clean.includes('/gastos/')) return 'gastos y presupuestos'
  if (clean.includes('/empresas') || clean.includes('/admin/')) return 'estructura organizacional'
  if (clean.includes('/configuracion/monedas')) return 'monedas de la empresa'
  if (clean.includes('/configuracion/roles')) return 'roles y permisos'
  if (clean.includes('/configuracion/usuarios') || clean.includes('/users')) return 'usuarios y accesos'
  if (clean.includes('/integraciones')) return 'integraciones y webhooks'
  if (clean.includes('/notificaciones')) return 'notificaciones push y alertas'
  if (clean.includes('/configuracion')) return 'configuración del espacio de trabajo'
  if (clean.includes('/storage')) return 'archivos y adjuntos'
  return 'información del sistema'
}

export function describeBackendRequest(path: string, method = 'GET'): BackendRequestMeta {
  const upperMethod = method.toUpperCase()
  const cleanPath = path.toLowerCase()

  if (cleanPath.includes('/auth/install/complete-company')) {
    return {
      title: 'Construyendo tu empresa...',
      detail: 'Aplicando constitución legal, sucursal matriz y moneda base.',
      kind: 'company',
      minVisibleMs: 900,
    }
  }
  if (cleanPath.includes('/auth/login/fido2')) {
    return {
      title: 'Verificando llave FIDO2...',
      detail: 'Validando firma criptográfica con tu dispositivo de seguridad.',
      kind: 'auth',
      minVisibleMs: cleanPath.includes('/options') ? 160 : 420,
    }
  }
  if (cleanPath.includes('/auth/login/mfa')) {
    return {
      title: 'Verificando código 2FA...',
      detail: 'Comprobando segundo factor de autenticación para autorizar acceso.',
      kind: 'auth',
    }
  }
  if (cleanPath.includes('/auth/password-reset/request')) {
    return {
      title: 'Enviando código de recuperación...',
      detail: 'Generando verificación de un solo uso para restablecer tu acceso.',
      kind: 'auth',
    }
  }
  if (
    cleanPath.includes('/auth/password-reset/confirm') ||
    cleanPath.includes('/auth/password-reset/mfa') ||
    cleanPath.includes('/auth/password-expired/change')
  ) {
    return {
      title: 'Actualizando contraseña...',
      detail: 'Validando identidad y guardando la nueva clave de acceso.',
      kind: 'auth',
    }
  }
  if (cleanPath.includes('/auth/mfa/recovery-codes/regenerate')) {
    return {
      title: 'Regenerando códigos de respaldo...',
      detail: 'Emitiendo 6 nuevos códigos de un solo uso e invalidando los anteriores.',
      kind: 'auth',
    }
  }
  if (cleanPath.includes('/reset-2fa')) {
    return {
      title: 'Restableciendo 2FA del usuario...',
      detail: 'Revocando factores previos y solicitando nueva vinculación al usuario.',
      kind: 'auth',
    }
  }
  if (cleanPath.includes('/auth/login')) {
    return {
      title: 'Iniciando sesión...',
      detail: 'Validando credenciales y políticas de seguridad.',
      kind: 'auth',
    }
  }
  if (cleanPath.includes('/auth/install/start') || cleanPath.includes('/auth/bootstrap-admin')) {
    return {
      title: 'Creando cuenta administradora...',
      detail: 'Inicializando credenciales principales y controles de seguridad.',
      kind: 'auth',
    }
  }
  if (cleanPath.includes('/auth/install/mfa-setup')) {
    return {
      title: 'Generando código 2FA...',
      detail: 'Preparando clave secreta TOTP y código QR de vinculación.',
      kind: 'auth',
    }
  }
  if (cleanPath.includes('/auth/install/verify-mfa')) {
    return {
      title: 'Vinculando verificador 2FA...',
      detail: 'Confirmando código autenticador y generando códigos de respaldo.',
      kind: 'auth',
    }
  }
  if (cleanPath.includes('/auth/mfa/fido2')) {
    if (upperMethod === 'DELETE') {
      return {
        title: 'Revocando llave FIDO2...',
        detail: 'Eliminando credencial de seguridad de la cuenta.',
        kind: 'delete',
      }
    }
    return {
      title: 'Configurando llave FIDO2...',
      detail: 'Registrando credencial criptográfica / Passkey en la cuenta.',
      kind: 'auth',
      minVisibleMs: cleanPath.includes('/register-options') ? 160 : 420,
    }
  }
  if (cleanPath.includes('/auth/install/localization')) {
    return {
      title: 'Guardando país y moneda...',
      detail: 'Aplicando jurisdicción operativa, moneda base e idioma regional.',
      kind: 'update',
    }
  }
  if (cleanPath.includes('/auth/logout')) {
    return {
      title: 'Cerrando sesión...',
      detail: 'Finalizando sesión activa de forma segura.',
      kind: 'auth',
      minVisibleMs: 320,
    }
  }

  const contextLabel = resolveModuleContext(cleanPath)

  if (upperMethod === 'DELETE') {
    return {
      title: 'Eliminando registro...',
      detail: `Actualizando ${contextLabel} en el servidor.`,
      kind: 'delete',
    }
  }

  if (upperMethod === 'PUT' || upperMethod === 'PATCH') {
    return {
      title: 'Actualizando información...',
      detail: `Guardando cambios en ${contextLabel}.`,
      kind: 'update',
    }
  }

  if (upperMethod === 'POST') {
    if (cleanPath.includes('/storage/upload')) {
      return {
        title: 'Subiendo archivo...',
        detail: 'Almacenando documento y verificando integridad.',
        kind: 'create',
      }
    }
    if (cleanPath.includes('/notificaciones/') && cleanPath.includes('/test')) {
      return {
        title: 'Enviando notificación...',
        detail: 'Procesando envío de alerta de prueba desde el servidor.',
        kind: 'create',
      }
    }
    if (cleanPath.includes('/sync')) {
      return {
        title: 'Sincronizando integración...',
        detail: 'Ejecutando intercambio de datos con el conector externo.',
        kind: 'update',
      }
    }
    if (cleanPath.includes('/pay')) {
      return {
        title: 'Registrando pago...',
        detail: `Aplicando operación contable en ${contextLabel}.`,
        kind: 'create',
      }
    }
    return {
      title: 'Guardando registro...',
      detail: `Creando elemento y actualizando ${contextLabel}.`,
      kind: 'create',
    }
  }

  return {
    title: 'Sincronizando datos...',
    detail: `Consultando ${contextLabel} en el servidor.`,
    kind: 'sync',
  }
}
