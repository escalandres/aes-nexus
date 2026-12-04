import { useEffect, useState } from 'react'
import {
  Building2,
  Database,
  PlusCircle,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import {
  getRequestLoaderSnapshot,
  subscribeRequestLoader,
  type BackendLoaderKind,
  type RequestLoaderSnapshot,
} from '../services/requestLoaderStore'

function LoaderCenterIcon({ kind }: { kind: BackendLoaderKind }) {
  switch (kind) {
    case 'company':
      return <Building2 size={24} />
    case 'auth':
      return <ShieldCheck size={24} />
    case 'create':
      return <PlusCircle size={24} />
    case 'update':
      return <RefreshCw size={24} />
    case 'delete':
      return <Trash2 size={24} />
    case 'sync':
    default:
      return <Database size={24} />
  }
}

function getFooterBadges(kind: BackendLoaderKind): { left: string; right: string } {
  switch (kind) {
    case 'auth':
      return {
        left: 'Control de acceso cifrado',
        right: 'Verificación de identidad',
      }
    case 'create':
      return {
        left: 'Validación transaccional',
        right: 'Persistencia en base de datos',
      }
    case 'update':
      return {
        left: 'Actualización atómica',
        right: 'Trazabilidad organizacional',
      }
    case 'delete':
      return {
        left: 'Integridad referencial',
        right: 'Registro de auditoría',
      }
    case 'company':
      return {
        left: 'Identidad fiscal y 2FA',
        right: 'Sucursal matriz y moneda',
      }
    case 'sync':
    default:
      return {
        left: 'Conexión segura TLS',
        right: 'Sincronización en tiempo real',
      }
  }
}

export function BackendRequestLoader() {
  const [snapshot, setSnapshot] = useState<RequestLoaderSnapshot>(() =>
    getRequestLoaderSnapshot()
  )

  useEffect(() => {
    setSnapshot(getRequestLoaderSnapshot())
    return subscribeRequestLoader((next) => {
      setSnapshot(next)
    })
  }, [])

  if (!snapshot.visible) {
    return null
  }

  const badges = getFooterBadges(snapshot.kind)

  return (
    <div
      className="install-wizard-page is-preview-overlay is-global-request-loader"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={snapshot.title}
    >
      <section className="install-building-card">
        <div className="login-brand install-building-brand">
          <div className="brand-mark" aria-hidden="true">
            <span>A</span>
            <i />
          </div>
          <div className="brand-name">
            AES <span>Nexus</span>
          </div>
        </div>

        <div className="install-building-loader" aria-hidden="true">
          <div className="install-building-ring install-building-ring-outer" />
          <div className="install-building-ring install-building-ring-inner" />
          <div className="install-building-center-icon">
            <LoaderCenterIcon kind={snapshot.kind} />
          </div>
        </div>

        <div className="install-building-copy">
          <h2>{snapshot.title}</h2>
          <p>{snapshot.detail}</p>
        </div>

        <div className="install-building-progress" aria-hidden="true">
          <div className="install-building-progress-bar" />
        </div>

        <div className="install-building-steps">
          <span>
            <ShieldCheck size={14} />
            {badges.left}
          </span>
          <span>
            <Server size={14} />
            {badges.right}
          </span>
        </div>
      </section>
    </div>
  )
}
