import crypto from 'node:crypto'
import type { PoolClient, QueryResultRow } from 'pg'
import {
  executePaginatedPgQuery,
  hasSupplierSubsidiariesTable,
  isPostgresEnabled,
  queryPg,
  toIsoString,
  toNullableIsoString,
  withPgTransaction,
} from '../db/postgres.ts'
import {
  paginateArray,
  persistDb,
  readDb,
  type ClientAddressEntity,
  type SupplierSubsidiaryAssignmentEntity,
  type VendorEntity,
} from '../db/storage.ts'
import type { PaginationQuery } from '../types/common.ts'

interface VendorRow extends QueryResultRow {
  id: string
  organization_id: string
  vendor_code: string | null
  entity_type: 'company' | 'individual'
  company: string
  name: string
  email: string
  phone: string
  rfc: string | null
  category: string | null
  status: 'Activo' | 'Inactivo'
  country: string | null
  currency: string
  payment_terms: 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días'
  addresses: unknown[] | null
  notes: string | null
  primary_subsidiary_id?: string | null
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
}

interface VendorSubsidiaryPivotRow extends QueryResultRow {
  supplier_id: string
  subsidiary_id: string
  is_primary: boolean
  local_tax_id: string | null
  currency: string | null
  payment_terms: 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días' | null
  notes: string | null
}

interface AddressesSubsidiaryMeta {
  __kind: '__subsidiary_assignments__'
  primarySubsidiaryId: string | null
  subsidiaryIds: string[]
  subsidiaryAssignments: SupplierSubsidiaryAssignmentEntity[]
}

const SUBSIDIARY_META_KIND = '__subsidiary_assignments__'

const VALID_PAYMENT_TERMS = new Set<
  'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días'
>(['Contado', 'Crédito 15 días', 'Crédito 30 días', 'Crédito 60 días'])

const VENDOR_BASE_COLUMNS = `
  id, organization_id, vendor_code, entity_type, company, name, email, phone, rfc,
  category, status, country, currency, payment_terms, addresses, notes,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

const VENDOR_WITH_SUB_COLUMNS = `
  id, organization_id, vendor_code, entity_type, company, name, email, phone, rfc,
  category, status, country, currency, payment_terms, addresses, notes, primary_subsidiary_id,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

const VENDOR_SORT_MAP: Record<string, string> = {
  company: 'company',
  name: 'name',
  email: 'email',
  vendorCode: 'vendor_code',
  category: 'category',
  status: 'status',
  externalId: 'external_id',
  externalSource: 'external_source',
  externalSyncedAt: 'external_synced_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
}

function isSubsidiaryMetaItem(item: unknown): item is AddressesSubsidiaryMeta {
  return Boolean(
    item &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      (item as { __kind?: unknown }).__kind === SUBSIDIARY_META_KIND
  )
}

function sanitizePaymentTerms(
  value: unknown
): 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días' | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim() as 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días'
  return VALID_PAYMENT_TERMS.has(trimmed) ? trimmed : null
}

function sanitizeCurrencyCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const code = value.trim().toUpperCase()
  return /^[A-Z]{3}$/.test(code) ? code : null
}

function sanitizeLocalTaxId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().toUpperCase().slice(0, 32)
  return trimmed || null
}

function sanitizeNotes(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().slice(0, 200)
  return trimmed || null
}

