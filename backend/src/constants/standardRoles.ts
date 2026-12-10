import type { RoleSectionPermissions, SectionAccessLevel } from '../types/common.ts'

export type BuiltInRoleKey =
  | 'admin'
  | 'ops'
  | 'sales'
  | 'fin'
  | 'purchasing'
  | 'warehouse'
  | 'hr'
  | 'auditor'

export const STANDARD_MODULE_SECTIONS = {
  CRM: ['Resumen', 'Clientes', 'Proveedores', 'Empleados', 'Nómina', 'Oportunidades', 'Actividades'],
  Ventas: ['Catálogo', 'Cotizaciones', 'Pedidos', 'Facturas', 'Devoluciones', 'Resumen'],
  Compras: ['Resumen', 'Requisiciones', 'Órdenes de compra', 'Recepciones', 'Facturas', 'Devoluciones'],
  Operaciones: ['Inventario', 'Traslados', 'Compras', 'Entregas', 'Resumen'],
  Finanzas: ['Cobros', 'Pagos', 'Pagos Bancarios', 'Cuentas contables', 'Resumen'],
  Gastos: ['Resumen y control', 'Registro y pólizas', 'Presupuestos y alertas', 'Gastos recurrentes'],
  Reportes: [
    'Resumen ejecutivo',
    'Estado de Resultados',
    'Finanzas y Tesorería',
    'CxP y Pagos EBP',
    'Ventas y CxC',
    'Compras e Inventario',
    'Nómina y RRHH',
  ],
  Administración: [
    'Subsidiarias',
    'Departamentos',
    'Ubicaciones',
    'Flujos de devoluciones',
    'Resumen',
    'Historial de Auditoría',
  ],
  Configuración: [
    'General',
    'Organización',
    'Idioma y región',
    'Monedas',
    'Usuarios',
    'Roles y permisos',
    'Seguridad',
    'Apariencia',
    'Notificaciones',
    'Umbrales de stock',
    'Importación CSV',
    'Auditoría',
    'Integraciones',
    'Plan y facturación',
  ],
} as const

function buildSectionMap(
  defaultLevel: SectionAccessLevel,
  overrides?: RoleSectionPermissions
): RoleSectionPermissions {
  const result: RoleSectionPermissions = {}
  for (const [mod, sections] of Object.entries(STANDARD_MODULE_SECTIONS)) {
    result[mod] = {}
    const modOverrides = overrides?.[mod]
    for (const sec of sections) {
      result[mod][sec] = modOverrides?.[sec] ?? defaultLevel
    }
  }
  return result
}

export interface StandardRoleTemplate {
  id: string
  name: string
  description: string
  builtInKey: BuiltInRoleKey
  forApiIntegration: false
  sectionPermissions: RoleSectionPermissions
}

