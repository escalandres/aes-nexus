# Tipografía, Espaciado y Estilos de Componentes — AES Nexus

Referencia técnica de la tipografía, estructura de layout, componentes UI y reglas responsivas definidas en `frontend/src/styles.css`.

---

## 1. Tipografía

### Familias tipográficas
Se importan desde Google Fonts en la primera línea de `frontend/src/styles.css`:

```css
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap');
```

| Familia | Pesos cargados | Uso en la interfaz |
|---|---|---|
| **`DM Sans`** | `400, 500, 600, 700` | Fuente base en `:root`. Cuerpo de texto, tablas, formularios, navegación y etiquetas. |
| **`Manrope`** | `400, 500, 600, 700, 800` | Encabezados (`h1`, `h2`), logotipo (`.brand-name`), cifras KPI (`.kpi-value`), resúmenes numéricos y títulos de toasts. |
| **`monospace`** | Sistema | Indicadores técnicos de API (`.api-indicator-pill`) y códigos ISO en selectores (`.d2-dropdown-code`). |

### Escala y métricas clave

| Elemento | Fuente | Tamaño / Línea / Peso | Tracking / Notas |
|---|---|---|---|
| `.module-heading h1` | `Manrope` | `30px` / `700` | `letter-spacing: -1px` |
| `.welcome-row h1` | `Manrope` | `27px` / `1.2` / `600` | `letter-spacing: -1.05px` |
| `.crm-heading h1` / `.settings-heading h1` | `Manrope` | `28px` / `700` | `letter-spacing: -.8px` |
| `.login-copy h1` | `Manrope` | `26px` / `1.18` / `700` | `letter-spacing: -0.8px` |
| `.kpi-value` | `Manrope` | `24px` / `1` / `700` | `letter-spacing: -.9px` |
| `.crm-section-heading h2` / `.create-modal-heading h2` | `Manrope` | `18px` / `650` | Subtítulos de sección y modales |
| `.panel-heading h2` | `Manrope` | `14px` / `1.3` / `600` | `letter-spacing: -.25px` |
| `.nav-item` | `DM Sans` | `11.5px` / `500` (`600` activo) | Elementos principales de menú |
| `.button` | `DM Sans` | `10px` / `600` | `9px` en `.button-sm` |
| `.data-table td` / `.clients-table td` | `DM Sans` | `9px` / `400` | Celdas densas para tablas ERP |
| `.data-table th` / `.clients-table th` | `DM Sans` | `7.5px` / `700` | `letter-spacing: .65px` (mayúsculas) |
| `.nav-label` / `.eyebrow` | `DM Sans` | `8px–9px` / `700` | `letter-spacing: 1.05px–1.1px` |
| Cifras porcentuales y conteos | Heredada | `font-variant-numeric: tabular-nums` | Alineación tabular en progreso y métricas |

---

## 2. Layout, Elevación y Radios

### Estructura del Shell (`.app-frame`)
- **Contenedor principal**: `display: flex; min-height: 100dvh; background: #f7f8f5;`
- **Barra lateral fija (`.sidebar`)**: `238px` de ancho fijo (`position: sticky; top: 0; height: 100dvh; padding: 20px 14px 14px;`), scrollbar fino de `5px`.
- **Topbar (`.topbar`)**: `54px` de altura, padding horizontal `32px`, borde inferior `1px solid #ebede8`.
- **Área de contenido (`.page-content`)**: ancho máximo `1390px`, centrado con padding `28px 34px 17px`.
  - Variantes centradas: `.crm-page` / `.settings-page` (`max-width: 1180px`), `.module-page` (`max-width: 1040px`).
- **Grids principales**:
  - `.kpi-grid`: 4 columnas (`repeat(4, minmax(0, 1fr))`, gap `12px`).
  - `.dashboard-grid`: `minmax(0, 1.55fr) minmax(270px, .9fr)` (gap `13px`).
  - `.settings-layout`: sidebar interna de `218px` + panel fluido (gap `22px`).

### Radios y Sombras
- `--radius`: `13px` (tarjetas KPI y paneles).
- Tarjetas secundarias, modales y menús: `9px`–`12px` (`.create-modal` `12px`, `.login-shell` `16px`, `.toast-item` `10px`).
- Controles de entrada y botones: `7px`–`8px` (`6px` en `.button-sm`).
- Badges y toggles: `99px` / `999px` (pill completa).
- Sombras:
  - Estándar (`--shadow`): `0 2px 12px rgba(40, 51, 45, .035)` (en modo oscuro se elimina: `box-shadow: none`).
  - Botón primario: `0 2px 5px rgba(57, 93, 82, .13)`.
  - Modales: `0 20px 55px rgba(25, 35, 29, .2)` (oscuro `.36`), backdrop `rgba(24, 31, 27, .46)`.
  - Dropdowns y Toasts: `0 12px 32px rgba(25, 35, 29, .18)` y `0 10px 28px rgba(28, 38, 33, .12)`.

