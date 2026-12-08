import type { ReactNode } from 'react'

export type ModuleSkeletonVariant =
  | 'dashboard'
  | 'crm'
  | 'sales'
  | 'purchases'
  | 'operations'
  | 'finance'
  | 'expenses'
  | 'reports'
  | 'admin'

export type SettingsSkeletonVariant =
  | 'General'
  | 'Organización'
  | 'Idioma y región'
  | 'Monedas'
  | 'Usuarios'
  | 'Roles y permisos'
  | 'Seguridad'
  | 'Notificaciones'
  | 'Umbrales de stock'
  | 'Integraciones'
  | 'Auditoría'
  | 'Plan y facturación'

interface SkeletonBlockProps {
  className?: string
  width?: string
  height?: string
}

export function SkeletonBlock({ className = '', width, height }: SkeletonBlockProps) {
  return (
    <span
      className={`erp-skel-box ${className}`.trim()}
      style={{ ...(width ? { width } : {}), ...(height ? { height } : {}) }}
      aria-hidden="true"
    />
  )
}

function SkeletonKpiRow({ count = 4 }: { count?: number }) {
  return (
    <div
      className={`erp-skel-kpi-grid ${count === 3 ? 'cols-3' : count === 2 ? 'cols-2' : 'cols-4'}`}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="erp-skel-card erp-skel-kpi-card">
          <SkeletonBlock width="48%" height="11px" />
          <SkeletonBlock width="62%" height="26px" />
          <SkeletonBlock width="74%" height="12px" />
        </div>
      ))}
    </div>
  )
}

