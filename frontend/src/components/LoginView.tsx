import { useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Usb,
  UserPlus,
} from 'lucide-react'
import { AccountSetupWizard } from './AccountSetupWizard'
import {
  authenticateWithFido2Login,
  fetchBootstrapStatus,
  isFido2SupportedInBrowser,
  loginWithPassword,
  verifyLoginMfa,
  type AuthSession,
  type BootstrapStatusResponse,
  type MfaMethodsSummary,
} from '../services/authService'

interface LoginViewProps {
  onAuthenticated: (session: AuthSession) => void
  redirectedFromPath?: string | null
}

export function LoginView({ onAuthenticated, redirectedFromPath }: LoginViewProps) {
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatusResponse | null>(null)
  const [statusError, setStatusError] = useState<string>('')
  const [isCheckingStatus, setIsCheckingStatus] = useState(true)
  const [installMode, setInstallMode] = useState(false)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  // 2FA challenge state during login
  const [mfaChallenge, setMfaChallenge] = useState<{
    mfaChallengeToken: string
    email: string
    fullName: string
    mfaMethods: MfaMethodsSummary
  } | null>(null)
  const [mfaTab, setMfaTab] = useState<'fido2' | 'totp'>('totp')
  const [mfaCode, setMfaCode] = useState('')

  const fido2Supported = isFido2SupportedInBrowser()

  useEffect(() => {
    let cancelled = false
    const checkStatus = async () => {
      setIsCheckingStatus(true)
      setStatusError('')
      try {
        const status = await fetchBootstrapStatus()
        if (!cancelled) {
          setBootstrapStatus(status)
          if (status.requiresBootstrap) {
            setInstallMode(true)
          }
        }
      } catch (err) {
        if (!cancelled) {
          setBootstrapStatus({ requiresBootstrap: false, passcodeRequired: false })
          setStatusError(
            err instanceof Error
              ? err.message
              : 'No se pudo comprobar el estado inicial de acceso.'
          )
        }
      } finally {
        if (!cancelled) {
          setIsCheckingStatus(false)
        }
      }
    }
    void checkStatus()
    return () => {
      cancelled = true
    }
  }, [])

  const isBootstrapMode = Boolean(bootstrapStatus?.requiresBootstrap)
  const passcodeRequired = Boolean(bootstrapStatus?.passcodeRequired)

  if (!isCheckingStatus && (isBootstrapMode || installMode)) {
    return (
      <AccountSetupWizard
        passcodeRequired={passcodeRequired}
        canReturnToLogin={!isBootstrapMode}
        onBackToLogin={() => {
          setErrorMessage('')
          setInstallMode(false)
        }}
        onCompleted={onAuthenticated}
      />
    )
  }

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const trimmedEmail = email.trim()
    if (!trimmedEmail || !password) {
      setErrorMessage('Ingresa tu correo electrónico y contraseña para continuar.')
      return
    }

    setIsSubmitting(true)
    setErrorMessage('')

    try {
      const result = await loginWithPassword({
        email: trimmedEmail,
        password,
      })

      if (result.requiresMfa) {
        setMfaChallenge({
          mfaChallengeToken: result.mfaChallengeToken,
          email: result.email,
          fullName: result.fullName,
          mfaMethods: result.mfaMethods,
        })
        setMfaTab(result.mfaMethods.fido2 ? 'fido2' : 'totp')
        setMfaCode('')
        return
      }

      onAuthenticated(result.session)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No fue posible validar tus credenciales. Verifica e intenta de nuevo.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleMfaSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting || !mfaChallenge) return

    const cleanCode = mfaCode.trim()
    if (cleanCode.length < 6) {
      setErrorMessage(
        mfaChallenge.mfaMethods.totp
          ? 'Ingresa el código TOTP de 6 dígitos o uno de tus códigos de respaldo.'
          : 'Ingresa uno de tus códigos de respaldo de un solo uso.'
      )
      return
    }

    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const session = await verifyLoginMfa({
        mfaChallengeToken: mfaChallenge.mfaChallengeToken,
        code: cleanCode,
      })
      onAuthenticated(session)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Código de verificación 2FA inválido o expirado.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleFido2Verify = async () => {
    if (isSubmitting || !mfaChallenge) return

    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const session = await authenticateWithFido2Login(mfaChallenge.mfaChallengeToken)
      onAuthenticated(session)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No se pudo validar tu llave de seguridad FIDO2 / Passkey.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-shell">
        <section className="login-card" aria-labelledby="login-heading">
          <div className="login-brand">
            <div className="brand-mark" aria-hidden="true">
              <span>A</span>
              <i />
            </div>
            <div className="brand-name">
              AES <span>Nexus</span>
            </div>
          </div>

          <div className="login-copy">
            <div className="eyebrow">
              <span className="eyebrow-line" />
              {mfaChallenge
                ? 'VERIFICACIÓN EN DOS PASOS (2FA)'
                : 'ACCESO CORPORATIVO AUTORIZADO'}
            </div>
            <h1 id="login-heading">
              {mfaChallenge ? 'Confirmar identidad 2FA' : 'Iniciar sesión'}
            </h1>
            <p>
              {mfaChallenge
                ? mfaTab === 'fido2' && mfaChallenge.mfaMethods.fido2
                  ? `Usa tu llave física FIDO2 o Passkey biométrica para autorizar el acceso de ${mfaChallenge.email}.`
                  : mfaChallenge.mfaMethods.totp
                  ? `Ingresa el código temporal de 6 dígitos de tu aplicación autenticadora o un código de respaldo para ${mfaChallenge.email}.`
                  : `Ingresa uno de tus códigos de respaldo de un solo uso para ${mfaChallenge.email}.`
                : 'Ingresa tus credenciales asignadas para acceder al panel operativo de AES Nexus.'}
            </p>
          </div>

          {redirectedFromPath && redirectedFromPath !== '/' && !errorMessage && !mfaChallenge && (
            <div className="login-info-banner" role="status">
              <LockKeyhole size={15} />
              <span>
                Inicia sesión para continuar hacia <strong>{redirectedFromPath}</strong>.
              </span>
            </div>
          )}

          {statusError && (
            <div className="login-error-banner" role="alert">
              <AlertCircle size={15} />
              <span>{statusError}</span>
            </div>
          )}

          {errorMessage && (
            <div className="login-error-banner" role="alert">
              <AlertCircle size={15} />
              <span>{errorMessage}</span>
            </div>
          )}

          {isCheckingStatus ? (
            <div className="login-skeleton" aria-busy="true" aria-label="Verificando acceso">
              <div className="login-skeleton-line wide" />
              <div className="login-skeleton-line" />
              <div className="login-skeleton-line" />
              <div className="login-skeleton-btn" />
            </div>
          ) : mfaChallenge ? (
            <div className="login-form">
              <div className="login-mfa-account-chip">
                <ShieldCheck size={16} />
                <div>
                  <strong>{mfaChallenge.fullName}</strong>
                  <span>{mfaChallenge.email}</span>
                </div>
              </div>

              {mfaChallenge.mfaMethods.fido2 && mfaTab === 'fido2' ? (
                <div className="login-mfa-fido2-box">
                  <div className="login-mfa-fido2-hero">
                    <div className="login-mfa-fido2-icon">
                      <Usb size={18} />
                    </div>
                    <div>
                      <strong>Llave de seguridad FIDO2 / Passkey lista</strong>
                      <span>
                        Conecta tu llave USB/NFC o valida con Windows Hello / Touch ID cuando el
                        navegador lo solicite.
                      </span>
                    </div>
                  </div>

                  {!fido2Supported && (
                    <div className="login-info-banner" role="status">
                      <AlertCircle size={15} />
                      <span>
                        Este navegador o contexto embebido no soporta FIDO2 directamente. Abre la
                        app en una pestaña independiente o utiliza un código alternativo.
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    className="button button-primary login-submit-btn login-mfa-fido2-btn"
                    onClick={() => void handleFido2Verify()}
                    disabled={isSubmitting || !fido2Supported}
                  >
                    <Fingerprint size={16} />
                    <span>
                      {isSubmitting
                        ? 'Esperando llave FIDO2...'
                        : 'Verificar con llave FIDO2 / Passkey'}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="button button-secondary login-mfa-switch-btn"
                    onClick={() => {
                      setErrorMessage('')
                      setMfaTab('totp')
                    }}
                    disabled={isSubmitting}
                  >
                    <ShieldCheck size={14} />
                    <span>
                      {mfaChallenge.mfaMethods.totp
                        ? 'Usar código TOTP o código de respaldo'
                        : 'Usar código de respaldo de un solo uso'}
                    </span>
                  </button>
                </div>
              ) : (
                <form className="login-form" onSubmit={handleMfaSubmit} noValidate>
                  <label className="login-field">
                    <span>
                      {mfaChallenge.mfaMethods.totp
                        ? 'Código autenticador o de recuperación'
                        : 'Código de respaldo de un solo uso'}
                    </span>
                    <div className="login-input-wrap">
                      <ShieldCheck size={15} className="login-input-icon" aria-hidden="true" />
                      <input
                        type="text"
                        name="mfaCode"
                        autoComplete="one-time-code"
                        placeholder={
                          mfaChallenge.mfaMethods.totp
                            ? 'Ej. 123456 o ABCD-EFGH'
                            : 'Ej. ABCD-EFGH'
                        }
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value)}
                        required
                        disabled={isSubmitting}
                        autoFocus
                      />
                    </div>
                  </label>

                  <button
                    type="submit"
                    className="button button-primary login-submit-btn"
                    disabled={isSubmitting}
                  >
                    <span>
                      {isSubmitting ? 'Verificando código 2FA...' : 'Verificar y entrar'}
                    </span>
                    <ArrowRight size={15} />
                  </button>

                  {mfaChallenge.mfaMethods.fido2 && (
                    <button
                      type="button"
                      className="button button-secondary login-mfa-switch-btn"
                      onClick={() => {
                        setErrorMessage('')
                        setMfaTab('fido2')
                      }}
                      disabled={isSubmitting}
                    >
                      <Fingerprint size={14} />
                      <span>Verificar con llave FIDO2 / Passkey</span>
                    </button>
                  )}
                </form>
              )}

              <button
                type="button"
                className="button button-secondary login-install-trigger-btn"
                onClick={() => {
                  setMfaChallenge(null)
                  setMfaCode('')
                  setErrorMessage('')
                }}
                disabled={isSubmitting}
              >
                <ArrowLeft size={14} />
                <span>Cambiar cuenta o contraseña</span>
              </button>
            </div>
          ) : (
            <form className="login-form" onSubmit={handlePasswordSubmit} noValidate>
              <label className="login-field">
                <span>Correo electrónico</span>
                <div className="login-input-wrap">
                  <Mail size={15} className="login-input-icon" aria-hidden="true" />
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="nombre@empresa.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    disabled={isSubmitting}
                    autoFocus
                  />
                </div>
              </label>

              <label className="login-field">
                <span>Contraseña</span>
                <div className="login-input-wrap">
                  <KeyRound size={15} className="login-input-icon" aria-hidden="true" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    autoComplete="current-password"
                    placeholder="Ingresa tu contraseña"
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

              <button
                type="submit"
                className="button button-primary login-submit-btn"
                disabled={isSubmitting}
              >
                <span>{isSubmitting ? 'Verificando credenciales...' : 'Iniciar sesión'}</span>
                <ArrowRight size={15} />
              </button>

              <div className="login-install-divider">
                <span>¿Vas a constituir una nueva empresa?</span>
                <button
                  type="button"
                  className="button button-secondary login-install-trigger-btn"
                  onClick={() => {
                    setErrorMessage('')
                    setInstallMode(true)
                  }}
                >
                  <UserPlus size={14} />
                  <span>Instalar nueva cuenta y empresa</span>
                </button>
              </div>
            </form>
          )}

          <footer className="login-card-footer">
            <LockKeyhole size={13} aria-hidden="true" />
            <span>
              Sesión protegida con autenticación 2FA (TOTP / FIDO2) y aislamiento multi-empresa.
            </span>
          </footer>
        </section>

        <aside className="login-aside" aria-label="Resumen de entorno">
          <div className="login-aside-head">
            <span className="login-aside-kicker">PLATAFORMA OPERATIVA MULTI-EMPRESA</span>
            <h2>Control unificado de comercio, inventario y finanzas</h2>
            <p>
              Consola empresarial lista para despliegues dedicados por cliente con aislamiento organizacional y trazabilidad completa.
            </p>
          </div>

          <div className="login-aside-specs">
            <div className="login-spec-row">
              <div className="login-spec-icon">
                <ShieldCheck size={16} />
              </div>
              <div>
                <strong>Protección 2FA TOTP y FIDO2 integrada</strong>
                <span>Vinculación obligatoria con app autenticadora, llave física FIDO2 o Passkey biométrica al instalar cuenta.</span>
              </div>
            </div>

            <div className="login-spec-row">
              <div className="login-spec-icon">
                <Building2 size={16} />
              </div>
              <div>
                <strong>Constitución legal y fiscal guiada</strong>
                <span>Selección de país, moneda de consolidación y alta de matriz fiscal previo al acceso al Dashboard.</span>
              </div>
            </div>

            <div className="login-spec-row">
              <div className="login-spec-icon">
                <LockKeyhole size={16} />
              </div>
              <div>
                <strong>Cookie HttpOnly y renovación automática</strong>
                <span>El token de acceso permanece en memoria y se renueva automáticamente mediante cookie HttpOnly segura.</span>
              </div>
            </div>
          </div>

          <div className="login-aside-foot">
            <span>Ruta de inicio autenticada</span>
            <code>/app</code>
          </div>
        </aside>
      </div>
    </div>
  )
}
