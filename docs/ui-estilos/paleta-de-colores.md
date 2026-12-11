# Paleta de Colores — AES Nexus

Todos los colores documentados provienen directamente de `frontend/src/styles.css`, `frontend/src/App.tsx` y `frontend/src/components/RevenueTargetChart.tsx`.

---

## 1. Tokens globales (`:root`)

Definidos en la raíz de `frontend/src/styles.css`:

| Variable CSS | Valor por defecto | Uso principal |
|---|---|---|
| `--ink` | `#202a28` | Texto principal de alto contraste sobre superficies claras |
| `--muted` | `#8b938f` | Textos secundarios, descripciones y metadatos |
| `--line` | `#e9ebe6` | Bordes de paneles, divisores y barra lateral |
| `--blue` | `#436b64` | Alias histórico de acento primario |
| `--blue-soft` | `#edf4f1` | Superficie suave de acento histórico |
| `--accent` | `#456a61` | Color de acción primaria, enlaces activos, toggles y gráficas |
| `--accent-strong` | `#385c53` | Estado `:hover` de botones primarios y textos enfatizados del acento |
| `--accent-soft` | `#edf3f0` | Fondo de elemento de navegación activo, tabs y focus ring suave |
| `--accent-focus` | `rgba(67, 107, 100, .25)` | Halo de foco accesible (`:focus-visible`) |
| `--panel` | `#ffffff` | Fondo de tarjetas KPI, paneles y modales |
| `--shadow` | `0 2px 12px rgba(40, 51, 45, .035)` | Elevación base de tarjetas y contenedores |
| `--radius` | `13px` | Radio de curvatura estándar de tarjetas y paneles |

---

## 2. Temas de acento configurables (`data-accent`)

Seleccionables por el usuario en **Configuración > Apariencia** (`accentOptions` en `App.tsx` y selectores `.app-frame[data-accent="..."]`):

| ID (`data-accent`) | Nombre UI | `--accent` | `--accent-strong` | `--accent-soft` | `--accent-focus` | Descripción UI |
|---|---|---|---|---|---|---|
| `green` *(default)* | Verde | `#456a61` | `#385c53` | `#edf3f0` | `rgba(67, 107, 100, .25)` | Natural y equilibrado |
| `blue` | Azul | `#3f6f9f` | `#315b86` | `#edf4fa` | `rgba(63, 111, 159, .25)` | Claro y profesional |
| `purple` | Morado | `#7860a6` | `#60488e` | `#f2eef8` | `rgba(120, 96, 166, .25)` | Creativo y distintivo |
| `terracotta` | Terracota | `#b96e56` | `#995640` | `#fbf0eb` | `rgba(185, 110, 86, .25)` | Cálido y cercano |

### Elementos enlazados a `--accent`
- Fondo del isotipo `.brand-mark`, barra `.progress-track span` y barra actual `.bar-current`.
- Texto y fondo de `.nav-item.active`, `.settings-nav-item.active` y `.crm-tabs button.active`.
- Botón `.button-primary` (`--accent`) y hover (`--accent-strong`).
- Enlaces `.text-link`, pie de tabla `.table-footer`, ícono de módulo `.module-icon` y toggles activos `.theme-toggle.on`.
- Borde de foco en inputs, selects y textareas (`.form-field *:focus`, `.d2-dropdown-trigger.is-active`).

---

## 3. Identidad de marca (AES Nexus)

| Token / Elemento | Color | Aplicación |
|---|---|---|
| Fondo isotipo (`.brand-mark`) | `#466c63` *(hereda `--accent` dentro de `.app-frame`)* | Símbolo superior izquierdo en sidebar y login |
| Punto orgánico (`.brand-mark i`) | `#d0ddab` | Detalle superior derecho dentro del isotipo |
| Acento tipográfico (`.brand-name span`) | `#b4c98c` | Sufijo del logotipo textual |
| Fondo de tarjeta de empresa (`.workspace-avatar`) | `#e9eddf` con texto `#5e6a5e` | Avatar inicial del espacio de trabajo |
| Fondo de avatar de usuario (`.profile-avatar`) | `#e7eade` con texto `#5b685e` | Avatar circular en sidebar y topbar |

---

## 4. Superficies y neutros: Modo Claro vs Modo Oscuro

### Modo Claro (`data-theme="light"`, por defecto)

