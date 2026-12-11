import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  Globe2,
  ImagePlus,
  KeyRound,
  Landmark,
  LockKeyhole,
  LogOut,
  Mail,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Usb,
  UserCheck,
} from 'lucide-react'
import CountryDropdown, { findCountry } from './CountryDropdown'
import { CountryFlag } from './CountryFlag'
import { PasswordStrengthMeter } from './PasswordStrengthMeter'
import { getCountryProfile } from '../data/countryLocalization'
import { useI18n } from '../i18n/I18nContext'
import { getDefaultTimezoneForCountry, getTimezonesForCountry } from '../i18n/timezones'
import type { RegionalSettings, SupportedLocale } from '../i18n/types'
import { DISPLAY_CURRENCY_OPTIONS, getRateSummaryLabel } from '../services/currencyService'
import {
  completeCompanyInstallation,
  fetchOrRegenerateMfaSetup,
  isFido2SupportedInBrowser,
  registerFido2Credential,
  saveInstallLocalization,
  startAccountInstallation,
  verifyInstallMfa,
  type AuthSession,
  type Fido2KeySummary,
  type MfaSetupPayload,
} from '../services/authService'
import { clearAllErpWorkspaceStorage } from '../utils/erpPersistence'

type InstallWizardStep = 1 | 2 | 3 | 4
type MfaEnrollmentMethod = 'totp' | 'fido2'

interface AccountSetupWizardProps {
  existingSession?: AuthSession | null
  passcodeRequired?: boolean
  canReturnToLogin?: boolean
  onBackToLogin?: () => void
  onLogout?: () => void
  onCompleted: (session: AuthSession) => void
}

function deriveInitialStep(session?: AuthSession | null): InstallWizardStep {
  if (!session) return 1
  if (session.user.mfaEnrolled === false) return 2
  const activeOrg =
    session.organizations.find((o) => o.id === session.activeOrganizationId) ||
    session.organizations[0]
  if (activeOrg && activeOrg.setupCompleted === false) return 3
  return 2
}

