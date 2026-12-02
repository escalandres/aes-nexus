# Plan de Acción — CRM/ERP para PyMES

| Feature | Estado | Fecha |
|---|---|---|
| Base frontend y dashboard CRM para el piloto H2 | ✅ Completado | 2026-11-06 |
| Base modular AES Nexus (marca, navegación y esqueletos de módulos) | ✅ Completado | 2026-11-06 |
| Menú de configuración de AES Nexus | ✅ Completado | 2026-11-06 |
| Apariencia configurable en AES Nexus | ✅ Completado | 2026-11-06 |
| Preferencia de modo oscuro en Apariencia | ✅ Completado | 2026-11-06 |
| Rutas principales por módulo (`/settings`, `/crm`, `/sales`, `/operations`, `/finance`, `/admin`) | ✅ Completado | 2026-11-06 |
| Apartado de clientes en CRM (`/crm/customers`) | ✅ Completado | 2026-11-06 |
| Apartado de proveedores en CRM (`/crm/vendors`) | ✅ Completado | 2026-11-06 |
| Oportunidades y actividades del CRM (`/crm/opportunities`, `/crm/activities`) | ✅ Completado | 2026-11-06 |
| Formularios de creación de proveedores, oportunidades y actividades | ✅ Completado | 2026-11-06 |
| Formulario de alta de clientes con servicio HTTP REST integrado | ✅ Completado | 2026-11-07 |
| Estandarización a inglés de rutas frontend y endpoints de API backend | ✅ Completado | 2026-11-07 |
| Selector de país con banderas SVG (`CountryDropdown`) en clientes y proveedores | ✅ Completado | 2026-11-07 |
| Fase 0: descubrimiento, validación y definición ejecutable | 🚧 En progreso | — |
| Núcleo seguro multiempresa H1 (identidad, permisos, auditoría) | ⏳ Pendiente | — |
| Piloto comercial H2 (terceros, CRM, cotizaciones y pedidos) | ⏳ Pendiente | — |
| MVP operativo H3 (inventario, compras y finanzas) | ⏳ Pendiente | — |

## Mejoras a Futuro (Backlog Post-MVP)

| Feature | Estado | Enfoque |
|---|---|---|
| Analizador de precio óptimo por producto (elasticidad precio–demanda y optimización con derivadas) | 💡 Mejora a futuro | Estimar la curva de demanda $Q(p)$ con el histórico de ventas, cotizaciones y costos, y calcular puntos críticos con cálculo diferencial ($I'(p)=0$, $U'(p)=0$, $I''(p)<0$) para identificar el precio que maximiza volumen de ventas, ingresos y margen neto. |