export function normalizeVendorSubsidiaryAssignments(
  primarySubsidiaryId: string | null | undefined,
  additionalIds?: string[],
  rawAssignments?: Array<Partial<SupplierSubsidiaryAssignmentEntity> & { subsidiaryId?: string }>
): {
  primarySubsidiaryId: string | null
  additionalSubsidiaryIds: string[]
  subsidiaryAssignments: SupplierSubsidiaryAssignmentEntity[]
} {
  let effectivePrimary =
    typeof primarySubsidiaryId === 'string' && primarySubsidiaryId.trim()
      ? primarySubsidiaryId.trim()
      : null

  if (!effectivePrimary && Array.isArray(rawAssignments)) {
    const primaryRow = rawAssignments.find((a) => a?.isPrimary && typeof a?.subsidiaryId === 'string' && a.subsidiaryId.trim())
    if (primaryRow?.subsidiaryId) {
      effectivePrimary = primaryRow.subsidiaryId.trim()
    }
  }

  let primaryFields: Omit<SupplierSubsidiaryAssignmentEntity, 'subsidiaryId' | 'isPrimary'> = {
    localTaxId: null,
    currency: null,
    paymentTerms: null,
    notes: null,
  }
  const secondaryMap = new Map<string, Omit<SupplierSubsidiaryAssignmentEntity, 'subsidiaryId' | 'isPrimary'>>()

  if (Array.isArray(rawAssignments)) {
    for (const row of rawAssignments) {
      const subId = typeof row?.subsidiaryId === 'string' ? row.subsidiaryId.trim() : ''
      if (!subId) continue
      const fields = {
        localTaxId: sanitizeLocalTaxId(row.localTaxId),
        currency: sanitizeCurrencyCode(row.currency),
        paymentTerms: sanitizePaymentTerms(row.paymentTerms),
        notes: sanitizeNotes(row.notes),
      }
      if (subId === effectivePrimary) {
        primaryFields = {
          localTaxId: fields.localTaxId ?? primaryFields.localTaxId,
          currency: fields.currency ?? primaryFields.currency,
          paymentTerms: fields.paymentTerms ?? primaryFields.paymentTerms,
          notes: fields.notes ?? primaryFields.notes,
        }
        continue
      }
      if (!secondaryMap.has(subId)) {
        secondaryMap.set(subId, fields)
      }
    }
  }

  if (Array.isArray(additionalIds)) {
    for (const rawId of additionalIds) {
      const subId = typeof rawId === 'string' ? rawId.trim() : ''
      if (!subId || subId === effectivePrimary) continue
      if (!secondaryMap.has(subId)) {
        secondaryMap.set(subId, {
          localTaxId: null,
          currency: null,
          paymentTerms: null,
          notes: null,
        })
      }
    }
  }

  const subsidiaryAssignments: SupplierSubsidiaryAssignmentEntity[] = []
  if (effectivePrimary) {
    subsidiaryAssignments.push({
      subsidiaryId: effectivePrimary,
      isPrimary: true,
      ...primaryFields,
    })
  }
  for (const [subsidiaryId, fields] of secondaryMap.entries()) {
    subsidiaryAssignments.push({
      subsidiaryId,
      isPrimary: false,
      ...fields,
    })
  }

  return {
    primarySubsidiaryId: effectivePrimary,
    additionalSubsidiaryIds: Array.from(secondaryMap.keys()),
    subsidiaryAssignments,
  }
}

function extractAddressesAndMeta(rawAddresses: unknown[] | null | undefined): {
  cleanAddresses: ClientAddressEntity[]
  jsonMeta: AddressesSubsidiaryMeta | null
} {
  if (!Array.isArray(rawAddresses)) {
    return { cleanAddresses: [], jsonMeta: null }
  }
  const cleanAddresses: ClientAddressEntity[] = []
  let jsonMeta: AddressesSubsidiaryMeta | null = null

  for (const item of rawAddresses) {
    if (isSubsidiaryMetaItem(item)) {
      jsonMeta = item
    } else if (item && typeof item === 'object') {
      cleanAddresses.push(item as ClientAddressEntity)
    }
  }
  return { cleanAddresses, jsonMeta }
}