| Rol | Hex / Valor | Ejemplos de uso |
|---|---|---|
| Fondo exterior / Login | `#f0f1ed` | `body`, `:root`, `.login-page` |
| Lienzo principal | `#f7f8f5` | `.app-frame`, hover de navegación |
| Superficie elevada (tarjetas) | `#ffffff` | `.sidebar`, `.panel`, `.kpi-card`, `.create-modal`, `.login-card` |
| Superficie sutil / Encabezados de tabla | `#fafbf8` / `#fafbf9` | `.progress-card`, `.data-table th`, `.clients-table th`, `.login-aside` (`#f8f9f6`) |
| Topbar translúcida | `rgba(255, 255, 255, .72)` | `.topbar` |
| Bordes principales | `#e9ebe6` / `#e3e5df` | `.kpi-card`, `.panel`, `.app-frame`, `.login-shell` |
| Bordes sutiles internos | `#eff1ed` / `#f0f1ee` / `#edf0eb` | Filas de tablas, divisores internos, `.search-box` |
| Títulos H1/H2 principales | `#26322e` / `#303a35` / `#36423b` | `.welcome-row h1`, `.panel-heading h2`, `.create-modal-heading h2` |
| Texto cuerpo y controles | `#344239` / `#4e5953` / `#58635c` | Inputs, breadcrumbs activos, `.button-secondary` |
| Texto secundario / Labels | `#747e78` / `#8b938f` / `#929b94` | `.nav-item`, subtítulos, fechas |
| Etiquetas Kicker / Placeholders | `#a1a7a2` / `#a4aca6` | `.nav-label`, encabezados `th`, placeholders |
| Scrollbar sidebar | `#d4d8d1` (hover `#bcc2b8`) | `.sidebar::-webkit-scrollbar-thumb` |

### Modo Oscuro (`data-theme="dark"`)

Activado mediante `.app-frame[data-theme="dark"]`:

| Rol | Hex / Valor | Ejemplos de uso |
|---|---|---|
| Lienzo principal | `#191E28` | `.app-frame`, `.main-area`, `.page-content`, inputs de formularios |
| Barra lateral y Topbar | `#202733` / `rgba(32, 39, 51, .92)` | `.sidebar`, `.topbar`, encabezados de tabla `.clients-table th` |
| Tarjetas, modales y paneles | `#232B38` | `.panel`, `.kpi-card`, `.settings-card`, `.create-modal`, `.d2-dropdown-panel` |
| Hover interactivo | `#2b3443` / `#2a3341` | `.nav-item:hover`, `.button-secondary:hover`, filas de tabla `:hover` |
| Banners informativos | `#263447` (borde `#3a4a60`) | `.demo-banner`, `.notice` |
| Bordes estructurales | `#303846` / `#303b4b` / `#3a4556` | Paneles, divisores, inputs y selects |
| Texto principal | `#e3e9e4` / `#e8ede9` | Títulos, valores KPI, labels de formulario |
| Texto secundario | `#a9b5ad` / `#c1ccc4` / `#aebbb2` | Navegación, botones secundarios, descripciones |
| Texto atenuado | `#8f9c93` / `#728078` | Encabezados `th`, placeholders |
| Scrollbar sidebar | `#344254` (hover `#465870`) | `.sidebar::-webkit-scrollbar-thumb` |

---

## 5. Colores semánticos y de estado

### 5.1 Indicadores de KPI y Tendencias
- **Iconos KPI**:
  - Salvia/base (`.kpi-icon`): texto `#55766b`, fondo `#edf3ef`
  - Lila (`.icon-lilac`): texto `#84789a`, fondo `#f1eef5`
  - Arena (`.icon-sand`): texto `#a08362`, fondo `#f6f1e9`
  - Verde (`.icon-green`): texto `#6d9073`, fondo `#edf4eb`
- **Tendencias**:
  - Alza (`.trend-up`): `#5d8b72`
  - Baja (`.trend-down`): `#ba8172`
  - Neutral (`.trend-neutral`): `#87918b`
  - Sparkline: `#83a48c`

### 5.2 Badges de estado, CRM y Operaciones

| Clase CSS | Significado | Texto (Claro) | Fondo (Claro) | Borde (Claro) |
|---|---|---|---|---|
| `.status-activo` / `.stage-green` | Activo / Cerrado ganado | `#688b75` / `#6f8b70` | `#edf4ee` / `#eff4ed` | — |
| `.status-prospecto` / `.stage-amber` | Prospecto / En negociación | `#a5875f` / `#a6885f` | `#f8f3e9` | — |
| `.status-inactivo` | Inactivo | `#929a94` | `#f1f3f0` | — |
| `.stage-blue` | En calificación / Proceso | `#668073` | `#edf3ef` | — |
| `.badge-entry` / `.status-recibida` / `.status-entregado` | Entrada / Recibida / Entregado | `#3c7d5c` | `#eef7f2` | `#d4ebdc` |
| `.badge-transfer` / `.status-emitida` / `.status-en-ruta` | Traspaso / Emitida / En ruta | `#3c6596` / `#386494` / `#366699` | `#eef3f9` / `#eef4fc` | `#d6e2f1` / `#d5e2f0` |
| `.badge-adjust` / `.status-parcial` | Ajuste / Parcial | `#916e2d` / `#a46422` | `#f7f3ea` / `#fef7ed` | `#eddcc3` / `#fce3c7` |
| `.status-borrador` / `.status-prep` | Borrador / En preparación | `#6b7770` / `#69776f` | `#f3f5f3` / `#f4f6f4` | `#e2e6e2` / `#e1e7e2` |
| `.badge-exit` / `.status-cancelada` / `.status-devuelto` | Salida / Cancelada / Devuelto | `#ba4e36` / `#b83a3a` | `#fdf3f0` / `#fdf2f2` | `#fadfd8` / `#fad6d6` |
| `.address-badge.shipping` | Dirección de envío | `#2b6cb0` *(oscuro `#90cdf4`)* | `#edf6fd` *(oscuro `#1a365d`)* | `#c9e3f8` *(oscuro `#2a4365`)* |
| `.address-badge.billing` | Dirección fiscal / facturación | `#287a53` *(oscuro `#9ae6b4`)* | `#edf7f1` *(oscuro `#1c4532`)* | `#c3e7d2` *(oscuro `#22543d`)* |