---

## 3. Patrones de Componentes UI

### Botones (`.button`)
- Altura mínima estándar `35px`, `border-radius: 8px`, efecto táctil `:active { transform: translateY(1px); }`.
- **`.button-primary`**: fondo `var(--accent)`, texto `#fff`, hover `var(--accent-strong)`.
- **`.button-secondary`**: borde `#e5e8e2`, fondo `#fff` (`#232B38` en oscuro), texto `#58635c`.
- **`.button-ghost`**: sin borde ni fondo; hover `#eff3ee`.
- **`.button-sm`**: altura `28px`, radio `6px`, padding `0 10px`.
- **`.button-icon-action`**: botones compactos en filas de tabla (`padding: 4px 8px; border-radius: 6px; font-size: 8.5px`).

### Formularios y Selectores (`.form-field`, `.d2-dropdown-*`)
- Inputs, selects y campos `date` estándar: altura `35px`, padding `0 10px`, borde `1px solid #e3e8e2`, radio `7px`, tamaño de fuente `10px`.
- `textarea`: altura inicial `58px`, redimensionable verticalmente (`resize: vertical`).
- Foco uniforme: borde `var(--accent)` con halo `0 0 0 3px var(--accent-soft)` (en oscuro `color-mix(in srgb, var(--accent) 28%, #191E28)`).
- Grid de formularios (`.form-grid`): 2 columnas iguales (`gap: 10px`), con divisores de sección `.form-section-divider` en mayúsculas con línea extendida.
- Selector de país/lista con búsqueda (`.d2-dropdown-*`): panel flotante animado (`d2DropdownFadeIn .15s ease`), lista scrolleable de `190px` máximo y estado deshabilitado legible.

### Tablas de Datos (`.data-table`, `.clients-table`)
- Encabezados sobre fondo `#fafbf9` (`#202733` en oscuro), tipografía de `7.5px` en negrita y `letter-spacing: .65px`.
- Filas separadas por borde `1px solid #f0f1ee` sin línea inferior en la última fila, con realce sutil en hover (`#fafbf8` / `#fcfdfb`).
- Contenedores `.table-responsive` y `.table-wrap` habilitan desplazamiento horizontal fluido en pantallas estrechas.

### Modales (`.modal-backdrop` + `.create-modal`)
- Ancho fluido `min(100%, 540px)` (variante `.modal-wide` para formularios complejos con partidas), altura máxima `calc(100vh - 36px)` con scroll interno.
- Cabecera con título `18px`, descripción y badge opcional de endpoint (`.api-indicator-pill`).
- Pie `.create-modal-actions` alineado a la derecha con borde superior divisor.

### Vista de Autenticación (`.login-page`, `.login-shell`)
- Diseño en **dos columnas** (`1.05fr / 0.95fr`) dentro de un contenedor de `960px` máximo y radio `16px`.
- Columna izquierda (`.login-card`): marca, mensajes contextuales (`.login-info-banner` / `.login-error-banner`), formulario de acceso, flujos MFA/FIDO2 y cambio obligatorio de contraseña vencida con `<PasswordStrengthMeter />`.
- Columna derecha (`.login-aside`): panel informativo en tono mineral `#f8f9f6` con tarjetas de especificaciones (`.login-spec-row`).

---

## 4. Puntos de quiebre responsivos (`@media`)

| Breakpoint | Comportamiento principal |
|---|---|
| `>= 1500px` | Aumenta padding superior de `.page-content` (`38px`), altura KPI (`140px`) y altura de gráfica (`175px`). |
| `<= 1120px` | Compacta `.sidebar` a `210px`, `.kpi-grid` pasa de 4 a **2 columnas**. |
| `<= 900px` | `.crm-overview-grid` pasa de 3 a **2 columnas**. |
| `<= 820px` | `.sidebar` se convierte en drawer deslizable fijo (`260px`) con `.mobile-scrim`; `.dashboard-grid` pasa a **1 columna**; aparece botón `.mobile-menu` en topbar. |
| `<= 560px` | Layout móvil compacto: botones en ancho completo, `.settings-layout` y `.activities-layout` a **1 columna**, tablas con scroll horizontal mínimo (`600px–720px`) y `.settings-nav` en grilla de 2 columnas. |