function buildAddressesPayloadWithMeta(
  addresses: ClientAddressEntity[] | undefined,
  normalized: {
    primarySubsidiaryId: string | null
    additionalSubsidiaryIds: string[]
    subsidiaryAssignments: SupplierSubsidiaryAssignmentEntity[]
  }
): unknown[] {
  const clean = Array.isArray(addresses)
    ? addresses.filter((item) => Boolean(item) && !isSubsidiaryMetaItem(item))
    : []

  const allSubIds = Array.from(
    new Set([
      ...(normalized.primarySubsidiaryId ? [normalized.primarySubsidiaryId] : []),
      ...normalized.additionalSubsidiaryIds,
    ])
  )

  if (allSubIds.length === 0 && normalized.subsidiaryAssignments.length === 0) {
    return clean
  }

  const metaEntry: AddressesSubsidiaryMeta = {
    __kind: SUBSIDIARY_META_KIND,
    primarySubsidiaryId: normalized.primarySubsidiaryId,
    subsidiaryIds: allSubIds,
    subsidiaryAssignments: normalized.subsidiaryAssignments,
  }

  return [...clean, metaEntry]
}

function mapVendorRow(
  row: VendorRow,
  pivotRows?: VendorSubsidiaryPivotRow[]
): VendorEntity {
  const { cleanAddresses, jsonMeta } = extractAddressesAndMeta(row.addresses)

  const pivotAssignments: SupplierSubsidiaryAssignmentEntity[] = (pivotRows || []).map((p) => ({
    subsidiaryId: p.subsidiary_id,
    isPrimary: Boolean(p.is_primary),
    localTaxId: p.local_tax_id ?? null,
    currency: p.currency ?? null,
    paymentTerms: sanitizePaymentTerms(p.payment_terms),
    notes: p.notes ?? null,
  }))

  const jsonAssignments = Array.isArray(jsonMeta?.subsidiaryAssignments)
    ? jsonMeta.subsidiaryAssignments
    : []

  const primaryCandidate =
    row.primary_subsidiary_id ??
    pivotAssignments.find((a) => a.isPrimary)?.subsidiaryId ??
    jsonMeta?.primarySubsidiaryId ??
    null

  const combinedRaw =
    pivotAssignments.length > 0
      ? pivotAssignments
      : jsonAssignments

  const normalized = normalizeVendorSubsidiaryAssignments(
    primaryCandidate,
    jsonMeta?.subsidiaryIds,
    combinedRaw
  )

  return {
    id: row.id,
    organizationId: row.organization_id,
    vendorCode: row.vendor_code,
    entityType: row.entity_type,
    company: row.company,
    name: row.name,
    email: row.email,
    phone: row.phone,
    rfc: row.rfc,
    category: row.category,
    status: row.status,
    country: row.country,
    currency: row.currency,
    paymentTerms: row.payment_terms,
    addresses: cleanAddresses,
    notes: row.notes,
    subsidiaryId: normalized.primarySubsidiaryId,
    additionalSubsidiaryIds: normalized.additionalSubsidiaryIds,
    subsidiaryAssignments: normalized.subsidiaryAssignments,
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    deletedAt: toNullableIsoString(row.deleted_at),
  }
}

async function fetchPivotRowsByVendorIds(
  organizationId: string,
  vendorIds: string[]
): Promise<Map<string, VendorSubsidiaryPivotRow[]>> {
  const map = new Map<string, VendorSubsidiaryPivotRow[]>()
  if (vendorIds.length === 0) return map
  const res = await queryPg<VendorSubsidiaryPivotRow>(
    `
      SELECT supplier_id, subsidiary_id, is_primary, local_tax_id, currency, payment_terms, notes
      FROM crm_supplier_subsidiaries
      WHERE organization_id = $1 AND supplier_id = ANY($2::uuid[])
      ORDER BY is_primary DESC, created_at ASC
    `,
    [organizationId, vendorIds]
  )
  for (const row of res.rows) {
    const existing = map.get(row.supplier_id) || []
    existing.push(row)
    map.set(row.supplier_id, existing)
  }
  return map
}