export const STANDARD_SYSTEM_ROLES: readonly StandardRoleTemplate[] = [
  {
    id: 'Administrador',
    name: 'Administrador General',
    description: 'Control total de la configuración, usuarios, facturación, auditorías y módulos.',
    builtInKey: 'admin',
    forApiIntegration: false,
    sectionPermissions: buildSectionMap('full'),
  },
  {
    id: 'Operaciones',
    name: 'Gerencia de Operaciones',
    description: 'Gestión integral de almacenes, existencias mínimas, recepciones y transferencias.',
    builtInKey: 'ops',
    forApiIntegration: false,
    sectionPermissions: buildSectionMap('none', {
      CRM: {
        Proveedores: 'view',
      },
      Compras: {
        Resumen: 'view',
        Requisiciones: 'create',
        'Órdenes de compra': 'edit',
        Recepciones: 'edit',
        Facturas: 'view',
        Devoluciones: 'edit',
      },
      Operaciones: {
        Inventario: 'edit',
        Traslados: 'edit',
        Compras: 'view',
        Entregas: 'edit',
        Resumen: 'view',
      },
      Reportes: {
        'Compras e Inventario': 'view',
      },
      Configuración: {
        'Idioma y región': 'edit',
        Apariencia: 'edit',
        Notificaciones: 'view',
        'Umbrales de stock': 'edit',
        'Importación CSV': 'create',
      },
    }),
  },
  {
    id: 'Ventas',
    name: 'Equipo Comercial & Ventas',
    description: 'Administración del catálogo, cotizaciones, órdenes de venta y seguimiento en CRM.',
    builtInKey: 'sales',
    forApiIntegration: false,
    sectionPermissions: buildSectionMap('none', {
      CRM: {
        Resumen: 'view',
        Clientes: 'edit',
        Proveedores: 'view',
        Oportunidades: 'full',
        Actividades: 'full',
      },
      Ventas: {
        Catálogo: 'view',
        Cotizaciones: 'full',
        Pedidos: 'edit',
        Facturas: 'create',
        Devoluciones: 'edit',
        Resumen: 'view',
      },
      Reportes: {
        'Resumen ejecutivo': 'view',
        'Ventas y CxC': 'view',
      },
      Configuración: {
        'Idioma y región': 'edit',
        Monedas: 'view',
        Apariencia: 'edit',
        'Importación CSV': 'create',
      },
    }),
  },
  {
    id: 'Finanzas',
    name: 'Finanzas & Contabilidad',
    description: 'Conciliación bancaria, cuentas por cobrar y pagar, gastos, nómina y reportes financieros.',
    builtInKey: 'fin',
    forApiIntegration: false,
    sectionPermissions: buildSectionMap('none', {
      CRM: {
        Nómina: 'edit',
      },
      Compras: {
        Resumen: 'view',
        Facturas: 'edit',
        Devoluciones: 'view',
      },
      Finanzas: {
        Cobros: 'full',
        Pagos: 'full',
        'Pagos Bancarios': 'edit',
        'Cuentas contables': 'edit',
        Resumen: 'view',
      },
      Gastos: {
        'Resumen y control': 'view',
        'Registro y pólizas': 'edit',
        'Presupuestos y alertas': 'edit',
        'Gastos recurrentes': 'edit',
      },
      Reportes: {
        'Resumen ejecutivo': 'view',
        'Estado de Resultados': 'view',
        'Finanzas y Tesorería': 'view',
        'CxP y Pagos EBP': 'view',
        'Nómina y RRHH': 'view',
      },
      Configuración: {
        'Idioma y región': 'edit',
        Apariencia: 'edit',
        'Importación CSV': 'create',
      },
    }),
  },
  {
    id: 'Compras',
    name: 'Compras & Abastecimiento',
    description: 'Gestión de proveedores, requisiciones, órdenes de compra, recepciones y facturas de proveedor.',
    builtInKey: 'purchasing',
    forApiIntegration: false,
    sectionPermissions: buildSectionMap('none', {
      CRM: {
        Resumen: 'view',
        Proveedores: 'edit',
      },
      Ventas: {
        Catálogo: 'view',
      },
      Compras: {
        Resumen: 'view',
        Requisiciones: 'full',
        'Órdenes de compra': 'full',
        Recepciones: 'edit',
        Facturas: 'create',
        Devoluciones: 'edit',
      },
      Operaciones: {
        Inventario: 'view',
        Compras: 'edit',
        Resumen: 'view',
      },
      Reportes: {
        'Compras e Inventario': 'view',
        'CxP y Pagos EBP': 'view',
      },
      Configuración: {
        'Idioma y región': 'edit',
        Apariencia: 'edit',
        'Umbrales de stock': 'view',
        'Importación CSV': 'create',
      },
    }),
  },
  {
    id: 'Almacen',
    name: 'Almacén & Logística',
    description: 'Control de existencias por sede, kardex, traslados entre almacenes, recepciones y entregas.',
    builtInKey: 'warehouse',
    forApiIntegration: false,
    sectionPermissions: buildSectionMap('none', {
      Ventas: {
        Catálogo: 'view',
        Pedidos: 'view',
        Devoluciones: 'view',
      },
      Compras: {
        'Órdenes de compra': 'view',
        Recepciones: 'edit',
        Devoluciones: 'create',
      },
      Operaciones: {
        Inventario: 'edit',
        Traslados: 'edit',
        Compras: 'view',
        Entregas: 'full',
        Resumen: 'view',
      },
      Reportes: {
        'Compras e Inventario': 'view',
      },
      Configuración: {
        'Idioma y región': 'edit',
        Apariencia: 'edit',
        'Umbrales de stock': 'view',
        'Importación CSV': 'create',
      },
    }),
  },
  {
    id: 'RRHH',
    name: 'Recursos Humanos & Nómina',
    description: 'Administración del directorio de empleados, corridas de nómina y estructura de áreas.',
    builtInKey: 'hr',
    forApiIntegration: false,
    sectionPermissions: buildSectionMap('none', {
      CRM: {
        Resumen: 'view',
        Empleados: 'full',
        Nómina: 'full',
      },
      Reportes: {
        'Nómina y RRHH': 'view',
      },
      Administración: {
        Subsidiarias: 'view',
        Departamentos: 'edit',
        Ubicaciones: 'view',
        Resumen: 'view',
      },
      Configuración: {
        'Idioma y región': 'edit',
        Apariencia: 'edit',
        Usuarios: 'view',
        'Importación CSV': 'create',
      },
    }),
  },
  {
    id: 'Auditor',
    name: 'Auditoría & Consulta Ejecutiva',
    description: 'Visualización transversal de solo lectura en operación, finanzas, reportes y bitácora.',
    builtInKey: 'auditor',
    forApiIntegration: false,
    sectionPermissions: buildSectionMap('view', {
      Configuración: {
        General: 'view',
        Organización: 'view',
        'Idioma y región': 'edit',
        Monedas: 'view',
        Usuarios: 'view',
        'Roles y permisos': 'view',
        Seguridad: 'none',
        Apariencia: 'edit',
        Notificaciones: 'view',
        'Umbrales de stock': 'view',
        'Importación CSV': 'view',
        Auditoría: 'view',
        Integraciones: 'none',
        'Plan y facturación': 'view',
      },
    }),
  },
] as const