function slugifyCompanyName(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

const STEP_META: ReadonlyArray<{
  step: InstallWizardStep
  title: string
  subtitle: string
}> = [
  {
    step: 1,
    title: 'Cuenta administradora',
    subtitle: 'Acceso principal',
  },
  {
    step: 2,
    title: 'Vinculación 2FA',
    subtitle: 'TOTP o FIDO2',
  },
  {
    step: 3,
    title: 'País y moneda',
    subtitle: 'Base operativa',
  },
  {
    step: 4,
    title: 'Constitución fiscal',
    subtitle: 'Datos de empresa',
  },
]

export function CompanyBuildingLoader({
  companyName,
  reportingCurrency = 'MXN',
  isPreview = false,
  onClosePreview,
}: {
  companyName?: string
  reportingCurrency?: string
  isPreview?: boolean
  onClosePreview?: () => void
}) {
  return (
    <div
      className={`install-wizard-page${isPreview ? ' is-preview-overlay' : ''}`}
      onClick={isPreview ? onClosePreview : undefined}
    >
      <section
        className="install-building-card"
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label="Construyendo tu empresa"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="login-brand install-building-brand">
          <div className="brand-mark" aria-hidden="true">
            <span>A</span>
            <i />
          </div>
          <div className="brand-name">
            AES <span>Nexus</span>
          </div>
        </div>

        <div className="install-building-loader" aria-hidden="true">
          <div className="install-building-ring install-building-ring-outer" />
          <div className="install-building-ring install-building-ring-inner" />
          <div className="install-building-center-icon">
            <Building2 size={24} />
          </div>
        </div>

        <div className="install-building-copy">
          <h2>Construyendo tu empresa...</h2>
          <p>
            Configurando <strong>{companyName?.trim() || 'tu organización'}</strong>
            , sucursal matriz, moneda base ({reportingCurrency}) y parámetros fiscales.
          </p>
        </div>

        <div className="install-building-progress" aria-hidden="true">
          <div className="install-building-progress-bar" />
        </div>

        <div className="install-building-steps">
          <span>
            <ShieldCheck size={14} />
            Identidad fiscal y controles 2FA
          </span>
          <span>
            <Landmark size={14} />
            Sucursal matriz y moneda {reportingCurrency}
          </span>
        </div>

        {isPreview && onClosePreview && (
          <button
            type="button"
            className="button button-secondary install-building-preview-close"
            onClick={onClosePreview}
          >
            Cerrar vista previa
          </button>
        )}
      </section>
    </div>
  )
}

export function AccountSetupWizard({
  existingSession = null,
  passcodeRequired = false,
  canReturnToLogin = false,
  onBackToLogin,
  onLogout,
  onCompleted,
}: AccountSetupWizardProps) {
  const { regional, updateGeneralLocalization, updateRegional } = useI18n()

  const [step, setStep] = useState<InstallWizardStep>(() => deriveInitialStep(existingSession))
  const [activeSession, setActiveSession] = useState<AuthSession | null>(existingSession)
  const lastSyncedUserIdRef = useRef<string | null>(existingSession?.user.id ?? null)
  const [errorMessage, setErrorMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isBuildingCompany, setIsBuildingCompany] = useState(false)

  // Step 1 — Admin User
  const [fullName, setFullName] = useState(existingSession?.user.fullName || '')
  const [email, setEmail] = useState(existingSession?.user.email || '')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passcode, setPasscode] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  // Step 2 — 2FA Binding (TOTP QR or FIDO2 / Passkey)
  const [mfaMethod, setMfaMethod] = useState<MfaEnrollmentMethod>('totp')
  const [mfaSetup, setMfaSetup] = useState<MfaSetupPayload | null>(null)
  const [isLoadingQr, setIsLoadingQr] = useState(false)
  const [totpCode, setTotpCode] = useState('')
  const [copiedSecret, setCopiedSecret] = useState(false)
  const [fido2Label, setFido2Label] = useState('')
  const [fido2Attachment, setFido2Attachment] = useState<
    'any' | 'cross-platform' | 'platform'
  >('any')
  const [registeredFido2Key, setRegisteredFido2Key] = useState<Fido2KeySummary | null>(null)
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [copiedRecovery, setCopiedRecovery] = useState(false)
  const [recoverySavedConfirmed, setRecoverySavedConfirmed] = useState(false)
  const [mfaVerified, setMfaVerified] = useState(Boolean(existingSession?.user.mfaEnrolled))

  // Step 3 — Country & Primary Currency
  const [mainCountry, setMainCountry] = useState('MX')
  const [reportingCurrency, setReportingCurrency] = useState('MXN')
  const [language, setLanguage] = useState<SupportedLocale>('es-MX')
  const [timezone, setTimezone] = useState(() => getDefaultTimezoneForCountry('MX'))
  const [dateFormat, setDateFormat] = useState<RegionalSettings['dateFormat']>('DD/MM/YYYY')
  const [numberFormat, setNumberFormat] = useState<RegionalSettings['numberFormat']>('comma_dot')
  const [firstDayOfWeek, setFirstDayOfWeek] = useState<RegionalSettings['firstDayOfWeek']>('monday')

  // Step 4 — Company Constitution
  const [workspaceName, setWorkspaceName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [description, setDescription] = useState('')
  const [legalName, setLegalName] = useState('')
  const [rfc, setRfc] = useState('')
  const [taxRegime, setTaxRegime] = useState(() => getCountryProfile('MX').regimes[0]?.value || '')
  const [legalRep, setLegalRep] = useState(existingSession?.user.fullName || '')
  const [fiscalStreet, setFiscalStreet] = useState('')
  const [fiscalColony, setFiscalColony] = useState('')
  const [fiscalZip, setFiscalZip] = useState('')
  const [fiscalCity, setFiscalCity] = useState('')
  const [fiscalState, setFiscalState] = useState('')
  const [fiscalCountry, setFiscalCountry] = useState('México')
  const [primaryEmail, setPrimaryEmail] = useState(existingSession?.user.email || '')
  const [phone, setPhone] = useState('')
  const [website, setWebsite] = useState('')
  const [logoDataUrl, setLogoDataUrl] = useState('')
  const [logoFileName, setLogoFileName] = useState('')

  const fido2Supported = useMemo(() => isFido2SupportedInBrowser(), [])
  const countryProfile = useMemo(() => getCountryProfile(mainCountry), [mainCountry])
  const countryTimezones = useMemo(() => getTimezonesForCountry(mainCountry), [mainCountry])
  const taxValidation = useMemo(() => {
    if (!rfc.trim()) return null
    return countryProfile.taxId.validate(rfc)
  }, [countryProfile, rfc])

  const currencyOptions = useMemo(() => {
    const base = [...DISPLAY_CURRENCY_OPTIONS]
    if (!base.some((c) => c.code === countryProfile.defaultCurrency)) {
      const match = countryProfile.supportedCurrencies.find(
        (c) => c.code === countryProfile.defaultCurrency
      )
      if (match) {
        base.unshift({
          code: countryProfile.defaultCurrency,
          label: match.label,
          shortLabel: match.code,
          symbol: '$',
        })
      }
    }
    return base
  }, [countryProfile])

  const activeOrg = useMemo(
    () =>
      activeSession?.organizations.find((o) => o.id === activeSession.activeOrganizationId) ||
      activeSession?.organizations[0] ||
      null,
    [activeSession]
  )
  const orgNeedsSetup = activeOrg ? activeOrg.setupCompleted === false : false

  useEffect(() => {
    if (!existingSession) return
    const isNewUserSession = existingSession.user.id !== lastSyncedUserIdRef.current
    lastSyncedUserIdRef.current = existingSession.user.id

    setActiveSession(existingSession)
    if (existingSession.user.fullName) {
      setFullName((prev) => prev || existingSession.user.fullName)
      setLegalRep((prev) => prev || existingSession.user.fullName)
    }
    if (existingSession.user.email) {
      setEmail((prev) => prev || existingSession.user.email)
      setPrimaryEmail((prev) => prev || existingSession.user.email)
    }
    if (existingSession.user.mfaEnrolled) {
      setMfaVerified(true)
    }
    if (isNewUserSession) {
      setStep(deriveInitialStep(existingSession))
    }
  }, [existingSession])

  useEffect(() => {
    if (step !== 2 || mfaVerified || mfaSetup || !activeSession) return
    let cancelled = false
    setIsLoadingQr(true)
    setErrorMessage('')
    void fetchOrRegenerateMfaSetup(false, activeSession)
      .then((payload) => {
        if (!cancelled) {
          setMfaSetup(payload)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMessage(
            err instanceof Error ? err.message : 'No fue posible cargar el código QR 2FA.'
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingQr(false)
      })
    return () => {
      cancelled = true
    }
  }, [step, mfaVerified, mfaSetup, activeSession])

  const handleCountryChange = (nextCode: string) => {
    setMainCountry(nextCode)
    const nextProfile = getCountryProfile(nextCode)
    setReportingCurrency(nextProfile.defaultCurrency)
    setTimezone(getDefaultTimezoneForCountry(nextCode))
    const selectedCountryObj = findCountry(nextCode)
    setFiscalCountry(selectedCountryObj?.name || nextProfile.countryName)
    if (nextProfile.regimes.length > 0) {
      setTaxRegime(nextProfile.regimes[0].value)
    }
    if (nextCode === 'ES') {
      setNumberFormat('dot_comma')
    } else if (nextCode === 'US') {
      setDateFormat('MM/DD/YYYY')
      setNumberFormat('comma_dot')
      setFirstDayOfWeek('sunday')
    } else {
      setDateFormat('DD/MM/YYYY')
      setNumberFormat('comma_dot')
      setFirstDayOfWeek('monday')
    }
  }

  const handleCreateAdminSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmitting) return

    const trimmedName = fullName.trim()
    const trimmedEmail = email.trim().toLowerCase()

    if (trimmedName.length < 2) {
      setErrorMessage('Ingresa el nombre completo del usuario administrador.')
      return
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('Ingresa un correo electrónico corporativo válido.')
      return
    }
    if (password.length < 8) {
      setErrorMessage('La contraseña debe tener al menos 8 caracteres.')
      return
    }
    if (password !== confirmPassword) {
      setErrorMessage('Las contraseñas no coinciden.')
      return
    }
    if (passcodeRequired && !passcode.trim()) {
      setErrorMessage('Ingresa el código de inicialización requerido por el servidor.')
      return
    }

    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const { session, mfaSetup: initialQr } = await startAccountInstallation({
        fullName: trimmedName,
        email: trimmedEmail,
        password,
        passcode: passcodeRequired ? passcode.trim() : undefined,
      })

      clearAllErpWorkspaceStorage()
      lastSyncedUserIdRef.current = session.user.id
      setActiveSession(session)
      setMfaSetup(initialQr)
      setLegalRep((prev) => prev || trimmedName)
      setPrimaryEmail((prev) => prev || trimmedEmail)
      setStep(2)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No se pudo crear la cuenta administradora inicial.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleRegenerateQr = async () => {
    if (!activeSession || isLoadingQr || isSubmitting) return
    setIsLoadingQr(true)
    setErrorMessage('')
    try {
      const fresh = await fetchOrRegenerateMfaSetup(true, activeSession)
      setMfaSetup(fresh)
      setTotpCode('')
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'No se pudo regenerar la clave QR 2FA.'
      )
    } finally {
      setIsLoadingQr(false)
    }
  }

  const handleCopySecret = async () => {
    if (!mfaSetup?.manualSecret) return
    try {
      await navigator.clipboard.writeText(mfaSetup.manualSecret)
      setCopiedSecret(true)
      window.setTimeout(() => setCopiedSecret(false), 2000)
    } catch {
      // ignore clipboard errors
    }
  }

  const handleCopyRecoveryCodes = async () => {
    if (recoveryCodes.length === 0) return
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'))
      setCopiedRecovery(true)
      window.setTimeout(() => setCopiedRecovery(false), 2000)
    } catch {
      // ignore
    }
  }

  const handleVerifyMfaSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmitting || !activeSession) return

    const cleanCode = totpCode.trim().replace(/\s+/g, '')
    if (!/^\d{6}$/.test(cleanCode)) {
      setErrorMessage('Ingresa el código de 6 dígitos generado por tu app autenticadora.')
      return
    }

    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const res = await verifyInstallMfa(cleanCode, activeSession)
      if (res.verified) {
        setMfaVerified(true)
        setRecoveryCodes(res.recoveryCodes || [])
        setActiveSession((prev) =>
          prev
            ? {
                ...prev,
                user: { ...prev.user, mfaEnrolled: true },
              }
            : prev
        )
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'El código ingresado es incorrecto o ya expiró.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleRegisterFido2Submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmitting || !activeSession) return

    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const res = await registerFido2Credential(
        {
          label: fido2Label.trim() || undefined,
          authenticatorAttachment:
            fido2Attachment === 'any' ? undefined : fido2Attachment,
        },
        activeSession
      )
      if (res.verified) {
        setMfaVerified(true)
        setRegisteredFido2Key(res.credential)
        setRecoveryCodes(res.recoveryCodes || [])
        setActiveSession((prev) =>
          prev
            ? {
                ...prev,
                user: { ...prev.user, mfaEnrolled: true },
              }
            : prev
        )
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el registro de la llave FIDO2.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleLocalizationSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmitting || !activeSession) return

    setIsSubmitting(true)
    setErrorMessage('')
    try {
      await saveInstallLocalization(
        {
          mainCountry,
          reportingCurrency,
          language,
          timezone,
          dateFormat,
          numberFormat,
          firstDayOfWeek,
        },
        activeSession
      )

      updateGeneralLocalization(mainCountry, reportingCurrency)
      updateRegional({
        language,
        timezone,
        dateFormat,
        numberFormat,
        firstDayOfWeek,
        folioPrefixScheme: regional.folioPrefixScheme,
      })

      setStep(4)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar el país y la moneda principal.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleLogoUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Selecciona un archivo de imagen válido (PNG, JPG, WEBP o SVG).')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setErrorMessage('El logotipo no debe superar los 2 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoDataUrl(reader.result)
        setLogoFileName(file.name)
        setErrorMessage('')
      }
    }
    reader.readAsDataURL(file)
  }

  const handleCompleteCompanySubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmitting || !activeSession) return

    const cleanCommercial = workspaceName.trim()
    const cleanLegal = legalName.trim()
    const cleanSlug = (slug.trim() || slugifyCompanyName(cleanCommercial)).trim()
    const cleanRfc = rfc.trim().toUpperCase()
    const cleanEmail = primaryEmail.trim()

    if (cleanCommercial.length < 2) {
      setErrorMessage('Ingresa el nombre comercial de la empresa.')
      return
    }
    if (cleanSlug.length < 2) {
      setErrorMessage('Ingresa un identificador URL (slug) válido.')
      return
    }
    if (cleanLegal.length < 2) {
      setErrorMessage('Ingresa la razón social legal de constitución.')
      return
    }

    const rfcCheck = countryProfile.taxId.validate(cleanRfc)
    if (!rfcCheck.valid) {
      setErrorMessage(
        `${countryProfile.taxId.shortLabel}: ${rfcCheck.reason || 'Formato fiscal inválido.'}`
      )
      return
    }

    if (!taxRegime.trim()) {
      setErrorMessage('Selecciona o especifica el régimen fiscal aplicable.')
      return
    }
    if (legalRep.trim().length < 2) {
      setErrorMessage('Ingresa el nombre del representante legal.')
      return
    }
    if (!fiscalStreet.trim() || !fiscalZip.trim() || !fiscalCity.trim() || !fiscalState.trim()) {
      setErrorMessage('Completa todos los campos obligatorios del domicilio fiscal.')
      return
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage('Ingresa un correo de contacto institucional válido.')
      return
    }

    setIsSubmitting(true)
    setIsBuildingCompany(true)
    setErrorMessage('')
    try {
      const [completedSession] = await Promise.all([
        completeCompanyInstallation(
          {
            workspaceName: cleanCommercial,
            slug: cleanSlug,
            description: description.trim(),
            mainCountry,
            reportingCurrency,
            primaryEmail: cleanEmail,
            phone: phone.trim(),
            website: website.trim(),
            legalName: cleanLegal,
            rfc: cleanRfc,
            taxRegime: taxRegime.trim(),
            legalRep: legalRep.trim(),
            fiscalStreet: fiscalStreet.trim(),
            fiscalColony: fiscalColony.trim(),
            fiscalZip: fiscalZip.trim(),
            fiscalCity: fiscalCity.trim(),
            fiscalState: fiscalState.trim(),
            fiscalCountry: fiscalCountry.trim() || countryProfile.countryName,
            logoDataUrl: logoDataUrl || undefined,
            logoFileName: logoFileName || undefined,
            language,
            timezone,
            dateFormat,
            numberFormat,
            firstDayOfWeek,
          },
          activeSession
        ),
        new Promise((resolve) => window.setTimeout(resolve, 1100)),
      ])

      try {
        window.localStorage.setItem(
          'aes_nexus_settings_general',
          JSON.stringify({
            setupCompleted: true,
            workspaceName: cleanCommercial,
            slug: cleanSlug,
            description: description.trim(),
            mainCountry,
            reportingCurrency,
            primaryEmail: cleanEmail,
            phone: phone.trim(),
            website: website.trim(),
            avatarColor: '#456a61',
          })
        )
        window.localStorage.setItem(
          'aes_nexus_settings_org',
          JSON.stringify({
            legalName: cleanLegal,
            tradeName: cleanCommercial,
            rfc: cleanRfc,
            taxRegime: taxRegime.trim(),
            legalRep: legalRep.trim(),
            fiscalStreet: fiscalStreet.trim(),
            fiscalColony: fiscalColony.trim(),
            fiscalZip: fiscalZip.trim(),
            fiscalCity: fiscalCity.trim(),
            fiscalState: fiscalState.trim(),
            fiscalCountry: fiscalCountry.trim() || countryProfile.countryName,
            certificateStatus: 'none',
            logoDataUrl: logoDataUrl || '',
            logoFileName: logoFileName || '',
            branches: [
              {
                id: 'branch-matriz',
                name: `Matriz ${fiscalCity.trim() || cleanCommercial}`,
                type: 'Oficina Central / Matriz',
                city: fiscalCity.trim(),
                address: [fiscalStreet.trim(), fiscalColony.trim(), fiscalZip.trim()]
                  .filter(Boolean)
                  .join(', '),
                isMain: true,
              },
            ],
          })
        )
        window.localStorage.setItem(
          'aes_nexus_settings_regional',
          JSON.stringify({
            language,
            timezone,
            dateFormat,
            numberFormat,
            firstDayOfWeek,
          })
        )
        window.dispatchEvent(
          new CustomEvent('aes_nexus_org_changed', {
            detail: { logoDataUrl: logoDataUrl || '', workspaceName: cleanCommercial },
          })
        )
      } catch {
        // ignore storage quota
      }

      updateGeneralLocalization(mainCountry, reportingCurrency)
      updateRegional({
        language,
        timezone,
        dateFormat,
        numberFormat,
        firstDayOfWeek,
        folioPrefixScheme: regional.folioPrefixScheme,
      })

      onCompleted(completedSession)
    } catch (err) {
      setIsBuildingCompany(false)
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No fue posible registrar la constitución de la empresa.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isBuildingCompany) {
    return (
      <CompanyBuildingLoader
        companyName={workspaceName.trim() || legalName.trim()}
        reportingCurrency={reportingCurrency}
      />
    )
  }

  return (
    <div className="install-wizard-page">
      <div className="install-wizard-shell">
        <section className="install-wizard-main" aria-labelledby="install-wizard-title">
          <header className="install-wizard-header">
            <div className="install-wizard-header-top">
              <div className="login-brand" style={{ marginBottom: 0 }}>
                <div className="brand-mark" aria-hidden="true">
                  <span>A</span>
                  <i />
                </div>
                <div className="brand-name">
                  AES <span>Nexus</span>
                </div>
              </div>

              <div className="install-wizard-header-actions">
                {canReturnToLogin && step === 1 && !activeSession && onBackToLogin && (
                  <button
                    type="button"
                    className="button button-secondary install-wizard-ghost-btn"
                    onClick={onBackToLogin}
                  >
                    <ArrowLeft size={14} />
                    <span>Volver a iniciar sesión</span>
                  </button>
                )}
                {activeSession && onLogout && (
                  <button
                    type="button"
                    className="button button-secondary install-wizard-ghost-btn"
                    onClick={onLogout}
                  >
                    <LogOut size={14} />
                    <span>Cerrar sesión</span>
                  </button>
                )}
              </div>
            </div>

            <div className="install-wizard-title-row">
              <div className="eyebrow">
                <span className="eyebrow-line" />
                INSTALACIÓN Y CONSTITUCIÓN DE CUENTA
              </div>
              <h1 id="install-wizard-title">
                {step === 1 && 'Crear usuario administrador'}
                {step === 2 && 'Vincular verificación en dos pasos (2FA)'}
                {step === 3 && 'Seleccionar país y moneda principal'}
                {step === 4 && 'Constitución legal y fiscal de la empresa'}
              </h1>
              <p>
                {step === 1 &&
                  'Define las credenciales del administrador principal que operará esta nueva instancia empresarial.'}
                {step === 2 &&
                  'Vincula una aplicación autenticadora (QR TOTP) o una llave de seguridad FIDO2 / Passkey antes de continuar.'}
                {step === 3 &&
                  'Configura la jurisdicción operativa, moneda base de consolidación e idioma regional del ERP.'}
                {step === 4 &&
                  'Completa la identidad comercial, registro fiscal y domicilio matriz. Al finalizar accederás al Dashboard.'}
              </p>
            </div>

            <nav className="install-stepper" aria-label="Progreso de instalación">
              {STEP_META.map((item) => {
                const isDone =
                  item.step < step || (item.step === 2 && mfaVerified && step > 2)
                const isCurrent = item.step === step
                return (
                  <div
                    key={item.step}
                    className={`install-stepper-item${isCurrent ? ' is-current' : ''}${
                      isDone ? ' is-done' : ''
                    }`}
                  >
                    <span className="install-stepper-index" aria-hidden="true">
                      {isDone ? <Check size={13} /> : item.step}
                    </span>
                    <div className="install-stepper-text">
                      <strong>{item.title}</strong>
                      <span>{item.subtitle}</span>
                    </div>
                  </div>
                )
              })}
            </nav>
          </header>

          {errorMessage && (
            <div className="login-error-banner" role="alert">
              <AlertCircle size={15} />
              <span>{errorMessage}</span>
            </div>
          )}

          {step === 1 && (
            <form className="install-wizard-form" onSubmit={handleCreateAdminSubmit} noValidate>
              <div className="install-form-grid">
                <label className="login-field install-field-span-2">
                  <span>Nombre completo del administrador *</span>
                  <div className="login-input-wrap">
                    <UserCheck size={15} className="login-input-icon" aria-hidden="true" />
                    <input
                      type="text"
                      name="fullName"
                      autoComplete="name"
                      placeholder="Ej. Valeria Navarro Ríos"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      required
                      disabled={isSubmitting}
                      autoFocus
                    />
                  </div>
                </label>

                <label className="login-field install-field-span-2">
                  <span>Correo electrónico corporativo *</span>
                  <div className="login-input-wrap">
                    <Mail size={15} className="login-input-icon" aria-hidden="true" />
                    <input
                      type="email"
                      name="email"
                      autoComplete="email"
                      placeholder="admin@miempresa.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      disabled={isSubmitting}
                    />
                  </div>
                </label>

                <label className="login-field">
                  <span>Contraseña *</span>
                  <div className="login-input-wrap">
                    <KeyRound size={15} className="login-input-icon" aria-hidden="true" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      autoComplete="new-password"
                      placeholder="Mínimo 8 caracteres"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      disabled={isSubmitting}
                    />
                    <button
                      type="button"
                      className="login-visibility-btn"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </label>

                <label className="login-field">
                  <span>Confirmar contraseña *</span>
                  <div className="login-input-wrap">
                    <LockKeyhole size={15} className="login-input-icon" aria-hidden="true" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="confirmPassword"
                      autoComplete="new-password"
                      placeholder="Repite tu contraseña"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      disabled={isSubmitting}
                    />
                  </div>
                </label>

                <PasswordStrengthMeter password={password} className="install-field-span-2" />

                {passcodeRequired && (
                  <label className="login-field install-field-span-2">
                    <span>Código de inicialización del servidor *</span>
                    <div className="login-input-wrap">
                      <ShieldCheck size={15} className="login-input-icon" aria-hidden="true" />
                      <input
                        type="password"
                        name="passcode"
                        autoComplete="one-time-code"
                        placeholder="Ingresa el código autorizado"
                        value={passcode}
                        onChange={(e) => setPasscode(e.target.value)}
                        required
                        disabled={isSubmitting}
                      />
                    </div>
                  </label>
                )}
              </div>

              <div className="install-wizard-actions">
                <button
                  type="submit"
                  className="button button-primary install-wizard-next-btn"
                  disabled={isSubmitting}
                >
                  <span>
                    {isSubmitting
                      ? 'Creando cuenta administradora...'
                      : 'Crear cuenta y configurar 2FA'}
                  </span>
                  <ArrowRight size={15} />
                </button>
              </div>
            </form>
          )}

          {step === 2 && (
            <div className="install-mfa-step">
              {mfaVerified && recoveryCodes.length === 0 ? (
                <div className="install-mfa-verified-box">
                  <CheckCircle2 size={20} />
                  <div>
                    <strong>Segundo factor 2FA ya vinculado</strong>
                    <p>
                      {orgNeedsSetup
                        ? 'Tu cuenta administradora ya cuenta con verificación en dos pasos activa. Continúa con la selección de país y moneda principal.'
                        : 'Tu cuenta administradora ya cuenta con verificación en dos pasos activa. Ya puedes ingresar al Dashboard.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => {
                      setErrorMessage('')
                      if (orgNeedsSetup) {
                        setStep(3)
                      } else if (activeSession) {
                        onCompleted({
                          ...activeSession,
                          requiresOnboarding: false,
                          user: { ...activeSession.user, mfaEnrolled: true },
                        })
                      }
                    }}
                  >
                    <span>{orgNeedsSetup ? 'Continuar al paso 3' : 'Ir al Dashboard'}</span>
                    <ArrowRight size={15} />
                  </button>
                </div>
              ) : mfaVerified && recoveryCodes.length > 0 ? (
                <div className="install-recovery-panel">
                  <div className="install-mfa-verified-banner">
                    <CheckCircle2 size={18} />
                    <div>
                      <strong>
                        {registeredFido2Key
                          ? `Llave FIDO2 "${registeredFido2Key.label}" vinculada correctamente`
                          : 'Autenticador 2FA vinculado correctamente'}
                      </strong>
                      <span>
                        Guarda estos 6 códigos de respaldo de un solo uso. Podrás utilizarlos si
                        alguna vez pierdes acceso a tu dispositivo o llave de seguridad.
                      </span>
                    </div>
                  </div>

                  <div className="install-recovery-grid">
                    {recoveryCodes.map((code) => (
                      <code key={code} className="install-recovery-code">
                        {code}
                      </code>
                    ))}
                  </div>

                  <div className="install-recovery-toolbar">
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => void handleCopyRecoveryCodes()}
                    >
                      {copiedRecovery ? <Check size={14} /> : <Copy size={14} />}
                      <span>
                        {copiedRecovery ? 'Códigos copiados' : 'Copiar códigos de respaldo'}
                      </span>
                    </button>
                  </div>

                  <label className="install-recovery-confirm">
                    <input
                      type="checkbox"
                      checked={recoverySavedConfirmed}
                      onChange={(e) => setRecoverySavedConfirmed(e.target.checked)}
                    />
                    <span>
                      Confirmo que resguardé mis códigos de recuperación en un lugar seguro.
                    </span>
                  </label>

                  <div className="install-wizard-actions">
                    <button
                      type="button"
                      className="button button-primary install-wizard-next-btn"
                      disabled={!recoverySavedConfirmed}
                      onClick={() => {
                        setErrorMessage('')
                        if (orgNeedsSetup) {
                          setStep(3)
                        } else if (activeSession) {
                          onCompleted({
                            ...activeSession,
                            requiresOnboarding: false,
                            user: { ...activeSession.user, mfaEnrolled: true },
                          })
                        }
                      }}
                    >
                      <span>
                        {orgNeedsSetup
                          ? 'Continuar a país y moneda'
                          : 'Finalizar e ir al Dashboard'}
                      </span>
                      <ArrowRight size={15} />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="install-mfa-method-wrap">
                  <div className="install-mfa-method-tabs" role="tablist" aria-label="Método 2FA">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mfaMethod === 'totp'}
                      className={`install-mfa-method-tab${
                        mfaMethod === 'totp' ? ' is-active' : ''
                      }`}
                      onClick={() => {
                        setErrorMessage('')
                        setMfaMethod('totp')
                      }}
                    >
                      <QrCode size={15} />
                      <div>
                        <strong>App Autenticadora (QR)</strong>
                        <span>Google / Microsoft Authenticator</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={mfaMethod === 'fido2'}
                      className={`install-mfa-method-tab${
                        mfaMethod === 'fido2' ? ' is-active' : ''
                      }`}
                      onClick={() => {
                        setErrorMessage('')
                        setMfaMethod('fido2')
                      }}
                    >
                      <Fingerprint size={15} />
                      <div>
                        <strong>Llave FIDO2 / Passkey</strong>
                        <span>YubiKey, Windows Hello, Touch ID</span>
                      </div>
                    </button>
                  </div>

                  {mfaMethod === 'totp' ? (
                    <form className="install-mfa-grid" onSubmit={handleVerifyMfaSubmit} noValidate>
                      <div className="install-qr-box">
                        <div className="install-qr-frame">
                          {isLoadingQr || !mfaSetup?.qrDataUrl ? (
                            <div className="install-qr-loading">
                              <QrCode size={28} />
                              <span>Generando código QR...</span>
                            </div>
                          ) : (
                            <img
                              src={mfaSetup.qrDataUrl}
                              alt="Código QR para autenticación 2FA"
                              width={184}
                              height={184}
                            />
                          )}
                        </div>
                        <button
                          type="button"
                          className="button button-secondary install-qr-refresh-btn"
                          onClick={() => void handleRegenerateQr()}
                          disabled={isLoadingQr || isSubmitting}
                        >
                          <RefreshCw size={13} />
                          <span>Regenerar QR</span>
                        </button>
                      </div>

                      <div className="install-mfa-instructions">
                        <div className="install-mfa-block">
                          <strong>1. Escanea en tu app autenticadora</strong>
                          <p>
                            Abre Google Authenticator, Microsoft Authenticator, 1Password o Authy y
                            escanea el código QR.
                          </p>
                        </div>

                        <div className="install-mfa-block">
                          <strong>Clave manual Base32</strong>
                          <div className="install-secret-row">
                            <code>{mfaSetup?.manualSecret || 'Cargando...'}</code>
                            <button
                              type="button"
                              className="button button-secondary"
                              onClick={() => void handleCopySecret()}
                              disabled={!mfaSetup?.manualSecret}
                            >
                              {copiedSecret ? <Check size={13} /> : <Copy size={13} />}
                              <span>{copiedSecret ? 'Copiado' : 'Copiar'}</span>
                            </button>
                          </div>
                        </div>

                        <label className="login-field">
                          <span>2. Código de verificación (6 dígitos) *</span>
                          <div className="login-input-wrap">
                            <ShieldCheck size={15} className="login-input-icon" aria-hidden="true" />
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              maxLength={6}
                              autoComplete="one-time-code"
                              placeholder="000000"
                              value={totpCode}
                              onChange={(e) =>
                                setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              disabled={isSubmitting || isLoadingQr}
                              autoFocus
                              className="install-totp-input"
                            />
                          </div>
                        </label>

                        <div className="install-wizard-actions">
                          <button
                            type="submit"
                            className="button button-primary install-wizard-next-btn"
                            disabled={isSubmitting || isLoadingQr || totpCode.length !== 6}
                          >
                            <span>
                              {isSubmitting ? 'Validando código...' : 'Verificar y vincular 2FA'}
                            </span>
                            <ArrowRight size={15} />
                          </button>
                        </div>
                      </div>
                    </form>
                  ) : (
                    <form
                      className="install-fido2-card"
                      onSubmit={handleRegisterFido2Submit}
                      noValidate
                    >
                      <div className="install-fido2-hero">
                        <div className="install-fido2-icon">
                          <Usb size={20} />
                        </div>
                        <div>
                          <strong>Vinculación criptográfica FIDO2 / WebAuthn</strong>
                          <p>
                            Registra una llave física USB/NFC (YubiKey, SoloKey, Titan) o un
                            autenticador biométrico del sistema (Windows Hello, Touch ID, Face ID).
                          </p>
                        </div>
                      </div>

                      {!fido2Supported && (
                        <div className="login-info-banner" role="status">
                          <AlertCircle size={15} />
                          <span>
                            El navegador actual no reporta soporte WebAuthn/HTTPS en este entorno.
                            Puedes intentar en una ventana segura o usar la pestaña App
                            Autenticadora (QR).
                          </span>
                        </div>
                      )}

                      <div className="install-form-grid">
                        <label className="login-field">
                          <span>Nombre de la llave o dispositivo</span>
                          <input
                            className="install-plain-input"
                            type="text"
                            placeholder="Ej. YubiKey Oficina o MacBook Touch ID"
                            value={fido2Label}
                            onChange={(e) => setFido2Label(e.target.value)}
                            maxLength={80}
                            disabled={isSubmitting}
                          />
                        </label>

                        <label className="login-field">
                          <span>Tipo de autenticador preferido</span>
                          <select
                            className="install-select"
                            value={fido2Attachment}
                            onChange={(e) =>
                              setFido2Attachment(
                                e.target.value as 'any' | 'cross-platform' | 'platform'
                              )
                            }
                            disabled={isSubmitting}
                          >
                            <option value="any">Cualquiera (Llave USB, NFC o Passkey)</option>
                            <option value="cross-platform">
                              Llave de seguridad externa (USB / NFC)
                            </option>
                            <option value="platform">
                              Dispositivo actual (Windows Hello / Touch ID)
                            </option>
                          </select>
                        </label>
                      </div>

                      <div className="install-wizard-actions">
                        <button
                          type="submit"
                          className="button button-primary install-wizard-next-btn"
                          disabled={isSubmitting || !fido2Supported}
                        >
                          <Fingerprint size={15} />
                          <span>
                            {isSubmitting
                              ? 'Esperando llave FIDO2...'
                              : 'Registrar llave FIDO2 / Passkey'}
                          </span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <form className="install-wizard-form" onSubmit={handleLocalizationSubmit} noValidate>
              <div className="install-form-grid">
                <div className="login-field">
                  <span>País principal de operación *</span>
                  <CountryDropdown
                    id="install-main-country"
                    value={mainCountry}
                    onChange={handleCountryChange}
                    disabled={isSubmitting}
                  />
                </div>

                <label className="login-field">
                  <span>Moneda principal del sistema *</span>
                  <select
                    className="install-select"
                    value={reportingCurrency}
                    onChange={(e) => setReportingCurrency(e.target.value)}
                    disabled={isSubmitting}
                  >
                    {currencyOptions.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="login-field">
                  <span>Idioma predeterminado</span>
                  <select
                    className="install-select"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as SupportedLocale)}
                    disabled={isSubmitting}
                  >
                    <option value="es-MX">Español (México / LATAM)</option>
                    <option value="es-ES">Español (España)</option>
                    <option value="en-US">English (US)</option>
                    <option value="pt-BR">Português (Brasil)</option>
                  </select>
                </label>

                <label className="login-field">
                  <span>Zona horaria</span>
                  <select
                    className="install-select"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    disabled={isSubmitting}
                  >
                    {countryTimezones.map((tz) => (
                      <option key={tz.id} value={tz.id}>
                        {tz.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="login-field">
                  <span>Formato de fecha</span>
                  <select
                    className="install-select"
                    value={dateFormat}
                    onChange={(e) =>
                      setDateFormat(e.target.value as RegionalSettings['dateFormat'])
                    }
                    disabled={isSubmitting}
                  >
                    <option value="DD/MM/YYYY">DD/MM/YYYY (15/11/2026)</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY (11/15/2026)</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD (2026-11-15)</option>
                  </select>
                </label>

                <label className="login-field">
                  <span>Separador numérico y moneda</span>
                  <select
                    className="install-select"
                    value={numberFormat}
                    onChange={(e) =>
                      setNumberFormat(e.target.value as RegionalSettings['numberFormat'])
                    }
                    disabled={isSubmitting}
                  >
                    <option value="comma_dot">1,250.00 (Coma miles / Punto decimal)</option>
                    <option value="dot_comma">1.250,00 (Punto miles / Coma decimal)</option>
                  </select>
                </label>
              </div>

              <div className="install-country-preview">
                <div className="install-country-preview-head">
                  <CountryFlag
                    code={mainCountry}
                    style={{ width: 22, height: 15, borderRadius: 2, flexShrink: 0 }}
                  />
                  <div>
                    <strong>Perfil fiscal y bancario detectado: {countryProfile.countryName}</strong>
                    <span>{getRateSummaryLabel(reportingCurrency)}</span>
                  </div>
                </div>
                <div className="install-country-preview-grid">
                  <div>
                    <span>Autoridad / ID Fiscal</span>
                    <strong>
                      {countryProfile.taxId.authority} · {countryProfile.taxId.shortLabel}
                    </strong>
                  </div>
                  <div>
                    <span>Impuesto estándar</span>
                    <strong>
                      {countryProfile.vat.label} ({countryProfile.vat.standardRatePct}%)
                    </strong>
                  </div>
                  <div>
                    <span>Comprobante fiscal</span>
                    <strong>{countryProfile.fiscalDoc.documentShort}</strong>
                  </div>
                  <div>
                    <span>Red de pagos / Ruteo</span>
                    <strong>
                      {countryProfile.bank.networkName} ({countryProfile.bank.routingShortLabel})
                    </strong>
                  </div>
                </div>
              </div>

              <div className="install-wizard-actions">
                <button
                  type="submit"
                  className="button button-primary install-wizard-next-btn"
                  disabled={isSubmitting}
                >
                  <span>
                    {isSubmitting
                      ? 'Guardando configuración regional...'
                      : 'Continuar a constitución de empresa'}
                  </span>
                  <ArrowRight size={15} />
                </button>
              </div>
            </form>
          )}

          {step === 4 && (
            <form className="install-wizard-form" onSubmit={handleCompleteCompanySubmit} noValidate>
              <div className="install-section-group">
                <div className="install-section-label">
                  <Building2 size={14} />
                  <span>Identidad comercial y logotipo</span>
                </div>

                <div className="install-form-grid">
                  <label className="login-field">
                    <span>Nombre comercial / Espacio de trabajo *</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder="Ej. Grupo Industrial del Norte"
                      value={workspaceName}
                      onChange={(e) => {
                        const val = e.target.value
                        setWorkspaceName(val)
                        if (!slugTouched) {
                          setSlug(slugifyCompanyName(val))
                        }
                      }}
                      required
                      disabled={isSubmitting}
                      autoFocus
                    />
                  </label>

                  <label className="login-field">
                    <span>Identificador URL (Slug) *</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder="grupo-industrial-norte"
                      value={slug}
                      onChange={(e) => {
                        setSlugTouched(true)
                        setSlug(slugifyCompanyName(e.target.value))
                      }}
                      required
                      disabled={isSubmitting}
                    />
                  </label>

                  <label className="login-field install-field-span-2">
                    <span>Giro o descripción operativa (opcional)</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder="Distribución omnicanal, manufactura y servicios B2B"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      disabled={isSubmitting}
                    />
                  </label>

                  <div className="install-logo-row install-field-span-2">
                    <div className="install-logo-preview">
                      {logoDataUrl ? (
                        <img src={logoDataUrl} alt="Vista previa del logotipo" />
                      ) : (
                        <span>
                          {workspaceName
                            .trim()
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((p) => p[0]?.toUpperCase() || '')
                            .join('') || 'EMP'}
                        </span>
                      )}
                    </div>
                    <div className="install-logo-controls">
                      <strong>Logotipo corporativo (opcional)</strong>
                      <span>PNG, JPG, WEBP o SVG · Máx. 2 MB</span>
                      <div className="install-logo-buttons">
                        <label className="button button-secondary install-upload-btn">
                          <ImagePlus size={14} />
                          <span>{logoDataUrl ? 'Cambiar logotipo' : 'Subir logotipo'}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/svg+xml"
                            onChange={handleLogoUpload}
                            hidden
                          />
                        </label>
                        {logoDataUrl && (
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => {
                              setLogoDataUrl('')
                              setLogoFileName('')
                            }}
                          >
                            <Trash2 size={14} />
                            <span>Quitar</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="install-section-group">
                <div className="install-section-label">
                  <Landmark size={14} />
                  <span>Datos legales y fiscales ({countryProfile.countryName})</span>
                </div>

                <div className="install-form-grid">
                  <label className="login-field install-field-span-2">
                    <span>Razón social de constitución *</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder="Ej. Grupo Industrial del Norte S.A. de C.V."
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      required
                      disabled={isSubmitting}
                    />
                  </label>

                  <label className="login-field">
                    <span>{countryProfile.taxId.label} *</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder={countryProfile.taxId.placeholder}
                      value={rfc}
                      onChange={(e) => setRfc(e.target.value.toUpperCase())}
                      required
                      disabled={isSubmitting}
                    />
                    {taxValidation && (
                      <small
                        className={`install-field-hint${
                          taxValidation.valid ? ' is-valid' : ' is-invalid'
                        }`}
                      >
                        {taxValidation.valid
                          ? `Formato válido (${taxValidation.kindLabel})`
                          : taxValidation.reason}
                      </small>
                    )}
                  </label>

                  <label className="login-field">
                    <span>Régimen fiscal *</span>
                    <select
                      className="install-select"
                      value={taxRegime}
                      onChange={(e) => setTaxRegime(e.target.value)}
                      disabled={isSubmitting}
                    >
                      {countryProfile.regimes.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="login-field install-field-span-2">
                    <span>Representante legal *</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder="Nombre completo del representante autorizado"
                      value={legalRep}
                      onChange={(e) => setLegalRep(e.target.value)}
                      required
                      disabled={isSubmitting}
                    />
                  </label>
                </div>
              </div>

              <div className="install-section-group">
                <div className="install-section-label">
                  <Globe2 size={14} />
                  <span>Domicilio matriz y contacto institucional</span>
                </div>

                <div className="install-form-grid">
                  <label className="login-field install-field-span-2">
                    <span>Calle y número *</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder={countryProfile.territory.streetPlaceholder}
                      value={fiscalStreet}
                      onChange={(e) => setFiscalStreet(e.target.value)}
                      required
                      disabled={isSubmitting}
                    />
                  </label>

                  <label className="login-field">
                    <span>{countryProfile.territory.districtLabel}</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder={countryProfile.territory.districtPlaceholder}
                      value={fiscalColony}
                      onChange={(e) => setFiscalColony(e.target.value)}
                      disabled={isSubmitting}
                    />
                  </label>

                  <label className="login-field">
                    <span>{countryProfile.territory.postalLabel} *</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder={countryProfile.territory.postalPlaceholder}
                      value={fiscalZip}
                      onChange={(e) => setFiscalZip(e.target.value)}
                      required
                      disabled={isSubmitting}
                    />
                  </label>

                  <label className="login-field">
                    <span>Ciudad / Municipio *</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder={countryProfile.territory.cityPlaceholder}
                      value={fiscalCity}
                      onChange={(e) => setFiscalCity(e.target.value)}
                      required
                      disabled={isSubmitting}
                    />
                  </label>

                  <label className="login-field">
                    <span>{countryProfile.territory.stateLabel} *</span>
                    <input
                      className="install-plain-input"
                      type="text"
                      placeholder={countryProfile.territory.statePlaceholder}
                      value={fiscalState}
                      onChange={(e) => setFiscalState(e.target.value)}
                      required
                      disabled={isSubmitting}
                    />
                  </label>

                  <label className="login-field">
                    <span>Correo institucional *</span>
                    <input
                      className="install-plain-input"
                      type="email"
                      placeholder="contacto@miempresa.com"
                      value={primaryEmail}
                      onChange={(e) => setPrimaryEmail(e.target.value)}
                      required
                      disabled={isSubmitting}
                    />
                  </label>

                  <label className="login-field">
                    <span>Teléfono corporativo</span>
                    <input
                      className="install-plain-input"
                      type="tel"
                      placeholder="+52 55 4000 1200"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      disabled={isSubmitting}
                    />
                  </label>

                  <label className="login-field install-field-span-2">
                    <span>Sitio web (opcional)</span>
                    <input
                      className="install-plain-input"
                      type="url"
                      placeholder="https://miempresa.com"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      disabled={isSubmitting}
                    />
                  </label>
                </div>
              </div>

              <div className="install-wizard-actions split">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    setErrorMessage('')
                    setStep(3)
                  }}
                  disabled={isSubmitting}
                >
                  <ArrowLeft size={14} />
                  <span>Cambiar país o moneda</span>
                </button>
                <button
                  type="submit"
                  className="button button-primary install-wizard-next-btn"
                  disabled={isSubmitting}
                >
                  <span>
                    {isSubmitting
                      ? 'Constituyendo empresa...'
                      : 'Completar constitución y entrar al Dashboard'}
                  </span>
                  <ArrowRight size={15} />
                </button>
              </div>
            </form>
          )}
        </section>

        <aside className="install-wizard-aside" aria-label="Resumen de instalación">
          <div>
            <span className="login-aside-kicker">EXPEDIENTE DE ALTA EMPRESARIAL</span>
            <h2>Estado de la nueva cuenta</h2>
            <p>
              El acceso al panel operativo permanecerá bloqueado hasta verificar la seguridad 2FA y
              registrar la constitución legal de la empresa.
            </p>
          </div>

          <div className="install-summary-list">
            <div className={`install-summary-item${activeSession ? ' is-done' : ''}`}>
              <div className="install-summary-icon">
                <UserCheck size={15} />
              </div>
              <div>
                <strong>Administrador principal</strong>
                <span>
                  {fullName.trim() || activeSession?.user.fullName || 'Pendiente de registro'}
                  {(email.trim() || activeSession?.user.email) &&
                    ` · ${email.trim() || activeSession?.user.email}`}
                </span>
              </div>
            </div>

            <div className={`install-summary-item${mfaVerified ? ' is-done' : ''}`}>
              <div className="install-summary-icon">
                <ShieldCheck size={15} />
              </div>
              <div>
                <strong>Protección 2FA (TOTP / FIDO2)</strong>
                <span>
                  {mfaVerified
                    ? registeredFido2Key
                      ? `FIDO2 vinculado (${registeredFido2Key.label})`
                      : 'Autenticador 2FA verificado activamente'
                    : mfaMethod === 'fido2'
                    ? 'Pendiente de registrar llave FIDO2 / Passkey'
                    : 'Pendiente de escaneo QR y código de 6 dígitos'}
                </span>
              </div>
            </div>

            <div className={`install-summary-item${step >= 4 ? ' is-done' : ''}`}>
              <div className="install-summary-icon">
                <Globe2 size={15} />
              </div>
              <div>
                <strong>País y moneda principal</strong>
                <span>
                  {countryProfile.countryName} · {reportingCurrency}
                </span>
              </div>
            </div>

            <div className="install-summary-item">
              <div className="install-summary-icon">
                <Building2 size={15} />
              </div>
              <div>
                <strong>Empresa constituida</strong>
                <span>
                  {legalName.trim() || workspaceName.trim() || 'Por definir en el paso 4'}
                  {rfc.trim() ? ` · ${rfc.trim().toUpperCase()}` : ''}
                </span>
              </div>
            </div>
          </div>

          <div className="login-aside-foot">
            <span>Acceso tras completar</span>
            <code>/app</code>
          </div>
        </aside>
      </div>
    </div>
  )
}