async function syncVendorSubsidiariesPivotTx(
  client: PoolClient,
  organizationId: string,
  supplierId: string,
  assignments: SupplierSubsidiaryAssignmentEntity[]
): Promise<void> {
  await client.query(
    `DELETE FROM crm_supplier_subsidiaries WHERE organization_id = $1 AND supplier_id = $2`,
    [organizationId, supplierId]
  )
  for (const item of assignments) {
    await client.query(
      `
        INSERT INTO crm_supplier_subsidiaries (
          id, organization_id, supplier_id, subsidiary_id, is_primary,
          local_tax_id, currency, payment_terms, notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (supplier_id, subsidiary_id)
        DO UPDATE SET
          is_primary = EXCLUDED.is_primary,
          local_tax_id = EXCLUDED.local_tax_id,
          currency = EXCLUDED.currency,
          payment_terms = EXCLUDED.payment_terms,
          notes = EXCLUDED.notes,
          updated_at = NOW()
      `,
      [
        crypto.randomUUID(),
        organizationId,
        supplierId,
        item.subsidiaryId,
        item.isPrimary,
        item.localTaxId ?? null,
        item.currency ?? null,
        item.paymentTerms ?? null,
        item.notes ?? null,
      ]
    )
  }
}

export class VendorsRepository {
  async list(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    subsidiaryIdFilter?: string
  ) {
    if (isPostgresEnabled()) {
      const hasPivot = await hasSupplierSubsidiariesTable()
      const cleanSubFilter = subsidiaryIdFilter?.trim() || ''
      const extraWhere = cleanSubFilter
        ? hasPivot
          ? [
              {
                buildSql: (idx: number) =>
                  `(primary_subsidiary_id = $${idx} OR EXISTS (SELECT 1 FROM crm_supplier_subsidiaries ss WHERE ss.organization_id = crm_suppliers.organization_id AND ss.supplier_id = crm_suppliers.id AND ss.subsidiary_id = $${idx}))`,
                value: cleanSubFilter,
              },
            ]
          : [
              {
                buildSql: (idx: number) => `addresses @> $${idx}::jsonb`,
                value: JSON.stringify([
                  { __kind: SUBSIDIARY_META_KIND, subsidiaryIds: [cleanSubFilter] },
                ]),
              },
            ]
        : undefined

      const pageRes = await executePaginatedPgQuery<VendorRow, VendorEntity>(
        {
          table: 'crm_suppliers',
          organizationId,
          query,
          requestId,
          selectColumns: hasPivot ? VENDOR_WITH_SUB_COLUMNS : VENDOR_BASE_COLUMNS,
          searchColumns: ['company', 'name', 'email', 'rfc', 'vendor_code', 'external_id'],
          sortColumnMap: VENDOR_SORT_MAP,
          extraWhere,
        },
        (row) => mapVendorRow(row)
      )

      if (hasPivot && pageRes.data.length > 0) {
        const pivotByVendor = await fetchPivotRowsByVendorIds(
          organizationId,
          pageRes.data.map((v) => v.id)
        )
        if (pivotByVendor.size > 0) {
          pageRes.data = pageRes.data.map((vendor) => {
            const pRows = pivotByVendor.get(vendor.id)
            if (!pRows || pRows.length === 0) return vendor
            const pivotAssignments: SupplierSubsidiaryAssignmentEntity[] = pRows.map((p) => ({
              subsidiaryId: p.subsidiary_id,
              isPrimary: Boolean(p.is_primary),
              localTaxId: p.local_tax_id ?? null,
              currency: p.currency ?? null,
              paymentTerms: sanitizePaymentTerms(p.payment_terms),
              notes: p.notes ?? null,
            }))
            const normalized = normalizeVendorSubsidiaryAssignments(
              vendor.subsidiaryId ?? pivotAssignments.find((a) => a.isPrimary)?.subsidiaryId,
              undefined,
              pivotAssignments
            )
            return {
              ...vendor,
              subsidiaryId: normalized.primarySubsidiaryId,
              additionalSubsidiaryIds: normalized.additionalSubsidiaryIds,
              subsidiaryAssignments: normalized.subsidiaryAssignments,
            }
          })
        }
      }

      return pageRes
    }

    const db = readDb()
    const cleanSubFilter = subsidiaryIdFilter?.trim() || ''
    const rows = db.vendors.filter((v) => {
      if (v.organizationId !== organizationId) return false
      if (!cleanSubFilter) return true
      return (
        v.subsidiaryId === cleanSubFilter ||
        (v.additionalSubsidiaryIds || []).includes(cleanSubFilter) ||
        (v.subsidiaryAssignments || []).some((a) => a.subsidiaryId === cleanSubFilter)
      )
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['company', 'name', 'email', 'rfc', 'vendorCode', 'externalId']
    )
  }

  async findById(organizationId: string, id: string): Promise<VendorEntity | undefined> {
    if (isPostgresEnabled()) {
      const hasPivot = await hasSupplierSubsidiariesTable()
      const res = await queryPg<VendorRow>(
        `SELECT ${hasPivot ? VENDOR_WITH_SUB_COLUMNS : VENDOR_BASE_COLUMNS} FROM crm_suppliers WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL LIMIT 1`,
        [organizationId, id]
      )
      const row = res.rows[0]
      if (!row) return undefined
      const pivotRows = hasPivot
        ? (await fetchPivotRowsByVendorIds(organizationId, [row.id])).get(row.id)
        : undefined
      return mapVendorRow(row, pivotRows)
    }

    const db = readDb()
    return db.vendors.find((v) => v.organizationId === organizationId && v.id === id && !v.deletedAt)
  }

  async findByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<VendorEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const hasPivot = await hasSupplierSubsidiariesTable()
      const res = await queryPg<VendorRow>(
        `
          SELECT ${hasPivot ? VENDOR_WITH_SUB_COLUMNS : VENDOR_BASE_COLUMNS}
          FROM crm_suppliers
          WHERE organization_id = $1
            AND deleted_at IS NULL
            AND external_source = $2
            AND external_id = $3
          LIMIT 1
        `,
        [organizationId, src, externalId]
      )
      const row = res.rows[0]
      if (!row) return undefined
      const pivotRows = hasPivot
        ? (await fetchPivotRowsByVendorIds(organizationId, [row.id])).get(row.id)
        : undefined
      return mapVendorRow(row, pivotRows)
    }

