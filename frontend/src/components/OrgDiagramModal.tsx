import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FileText,
  Image as ImageIcon,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react'
import type {
  DepartmentRecord,
  PhysicalLocationRecord,
  SubsidiaryRecord,
} from './AdministrationSection'
import type { EmployeeRecord } from '../data/employees'
import { useToast } from './Toast'
import {
  buildOrgDiagramEdgePath,
  buildOrgDiagramLayout,
  exportOrgDiagramPdf,
  exportOrgDiagramPng,
  type OrgDiagramScope,
} from '../utils/orgChartDiagram'
import { getSubsidiaryLevelShortLabel } from '../utils/subsidiaryHierarchy'

interface OrgDiagramModalProps {
  isOpen: boolean
  onClose: () => void
  subsidiaries: SubsidiaryRecord[]
  departments: DepartmentRecord[]
  locations: PhysicalLocationRecord[]
  employees: EmployeeRecord[]
  onOpenSubsidiaryDetail?: (subsidiaryId: string) => void
}

function truncateLabel(text: string, maxChars: number): string {
  const clean = text.trim()
  if (clean.length <= maxChars) return clean
  return `${clean.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`
}

export function OrgDiagramModal({
  isOpen,
  onClose,
  subsidiaries,
  departments,
  locations,
  employees,
  onOpenSubsidiaryDetail,
}: OrgDiagramModalProps) {
  const toast = useToast()
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const dragStateRef = useRef<{
    dragging: boolean
    startX: number
    startY: number
    scrollLeft: number
    scrollTop: number
    moved: boolean
  }>({
    dragging: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
    moved: false,
  })

  const [scope, setScope] = useState<OrgDiagramScope>('structure')
  const [includeInactive, setIncludeInactive] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [exportingKind, setExportingKind] = useState<'png' | 'pdf' | null>(null)
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null)

  const layout = useMemo(
    () =>
      buildOrgDiagramLayout({
        subsidiaries,
        departments,
        locations,
        employees,
        scope,
        includeInactive,
      }),
    [subsidiaries, departments, locations, employees, scope, includeInactive]
  )

  const fitToViewport = () => {
    const el = viewportRef.current
    if (!el || layout.width <= 0 || layout.height <= 0) {
      setZoom(1)
      return
    }
    const availW = Math.max(320, el.clientWidth - 40)
    const availH = Math.max(240, el.clientHeight - 40)
    const ratio = Math.min(1, availW / layout.width, availH / layout.height)
    setZoom(Number(Math.max(0.35, Math.min(1.25, ratio)).toFixed(2)))
  }

  useEffect(() => {
    if (!isOpen) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [isOpen, onClose])

  useEffect(() => {
    if (!isOpen) return
    const timer = window.setTimeout(() => {
      fitToViewport()
    }, 30)
    return () => window.clearTimeout(timer)
  }, [isOpen, scope, includeInactive, layout.width, layout.height])

  if (!isOpen) return null

  const handleExportPng = async () => {
    if (layout.subsidiaryBoxes.length === 0) {
      toast.warning('No hay subsidiarias visibles para exportar.', 'Diagrama vacío')
      return
    }
    try {
      setExportingKind('png')
      const filename = await exportOrgDiagramPng(layout)
      toast.success(`Imagen exportada como ${filename}.`, 'PNG descargado')
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'No fue posible exportar la imagen PNG.',
        'Error al exportar imagen'
      )
    } finally {
      setExportingKind(null)
    }
  }

  const handleExportPdf = async () => {
    if (layout.subsidiaryBoxes.length === 0) {
      toast.warning('No hay subsidiarias visibles para exportar.', 'Diagrama vacío')
      return
    }
    try {
      setExportingKind('pdf')
      const filename = await exportOrgDiagramPdf(layout, {
        subsidiaries: includeInactive ? subsidiaries : subsidiaries.filter((s) => s.active),
        departments: includeInactive ? departments : departments.filter((d) => d.active),
        locations: includeInactive ? locations : locations.filter((l) => l.active),
        employees: includeInactive ? employees : employees.filter((e) => e.status !== 'Inactivo'),
      })
      toast.success(`Documento exportado como ${filename}.`, 'PDF descargado')
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'No fue posible exportar el documento PDF.',
        'Error al exportar PDF'
      )
    } finally {
      setExportingKind(null)
    }
  }

  const selectedBox = selectedSubId
    ? layout.subsidiaryBoxes.find((b) => b.id === selectedSubId) || null
    : null

  return (
    <div
      className="modal-backdrop org-diagram-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="org-diagram-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="org-diagram-modal">
        {/* Header */}
        <header className="org-diagram-modal-head">
          <div className="org-diagram-head-copy">
            <div className="panel-kicker">ESTRUCTURA CORPORATIVA Y OPERATIVA</div>
            <h2 id="org-diagram-modal-title">Diagrama Organizacional de la Empresa</h2>
            <div className="org-diagram-meta-line">
              <span>{layout.brand.tradeName || layout.brand.workspaceName}</span>
              <span aria-hidden="true">·</span>
              <span>{layout.brand.legalName}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {layout.counts.subsidiaries} subsidiaria(s) ({layout.counts.levels} nivel(es))
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{layout.counts.departments} depto(s)</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{layout.counts.locations} sede(s)</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{layout.counts.employees} colab.</span>
            </div>
          </div>

          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Cerrar diagrama organizacional"
            title="Cerrar"
          >
            <X size={17} />
          </button>
        </header>

        {/* Controls Bar */}
        <div className="org-diagram-controls">
          <div className="org-diagram-controls-left">
            <div className="sub-rel-segmented" role="tablist" aria-label="Nivel de detalle del organigrama">
              <button
                type="button"
                role="tab"
                aria-selected={scope === 'subsidiaries'}
                className={scope === 'subsidiaries' ? 'is-active' : ''}
                onClick={() => setScope('subsidiaries')}
              >
                Subsidiarias (3 niveles)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scope === 'structure'}
                className={scope === 'structure' ? 'is-active' : ''}
                onClick={() => setScope('structure')}
              >
                Estructura (+ Deptos y Sedes)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scope === 'full'}
                className={scope === 'full' ? 'is-active' : ''}
                onClick={() => setScope('full')}
              >
                Completa (+ Colaboradores)
              </button>
            </div>

            <label className="org-diagram-check">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              <span>Incluir inactivas</span>
            </label>
          </div>

          <div className="org-diagram-zoom-bar">
            <button
              type="button"
              className="org-diagram-zoom-btn"
              onClick={() => setZoom((z) => Number(Math.max(0.35, z - 0.1).toFixed(2)))}
              title="Alejar"
              aria-label="Alejar diagrama"
            >
              <ZoomOut size={14} />
            </button>
            <span className="org-diagram-zoom-readout tabular-nums">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className="org-diagram-zoom-btn"
              onClick={() => setZoom((z) => Number(Math.min(1.8, z + 0.1).toFixed(2)))}
              title="Acercar"
              aria-label="Acercar diagrama"
            >
              <ZoomIn size={14} />
            </button>
            <button
              type="button"
              className="org-diagram-zoom-btn org-diagram-fit-btn"
              onClick={fitToViewport}
              title="Ajustar al tamaño de pantalla"
            >
              <Maximize2 size={13} /> Ajustar
            </button>
            <button
              type="button"
              className="org-diagram-zoom-btn"
              onClick={() => setZoom(1)}
              title="Restablecer zoom a 100%"
              aria-label="Restablecer zoom a 100%"
            >
              <RotateCcw size={13} />
            </button>
          </div>
        </div>

        {/* Interactive Diagram Viewport */}
        <div
          ref={viewportRef}
          className="org-diagram-viewport"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('.org-diagram-sub-node')) return
            const el = viewportRef.current
            if (!el) return
            dragStateRef.current = {
              dragging: true,
              startX: e.clientX,
              startY: e.clientY,
              scrollLeft: el.scrollLeft,
              scrollTop: el.scrollTop,
              moved: false,
            }
          }}
          onPointerMove={(e) => {
            const el = viewportRef.current
            if (!el || !dragStateRef.current.dragging) return
            const dx = e.clientX - dragStateRef.current.startX
            const dy = e.clientY - dragStateRef.current.startY
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
              dragStateRef.current.moved = true
            }
            el.scrollLeft = dragStateRef.current.scrollLeft - dx
            el.scrollTop = dragStateRef.current.scrollTop - dy
          }}
          onPointerUp={() => {
            dragStateRef.current.dragging = false
          }}
          onPointerLeave={() => {
            dragStateRef.current.dragging = false
          }}
        >
          {layout.subsidiaryBoxes.length === 0 ? (
            <div className="org-diagram-empty">
              <p>No hay entidades visibles con los filtros actuales.</p>
              {!includeInactive && subsidiaries.some((s) => !s.active) && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setIncludeInactive(true)}
                >
                  Mostrar entidades inactivas
                </button>
              )}
            </div>
          ) : (
            <div
              className="org-diagram-stage"
              style={{
                width: `${Math.round(layout.width * zoom)}px`,
                height: `${Math.round(layout.height * zoom)}px`,
              }}
            >
              <svg
                className="org-diagram-svg"
                width={Math.round(layout.width * zoom)}
                height={Math.round(layout.height * zoom)}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                role="img"
                aria-label="Organigrama estructural de la empresa"
              >
                {/* Connector edges */}
                {layout.edges.map((edge) => (
                  <path
                    key={edge.id}
                    d={buildOrgDiagramEdgePath(edge)}
                    className={`org-diagram-edge ${edge.kind === 'attachment' ? 'is-attachment' : 'is-hierarchy'}`}
                  />
                ))}

                {/* Subsidiary boxes */}
                {layout.subsidiaryBoxes.map((box) => {
                  const s = box.subsidiary
                  const isSelected = selectedSubId === box.id
                  const levelLabel = s.isHolding
                    ? 'Nivel 1 · Matriz'
                    : getSubsidiaryLevelShortLabel(box.level)

                  return (
                    <g
                      key={box.id}
                      className={`org-diagram-sub-node level-${box.level} ${
                        !s.active ? 'is-inactive' : ''
                      } ${isSelected ? 'is-selected' : ''}`}
                      onClick={() => setSelectedSubId(box.id)}
                      onDoubleClick={() => {
                        if (onOpenSubsidiaryDetail) {
                          onClose()
                          onOpenSubsidiaryDetail(s.id)
                        }
                      }}
                    >
                      <rect
                        x={box.x}
                        y={box.y}
                        width={box.width}
                        height={box.height}
                        rx={10}
                        className="org-diagram-sub-rect"
                      />
                      <text x={box.x + 14} y={box.y + 22} className="org-diagram-node-code">
                        {s.code}
                      </text>
                      <text x={box.x + 76} y={box.y + 22} className="org-diagram-node-level">
                        {levelLabel}
                      </text>
                      <text
                        x={box.x + box.width - 14}
                        y={box.y + 22}
                        textAnchor="end"
                        className={`org-diagram-node-status ${s.active ? 'is-active' : 'is-inactive'}`}
                      >
                        {s.active ? 'Activa' : 'Inactiva'}
                      </text>
                      <text x={box.x + 14} y={box.y + 44} className="org-diagram-node-title">
                        {truncateLabel(s.name, 25)}
                      </text>
                      <text x={box.x + 14} y={box.y + 61} className="org-diagram-node-subtitle">
                        {truncateLabel(s.legalName, 33)}
                      </text>
                      <text x={box.x + 14} y={box.y + 78} className="org-diagram-node-tax">
                        {truncateLabel(`${s.taxId} · ${s.country} (${s.currency})`, 34)}
                      </text>
                      <line
                        x1={box.x + 14}
                        y1={box.y + 88}
                        x2={box.x + box.width - 14}
                        y2={box.y + 88}
                        className="org-diagram-node-divider"
                      />
                      <text x={box.x + 14} y={box.y + 102} className="org-diagram-node-metrics">
                        {`${box.deptCount} depto(s) · ${box.locCount} sede(s) · ${box.empCount} colab.`}
                      </text>
                    </g>
                  )
                })}

                {/* Linked Departments & Physical Locations branch cards */}
                {layout.branchBoxes.map((branch) => {
                  const rowStep = layout.scope === 'full' ? 44 : 32
                  return (
                    <g
                      key={branch.id}
                      className={`org-diagram-branch-node ${
                        branch.kind === 'departments' ? 'is-dept' : 'is-loc'
                      }`}
                    >
                      <rect
                        x={branch.x}
                        y={branch.y}
                        width={branch.width}
                        height={branch.height}
                        rx={8}
                        className="org-diagram-branch-rect"
                      />
                      <rect
                        x={branch.x + 0.5}
                        y={branch.y + 0.5}
                        width={branch.width - 1}
                        height={26}
                        rx={7.5}
                        className="org-diagram-branch-head"
                      />
                      <line
                        x1={branch.x}
                        y1={branch.y + 26}
                        x2={branch.x + branch.width}
                        y2={branch.y + 26}
                        className="org-diagram-branch-line"
                      />
                      <text x={branch.x + 12} y={branch.y + 17} className="org-diagram-branch-title">
                        {branch.title}
                      </text>

                      {branch.items.map((item, idx) => {
                        const rowTop = branch.y + 26 + idx * rowStep + 4
                        return (
                          <g key={item.id}>
                            {idx > 0 && (
                              <line
                                x1={branch.x + 10}
                                y1={rowTop - 2}
                                x2={branch.x + branch.width - 10}
                                y2={rowTop - 2}
                                className="org-diagram-item-divider"
                              />
                            )}
                            <text
                              x={branch.x + 12}
                              y={rowTop + 12}
                              className={`org-diagram-item-title ${!item.active ? 'is-inactive' : ''}`}
                            >
                              {truncateLabel(`${item.code} · ${item.title}`, 30)}
                            </text>
                            <text x={branch.x + 12} y={rowTop + 24} className="org-diagram-item-sub">
                              {truncateLabel(item.subtitle, 35)}
                            </text>
                            {item.meta && (
                              <text x={branch.x + 12} y={rowTop + 36} className="org-diagram-item-meta">
                                {truncateLabel(item.meta, 37)}
                              </text>
                            )}
                          </g>
                        )
                      })}
                    </g>
                  )
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Footer / Context Bar */}
        <footer className="org-diagram-footer">
          <div className="org-diagram-footer-info">
            {selectedBox ? (
              <>
                <strong>
                  {selectedBox.subsidiary.code} · {selectedBox.subsidiary.name}
                </strong>
                <span aria-hidden="true">·</span>
                <span>{selectedBox.subsidiary.legalName}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {selectedBox.deptCount} depto(s), {selectedBox.locCount} sede(s),{' '}
                  {selectedBox.empCount} colaborador(es)
                </span>
                {onOpenSubsidiaryDetail && (
                  <button
                    type="button"
                    className="sub-inline-link-btn"
                    onClick={() => {
                      onClose()
                      onOpenSubsidiaryDetail(selectedBox.subsidiary.id)
                    }}
                  >
                    Abrir ficha de subsidiaria
                  </button>
                )}
              </>
            ) : (
              <span>
                Arrastra el lienzo para desplazarte o haz clic en una subsidiaria para ver su detalle. Las exportaciones PNG y PDF incluyen toda la estructura visible en alta resolución.
              </span>
            )}
          </div>

          <div className="org-diagram-footer-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>
              Cerrar
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={exportingKind !== null || layout.subsidiaryBoxes.length === 0}
              onClick={handleExportPng}
            >
              <ImageIcon size={14} />
              {exportingKind === 'png' ? 'Generando PNG...' : 'Exportar imagen (PNG)'}
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={exportingKind !== null || layout.subsidiaryBoxes.length === 0}
              onClick={handleExportPdf}
            >
              <FileText size={14} />
              {exportingKind === 'pdf' ? 'Generando PDF...' : 'Exportar PDF'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
