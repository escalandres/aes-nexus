import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import type {
  DepartmentRecord,
  PhysicalLocationRecord,
  SubsidiaryRecord,
} from '../components/AdministrationSection'
import type { EmployeeRecord } from '../data/employees'
import { loadCompanyBrandSnapshot, type CompanyBrandSnapshot } from './incomeStatementPdf'
import {
  buildSubsidiaryHierarchy,
  getSubsidiaryLevelShortLabel,
  type SubsidiaryHierarchyNode,
} from './subsidiaryHierarchy'

export type OrgDiagramScope = 'subsidiaries' | 'structure' | 'full'

export interface OrgDiagramSubsidiaryBox {
  kind: 'subsidiary'
  id: string
  subsidiary: SubsidiaryRecord
  level: 1 | 2 | 3
  parentId: string | null
  x: number
  y: number
  width: number
  height: number
  deptCount: number
  locCount: number
  empCount: number
  childSubCount: number
}

export interface OrgDiagramDetailItem {
  id: string
  code: string
  title: string
  subtitle: string
  meta?: string
  active: boolean
}

export interface OrgDiagramBranchBox {
  kind: 'departments' | 'locations'
  id: string
  subsidiaryId: string
  title: string
  x: number
  y: number
  width: number
  height: number
  items: OrgDiagramDetailItem[]
}

export interface OrgDiagramEdge {
  id: string
  fromX: number
  fromY: number
  toX: number
  toY: number
  kind: 'hierarchy' | 'attachment'
}

export interface OrgDiagramLayout {
  width: number
  height: number
  padding: number
  scope: OrgDiagramScope
  brand: CompanyBrandSnapshot
  generatedAtLabel: string
  counts: {
    subsidiaries: number
    departments: number
    locations: number
    employees: number
    levels: number
  }
  subsidiaryBoxes: OrgDiagramSubsidiaryBox[]
  branchBoxes: OrgDiagramBranchBox[]
  edges: OrgDiagramEdge[]
}

export interface BuildOrgDiagramOptions {
  subsidiaries: SubsidiaryRecord[]
  departments: DepartmentRecord[]
  locations: PhysicalLocationRecord[]
  employees: EmployeeRecord[]
  scope: OrgDiagramScope
  includeInactive: boolean
  brand?: CompanyBrandSnapshot
}

const CARD_W = 248
const CARD_H = 112
const SIBLING_GAP_X = 34
const LEVEL_GAP_Y = 60
const DETAIL_GAP_Y = 20
const DETAIL_HEADER_H = 26
const DETAIL_ITEM_H_COMPACT = 32
const DETAIL_ITEM_H_FULL = 44
const CANVAS_PAD = 42

