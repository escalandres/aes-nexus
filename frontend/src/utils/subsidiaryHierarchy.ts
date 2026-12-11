import type { SubsidiaryRecord } from '../components/AdministrationSection'

export const MAX_SUBSIDIARY_HIERARCHY_LEVEL = 3

export type SubsidiaryHierarchyLevel = 1 | 2 | 3

export interface SubsidiaryHierarchyNode {
  subsidiary: SubsidiaryRecord
  level: SubsidiaryHierarchyLevel
  parentId: string | null
  parent: SubsidiaryRecord | null
  children: SubsidiaryHierarchyNode[]
  path: SubsidiaryRecord[]
}

export interface SubsidiaryHierarchyTree {
  roots: SubsidiaryHierarchyNode[]
  flatOrdered: SubsidiaryHierarchyNode[]
  byId: Map<string, SubsidiaryHierarchyNode>
  headquarters: SubsidiaryRecord | null
  getLevel: (id?: string | null) => SubsidiaryHierarchyLevel
  getParent: (id?: string | null) => SubsidiaryRecord | null
  getChildren: (id?: string | null) => SubsidiaryRecord[]
  getPath: (id?: string | null) => SubsidiaryRecord[]
  getDescendantIds: (id?: string | null) => Set<string>
  getValidParentsFor: (targetId?: string | null) => Array<{
    subsidiary: SubsidiaryRecord
    level: 1 | 2
    resultingLevel: 2 | 3
  }>
}

export function getSubsidiaryLevelLabel(level: SubsidiaryHierarchyLevel): string {
  if (level === 1) return 'Nivel 1 · Matriz'
  if (level === 2) return 'Nivel 2 · Regional / Sub-holding'
  return 'Nivel 3 · Filial operativa'
}

export function getSubsidiaryLevelShortLabel(level: SubsidiaryHierarchyLevel): string {
  if (level === 1) return 'Nivel 1 · Matriz'
  if (level === 2) return 'Nivel 2'
  return 'Nivel 3'
}

export function resolveHeadquartersSubsidiary(subsidiaries: SubsidiaryRecord[]): SubsidiaryRecord | null {
  if (subsidiaries.length === 0) return null
  return (
    subsidiaries.find((s) => s.code.trim().toUpperCase() === 'MATRIZ') ||
    subsidiaries.find((s) => s.isHolding) ||
    subsidiaries[0] ||
    null
  )
}

export function normalizeSubsidiariesHierarchy(items: SubsidiaryRecord[]): SubsidiaryRecord[] {
  if (items.length === 0) return items
  const hq = resolveHeadquartersSubsidiary(items)
  const hqId = hq?.id || null
  const byId = new Map(items.map((s) => [s.id, s]))

  // First pass: ensure single Matriz with null parent, prevent self/unknown/cycle
  const normalizedBase = items.map((item) => {
    const isHq = Boolean(hqId && item.id === hqId)
    if (isHq) {
      return { ...item, isHolding: true, parentSubsidiaryId: null }
    }
    const rawParent = item.parentSubsidiaryId
    const validParent =
      rawParent && rawParent !== item.id && byId.has(rawParent) ? rawParent : hqId
    return {
      ...item,
      isHolding: false,
      parentSubsidiaryId: validParent,
    }
  })

  // Second pass: clamp depth to MAX 3 levels (Matriz [1] -> Level 2 -> Level 3) & break any cycles
  const baseById = new Map(normalizedBase.map((s) => [s.id, s]))
  const resolveParentChain = (item: SubsidiaryRecord): string | null => {
    if (item.isHolding || !hqId) return null
    const parentId = item.parentSubsidiaryId
    if (!parentId || parentId === item.id) return hqId
    const parent = baseById.get(parentId)
    if (!parent) return hqId
    if (parent.isHolding) return parent.id

    // Parent is non-HQ: check parent's parent
    const grandParentId = parent.parentSubsidiaryId
    if (!grandParentId || grandParentId === parent.id || grandParentId === item.id) {
      // Parent stays at Level 2 (attach orphan parent to HQ if needed), child becomes Level 3
      return parent.id
    }
    if (grandParentId === hqId) {
      // Grandparent is Matriz (1) -> Parent is Level 2 -> Item is Level 3 (Valid!)
      return parent.id
    }
    // Otherwise parent was Level 3+, so attaching under parent would exceed depth 3 -> attach item to parent's parent if Level 2, else HQ
    const grandParent = baseById.get(grandParentId)
    if (grandParent && (grandParent.isHolding || grandParent.parentSubsidiaryId === hqId)) {
      return grandParent.id
    }
    return hqId
  }

  return normalizedBase.map((item) => ({
    ...item,
    parentSubsidiaryId: resolveParentChain(item),
  }))
}

