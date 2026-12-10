import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  History,
  Info,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react'
import { useToast } from './Toast'
import {
  analyzeCsvUtf8Locally,
  CSV_DELIMITER_OPTIONS,
  downloadCsvTemplateApi,
  downloadUtf8CsvText,
  executeCsvImportApi,
  fetchCsvImportHistoryApi,
  fetchCsvSchemasApi,
  previewCsvImportApi,
  readStrictUtf8CsvFile,
  type CsvConflictMode,
  type CsvDelimiterKey,
  type CsvImportEntityKey,
  type CsvImportExecuteResult,
  type CsvImportHistoryRecord,
  type CsvImportPreviewResult,
  type CsvImportSchema,
} from '../services/csvImportService'

export interface CsvImportWorkspaceProps {
  /** Si se define, preselecciona este tipo de registro al abrir */
  initialEntityKey?: CsvImportEntityKey
  /** Si es true, fija el tipo de registro (usado en accesos contextuales dentro de módulos) */
  lockEntitySelection?: boolean
  /** Callback al completarse una importación con al menos 1 registro creado/actualizado */
  onImportSuccess?: (result: CsvImportExecuteResult) => void | Promise<void>
  /** En modo modal, callback para cerrar el modal */
  onCloseModal?: () => void
  /** Si es modal o vista embebida en Configuración */
  variant?: 'center' | 'modal'
}

type PreviewFilterTab = 'all' | 'create' | 'update' | 'skip' | 'error'

function formatHistoryDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-MX', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export function CsvImportWorkspace({
  initialEntityKey,
  lockEntitySelection = false,
  onImportSuccess,
  onCloseModal,
  variant = 'center',
}: CsvImportWorkspaceProps) {
  const toast = useToast()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [schemas, setSchemas] = useState<CsvImportSchema[]>([])
  const [isLoadingSchemas, setIsLoadingSchemas] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [selectedEntityKey, setSelectedEntityKey] = useState<CsvImportEntityKey>(
    initialEntityKey || 'clients'
  )
  const [delimiter, setDelimiter] = useState<CsvDelimiterKey>('comma')
  const [conflictMode, setConflictMode] = useState<CsvConflictMode>('skip')

  const [fileName, setFileName] = useState('')
  const [fileSizeBytes, setFileSizeBytes] = useState(0)
  const [csvText, setCsvText] = useState('')
  const [fileReadError, setFileReadError] = useState('')
  const [isDragging, setIsDragging] = useState(false)

  const [customMapping, setCustomMapping] = useState<Record<string, string>>({})
  const [showColumnsDrawer, setShowColumnsDrawer] = useState(false)

  const [isPreviewing, setIsPreviewing] = useState(false)
  const [previewResult, setPreviewResult] = useState<CsvImportPreviewResult | null>(null)
  const [previewFilter, setPreviewFilter] = useState<PreviewFilterTab>('all')

  const [isExecuting, setIsExecuting] = useState(false)
  const [executeResult, setExecuteResult] = useState<CsvImportExecuteResult | null>(null)
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false)

  const [history, setHistory] = useState<CsvImportHistoryRecord[]>([])
  const [isLoadingHistory, setIsLoadingHistory] = useState(false)

  const loadSchemasAndHistory = useCallback(async () => {
    setIsLoadingSchemas(true)
    setLoadError('')
    try {
      const schemaRes = await fetchCsvSchemasApi()
      setSchemas(schemaRes.schemas)
      if (!initialEntityKey && schemaRes.schemas.length > 0) {
        const firstAllowed = schemaRes.schemas.find((s) => s.canImport) || schemaRes.schemas[0]
        setSelectedEntityKey((prev) =>
          schemaRes.schemas.some((s) => s.key === prev) ? prev : firstAllowed.key
        )
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo cargar el catálogo de importación CSV.'
      setLoadError(msg)
    } finally {
      setIsLoadingSchemas(false)
    }

    if (variant === 'center') {
      setIsLoadingHistory(true)
      try {
        const rows = await fetchCsvImportHistoryApi()
        setHistory(rows)
      } catch {
        setHistory([])
      } finally {
        setIsLoadingHistory(false)
      }
    }
  }, [initialEntityKey, variant])

  useEffect(() => {
    void loadSchemasAndHistory()
  }, [loadSchemasAndHistory])

  useEffect(() => {
    if (initialEntityKey) {
      setSelectedEntityKey(initialEntityKey)
    }
  }, [initialEntityKey])

  const activeSchema = useMemo(
    () => schemas.find((s) => s.key === selectedEntityKey) || schemas[0] || null,
    [schemas, selectedEntityKey]
  )

  useEffect(() => {
    if (activeSchema && !activeSchema.canUpsert && conflictMode === 'upsert') {
      setConflictMode('skip')
    }
  }, [activeSchema, conflictMode])

  const runPreview = useCallback(
    async (
      nextText: string,
      nextEntity: CsvImportEntityKey,
      nextDelimiter: CsvDelimiterKey,
      nextConflict: CsvConflictMode,
      nextMapping?: Record<string, string>,
      nextFileName?: string
    ) => {
      if (!nextText.trim()) return
      setIsPreviewing(true)
      setFileReadError('')
      try {
        const result = await previewCsvImportApi({
          entityKey: nextEntity,
          csvText: nextText,
          delimiter: nextDelimiter,
          conflictMode: nextConflict,
          columnMapping:
            nextMapping && Object.keys(nextMapping).length > 0 ? nextMapping : undefined,
          fileName: nextFileName || fileName || undefined,
        })
        setPreviewResult(result)
        setCustomMapping(result.detectedMapping)
        setPreviewFilter('all')
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo analizar el archivo CSV. Verifica formato UTF-8 y delimitador.'
        setPreviewResult(null)
        setFileReadError(msg)
      } finally {
        setIsPreviewing(false)
      }
    },
    [fileName]
  )

  const handleEntityChange = (nextKey: CsvImportEntityKey) => {
    setSelectedEntityKey(nextKey)
    setCustomMapping({})
    setExecuteResult(null)
    setPreviewResult(null)
    if (csvText) {
      const targetSchema = schemas.find((s) => s.key === nextKey)
      const nextConflict =
        targetSchema && !targetSchema.canUpsert && conflictMode === 'upsert' ? 'skip' : conflictMode
      setConflictMode(nextConflict)
      void runPreview(csvText, nextKey, delimiter, nextConflict, {}, fileName)
    }
  }

  const handleDelimiterChange = (nextDelimiter: CsvDelimiterKey) => {
    setDelimiter(nextDelimiter)
    setExecuteResult(null)
    if (csvText) {
      void runPreview(csvText, selectedEntityKey, nextDelimiter, conflictMode, {}, fileName)
    }
  }

  const handleConflictChange = (nextConflict: CsvConflictMode) => {
    setConflictMode(nextConflict)
    setExecuteResult(null)
    if (csvText) {
      void runPreview(
        csvText,
        selectedEntityKey,
        delimiter,
        nextConflict,
        customMapping,
        fileName
      )
    }
  }

  const handleFileSelected = async (file: File | null | undefined) => {
    if (!file) return
    setFileReadError('')
    setExecuteResult(null)
    setPreviewResult(null)

    const lower = file.name.toLowerCase()
    if (!lower.endsWith('.csv') && !lower.endsWith('.txt')) {
      setFileReadError('Solo se permiten archivos con extensión .csv (codificación UTF-8).')
      return
    }

    try {
      const decodedText = await readStrictUtf8CsvFile(file)
      setFileName(file.name)
      setFileSizeBytes(file.size)
      setCsvText(decodedText)
      setCustomMapping({})
      await runPreview(decodedText, selectedEntityKey, delimiter, conflictMode, {}, file.name)
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Archivo inválido. Se requiere un archivo CSV en codificación UTF-8.'
      setFileName(file.name)
      setFileSizeBytes(file.size)
      setCsvText('')
      setFileReadError(msg)
    }
  }

  const handleClearFile = () => {
    setFileName('')
    setFileSizeBytes(0)
    setCsvText('')
    setFileReadError('')
    setPreviewResult(null)
    setExecuteResult(null)
    setCustomMapping({})
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleDownloadTemplate = async () => {
    if (!activeSchema) return
    setIsDownloadingTemplate(true)
    try {
      const downloadedName = await downloadCsvTemplateApi(
        activeSchema.key,
        delimiter,
        activeSchema
      )
      toast.success(
        `Plantilla "${downloadedName}" descargada en formato UTF-8.`,
        'Plantilla CSV lista'
      )
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo generar la plantilla CSV UTF-8.'
      toast.error(msg, 'Error al descargar plantilla')
    } finally {
      setIsDownloadingTemplate(false)
    }
  }

  const handleExecuteImport = async () => {
    if (!activeSchema || !csvText) return
    if (!activeSchema.canImport) {
      toast.error(
        `Tu rol no cuenta con permiso de creación en ${activeSchema.moduleName} · ${activeSchema.sectionName}.`,
        'Acceso restringido'
      )
      return
    }

    setIsExecuting(true)
    setFileReadError('')
    try {
      const result = await executeCsvImportApi({
        entityKey: selectedEntityKey,
        csvText,
        delimiter,
        conflictMode,
        columnMapping: Object.keys(customMapping).length > 0 ? customMapping : undefined,
        fileName: fileName || `${selectedEntityKey}_import.csv`,
      })
      setExecuteResult(result)

      const affected = result.summary.created + result.summary.updated
      if (affected > 0) {
        toast.success(
          `${result.summary.created} creados, ${result.summary.updated} actualizados${
            result.summary.errors > 0 ? ` (${result.summary.errors} con error)` : ''
          }.`,
          'Importación CSV completada'
        )
        if (onImportSuccess) {
          await onImportSuccess(result)
        }
      } else if (result.summary.errors > 0) {
        toast.warning(
          `No se importaron registros. ${result.summary.errors} filas presentan errores.`,
          'Importación sin cambios'
        )
      } else {
        toast.info(
          `Todas las filas (${result.summary.skipped}) fueron omitidas por duplicidad.`,
          'Importación omitida'
        )
      }

      if (variant === 'center') {
        void fetchCsvImportHistoryApi()
          .then(setHistory)
          .catch(() => {})
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Ocurrió un error al ejecutar la importación CSV.'
      setFileReadError(msg)
      toast.error(msg, 'Error en importación CSV')
    } finally {
      setIsExecuting(false)
    }
  }

  const localAnalysis = useMemo(
    () => (csvText ? analyzeCsvUtf8Locally(csvText, delimiter) : null),
    [csvText, delimiter]
  )

  const filteredPreviewRows = useMemo(() => {
    if (!previewResult) return []
    if (previewFilter === 'all') return previewResult.rows
    return previewResult.rows.filter((r) => r.action === previewFilter)
  }, [previewResult, previewFilter])

  const executableCount = previewResult
    ? previewResult.summary.validNew + previewResult.summary.validUpdate
    : 0

  if (isLoadingSchemas) {
    return (
      <div className="csv-import-loading">
        <Loader2 size={20} className="spin" />
        <span>Cargando catálogos y plantillas UTF-8...</span>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="csv-import-error-box" role="alert">
        <AlertTriangle size={16} />
        <div>
          <strong>No se pudo inicializar el centro de importación CSV</strong>
          <p>{loadError}</p>
        </div>
        <button
          type="button"
          className="button button-secondary button-sm"
          onClick={() => void loadSchemasAndHistory()}
        >
          <RefreshCw size={13} /> Reintentar
        </button>
      </div>
    )
  }

  return (
    <div className={`csv-import-root ${variant === 'modal' ? 'is-modal-view' : ''}`}>
      {variant === 'center' && (
        <div className="settings-panel-heading">
          <div>
            <h2>Centro de importación CSV</h2>
            <p>
              Carga masiva de catálogos y registros operativos con vista previa, validación por fila y codificación obligatoria UTF-8.
            </p>
          </div>
          <span className="csv-utf8-spec-text">Codificación: UTF-8 obligatoria · Máx. 2,000 filas</span>
        </div>
      )}

      {/* Paso 1: Configuración de registro, plantilla, delimitador y codificación */}
      <section className="csv-import-card" aria-label="Configuración de archivo CSV">
        <div className="csv-import-card-head">
          <div>
            <h3>1. Registro a importar, plantilla y delimitador</h3>
            <p>
              Selecciona el catálogo destino, descarga su plantilla oficial y especifica el delimitador del archivo CSV UTF-8.
            </p>
          </div>
          {activeSchema && (
            <button
              type="button"
              className="button button-secondary"
              disabled={isDownloadingTemplate}
              onClick={() => void handleDownloadTemplate()}
            >
              {isDownloadingTemplate ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <Download size={14} />
              )}
              <span>Descargar plantilla CSV</span>
            </button>
          )}
        </div>

        <div className="csv-import-controls-grid">
          <div className="form-field">
            <label htmlFor="csv-entity-select">Registro a importar</label>
            <select
              id="csv-entity-select"
              value={selectedEntityKey}
              disabled={lockEntitySelection || isExecuting}
              onChange={(e) => handleEntityChange(e.target.value as CsvImportEntityKey)}
            >
              {schemas.map((schema) => (
                <option key={schema.key} value={schema.key}>
                  {String(schema.order).padStart(2, '0')}. {schema.label}
                  {!schema.canImport ? ' (Sin permiso de escritura)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="csv-delimiter-select">Delimitador del archivo</label>
            <select
              id="csv-delimiter-select"
              value={delimiter}
              disabled={isExecuting}
              onChange={(e) => handleDelimiterChange(e.target.value as CsvDelimiterKey)}
            >
              {CSV_DELIMITER_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="csv-conflict-select">Si el registro ya existe ({activeSchema?.conflictKeyLabel || 'clave'})</label>
            <select
              id="csv-conflict-select"
              value={conflictMode}
              disabled={isExecuting || !activeSchema?.canImport}
              onChange={(e) => handleConflictChange(e.target.value as CsvConflictMode)}
            >
              <option value="skip">Omitir existentes (solo crear nuevos)</option>
              <option value="upsert" disabled={!activeSchema?.canUpsert}>
                Actualizar existentes y crear nuevos{!activeSchema?.canUpsert ? ' (requiere permiso Editar)' : ''}
              </option>
            </select>
          </div>

          <div className="form-field">
            <label>Codificación de archivo</label>
            <div className="csv-utf8-fixed-field" aria-readonly="true">
              <ShieldCheck size={14} />
              <span>UTF-8 estándar (validación estricta)</span>
            </div>
          </div>
        </div>

        {activeSchema && (
          <div className="csv-schema-meta-bar">
            <div className="csv-schema-meta-copy">
              <Info size={14} />
              <span>
                <strong>{activeSchema.shortLabel}:</strong> {activeSchema.description}
              </span>
            </div>
            <button
              type="button"
              className="csv-schema-columns-toggle"
              onClick={() => setShowColumnsDrawer((prev) => !prev)}
            >
              <span>
                {showColumnsDrawer
                  ? 'Ocultar especificación de columnas'
                  : `Ver ${activeSchema.columns.length} columnas esperadas`}
              </span>
              {showColumnsDrawer ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </div>
        )}

        {activeSchema && !activeSchema.canImport && (
          <div className="csv-permission-warning" role="status">
            <Lock size={14} />
            <span>
              Tu rol actual ({activeSchema.accessLevel}) solo permite consultar{' '}
              <strong>
                {activeSchema.moduleName} · {activeSchema.sectionName}
              </strong>
              . Puedes descargar la plantilla y previsualizar archivos, pero un rol con permiso{' '}
              <code>Crear</code> o superior debe ejecutar la carga.
            </span>
          </div>
        )}

        {activeSchema && showColumnsDrawer && (
          <div className="csv-columns-drawer">
            <table className="csv-columns-table">
              <thead>
                <tr>
                  <th>COLUMNA (KEY / ALIAS)</th>
                  <th>CAMPO</th>
                  <th>TIPO</th>
                  <th>REQUERIDO</th>
                  <th>EJEMPLO</th>
                  <th>DESCRIPCIÓN</th>
                </tr>
              </thead>
              <tbody>
                {activeSchema.columns.map((col) => (
                  <tr key={col.key}>
                    <td className="mono">{col.key}</td>
                    <td>{col.label}</td>
                    <td className="mono">
                      {col.type === 'enum' && col.enumValues
                        ? col.enumValues.join(' | ')
                        : col.type}
                    </td>
                    <td>{col.required ? 'Sí' : 'Opcional'}</td>
                    <td className="mono">{col.example}</td>
                    <td>{col.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Paso 2: Carga de archivo UTF-8 */}
      <section className="csv-import-card" aria-label="Carga de archivo CSV UTF-8">
        <div className="csv-import-card-head">
          <div>
            <h3>2. Cargar archivo CSV (UTF-8)</h3>
            <p>
              Arrastra tu archivo o selecciónalo desde tu equipo. Los archivos en ANSI, Latin-1 o UTF-16 serán rechazados automáticamente para evitar pérdida de acentos y caracteres.
            </p>
          </div>
          {fileName && (
            <button
              type="button"
              className="button button-ghost button-sm"
              disabled={isExecuting}
              onClick={handleClearFile}
            >
              <X size={13} /> Quitar archivo
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.txt,text/csv"
          className="sr-only"
          aria-label="Seleccionar archivo CSV UTF-8"
          onChange={(e) => {
            const picked = e.target.files?.[0]
            void handleFileSelected(picked)
          }}
        />

        <div
          className={`csv-dropzone ${isDragging ? 'is-dragging' : ''} ${
            fileName && !fileReadError ? 'has-file' : ''
          }`}
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              fileInputRef.current?.click()
            }
          }}
          onDragOver={(e) => {
            e.preventDefault()
            setIsDragging(true)
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setIsDragging(false)
            const dropped = e.dataTransfer.files?.[0]
            void handleFileSelected(dropped)
          }}
        >
          <div className="csv-dropzone-icon">
            {isPreviewing ? (
              <Loader2 size={20} className="spin" />
            ) : fileName && !fileReadError ? (
              <FileSpreadsheet size={20} />
            ) : (
              <Upload size={20} />
            )}
          </div>
          <div className="csv-dropzone-copy">
            {fileName ? (
              <>
                <strong>{fileName}</strong>
                <span>
                  {fileSizeBytes > 0 ? `${(fileSizeBytes / 1024).toFixed(1)} KB · ` : ''}
                  Codificación validada: UTF-8 · Delimitador:{' '}
                  {CSV_DELIMITER_OPTIONS.find((d) => d.key === delimiter)?.label}
                </span>
              </>
            ) : (
              <>
                <strong>Haz clic para seleccionar un archivo CSV o suéltalo aquí</strong>
                <span>Solo archivos .csv en codificación UTF-8 · Hasta 5 MB y 2,000 filas por lote</span>
              </>
            )}
          </div>
          <span className="button button-secondary button-sm">
            {fileName ? 'Cambiar archivo' : 'Seleccionar CSV'}
          </span>
        </div>

        {csvText && localAnalysis && (
          <div className="csv-upload-analysis-bar" role="status">
            <div className="csv-upload-analysis-metrics">
              <div className="csv-upload-analysis-headline">
                <strong className="tabular-nums">
                  {localAnalysis.dataRecordsCount}{' '}
                  {localAnalysis.dataRecordsCount === 1 ? 'registro detectado' : 'registros detectados'}
                </strong>
                <span className="tabular-nums">
                  {localAnalysis.totalPhysicalLines}{' '}
                  {localAnalysis.totalPhysicalLines === 1 ? 'línea' : 'líneas'} en archivo ·{' '}
                  {localAnalysis.headerCount} columnas · UTF-8
                </span>
              </div>
              <div className="csv-upload-analysis-sub">
                {localAnalysis.unclosedQuotes ? (
                  <span className="is-warn">Se detectaron comillas sin cerrar en el archivo.</span>
                ) : localAnalysis.exceedsMaxRows ? (
                  <span className="is-warn">
                    Excede el límite de 2,000 registros por lote ({localAnalysis.dataRecordsCount} encontrados).
                  </span>
                ) : localAnalysis.dataRecordsCount === 0 ? (
                  <span className="is-warn">
                    El archivo solo tiene encabezados; agrega al menos una línea de datos para importar.
                  </span>
                ) : isPreviewing ? (
                  <span>Validando estructura, duplicados y referencias en servidor...</span>
                ) : previewResult ? (
                  <span className="tabular-nums">
                    {previewResult.summary.validNew} nuevos · {previewResult.summary.validUpdate} por actualizar ·{' '}
                    {previewResult.summary.skippedDuplicates} omitidos · {previewResult.summary.errorCount} con error
                  </span>
                ) : (
                  <span>Revisa el error inferior o cambia el delimitador para analizar nuevamente.</span>
                )}
              </div>
            </div>

            <div className="csv-upload-analysis-actions">
              <button
                type="button"
                className="button button-primary"
                disabled={
                  isPreviewing ||
                  isExecuting ||
                  !activeSchema?.canImport ||
                  localAnalysis.dataRecordsCount === 0 ||
                  localAnalysis.exceedsMaxRows ||
                  localAnalysis.unclosedQuotes ||
                  !previewResult ||
                  executableCount === 0
                }
                onClick={() => void handleExecuteImport()}
              >
                {isExecuting || isPreviewing ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Play size={14} />
                )}
                <span>
                  {isExecuting
                    ? 'Importando registros...'
                    : isPreviewing
                    ? 'Analizando registros...'
                    : previewResult && executableCount > 0
                    ? `Comenzar importación (${executableCount})`
                    : 'Comenzar importación'}
                </span>
              </button>
            </div>
          </div>
        )}

        {fileReadError && (
          <div className="csv-import-error-box" role="alert">
            <AlertTriangle size={16} />
            <div>
              <strong>Archivo rechazado o error de validación</strong>
              <p>{fileReadError}</p>
            </div>
          </div>
        )}
      </section>

      {/* Paso 3: Mapeo y vista previa */}
      {previewResult && activeSchema && (
        <section className="csv-import-card" aria-label="Vista previa y mapeo de columnas">
          <div className="csv-import-card-head">
            <div>
              <h3>3. Mapeo de columnas y vista previa</h3>
              <p>
                Revisa cómo se interpretó cada columna y verifica qué registros se crearán, actualizarán u omitirán antes de guardar en base de datos.
              </p>
            </div>
            <button
              type="button"
              className="button button-secondary button-sm"
              disabled={isPreviewing || isExecuting}
              onClick={() =>
                void runPreview(
                  csvText,
                  selectedEntityKey,
                  delimiter,
                  conflictMode,
                  customMapping,
                  fileName
                )
              }
            >
              {isPreviewing ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
              <span>Revalidar vista previa</span>
            </button>
          </div>

          <div className="csv-mapping-grid">
            {activeSchema.columns.map((col) => (
              <div key={col.key} className="csv-mapping-cell">
                <label htmlFor={`map-${col.key}`}>
                  <span>{col.label}</span>
                  {col.required && <em>*</em>}
                </label>
                <select
                  id={`map-${col.key}`}
                  value={customMapping[col.key] || ''}
                  disabled={isExecuting}
                  onChange={(e) => {
                    const val = e.target.value
                    setCustomMapping((prev) => ({
                      ...prev,
                      [col.key]: val,
                    }))
                  }}
                >
                  <option value="">— Sin asignar —</option>
                  {previewResult.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="csv-summary-strip">
            <div className="csv-summary-metric">
              <span>Total de filas</span>
              <strong className="tabular-nums">{previewResult.summary.totalRows}</strong>
            </div>
            <div className="csv-summary-metric is-create">
              <span>Nuevos por crear</span>
              <strong className="tabular-nums">{previewResult.summary.validNew}</strong>
            </div>
            <div className="csv-summary-metric is-update">
              <span>Por actualizar</span>
              <strong className="tabular-nums">{previewResult.summary.validUpdate}</strong>
            </div>
            <div className="csv-summary-metric is-skip">
              <span>Omitidos (duplicados)</span>
              <strong className="tabular-nums">{previewResult.summary.skippedDuplicates}</strong>
            </div>
            <div className="csv-summary-metric is-error">
              <span>Con errores</span>
              <strong className="tabular-nums">{previewResult.summary.errorCount}</strong>
            </div>
          </div>

          <div className="csv-preview-toolbar">
            <div className="csv-preview-filters" role="tablist" aria-label="Filtrar filas">
              {(
                [
                  { id: 'all', label: `Todas (${previewResult.rows.length})` },
                  { id: 'create', label: `Nuevos (${previewResult.summary.validNew})` },
                  { id: 'update', label: `Actualizar (${previewResult.summary.validUpdate})` },
                  { id: 'skip', label: `Omitidos (${previewResult.summary.skippedDuplicates})` },
                  { id: 'error', label: `Errores (${previewResult.summary.errorCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={previewFilter === tab.id}
                  className={previewFilter === tab.id ? 'is-active' : ''}
                  onClick={() => setPreviewFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="csv-execute-actions">
              {onCloseModal && (
                <button
                  type="button"
                  className="button button-ghost"
                  disabled={isExecuting}
                  onClick={onCloseModal}
                >
                  Cerrar
                </button>
              )}
              <button
                type="button"
                className="button button-primary"
                disabled={isExecuting || !activeSchema.canImport || executableCount === 0}
                onClick={() => void handleExecuteImport()}
              >
                {isExecuting ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
                <span>
                  {isExecuting
                    ? 'Importando registros...'
                    : `Comenzar importación (${executableCount} válidos)`}
                </span>
              </button>
            </div>
          </div>

          <div className="csv-preview-table-wrap">
            <table className="csv-preview-table">
              <thead>
                <tr>
                  <th style={{ width: '64px' }}>FILA</th>
                  <th style={{ width: '160px' }}>IDENTIFICADOR</th>
                  <th>REGISTRO</th>
                  <th style={{ width: '120px' }}>ACCIÓN</th>
                  <th>VALIDACIÓN Y DETALLE</th>
                </tr>
              </thead>
              <tbody>
                {filteredPreviewRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="csv-empty-cell">
                      No hay filas en esta categoría de vista previa.
                    </td>
                  </tr>
                ) : (
                  filteredPreviewRows.slice(0, 250).map((row) => (
                    <tr key={row.rowNumber} className={`csv-row-${row.action}`}>
                      <td className="mono tabular-nums">#{row.rowNumber}</td>
                      <td className="mono">{row.identifier || '—'}</td>
                      <td>{row.displayTitle || '—'}</td>
                      <td>
                        <span className={`csv-action-tag is-${row.action}`}>
                          {row.action === 'create'
                            ? 'Crear'
                            : row.action === 'update'
                            ? 'Actualizar'
                            : row.action === 'skip'
                            ? 'Omitir'
                            : 'Error'}
                        </span>
                      </td>
                      <td>
                        {row.errors.length > 0 ? (
                          <ul className="csv-row-errors">
                            {row.errors.map((err, idx) => (
                              <li key={idx}>{err}</li>
                            ))}
                          </ul>
                        ) : (
                          <span className="csv-row-ok">Listo para procesar en UTF-8</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            {filteredPreviewRows.length > 250 && (
              <div className="csv-preview-truncation-note">
                Mostrando las primeras 250 filas de {filteredPreviewRows.length} en la vista previa; la ejecución procesará el lote completo.
              </div>
            )}
          </div>
        </section>
      )}

      {/* Resultado de ejecución */}
      {executeResult && (
        <section className="csv-import-result-banner" role="status">
          <div className="csv-import-result-main">
            <CheckCircle2 size={18} />
            <div>
              <strong>
                Lote {executeResult.batchId} procesado ({executeResult.entityLabel})
              </strong>
              <p>
                {executeResult.summary.created} creados · {executeResult.summary.updated}{' '}
                actualizados · {executeResult.summary.skipped} omitidos ·{' '}
                {executeResult.summary.errors} con error (Codificación: {executeResult.encoding}).
              </p>
            </div>
          </div>
          {executeResult.errorCsvUtf8 && (
            <button
              type="button"
              className="button button-secondary button-sm"
              onClick={() =>
                downloadUtf8CsvText(
                  `errores_${executeResult.entityKey}_${executeResult.batchId}.csv`,
                  executeResult.errorCsvUtf8!
                )
              }
            >
              <Download size={13} /> Descargar filas con error (UTF-8)
            </button>
          )}
        </section>
      )}

      {/* Historial de importaciones (Centro de Importación en Configuración) */}
      {variant === 'center' && (
        <section className="csv-import-card" aria-label="Historial de importaciones CSV">
          <div className="csv-import-card-head">
            <div>
              <h3>
                <History size={15} style={{ verticalAlign: 'text-bottom', marginRight: '6px' }} />
                Historial reciente de importaciones CSV
              </h3>
              <p>Registro de auditoría de lotes ejecutados en esta organización.</p>
            </div>
            <button
              type="button"
              className="button button-ghost button-sm"
              disabled={isLoadingHistory}
              onClick={() =>
                void fetchCsvImportHistoryApi()
                  .then(setHistory)
                  .catch(() => {})
              }
            >
              <RefreshCw size={13} className={isLoadingHistory ? 'spin' : ''} /> Actualizar
            </button>
          </div>

          <div className="csv-preview-table-wrap">
            <table className="csv-preview-table">
              <thead>
                <tr>
                  <th style={{ width: '150px' }}>FECHA</th>
                  <th style={{ width: '160px' }}>USUARIO</th>
                  <th>RESUMEN DE LOTE</th>
                  <th style={{ width: '140px' }}>LOTE ID</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="csv-empty-cell">
                      Aún no se han ejecutado importaciones CSV en esta cuenta.
                    </td>
                  </tr>
                ) : (
                  history.map((item) => (
                    <tr key={item.id}>
                      <td className="tabular-nums">{formatHistoryDate(item.timestampIso)}</td>
                      <td>{item.actorName}</td>
                      <td>{item.summary}</td>
                      <td className="mono">{item.entityId || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}

export interface CsvImportModalProps {
  isOpen: boolean
  entityKey: CsvImportEntityKey
  onClose: () => void
  onImportSuccess?: (result: CsvImportExecuteResult) => void | Promise<void>
}

export function CsvImportModal({
  isOpen,
  entityKey,
  onClose,
  onImportSuccess,
}: CsvImportModalProps) {
  if (!isOpen) return null

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <section
        className="create-modal csv-import-modal-shell"
        role="dialog"
        aria-modal="true"
        aria-labelledby="csv-import-modal-title"
      >
        <div className="create-modal-heading">
          <div>
            <div className="panel-kicker">IMPORTACIÓN MASIVA · UTF-8</div>
            <h2 id="csv-import-modal-title">Importar registros desde CSV</h2>
            <p>
              Descarga la plantilla correspondiente, selecciona el delimitador y valida tus filas en codificación UTF-8 antes de importar.
            </p>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Cerrar ventana de importación CSV"
          >
            <X size={16} />
          </button>
        </div>

        <div className="csv-import-modal-body">
          <CsvImportWorkspace
            initialEntityKey={entityKey}
            lockEntitySelection={false}
            variant="modal"
            onCloseModal={onClose}
            onImportSuccess={onImportSuccess}
          />
        </div>
      </section>
    </div>
  )
}