function truncateText(value: string, maxChars: number): string {
  const clean = value.trim()
  if (clean.length <= maxChars) return clean
  return `${clean.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function getEmployeeSubsidiarySet(emp: EmployeeRecord): Set<string> {
  const ids = new Set<string>()
  if (emp.subsidiaryId) ids.add(emp.subsidiaryId)
  if (Array.isArray(emp.additionalSubsidiaryIds)) {
    emp.additionalSubsidiaryIds.forEach((id) => {
      if (id) ids.add(id)
    })
  }
  if (Array.isArray(emp.subsidiaryAssignments)) {
    emp.subsidiaryAssignments.forEach((a) => {
      if (a.subsidiaryId) ids.add(a.subsidiaryId)
    })
  }
  return ids
}

function buildBranchBoxesForSubsidiary(
  sub: SubsidiaryRecord,
  departments: DepartmentRecord[],
  locations: PhysicalLocationRecord[],
  employees: EmployeeRecord[],
  scope: OrgDiagramScope
): {
  deptBox: Omit<OrgDiagramBranchBox, 'x' | 'y'> | null
  locBox: Omit<OrgDiagramBranchBox, 'x' | 'y'> | null
  extraHeight: number
} {
  if (scope === 'subsidiaries') {
    return { deptBox: null, locBox: null, extraHeight: 0 }
  }

  const itemHeight = scope === 'full' ? DETAIL_ITEM_H_FULL : DETAIL_ITEM_H_COMPACT
  const linkedDepts = departments.filter((d) => (d.subsidiaryIds || []).includes(sub.id))
  const linkedLocs = locations.filter((l) => (l.subsidiaryIds || []).includes(sub.id))

  const subEmployees = employees.filter((emp) => {
    const subIds = getEmployeeSubsidiarySet(emp)
    if (subIds.size > 0) return subIds.has(sub.id)
    return linkedDepts.some((d) => d.id === emp.departmentId) || linkedLocs.some((l) => l.id === emp.locationId)
  })

  const deptItems: OrgDiagramDetailItem[] = linkedDepts.map((dept) => {
    const deptEmps = subEmployees.filter((e) => e.departmentId === dept.id)
    const names = deptEmps
      .slice(0, 2)
      .map((e) => e.fullName)
      .join(', ')
    const extraNamesCount = Math.max(0, deptEmps.length - 2)
    return {
      id: dept.id,
      code: dept.code,
      title: dept.name,
      subtitle: `Líder: ${dept.leader}${dept.costCenter ? ` · CC ${dept.costCenter}` : ''}`,
      meta:
        scope === 'full'
          ? deptEmps.length > 0
            ? `${deptEmps.length} colab.: ${names}${extraNamesCount > 0 ? ` (+${extraNamesCount})` : ''}`
            : '0 colaboradores asignados'
          : undefined,
      active: dept.active,
    }
  })

  const locItems: OrgDiagramDetailItem[] = linkedLocs.map((loc) => {
    const locEmps = subEmployees.filter((e) => e.locationId === loc.id)
    return {
      id: loc.id,
      code: loc.code,
      title: loc.name,
      subtitle: `${loc.type} · ${loc.city}, ${loc.country}`,
      meta:
        scope === 'full'
          ? `${loc.manager ? `Resp.: ${loc.manager} · ` : ''}${locEmps.length} en sede`
          : undefined,
      active: loc.active,
    }
  })

  const deptBox: Omit<OrgDiagramBranchBox, 'x' | 'y'> | null =
    deptItems.length > 0
      ? {
          kind: 'departments',
          id: `${sub.id}-depts`,
          subsidiaryId: sub.id,
          title: `Departamentos (${deptItems.length})`,
          width: CARD_W,
          height: DETAIL_HEADER_H + deptItems.length * itemHeight + 8,
          items: deptItems,
        }
      : null

  const locBox: Omit<OrgDiagramBranchBox, 'x' | 'y'> | null =
    locItems.length > 0
      ? {
          kind: 'locations',
          id: `${sub.id}-locs`,
          subsidiaryId: sub.id,
          title: `Ubicaciones físicas (${locItems.length})`,
          width: CARD_W,
          height: DETAIL_HEADER_H + locItems.length * itemHeight + 8,
          items: locItems,
        }
      : null

  let extraHeight = 0
  if (deptBox) extraHeight += DETAIL_GAP_Y + deptBox.height
  if (locBox) extraHeight += DETAIL_GAP_Y + locBox.height

  return { deptBox, locBox, extraHeight }
}

interface MeasureNode {
  node: SubsidiaryHierarchyNode
  subtreeWidth: number
  deptBox: Omit<OrgDiagramBranchBox, 'x' | 'y'> | null
  locBox: Omit<OrgDiagramBranchBox, 'x' | 'y'> | null
  blockHeight: number
  children: MeasureNode[]
}

export function buildOrgDiagramLayout(options: BuildOrgDiagramOptions): OrgDiagramLayout {
  const brand = options.brand ?? loadCompanyBrandSnapshot()
  const filteredSubs = options.includeInactive
    ? options.subsidiaries
    : options.subsidiaries.filter((s) => s.active)

  const filteredDepts = options.includeInactive
    ? options.departments
    : options.departments.filter((d) => d.active)

  const filteredLocs = options.includeInactive
    ? options.locations
    : options.locations.filter((l) => l.active)

  const filteredEmps = options.includeInactive
    ? options.employees
    : options.employees.filter((e) => e.status !== 'Inactivo')

  const hierarchy = buildSubsidiaryHierarchy(filteredSubs)
  const generatedAtLabel = new Date().toLocaleString('es-MX', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

  if (hierarchy.roots.length === 0) {
    return {
      width: 680,
      height: 280,
      padding: CANVAS_PAD,
      scope: options.scope,
      brand,
      generatedAtLabel,
      counts: {
        subsidiaries: 0,
        departments: filteredDepts.length,
        locations: filteredLocs.length,
        employees: filteredEmps.length,
        levels: 0,
      },
      subsidiaryBoxes: [],
      branchBoxes: [],
      edges: [],
    }
  }

  const empCountBySub = new Map<string, number>()
  filteredEmps.forEach((emp) => {
    const ids = getEmployeeSubsidiarySet(emp)
    if (ids.size > 0) {
      ids.forEach((subId) => {
        empCountBySub.set(subId, (empCountBySub.get(subId) || 0) + 1)
      })
      return
    }
    const matchingSubIds = new Set<string>()
    filteredDepts
      .filter((d) => d.id === emp.departmentId)
      .forEach((d) => (d.subsidiaryIds || []).forEach((id) => matchingSubIds.add(id)))
    filteredLocs
      .filter((l) => l.id === emp.locationId)
      .forEach((l) => (l.subsidiaryIds || []).forEach((id) => matchingSubIds.add(id)))
    matchingSubIds.forEach((subId) => {
      empCountBySub.set(subId, (empCountBySub.get(subId) || 0) + 1)
    })
  })

  const measure = (node: SubsidiaryHierarchyNode): MeasureNode => {
    const children = node.children.map(measure)
    const { deptBox, locBox, extraHeight } = buildBranchBoxesForSubsidiary(
      node.subsidiary,
      filteredDepts,
      filteredLocs,
      filteredEmps,
      options.scope
    )
    const childrenTotalW =
      children.length > 0
        ? children.reduce((acc, c) => acc + c.subtreeWidth, 0) +
          SIBLING_GAP_X * (children.length - 1)
        : 0
    return {
      node,
      subtreeWidth: Math.max(CARD_W, childrenTotalW),
      deptBox,
      locBox,
      blockHeight: CARD_H + extraHeight,
      children,
    }
  }

  const measuredRoots = hierarchy.roots.map(measure)
  const totalForestWidth =
    measuredRoots.reduce((acc, r) => acc + r.subtreeWidth, 0) +
    Math.max(0, measuredRoots.length - 1) * SIBLING_GAP_X * 1.5

  // Compute max vertical block height at each hierarchy level (1, 2, 3) so peer levels align horizontally cleanly
  const maxBlockHeightAtLevel = new Map<number, number>([
    [1, CARD_H],
    [2, CARD_H],
    [3, CARD_H],
  ])
  const collectLevelHeights = (m: MeasureNode) => {
    const currentMax = maxBlockHeightAtLevel.get(m.node.level) ?? CARD_H
    if (m.blockHeight > currentMax) {
      maxBlockHeightAtLevel.set(m.node.level, m.blockHeight)
    }
    m.children.forEach(collectLevelHeights)
  }
  measuredRoots.forEach(collectLevelHeights)

  const levelTopY = new Map<number, number>()
  levelTopY.set(1, CANVAS_PAD)
  levelTopY.set(2, CANVAS_PAD + (maxBlockHeightAtLevel.get(1) ?? CARD_H) + LEVEL_GAP_Y)
  levelTopY.set(
    3,
    (levelTopY.get(2) ?? CANVAS_PAD) + (maxBlockHeightAtLevel.get(2) ?? CARD_H) + LEVEL_GAP_Y
  )

  const subsidiaryBoxes: OrgDiagramSubsidiaryBox[] = []
  const branchBoxes: OrgDiagramBranchBox[] = []
  const edges: OrgDiagramEdge[] = []
  let maxBottomY = CANVAS_PAD + CARD_H

  const place = (m: MeasureNode, slotLeftX: number, parentSubCenterBottom?: { x: number; y: number }) => {
    const s = m.node.subsidiary
    const boxX = slotLeftX + (m.subtreeWidth - CARD_W) / 2
    const boxY = levelTopY.get(m.node.level) ?? CANVAS_PAD

    const deptCount = filteredDepts.filter((d) => (d.subsidiaryIds || []).includes(s.id)).length
    const locCount = filteredLocs.filter((l) => (l.subsidiaryIds || []).includes(s.id)).length
    const empCount = empCountBySub.get(s.id) || 0

    subsidiaryBoxes.push({
      kind: 'subsidiary',
      id: s.id,
      subsidiary: s,
      level: m.node.level,
      parentId: m.node.parent?.id ?? null,
      x: boxX,
      y: boxY,
      width: CARD_W,
      height: CARD_H,
      deptCount,
      locCount,
      empCount,
      childSubCount: m.children.length,
    })

    const topCenterX = boxX + CARD_W / 2
    if (parentSubCenterBottom) {
      edges.push({
        id: `edge-${m.node.parent?.id}-${s.id}`,
        fromX: parentSubCenterBottom.x,
        fromY: parentSubCenterBottom.y,
        toX: topCenterX,
        toY: boxY,
        kind: 'hierarchy',
      })
    }

    let cursorY = boxY + CARD_H
    if (m.deptBox) {
      const nextY = cursorY + DETAIL_GAP_Y
      edges.push({
        id: `edge-${m.deptBox.id}`,
        fromX: topCenterX,
        fromY: cursorY,
        toX: topCenterX,
        toY: nextY,
        kind: 'attachment',
      })
      branchBoxes.push({
        ...m.deptBox,
        x: boxX,
        y: nextY,
      })
      cursorY = nextY + m.deptBox.height
    }

    if (m.locBox) {
      const nextY = cursorY + DETAIL_GAP_Y
      edges.push({
        id: `edge-${m.locBox.id}`,
        fromX: topCenterX,
        fromY: cursorY,
        toX: topCenterX,
        toY: nextY,
        kind: 'attachment',
      })
      branchBoxes.push({
        ...m.locBox,
        x: boxX,
        y: nextY,
      })
      cursorY = nextY + m.locBox.height
    }

    if (cursorY > maxBottomY) maxBottomY = cursorY

    if (m.children.length > 0) {
      const childrenTotalW =
        m.children.reduce((acc, c) => acc + c.subtreeWidth, 0) +
        SIBLING_GAP_X * (m.children.length - 1)
      let childCursorX = slotLeftX + (m.subtreeWidth - childrenTotalW) / 2
      const stemOrigin = { x: topCenterX, y: cursorY }
      for (const child of m.children) {
        place(child, childCursorX, stemOrigin)
        childCursorX += child.subtreeWidth + SIBLING_GAP_X
      }
    }
  }

  let rootCursorX = CANVAS_PAD
  for (const root of measuredRoots) {
    place(root, rootCursorX)
    rootCursorX += root.subtreeWidth + SIBLING_GAP_X * 1.5
  }

  const maxLevel = Math.max(1, ...hierarchy.flatOrdered.map((n) => n.level))

  return {
    width: Math.max(680, Math.ceil(totalForestWidth + CANVAS_PAD * 2)),
    height: Math.max(320, Math.ceil(maxBottomY + CANVAS_PAD)),
    padding: CANVAS_PAD,
    scope: options.scope,
    brand,
    generatedAtLabel,
    counts: {
      subsidiaries: filteredSubs.length,
      departments: filteredDepts.length,
      locations: filteredLocs.length,
      employees: filteredEmps.length,
      levels: maxLevel,
    },
    subsidiaryBoxes,
    branchBoxes,
    edges,
  }
}

export function buildOrgDiagramEdgePath(edge: OrgDiagramEdge): string {
  if (edge.kind === 'attachment' || Math.abs(edge.fromX - edge.toX) < 0.5) {
    return `M ${edge.fromX} ${edge.fromY} L ${edge.toX} ${edge.toY}`
  }
  const midY = Math.round(edge.toY - LEVEL_GAP_Y * 0.45)
  return `M ${edge.fromX} ${edge.fromY} L ${edge.fromX} ${midY} L ${edge.toX} ${midY} L ${edge.toX} ${edge.toY}`
}

/**
 * Serializes the diagram onto a crisp corporate light-paper SVG sheet (used for both PNG rasterization and PDF embedding).
 */
export function serializeOrgDiagramSheetSvg(
  layout: OrgDiagramLayout,
  includeSheetHeader = true
): { svg: string; width: number; height: number } {
  const headerH = includeSheetHeader ? 92 : 0
  const sheetW = Math.max(820, layout.width)
  const sheetH = layout.height + headerH
  const offsetX = Math.max(0, Math.round((sheetW - layout.width) / 2))
  const offsetY = headerH

  const levelStyles: Record<1 | 2 | 3, { fill: string; stroke: string; labelColor: string }> = {
    1: { fill: '#f3f9f5', stroke: '#456a61', labelColor: '#255240' },
    2: { fill: '#ffffff', stroke: '#8ea899', labelColor: '#365f4d' },
    3: { fill: '#fafcfa', stroke: '#cbd7ce', labelColor: '#4c6558' },
  }

  const lines: string[] = []
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${sheetH}" viewBox="0 0 ${sheetW} ${sheetH}">`
  )
  lines.push(`<rect x="0" y="0" width="${sheetW}" height="${sheetH}" fill="#ffffff"/>`)

  if (includeSheetHeader) {
    lines.push(`<rect x="0" y="0" width="${sheetW}" height="${headerH}" fill="#f7faf8"/>`)
    lines.push(
      `<line x1="0" y1="${headerH}" x2="${sheetW}" y2="${headerH}" stroke="#dce4dc" stroke-width="1"/>`
    )
    lines.push(
      `<text x="32" y="28" font-family="Plus Jakarta Sans, Manrope, system-ui, sans-serif" font-size="10" font-weight="700" fill="#456a61" letter-spacing="0.8">ESTRUCTURA ORGANIZACIONAL · ORGANIGRAMA CORPORATIVO</text>`
    )
    lines.push(
      `<text x="32" y="52" font-family="Manrope, Plus Jakarta Sans, system-ui, sans-serif" font-size="19" font-weight="800" fill="#1b2b23">${escapeXml(
        truncateText(layout.brand.tradeName || layout.brand.workspaceName, 58)
      )}</text>`
    )
    lines.push(
      `<text x="32" y="72" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="11" fill="#5e6e65">${escapeXml(
        truncateText(`${layout.brand.legalName} · ${layout.brand.rfc}`, 85)
      )}</text>`
    )

    const summaryText = `${layout.counts.subsidiaries} subsidiaria(s) (${layout.counts.levels} nivel(es)) · ${layout.counts.departments} depto(s) · ${layout.counts.locations} sede(s) · ${layout.counts.employees} colab.`
    lines.push(
      `<text x="${sheetW - 32}" y="38" text-anchor="end" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="11" font-weight="700" fill="#1f2e26">${escapeXml(
        summaryText
      )}</text>`
    )
    lines.push(
      `<text x="${sheetW - 32}" y="58" text-anchor="end" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10" fill="#6b7b72">Generado el ${escapeXml(
        layout.generatedAtLabel
      )}</text>`
    )
  }

  lines.push(`<g transform="translate(${offsetX}, ${offsetY})">`)

  // Connector edges
  for (const edge of layout.edges) {
    const path = buildOrgDiagramEdgePath(edge)
    const stroke = edge.kind === 'hierarchy' ? '#8ea698' : '#b7c7bd'
    const dash = edge.kind === 'attachment' ? ' stroke-dasharray="3 3"' : ''
    lines.push(
      `<path d="${path}" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linejoin="round"${dash}/>`
    )
  }

  // Subsidiary nodes
  for (const box of layout.subsidiaryBoxes) {
    const s = box.subsidiary
    const palette = levelStyles[box.level]
    const strokeDash = s.active ? '' : ' stroke-dasharray="5 3"'
    const levelLabel = s.isHolding ? 'Nivel 1 · Matriz' : getSubsidiaryLevelShortLabel(box.level)
    const statusColor = s.active ? '#1f6b49' : '#a53c3c'
    const statusLabel = s.active ? 'Activa' : 'Inactiva'

    lines.push(`<g>`)
    lines.push(
      `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="10" fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="${box.level === 1 ? '1.6' : '1.1'}"${strokeDash}/>`
    )
    lines.push(
      `<text x="${box.x + 14}" y="${box.y + 22}" font-family="JetBrains Mono, ui-monospace, Menlo, monospace" font-size="10" font-weight="700" fill="${palette.labelColor}">${escapeXml(
        s.code
      )}</text>`
    )
    lines.push(
      `<text x="${box.x + 14}" y="${box.y + 22}" dx="58" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="9.5" font-weight="700" fill="#51685c">${escapeXml(
        levelLabel
      )}</text>`
    )
    lines.push(
      `<text x="${box.x + box.width - 14}" y="${box.y + 22}" text-anchor="end" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="9.5" font-weight="700" fill="${statusColor}">${statusLabel}</text>`
    )
    lines.push(
      `<text x="${box.x + 14}" y="${box.y + 44}" font-family="Manrope, Plus Jakarta Sans, system-ui, sans-serif" font-size="13.5" font-weight="800" fill="#1a2820">${escapeXml(
        truncateText(s.name, 26)
      )}</text>`
    )
    lines.push(
      `<text x="${box.x + 14}" y="${box.y + 61}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10" fill="#63736a">${escapeXml(
        truncateText(s.legalName, 34)
      )}</text>`
    )
    lines.push(
      `<text x="${box.x + 14}" y="${box.y + 78}" font-family="JetBrains Mono, ui-monospace, Menlo, monospace" font-size="9.5" fill="#5b6b62">${escapeXml(
        `${truncateText(s.taxId, 16)} · ${s.country} (${s.currency})`
      )}</text>`
    )
    lines.push(
      `<line x1="${box.x + 14}" y1="${box.y + 88}" x2="${box.x + box.width - 14}" y2="${box.y + 88}" stroke="#e4ebe5" stroke-width="1"/>`
    )
    const metrics = `${box.deptCount} depto(s) · ${box.locCount} sede(s) · ${box.empCount} colab.`
    lines.push(
      `<text x="${box.x + 14}" y="${box.y + 102}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="9.5" font-weight="600" fill="#355244">${escapeXml(
        metrics
      )}</text>`
    )
    lines.push(`</g>`)
  }

  // Detail branch boxes (Departments & Locations)
  for (const branch of layout.branchBoxes) {
    const isDept = branch.kind === 'departments'
    const headerFill = isDept ? '#f1f6f3' : '#f2f6fa'
    const headerStroke = isDept ? '#cedbd2' : '#cddae7'
    const accentColor = isDept ? '#2e5d4a' : '#2f5b88'
    const rowStep = layout.scope === 'full' ? DETAIL_ITEM_H_FULL : DETAIL_ITEM_H_COMPACT

    lines.push(`<g>`)
    lines.push(
      `<rect x="${branch.x}" y="${branch.y}" width="${branch.width}" height="${branch.height}" rx="8" fill="#ffffff" stroke="${headerStroke}" stroke-width="1"/>`
    )
    lines.push(
      `<rect x="${branch.x + 0.5}" y="${branch.y + 0.5}" width="${branch.width - 1}" height="${DETAIL_HEADER_H}" rx="7.5" fill="${headerFill}"/>`
    )
    lines.push(
      `<line x1="${branch.x}" y1="${branch.y + DETAIL_HEADER_H}" x2="${branch.x + branch.width}" y2="${branch.y + DETAIL_HEADER_H}" stroke="${headerStroke}" stroke-width="1"/>`
    )
    lines.push(
      `<text x="${branch.x + 12}" y="${branch.y + 17}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10" font-weight="700" fill="${accentColor}">${escapeXml(
        branch.title
      )}</text>`
    )

    branch.items.forEach((item, idx) => {
      const rowTop = branch.y + DETAIL_HEADER_H + idx * rowStep + 4
      if (idx > 0) {
        lines.push(
          `<line x1="${branch.x + 10}" y1="${rowTop - 2}" x2="${branch.x + branch.width - 10}" y2="${rowTop - 2}" stroke="#edf2ed" stroke-width="1"/>`
        )
      }
      lines.push(
        `<text x="${branch.x + 12}" y="${rowTop + 12}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10" font-weight="700" fill="${item.active ? '#1e2d25' : '#85918a'}">${escapeXml(
          truncateText(`${item.code} · ${item.title}`, 31)
        )}</text>`
      )
      lines.push(
        `<text x="${branch.x + 12}" y="${rowTop + 24}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="8.8" fill="#63736a">${escapeXml(
          truncateText(item.subtitle, 36)
        )}</text>`
      )
      if (item.meta) {
        lines.push(
          `<text x="${branch.x + 12}" y="${rowTop + 36}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="8.4" font-weight="600" fill="${accentColor}">${escapeXml(
            truncateText(item.meta, 38)
          )}</text>`
        )
      }
    })
    lines.push(`</g>`)
  }

  lines.push(`</g>`)
  lines.push(`</svg>`)

  return { svg: lines.join('\n'), width: sheetW, height: sheetH }
}