export const STANDARD_ROLE_IDS = new Set<string>(STANDARD_SYSTEM_ROLES.map((r) => r.id))

export const STANDARD_BUILT_IN_KEYS = new Set<string>(
  STANDARD_SYSTEM_ROLES.map((r) => r.builtInKey)
)

const STANDARD_ROLE_ORDER = new Map<string, number>(
  STANDARD_SYSTEM_ROLES.map((r, idx) => [r.id, idx])
)

export function isGeneralAdminRole(
  role: { id?: string | null; builtInKey?: string | null } | null | undefined
): boolean {
  if (!role) return false
  return role.id === 'Administrador' || role.builtInKey === 'admin'
}

export function isProtectedStandardRole(
  role: { id?: string | null; builtInKey?: string | null } | null | undefined
): boolean {
  if (!role) return false
  if (role.id && STANDARD_ROLE_IDS.has(role.id)) return true
  if (role.builtInKey && STANDARD_BUILT_IN_KEYS.has(role.builtInKey)) return true
  return Boolean(role.builtInKey)
}

export function findStandardRoleTemplate(idOrKey: string): StandardRoleTemplate | undefined {
  return STANDARD_SYSTEM_ROLES.find((r) => r.id === idOrKey || r.builtInKey === idOrKey)
}

export function getStandardRoleSortRank(id: string): number {
  return STANDARD_ROLE_ORDER.get(id) ?? Number.MAX_SAFE_INTEGER
}

export function hydrateMissingStandardRoleSections(
  roleId: string,
  builtInKey: string | null | undefined,
  existing: RoleSectionPermissions | null | undefined
): RoleSectionPermissions {
  const base: RoleSectionPermissions = existing ? structuredClone(existing) : {}
  const tpl = findStandardRoleTemplate(roleId) || (builtInKey ? findStandardRoleTemplate(builtInKey) : undefined)
  if (!tpl) return base

  const cfg = base['Configuración'] ? { ...base['Configuración'] } : {}
  if (cfg['Importación CSV'] === undefined) {
    cfg['Importación CSV'] = tpl.sectionPermissions['Configuración']?.['Importación CSV'] ?? 'none'
    base['Configuración'] = cfg
  }
  return base
}