function SkeletonTableCard({
  rows = 6,
  cols = 5,
  withFilterBar = true,
}: {
  rows?: number
  cols?: number
  withFilterBar?: boolean
}) {
  return (
    <div className="erp-skel-card erp-skel-table-card">
      {withFilterBar && (
        <div className="erp-skel-toolbar">
          <SkeletonBlock className="erp-skel-search" height="36px" />
          <div className="erp-skel-toolbar-actions">
            <SkeletonBlock width="110px" height="34px" />
            <SkeletonBlock width="96px" height="34px" />
          </div>
        </div>
      )}
      <div className="erp-skel-table">
        <div
          className="erp-skel-table-head"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: cols }).map((_, idx) => (
            <SkeletonBlock key={idx} width={idx === 0 ? '70%' : '56%'} height="11px" />
          ))}
        </div>
        {Array.from({ length: rows }).map((_, rowIdx) => (
          <div
            key={rowIdx}
            className="erp-skel-table-row"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((_, colIdx) => (
              <SkeletonBlock
                key={colIdx}
                width={colIdx === 0 ? '82%' : colIdx === cols - 1 ? '48%' : '66%'}
                height="14px"
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export function ModulePageSkeleton({
  variant,
  title,
  tabsCount = 5,
}: {
  variant: ModuleSkeletonVariant
  title: string
  tabsCount?: number
}) {
  return (
    <section
      className="erp-skel-page"
      aria-busy="true"
      aria-label={`Cargando datos de ${title}`}
      role="status"
    >
      <span className="sr-only">Consultando información de {title} en la base de datos...</span>

      <div className="erp-skel-page-head">
        <div className="erp-skel-head-copy">
          <SkeletonBlock width="190px" height="11px" />
          <SkeletonBlock width="280px" height="28px" />
          <SkeletonBlock width="420px" height="14px" className="erp-skel-max-full" />
        </div>
        <div className="erp-skel-head-actions">
          <SkeletonBlock width="124px" height="36px" />
          <SkeletonBlock width="144px" height="36px" />
        </div>
      </div>

      {variant === 'dashboard' ? (
        <>
          <SkeletonKpiRow count={4} />
          <div className="erp-skel-split-grid">
            <div className="erp-skel-card erp-skel-chart-card">
              <div className="erp-skel-card-top">
                <div>
                  <SkeletonBlock width="170px" height="16px" />
                  <SkeletonBlock width="240px" height="12px" />
                </div>
                <SkeletonBlock width="94px" height="28px" />
              </div>
              <div className="erp-skel-chart-bars">
                {[52, 78, 64, 90, 72, 85, 60, 94].map((pct, i) => (
                  <div key={i} className="erp-skel-bar-col">
                    <span className="erp-skel-box erp-skel-bar" style={{ height: `${pct}%` }} />
                    <SkeletonBlock width="28px" height="10px" />
                  </div>
                ))}
              </div>
            </div>
            <div className="erp-skel-card erp-skel-feed-card">
              <div className="erp-skel-card-top">
                <SkeletonBlock width="160px" height="16px" />
                <SkeletonBlock width="64px" height="12px" />
              </div>
              <div className="erp-skel-feed-list">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="erp-skel-feed-row">
                    <SkeletonBlock width="34px" height="34px" className="erp-skel-circle" />
                    <div className="erp-skel-feed-copy">
                      <SkeletonBlock width="72%" height="13px" />
                      <SkeletonBlock width="48%" height="11px" />
                    </div>
                    <SkeletonBlock width="58px" height="14px" />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <SkeletonTableCard rows={4} cols={5} withFilterBar={false} />
        </>
      ) : variant === 'purchases' ? (
        <>
          <SkeletonKpiRow count={3} />
          <div className="erp-skel-tabs-bar">
            {Array.from({ length: tabsCount }).map((_, i) => (
              <SkeletonBlock key={i} width={i === 0 ? '96px' : '116px'} height="34px" />
            ))}
          </div>
          <SkeletonTableCard rows={6} cols={6} />
        </>
      ) : variant === 'reports' ? (
        <>
          <div className="erp-skel-tabs-bar">
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonBlock key={i} width="128px" height="34px" />
            ))}
          </div>
          <SkeletonKpiRow count={4} />
          <div className="erp-skel-split-grid even">
            <div className="erp-skel-card erp-skel-panel-block">
              <SkeletonBlock width="44%" height="16px" />
              <SkeletonBlock width="68%" height="12px" />
              <div className="erp-skel-lines-stack">
                <SkeletonBlock width="100%" height="38px" />
                <SkeletonBlock width="100%" height="38px" />
                <SkeletonBlock width="100%" height="38px" />
                <SkeletonBlock width="84%" height="38px" />
              </div>
            </div>
            <div className="erp-skel-card erp-skel-panel-block">
              <SkeletonBlock width="48%" height="16px" />
              <SkeletonBlock width="62%" height="12px" />
              <div className="erp-skel-lines-stack">
                <SkeletonBlock width="100%" height="38px" />
                <SkeletonBlock width="100%" height="38px" />
                <SkeletonBlock width="100%" height="38px" />
                <SkeletonBlock width="76%" height="38px" />
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="erp-skel-tabs-bar">
            {Array.from({ length: tabsCount }).map((_, i) => (
              <SkeletonBlock key={i} width={i % 2 === 0 ? '104px' : '124px'} height="34px" />
            ))}
          </div>
          {(variant === 'finance' || variant === 'expenses' || variant === 'operations') && (
            <SkeletonKpiRow count={variant === 'finance' ? 4 : 3} />
          )}
          <SkeletonTableCard
            rows={variant === 'crm' || variant === 'sales' ? 6 : 5}
            cols={variant === 'admin' ? 4 : 5}
          />
        </>
      )}
    </section>
  )
}

export function Fido2SecuritySkeleton() {
  return (
    <div
      className="erp-skel-fido2-wrap"
      aria-busy="true"
      aria-label="Cargando estado de seguridad 2FA y llaves FIDO2"
      role="status"
    >
      <span className="sr-only">Consultando credenciales 2FA y llaves FIDO2 en la base de datos...</span>
      <div className="erp-skel-fido2-rows">
        {[0, 1].map((idx) => (
          <div key={idx} className="erp-skel-fido2-row">
            <SkeletonBlock width="38px" height="38px" />
            <div className="erp-skel-fido2-row-copy">
              <SkeletonBlock width="42%" height="14px" />
              <SkeletonBlock width="64%" height="11px" />
            </div>
            <SkeletonBlock width="84px" height="32px" />
          </div>
        ))}
      </div>
      <div className="erp-skel-fido2-form">
        <SkeletonBlock width="36%" height="14px" />
        <div className="erp-skel-form-grid cols-3">
          <SkeletonBlock width="100%" height="38px" />
          <SkeletonBlock width="100%" height="38px" />
          <SkeletonBlock width="100%" height="38px" />
        </div>
      </div>
    </div>
  )
}

export function SettingsSectionSkeleton({
  variant,
  headerActionWidth = '150px',
}: {
  variant: SettingsSkeletonVariant
  headerActionWidth?: string
}) {
  const renderFormCard = (fieldCount: number, cols: 2 | 3 = 2): ReactNode => (
    <div className="settings-section-card erp-skel-settings-card">
      <div className="erp-skel-card-top">
        <div>
          <SkeletonBlock width="210px" height="16px" />
          <SkeletonBlock width="320px" height="12px" />
        </div>
      </div>
      <div className={`erp-skel-form-grid cols-${cols}`}>
        {Array.from({ length: fieldCount }).map((_, idx) => (
          <div key={idx} className="erp-skel-field">
            <SkeletonBlock width="38%" height="11px" />
            <SkeletonBlock width="100%" height="38px" />
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <div
      className="settings-form-container erp-skel-settings-wrap"
      aria-busy="true"
      aria-label={`Cargando configuración de ${variant}`}
      role="status"
    >
      <span className="sr-only">Consultando configuración de {variant} en la base de datos...</span>

      <div className="settings-panel-heading">
        <div className="erp-skel-head-copy">
          <SkeletonBlock width="220px" height="22px" />
          <SkeletonBlock width="360px" height="13px" className="erp-skel-max-full" />
        </div>
        <SkeletonBlock width={headerActionWidth} height="36px" />
      </div>

      {variant === 'Roles y permisos' ? (
        <>
          <div className="settings-section-card erp-skel-strip-card">
            <div className="erp-skel-card-top">
              <div>
                <SkeletonBlock width="240px" height="14px" />
                <SkeletonBlock width="340px" height="11px" />
              </div>
              <SkeletonBlock width="190px" height="36px" />
            </div>
          </div>
          <div className="erp-skel-cards-grid cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="settings-section-card erp-skel-role-card">
                <div className="erp-skel-card-top">
                  <SkeletonBlock width="54%" height="17px" />
                  <SkeletonBlock width="24px" height="24px" />
                </div>
                <SkeletonBlock width="88%" height="12px" />
                <SkeletonBlock width="70%" height="12px" />
                <div className="erp-skel-role-foot">
                  <SkeletonBlock width="90px" height="28px" />
                  <SkeletonBlock width="110px" height="28px" />
                </div>
              </div>
            ))}
          </div>
        </>
      ) : variant === 'Integraciones' ? (
        <>
          <div className="erp-skel-tabs-bar">
            <SkeletonBlock width="160px" height="34px" />
            <SkeletonBlock width="190px" height="34px" />
            <SkeletonBlock width="180px" height="34px" />
            <SkeletonBlock width="150px" height="34px" />
          </div>
          <div className="erp-skel-cards-grid cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="settings-section-card erp-skel-role-card">
                <div className="erp-skel-feed-row">
                  <SkeletonBlock width="40px" height="40px" />
                  <div className="erp-skel-feed-copy">
                    <SkeletonBlock width="56%" height="15px" />
                    <SkeletonBlock width="42%" height="11px" />
                  </div>
                  <SkeletonBlock width="76px" height="22px" />
                </div>
                <SkeletonBlock width="92%" height="12px" />
                <SkeletonBlock width="74%" height="12px" />
                <div className="erp-skel-role-foot">
                  <SkeletonBlock width="118px" height="32px" />
                  <SkeletonBlock width="92px" height="32px" />
                </div>
              </div>
            ))}
          </div>
        </>
      ) : variant === 'Notificaciones' ? (
        <div className="settings-card-group">
          {[3, 3, 2].map((rowsCount, cardIdx) => (
            <div key={cardIdx} className="settings-section-card erp-skel-settings-card">
              <div className="erp-skel-card-top">
                <div>
                  <SkeletonBlock width="230px" height="16px" />
                  <SkeletonBlock width="320px" height="12px" />
                </div>
              </div>
              <div className="erp-skel-toggle-list">
                {Array.from({ length: rowsCount }).map((_, rowIdx) => (
                  <div key={rowIdx} className="erp-skel-toggle-row">
                    <div className="erp-skel-toggle-copy">
                      <SkeletonBlock width="44%" height="14px" />
                      <SkeletonBlock width="78%" height="12px" />
                    </div>
                    <SkeletonBlock width="44px" height="24px" className="erp-skel-pill" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : variant === 'Usuarios' ? (
        <div className="settings-card-group">
          {renderFormCard(2, 2)}
          <SkeletonTableCard rows={5} cols={5} withFilterBar={false} />
        </div>
      ) : variant === 'Umbrales de stock' || variant === 'Monedas' ? (
        <div className="settings-card-group">
          <SkeletonKpiRow count={4} />
          <SkeletonTableCard rows={5} cols={5} />
        </div>
      ) : variant === 'Auditoría' ? (
        <div className="settings-section-card erp-skel-settings-card">
          <div className="erp-skel-toolbar">
            <SkeletonBlock className="erp-skel-search" height="36px" />
            <div className="erp-skel-toolbar-actions">
              <SkeletonBlock width="84px" height="32px" />
              <SkeletonBlock width="96px" height="32px" />
              <SkeletonBlock width="96px" height="32px" />
            </div>
          </div>
          <div className="erp-skel-feed-list">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="erp-skel-feed-row">
                <SkeletonBlock width="10px" height="10px" className="erp-skel-circle" />
                <div className="erp-skel-feed-copy">
                  <SkeletonBlock width="58%" height="14px" />
                  <SkeletonBlock width="80%" height="11px" />
                </div>
                <SkeletonBlock width="96px" height="12px" />
              </div>
            ))}
          </div>
        </div>
      ) : variant === 'Plan y facturación' ? (
        <div className="settings-card-group">
          <SkeletonKpiRow count={4} />
          <div className="erp-skel-cards-grid cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="settings-section-card erp-skel-role-card">
                <SkeletonBlock width="46%" height="18px" />
                <SkeletonBlock width="66%" height="12px" />
                <SkeletonBlock width="52%" height="26px" />
                <SkeletonBlock width="100%" height="36px" />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="settings-card-group">
          {renderFormCard(4, 2)}
          {renderFormCard(variant === 'General' ? 3 : 2, variant === 'General' ? 3 : 2)}
        </div>
      )}
    </div>
  )
}

export function SearchResultsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div
      className="erp-skel-search-list"
      aria-busy="true"
      aria-label="Buscando coincidencias en el servidor"
      role="status"
    >
      <span className="sr-only">Buscando resultados en la base de datos...</span>
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="erp-skel-search-row">
          <SkeletonBlock width="32px" height="32px" />
          <div className="erp-skel-search-copy">
            <SkeletonBlock width={idx % 2 === 0 ? '48%' : '58%'} height="14px" />
            <SkeletonBlock width={idx % 2 === 0 ? '72%' : '62%'} height="11px" />
          </div>
          <SkeletonBlock width="76px" height="18px" />
        </div>
      ))}
    </div>
  )
}