async function renderSvgToPngBlob(
  svgString: string,
  width: number,
  height: number
): Promise<{ blob: Blob; dataUrl: string; pixelWidth: number; pixelHeight: number }> {
  const maxCanvasDim = 6400
  const rawScale = width > 2400 ? 1.5 : 2
  const scale = Math.min(rawScale, maxCanvasDim / Math.max(width, height))
  const pixelWidth = Math.max(1, Math.round(width * scale))
  const pixelHeight = Math.max(1, Math.round(height * scale))

  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' })
  const svgUrl = URL.createObjectURL(svgBlob)

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error('No se pudo renderizar el diagrama para exportación.'))
      image.src = svgUrl
    })

    const canvas = document.createElement('canvas')
    canvas.width = pixelWidth
    canvas.height = pixelHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('No se pudo inicializar el lienzo gráfico.')
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, pixelWidth, pixelHeight)
    ctx.drawImage(img, 0, 0, pixelWidth, pixelHeight)

    const dataUrl = canvas.toDataURL('image/png')
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result)
        else reject(new Error('No se pudo generar el archivo PNG.'))
      }, 'image/png')
    })

    return { blob, dataUrl, pixelWidth, pixelHeight }
  } finally {
    URL.revokeObjectURL(svgUrl)
  }
}

function makeFilenameSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'empresa'
  )
}

export async function exportOrgDiagramPng(layout: OrgDiagramLayout): Promise<string> {
  const { svg, width, height } = serializeOrgDiagramSheetSvg(layout, true)
  const { blob } = await renderSvgToPngBlob(svg, width, height)

  const slug = makeFilenameSlug(layout.brand.tradeName || layout.brand.workspaceName)
  const dateStamp = new Date().toISOString().slice(0, 10)
  const filename = `organigrama-estructura-${slug}-${dateStamp}.png`

  const downloadUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = downloadUrl
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000)

  return filename
}

export async function exportOrgDiagramPdf(
  layout: OrgDiagramLayout,
  options: {
    subsidiaries: SubsidiaryRecord[]
    departments: DepartmentRecord[]
    locations: PhysicalLocationRecord[]
    employees: EmployeeRecord[]
  }
): Promise<string> {
  const { svg, width, height } = serializeOrgDiagramSheetSvg(layout, false)
  const { dataUrl } = await renderSvgToPngBlob(svg, width, height)

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const marginX = 32
  const headerH = 74

  // Header strip on Page 1
  doc.setFillColor(246, 250, 247)
  doc.rect(0, 0, pageW, headerH, 'F')
  doc.setDrawColor(216, 226, 219)
  doc.line(0, headerH, pageW, headerH)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(69, 106, 97)
  doc.text('DIAGRAMA ORGANIZACIONAL DE LA ESTRUCTURA EMPRESARIAL', marginX, 24)

  doc.setFontSize(16)
  doc.setTextColor(27, 43, 35)
  doc.text(layout.brand.tradeName || layout.brand.workspaceName, marginX, 44)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(96, 112, 103)
  doc.text(`${layout.brand.legalName} · ${layout.brand.rfc}`, marginX, 60)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(31, 46, 38)
  doc.text(
    `${layout.counts.subsidiaries} subsidiaria(s) · ${layout.counts.departments} depto(s) · ${layout.counts.locations} sede(s) · ${layout.counts.employees} colab.`,
    pageW - marginX,
    36,
    { align: 'right' }
  )
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(107, 123, 114)
  doc.text(`Generado: ${layout.generatedAtLabel}`, pageW - marginX, 52, { align: 'right' })

  // Fit diagram proportionally into available landscape area
  const availW = pageW - marginX * 2
  const availH = pageH - headerH - 46
  const ratio = Math.min(availW / width, availH / height)
  const drawW = width * ratio
  const drawH = height * ratio
  const drawX = marginX + (availW - drawW) / 2
  const drawY = headerH + 14 + (availH - drawH) / 2

  doc.setDrawColor(224, 232, 226)
  doc.roundedRect(drawX - 4, drawY - 4, drawW + 8, drawH + 8, 6, 6)
  doc.addImage(dataUrl, 'PNG', drawX, drawY, drawW, drawH, undefined, 'FAST')

  doc.setFontSize(8)
  doc.setTextColor(120, 134, 126)
  doc.text(
    'Página 1 · Organigrama visual de estructura corporativa (hasta 3 niveles jerárquicos)',
    marginX,
    pageH - 16
  )

  // Page 2: Detailed Hierarchy & Entity Matrix
  doc.addPage('a4', 'landscape')
  doc.setFillColor(246, 250, 247)
  doc.rect(0, 0, pageW, 56, 'F')
  doc.setDrawColor(216, 226, 219)
  doc.line(0, 56, pageW, 56)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.setTextColor(27, 43, 35)
  doc.text('Detalle Jerárquico de Subsidiarias, Departamentos y Sedes', marginX, 31)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(96, 112, 103)
  doc.text(`${layout.brand.tradeName || layout.brand.workspaceName} · ${layout.generatedAtLabel}`, marginX, 46)

  const boxById = new Map(layout.subsidiaryBoxes.map((b) => [b.id, b]))
  const subNameById = new Map(options.subsidiaries.map((s) => [s.id, `${s.code} · ${s.name}`]))

  const tableRows = layout.subsidiaryBoxes.map((box) => {
    const s = box.subsidiary
    const depts = options.departments
      .filter((d) => (d.subsidiaryIds || []).includes(s.id))
      .map((d) => `${d.code} ${d.name} (${d.leader})`)
    const locs = options.locations
      .filter((l) => (l.subsidiaryIds || []).includes(s.id))
      .map((l) => `${l.code} ${l.name} (${l.city})`)
    const parentLabel = s.isHolding
      ? 'Raíz corporativa'
      : box.parentId
      ? subNameById.get(box.parentId) || '—'
      : '—'
    const levelLabel = s.isHolding
      ? 'Nivel 1 · Matriz'
      : boxById.get(s.id)?.level === 3
      ? 'Nivel 3 · Filial'
      : 'Nivel 2 · Regional'

    return [
      levelLabel,
      s.code,
      `${s.name}\n${s.legalName}`,
      parentLabel,
      `${s.country} (${s.currency})\n${s.taxId}`,
      depts.length > 0 ? depts.join('\n') : 'Sin departamentos',
      locs.length > 0 ? locs.join('\n') : 'Sin sedes',
      `${box.empCount}`,
    ]
  })

  autoTable(doc, {
    startY: 70,
    margin: { left: marginX, right: marginX },
    head: [
      [
        'Nivel',
        'Código',
        'Subsidiaria / Razón social',
        'Depende de',
        'Jurisdicción y RFC',
        'Departamentos vinculados',
        'Ubicaciones físicas',
        'Colab.',
      ],
    ],
    body: tableRows,
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 5,
      textColor: [31, 46, 38],
      lineColor: [226, 233, 227],
      lineWidth: 0.5,
      valign: 'top',
    },
    headStyles: {
      fillColor: [69, 106, 97],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
    },
    alternateRowStyles: {
      fillColor: [249, 251, 249],
    },
    columnStyles: {
      0: { cellWidth: 82 },
      1: { cellWidth: 56, fontStyle: 'bold' },
      2: { cellWidth: 122 },
      3: { cellWidth: 94 },
      4: { cellWidth: 96 },
      5: { cellWidth: 162 },
      6: { cellWidth: 132 },
      7: { cellWidth: 36, halign: 'right' },
    },
  })

  const slug = makeFilenameSlug(layout.brand.tradeName || layout.brand.workspaceName)
  const dateStamp = new Date().toISOString().slice(0, 10)
  const filename = `organigrama-estructura-${slug}-${dateStamp}.pdf`
  doc.save(filename)
  return filename
}
