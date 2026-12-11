# Sistema Visual, Paleta de Colores y Estilos de UI — AES Nexus

Esta carpeta documenta la identidad visual, los tokens de diseño, la paleta cromática (modo claro, modo oscuro y temas de acento) y los patrones de componentes utilizados en el frontend de **AES Nexus**.

## Archivos de esta documentación

| Documento | Contenido |
|---|---|
| [paleta-de-colores.md](./paleta-de-colores.md) | Variables CSS base (`:root`), superficies neutras en claro/oscuro, los 4 temas de acento (`[data-accent]`), identidad de marca, colores semánticos (estados, toasts, contraseñas) y paletas de gráficas. |
| [tipografia-y-componentes.md](./tipografia-y-componentes.md) | Fuentes (`Manrope` y `DM Sans`), escala tipográfica, radios y sombras, estructura de layout, estilos de botones, formularios, modales, tablas, vista de login y puntos de quiebre responsivos. |

## Arquitectura de estilos en el código

- **Hoja de estilos principal**: `frontend/src/styles.css` (CSS modular con variables personalizadas en `:root` y clases semánticas por dominio).
- **Control de tema y acento**: El contenedor raíz `.app-frame` en `frontend/src/App.tsx` expone los atributos:
  - `data-theme="light" | "dark"` (persistido en `localStorage` bajo `aes-nexus-dark-mode` y reflejado también con la clase `.dark` en `html` y `body`).
  - `data-accent="green" | "blue" | "purple" | "terracotta"` (persistido en `localStorage` bajo `aes-nexus-accent` y configurable desde **Configuración > Apariencia**).
- **Meta de navegador**: `frontend/index.html` define `<meta name="theme-color" content="#f2f3f0" />` para integrarse con el fondo orgánico neutro del lienzo.

## Principios visuales

1. **Superficies minerales y botánicas cálidas**: En lugar de blancos fríos (`#ffffff` sobre `#f8fafc`), el lienzo parte de grises piedra verdosos (`#f0f1ed`, `#f7f8f5`, `#fafbf8`) que reducen la fatiga visual en jornadas largas de operación ERP.
2. **Contraste progresivo sin ruido**: Los bordes usan líneas sutiles (`#e9ebe6` en claro, `#303846` en oscuro) y sombras mínimas (`0 2px 12px rgba(40, 51, 45, .035)`).
3. **Acento único parametrizable**: Toda acción primaria, pestaña activa, ítem seleccionado del menú y barra de progreso hereda de `--accent`, `--accent-strong`, `--accent-soft` y `--accent-focus`.
4. **Semántica cromática reservada para estado**: Verde salvia/esmeralda para éxito o entradas, ámbar/arena para parcialidades o prospectos, azul pizarra para tránsito o información, y terracota/carmesí para errores, salidas o cancelaciones.