export function buildSubsidiaryHierarchy(subsidiaries: SubsidiaryRecord[]): SubsidiaryHierarchyTree {
  const normalized = normalizeSubsidiariesHierarchy(subsidiaries)
  const hq = resolveHeadquartersSubsidiary(normalized)
  const subById = new Map(normalized.map((s) => [s.id, s]))

  const childrenIdsByParent = new Map<string, string[]>()
  const rootSubs: SubsidiaryRecord[] = []

  normalized.forEach((sub) => {
    const pid = sub.isHolding ? null : sub.parentSubsidiaryId || null
    if (!pid || !subById.has(pid)) {
      rootSubs.push(sub)
    } else {
      const list = childrenIdsByParent.get(pid) || []
      list.push(sub.id)
      childrenIdsByParent.set(pid, list)
    }
  })

  const byId = new Map<string, SubsidiaryHierarchyNode>()
  const flatOrdered: SubsidiaryHierarchyNode[] = []

  const buildNode = (
    sub: SubsidiaryRecord,
    level: SubsidiaryHierarchyLevel,
    parent: SubsidiaryRecord | null,
    ancestorPath: SubsidiaryRecord[]
  ): SubsidiaryHierarchyNode => {
    const path = [...ancestorPath, sub]
    const childIds = childrenIdsByParent.get(sub.id) || []
    const nextLevel: SubsidiaryHierarchyLevel = level === 1 ? 2 : 3
    const childNodes =
      level < MAX_SUBSIDIARY_HIERARCHY_LEVEL
        ? childIds
            .map((cid) => subById.get(cid))
            .filter((c): c is SubsidiaryRecord => Boolean(c))
            .map((c) => buildNode(c, nextLevel, sub, path))
        : []

    const node: SubsidiaryHierarchyNode = {
      subsidiary: sub,
      level,
      parentId: parent?.id ?? null,
      parent,
      children: childNodes,
      path,
    }
    byId.set(sub.id, node)
    return node
  }

  const roots = rootSubs.map((r) => buildNode(r, 1, null, []))

  const collectFlat = (node: SubsidiaryHierarchyNode) => {
    flatOrdered.push(node)
    node.children.forEach(collectFlat)
  }
  roots.forEach(collectFlat)

  const getLevel = (id?: string | null): SubsidiaryHierarchyLevel =>
    (id ? byId.get(id)?.level : undefined) ?? 2

  const getParent = (id?: string | null): SubsidiaryRecord | null =>
    id ? byId.get(id)?.parent ?? null : null

  const getChildren = (id?: string | null): SubsidiaryRecord[] =>
    id ? (byId.get(id)?.children || []).map((c) => c.subsidiary) : []

  const getPath = (id?: string | null): SubsidiaryRecord[] =>
    id ? byId.get(id)?.path || [] : []

  const getDescendantIds = (id?: string | null): Set<string> => {
    const set = new Set<string>()
    if (!id) return set
    const node = byId.get(id)
    if (!node) return set
    const walk = (n: SubsidiaryHierarchyNode) => {
      for (const ch of n.children) {
        set.add(ch.subsidiary.id)
        walk(ch)
      }
    }
    walk(node)
    return set
  }

  const getValidParentsFor = (targetId?: string | null) => {
    if (targetId) {
      const targetNode = byId.get(targetId)
      if (targetNode?.subsidiary.isHolding) return []
    }
    const targetHasChildren = Boolean(targetId && (byId.get(targetId)?.children.length || 0) > 0)
    const descendants = targetId ? getDescendantIds(targetId) : new Set<string>()

    return flatOrdered
      .filter((candidate) => {
        if (candidate.level >= MAX_SUBSIDIARY_HIERARCHY_LEVEL) return false
        if (targetId && (candidate.subsidiary.id === targetId || descendants.has(candidate.subsidiary.id))) {
          return false
        }
        // Si la subsidiaria editada ya tiene hijas (Nivel 3), solo puede depender de Nivel 1 (Matriz)
        if (targetHasChildren && candidate.level !== 1) {
          return false
        }
        return true
      })
      .map((candidate) => ({
        subsidiary: candidate.subsidiary,
        level: candidate.level as 1 | 2,
        resultingLevel: (candidate.level + 1) as 2 | 3,
      }))
  }

  return {
    roots,
    flatOrdered,
    byId,
    headquarters: hq,
    getLevel,
    getParent,
    getChildren,
    getPath,
    getDescendantIds,
    getValidParentsFor,
  }
}