    const db = readDb()
    return db.vendors.find(
      (v) =>
        v.organizationId === organizationId &&
        !v.deletedAt &&
        v.externalSource === src &&
        v.externalId === externalId
    )
  }

  async create(
    organizationId: string,
    input: Omit<VendorEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<VendorEntity> {
    const normalized = normalizeVendorSubsidiaryAssignments(
      input.subsidiaryId,
      input.additionalSubsidiaryIds,
      input.subsidiaryAssignments
    )
    const addressesPayload = buildAddressesPayloadWithMeta(input.addresses, normalized)

    if (isPostgresEnabled()) {
      const hasPivot = await hasSupplierSubsidiariesTable()
      const id = crypto.randomUUID()

      if (hasPivot) {
        return withPgTransaction(organizationId, async (client) => {
          const res = await client.query<VendorRow>(
            `
              INSERT INTO crm_suppliers (
                id, organization_id, vendor_code, entity_type, company, name, email, phone, rfc,
                category, status, country, currency, payment_terms, addresses, notes, primary_subsidiary_id,
                external_id, external_source, external_synced_at
              )
              VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9,
                $10, $11, $12, $13, $14, $15::jsonb, $16, $17,
                $18, $19, $20
              )
              RETURNING ${VENDOR_WITH_SUB_COLUMNS}
            `,
            [
              id,
              organizationId,
              input.vendorCode,
              input.entityType,
              input.company,
              input.name,
              input.email,
              input.phone,
              input.rfc,
              input.category,
              input.status,
              input.country,
              input.currency,
              input.paymentTerms,
              JSON.stringify(addressesPayload),
              input.notes,
              normalized.primarySubsidiaryId,
              input.externalId ?? null,
              input.externalSource ?? null,
              input.externalSyncedAt ?? null,
            ]
          )
          await syncVendorSubsidiariesPivotTx(
            client,
            organizationId,
            id,
            normalized.subsidiaryAssignments
          )
          const pivotRes = await client.query<VendorSubsidiaryPivotRow>(
            `
              SELECT supplier_id, subsidiary_id, is_primary, local_tax_id, currency, payment_terms, notes
              FROM crm_supplier_subsidiaries
              WHERE organization_id = $1 AND supplier_id = $2
              ORDER BY is_primary DESC, created_at ASC
            `,
            [organizationId, id]
          )
          return mapVendorRow(res.rows[0], pivotRes.rows)
        })
      }

      const res = await queryPg<VendorRow>(
        `
          INSERT INTO crm_suppliers (
            id, organization_id, vendor_code, entity_type, company, name, email, phone, rfc,
            category, status, country, currency, payment_terms, addresses, notes,
            external_id, external_source, external_synced_at
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            $10, $11, $12, $13, $14, $15::jsonb, $16,
            $17, $18, $19
          )
          RETURNING ${VENDOR_BASE_COLUMNS}
        `,
        [
          id,
          organizationId,
          input.vendorCode,
          input.entityType,
          input.company,
          input.name,
          input.email,
          input.phone,
          input.rfc,
          input.category,
          input.status,
          input.country,
          input.currency,
          input.paymentTerms,
          JSON.stringify(addressesPayload),
          input.notes,
          input.externalId ?? null,
          input.externalSource ?? null,
          input.externalSyncedAt ?? null,
        ]
      )
      return mapVendorRow(res.rows[0])
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: VendorEntity = {
      ...input,
      addresses: (input.addresses || []).filter((item) => !isSubsidiaryMetaItem(item)),
      subsidiaryId: normalized.primarySubsidiaryId,
      additionalSubsidiaryIds: normalized.additionalSubsidiaryIds,
      subsidiaryAssignments: normalized.subsidiaryAssignments,
      id: crypto.randomUUID(),
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.vendors.unshift(entity)
    persistDb(db)
    return entity
  }

  async update(
    organizationId: string,
    id: string,
    patch: Partial<VendorEntity>
  ): Promise<VendorEntity | undefined> {
    if (isPostgresEnabled()) {
      const hasPivot = await hasSupplierSubsidiariesTable()
      const existing = await this.findById(organizationId, id)
      if (!existing) return undefined

      const merged = {
        ...existing,
        ...patch,
      }
      const normalized = normalizeVendorSubsidiaryAssignments(
        patch.subsidiaryId !== undefined ? patch.subsidiaryId : existing.subsidiaryId,
        patch.additionalSubsidiaryIds !== undefined
          ? patch.additionalSubsidiaryIds
          : patch.subsidiaryAssignments !== undefined
            ? undefined
            : existing.additionalSubsidiaryIds,
        patch.subsidiaryAssignments !== undefined
          ? patch.subsidiaryAssignments
          : existing.subsidiaryAssignments
      )
      const addressesPayload = buildAddressesPayloadWithMeta(merged.addresses, normalized)

      if (hasPivot) {
        return withPgTransaction(organizationId, async (client) => {
          const res = await client.query<VendorRow>(
            `
              UPDATE crm_suppliers
              SET
                vendor_code = $3,
                entity_type = $4,
                company = $5,
                name = $6,
                email = $7,
                phone = $8,
                rfc = $9,
                category = $10,
                status = $11,
                country = $12,
                currency = $13,
                payment_terms = $14,
                addresses = $15::jsonb,
                notes = $16,
                primary_subsidiary_id = $17,
                external_id = $18,
                external_source = $19,
                external_synced_at = $20,
                updated_at = NOW()
              WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
              RETURNING ${VENDOR_WITH_SUB_COLUMNS}
            `,
            [
              organizationId,
              id,
              merged.vendorCode,
              merged.entityType,
              merged.company,
              merged.name,
              merged.email,
              merged.phone,
              merged.rfc,
              merged.category,
              merged.status,
              merged.country,
              merged.currency,
              merged.paymentTerms,
              JSON.stringify(addressesPayload),
              merged.notes,
              normalized.primarySubsidiaryId,
              merged.externalId ?? null,
              merged.externalSource ?? null,
              merged.externalSyncedAt ?? null,
            ]
          )
          if (!res.rows[0]) return undefined
          await syncVendorSubsidiariesPivotTx(
            client,
            organizationId,
            id,
            normalized.subsidiaryAssignments
          )
          const pivotRes = await client.query<VendorSubsidiaryPivotRow>(
            `
              SELECT supplier_id, subsidiary_id, is_primary, local_tax_id, currency, payment_terms, notes
              FROM crm_supplier_subsidiaries
              WHERE organization_id = $1 AND supplier_id = $2
              ORDER BY is_primary DESC, created_at ASC
            `,
            [organizationId, id]
          )
          return mapVendorRow(res.rows[0], pivotRes.rows)
        })
      }

      const res = await queryPg<VendorRow>(
        `
          UPDATE crm_suppliers
          SET
            vendor_code = $3,
            entity_type = $4,
            company = $5,
            name = $6,
            email = $7,
            phone = $8,
            rfc = $9,
            category = $10,
            status = $11,
            country = $12,
            currency = $13,
            payment_terms = $14,
            addresses = $15::jsonb,
            notes = $16,
            external_id = $17,
            external_source = $18,
            external_synced_at = $19,
            updated_at = NOW()
          WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
          RETURNING ${VENDOR_BASE_COLUMNS}
        `,
        [
          organizationId,
          id,
          merged.vendorCode,
          merged.entityType,
          merged.company,
          merged.name,
          merged.email,
          merged.phone,
          merged.rfc,
          merged.category,
          merged.status,
          merged.country,
          merged.currency,
          merged.paymentTerms,
          JSON.stringify(addressesPayload),
          merged.notes,
          merged.externalId ?? null,
          merged.externalSource ?? null,
          merged.externalSyncedAt ?? null,
        ]
      )
      return res.rows[0] ? mapVendorRow(res.rows[0]) : undefined
    }

    const db = readDb()
    const idx = db.vendors.findIndex((v) => v.organizationId === organizationId && v.id === id && !v.deletedAt)
    if (idx < 0) return undefined
    const existing = db.vendors[idx]
    const normalized = normalizeVendorSubsidiaryAssignments(
      patch.subsidiaryId !== undefined ? patch.subsidiaryId : existing.subsidiaryId,
      patch.additionalSubsidiaryIds !== undefined
        ? patch.additionalSubsidiaryIds
        : patch.subsidiaryAssignments !== undefined
          ? undefined
          : existing.additionalSubsidiaryIds,
      patch.subsidiaryAssignments !== undefined
        ? patch.subsidiaryAssignments
        : existing.subsidiaryAssignments
    )
    const updated: VendorEntity = {
      ...existing,
      ...patch,
      subsidiaryId: normalized.primarySubsidiaryId,
      additionalSubsidiaryIds: normalized.additionalSubsidiaryIds,
      subsidiaryAssignments: normalized.subsidiaryAssignments,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    db.vendors[idx] = updated
    persistDb(db)
    return updated
  }

  async softDelete(organizationId: string, id: string): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg(
        `
          UPDATE crm_suppliers
          SET deleted_at = NOW(), updated_at = NOW()
          WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
        `,
        [organizationId, id]
      )
      return (res.rowCount ?? 0) > 0
    }

    const db = readDb()
    const idx = db.vendors.findIndex((v) => v.organizationId === organizationId && v.id === id && !v.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    db.vendors[idx] = { ...db.vendors[idx], deletedAt: now, updatedAt: now }
    persistDb(db)
    return true
  }
}