### 5.3 Notificaciones Toast (`.toast-item`)

| Tono | Icono Claro (texto / fondo) | Icono Oscuro (texto / fondo) | Barra de progreso |
|---|---|---|---|
| `tone-success` | `#2e7d5a` / `#eef7f2` | `#68d391` / `#173826` | `#48bb78` |
| `tone-info` | `#2b6cb0` / `#edf4fa` | `#63b3ed` / `#1a365d` | `#4299e1` |
| `tone-warning` | `#b7791f` / `#fdf5ea` | `#f6e05e` / `#3e2e13` | `#ecc94b` |
| `tone-error` | `#c53030` / `#fdeeee` | `#fc8181` / `#441c1c` | `#f56565` |

### 5.4 Banners de Autenticación y Acceso Restringido
- **Informativo (`.login-info-banner`)**: fondo `#f2f7f4`, borde `#d9e5de`, texto `#385c53`.
- **Error (`.login-error-banner`)**: fondo `#fdf5f3`, borde `#ecd2cd`, texto `#9e3d2f`.
- **Acceso restringido (`.restricted-access-icon`)**: fondo `#f7ece8`, borde `#edd5cd`, icono `#a74c3b`.
- **Pill API (`.api-indicator-pill`)**: claro `#eef6f1` / borde `#d5e5db` / texto `#436b58` / punto `#45a071`; oscuro `#192d24` / borde `#2f483b` / texto `#7fcea4`.

### 5.5 Medidor de Seguridad de Contraseña (`.password-strength-meter`)

Contenedor: claro `#f8faf7` con borde `#e1e7df`; oscuro `#18201d` con borde `#2b3631`.

| Nivel | Etiqueta Claro | Barra Activa | Etiqueta Oscuro |
|---|---|---|---|
| `is-weak` (Débil) | `#c53e34` | `#d95348` | `#f08a82` |
| `is-fair` (Media) | `#b77416` | `#dc9224` | `#eab354` |
| `is-good` (Buena) | `#267070` | `#2f8a88` | `#6dc7c4` |
| `is-strong` (Fuerte) | `#24724d` | `#2b8a5b` | `#77d4a5` |

Criterio cumplido (`.password-strength-criterion.is-met`): texto `#246f4b` (oscuro `#88dcb1`), check `#2b8a5b` (oscuro `#5ec994`).

---

## 6. Paletas de Gráficas y Analítica (`RevenueTargetChart.tsx`)

Además de los gráficos estándar del dashboard (`.bar-current` usando `--accent`, `.bar-actual` `#99b09d`, `.bar-target` `#e5eae4`), el componente de ingresos vs objetivo ofrece combinaciones personalizables:

### Combinaciones predefinidas (`COLOR_COMBO_PRESETS`)

| Preset | Serie Ventas | Serie Objetivo |
|---|---|---|
| **Ejecutivo** *(default)* | `#1d7a65` (Esmeralda) | `#d97706` (Ámbar) |
| **Corporativo** | `#2563eb` (Azul Cobalto) | `#64748b` (Pizarra) |
| **Contraste** | `#4f46e5` (Índigo) | `#e11d48` (Coral) |
| **Original** | `#456a61` (Bosque) | `#94a3b8` (Salvia) |

### Opciones individuales
- **Ventas**: Esmeralda `#1d7a65`, Azul Cobalto `#2563eb`, Índigo `#4f46e5`, Turquesa `#0d9488`, Bosque `#456a61`, Violeta `#7c3aed`.
- **Objetivo**: Ámbar `#d97706`, Terracota `#c85a32`, Pizarra `#64748b`, Azul Cielo `#0284c7`, Coral `#e11d48`, Salvia `#94a3b8`.
- **Ejes y retícula Recharts**: ejes en `#8b968f`, retícula punteada `rgba(139, 150, 143, 0.18)`.
