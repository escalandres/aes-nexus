import { useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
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
import { PasswordStrengthMeter } from './PasswordStrengthMeter'
import {
  authenticateWithFido2Login,
  changeExpiredPassword,
  confirmPasswordResetWithCode,
  fetchBootstrapStatus,
  isFido2SupportedInBrowser,
  loginWithPassword,
  requestPasswordReset,
  resetPasswordWithMfa,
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
  const [loginSuccessBanner, setLoginSuccessBanner] = useState('')

  // Password recovery state
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [recoveryTab, setRecoveryTab] = useState<'email' | 'mfa'>('email')
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [emailStep, setEmailStep] = useState<'request' | 'confirm'>('request')
  const [emailCode, setEmailCode] = useState('')
  const [mfaRecoveryCode, setMfaRecoveryCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [recoveryInfoMessage, setRecoveryInfoMessage] = useState('')

  // 2FA challenge state during login
  const [mfaChallenge, setMfaChallenge] = useState<{
    mfaChallengeToken: string
    email: string
    fullName: string
    mfaMethods: MfaMethodsSummary
  } | null>(null)
  const [mfaTab, setMfaTab] = useState<'fido2' | 'totp'>('totp')
  const [mfaCode, setMfaCode] = useState('')

  // Forced password change challenge state (90-day expiry)
  const [passwordChangeChallenge, setPasswordChangeChallenge] = useState<{
    passwordChangeToken: string
    email: string
    fullName: string
    maxAgeDays: number
  } | null>(null)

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
          setBootstrapStatus({
            requiresBootstrap: false,
            hasAdmin: true,
            hasCompany: true,
            initialSetupCompleted: true,
            passcodeRequired: false,
          })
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
  const hasAdmin =
    typeof bootstrapStatus?.hasAdmin === 'boolean'
      ? bootstrapStatus.hasAdmin
      : !isBootstrapMode
  const hasCompany =
    typeof bootstrapStatus?.hasCompany === 'boolean'
      ? bootstrapStatus.hasCompany
      : !isBootstrapMode
  const initialSetupCompleted =
    typeof bootstrapStatus?.initialSetupCompleted === 'boolean'
      ? bootstrapStatus.initialSetupCompleted
      : hasAdmin && hasCompany
  const canOpenFirstInstall = Boolean(
    bootstrapStatus && !isCheckingStatus && !hasAdmin && !initialSetupCompleted
  )
  const needsCompanyFinishNotice = Boolean(
    bootstrapStatus && !isCheckingStatus && hasAdmin && !initialSetupCompleted
  )
  const passcodeRequired = Boolean(bootstrapStatus?.passcodeRequired)
  const emailResetAvailable = bootstrapStatus?.emailResetAvailable !== false

  if (!isCheckingStatus && (isBootstrapMode || (installMode && canOpenFirstInstall))) {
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

  const openPasswordRecovery = () => {
    setErrorMessage('')
    setLoginSuccessBanner('')
    setRecoveryInfoMessage('')
    setRecoveryEmail(email.trim())
    setRecoveryTab(emailResetAvailable ? 'email' : 'mfa')
    setEmailStep('request')
    setEmailCode('')
    setMfaRecoveryCode('')
    setNewPassword('')
    setConfirmNewPassword('')
    setShowNewPassword(false)
    setRecoveryOpen(true)
  }

  const closePasswordRecovery = (prefillEmail?: string, successMessage?: string) => {
    setRecoveryOpen(false)
    setErrorMessage('')
    setRecoveryInfoMessage('')
    setEmailCode('')
    setMfaRecoveryCode('')
    setNewPassword('')
    setConfirmNewPassword('')
    setShowNewPassword(false)
    if (prefillEmail) {
      setEmail(prefillEmail)
      setPassword('')
    }
    if (successMessage) {
      setLoginSuccessBanner(successMessage)
    }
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
    setLoginSuccessBanner('')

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

      if (result.requiresPasswordChange) {
        setPasswordChangeChallenge({
          passwordChangeToken: result.passwordChangeToken,
          email: result.email,
          fullName: result.fullName,
          maxAgeDays: result.maxAgeDays,
        })
        setNewPassword('')
        setConfirmNewPassword('')
        setShowNewPassword(false)
        setPassword('')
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
      const result = await verifyLoginMfa({
        mfaChallengeToken: mfaChallenge.mfaChallengeToken,
        code: cleanCode,
      })
      if (result.requiresPasswordChange) {
        setMfaChallenge(null)
        setMfaCode('')
        setPasswordChangeChallenge({
          passwordChangeToken: result.passwordChangeToken,
          email: result.email,
          fullName: result.fullName,
          maxAgeDays: result.maxAgeDays,
        })
        setNewPassword('')
        setConfirmNewPassword('')
        setShowNewPassword(false)
        return
      }
      onAuthenticated(result.session)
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
      const result = await authenticateWithFido2Login(mfaChallenge.mfaChallengeToken)
      if (result.requiresPasswordChange) {
        setMfaChallenge(null)
        setMfaCode('')
        setPasswordChangeChallenge({
          passwordChangeToken: result.passwordChangeToken,
          email: result.email,
          fullName: result.fullName,
          maxAgeDays: result.maxAgeDays,
        })
        setNewPassword('')
        setConfirmNewPassword('')
        setShowNewPassword(false)
        return
      }
      onAuthenticated(result.session)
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

  const handleChangeExpiredPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting || !passwordChangeChallenge) return

    if (newPassword.length < 8) {
      setErrorMessage('La nueva contraseña debe tener al menos 8 caracteres.')
      return
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMessage('Las contraseñas nuevas no coinciden.')
      return
    }

    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const session = await changeExpiredPassword({
        passwordChangeToken: passwordChangeChallenge.passwordChangeToken,
        newPassword,
      })
      setPasswordChangeChallenge(null)
      setNewPassword('')
      setConfirmNewPassword('')
      onAuthenticated(session)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No fue posible actualizar tu contraseña expirada.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleRequestEmailCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const trimmedEmail = recoveryEmail.trim()
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Ingresa un correo electrónico válido para continuar.')
      return
    }

    setIsSubmitting(true)
    setErrorMessage('')
    setRecoveryInfoMessage('')
    try {
      const res = await requestPasswordReset(trimmedEmail)
      setRecoveryInfoMessage(res.message)
      if (res.emailConfigured) {
        setEmailStep('confirm')
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No fue posible solicitar el código de recuperación.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleConfirmEmailReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const trimmedEmail = recoveryEmail.trim()
    const cleanCode = emailCode.trim()
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Ingresa el correo electrónico de tu cuenta.')
      return
    }
    if (cleanCode.replace(/[^a-zA-Z0-9]/g, '').length < 6) {
      setErrorMessage('Ingresa el código de verificación enviado a tu correo.')
      return
    }
    if (newPassword.length < 8) {
      setErrorMessage('La nueva contraseña debe tener al menos 8 caracteres.')
      return
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMessage('Las contraseñas nuevas no coinciden.')
      return
    }

    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const res = await confirmPasswordResetWithCode({
        email: trimmedEmail,
        code: cleanCode,
        newPassword,
      })
      closePasswordRecovery(trimmedEmail, res.message)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'El código ingresado es inválido o expiró.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleMfaPasswordReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const trimmedEmail = recoveryEmail.trim()
    const cleanCode = mfaRecoveryCode.trim()
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Ingresa el correo electrónico de tu cuenta.')
      return
    }
    if (cleanCode.replace(/[^a-zA-Z0-9]/g, '').length < 6) {
      setErrorMessage('Ingresa tu código TOTP de 6 dígitos o un código de respaldo.')
      return
    }
    if (newPassword.length < 8) {
      setErrorMessage('La nueva contraseña debe tener al menos 8 caracteres.')
      return
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMessage('Las contraseñas nuevas no coinciden.')
      return
    }

    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const res = await resetPasswordWithMfa({
        email: trimmedEmail,
        mfaCode: cleanCode,
        newPassword,
      })
      closePasswordRecovery(trimmedEmail, res.message)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No fue posible validar el código 2FA para actualizar la contraseña.'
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
                : recoveryOpen
                ? 'RECUPERACIÓN DE ACCESO'
                : 'ACCESO CORPORATIVO AUTORIZADO'}
            </div>
            <h1 id="login-heading">
              {passwordChangeChallenge
                ? 'Actualización obligatoria de contraseña'
                : mfaChallenge
                ? 'Confirmar identidad 2FA'
                : recoveryOpen
                ? 'Restablecer contraseña'
                : 'Iniciar sesión'}
            </h1>
            <p>
              {passwordChangeChallenge
                ? `Tu contraseña superó la política de vigencia de ${passwordChangeChallenge.maxAgeDays} días para ${passwordChangeChallenge.email}. Define una nueva clave para continuar.`
                : mfaChallenge
                ? mfaTab === 'fido2' && mfaChallenge.mfaMethods.fido2
                  ? `Usa tu llave física FIDO2 o Passkey biométrica para autorizar el acceso de ${mfaChallenge.email}.`
                  : mfaChallenge.mfaMethods.totp
                  ? `Ingresa el código temporal de 6 dígitos de tu aplicación autenticadora o un código de respaldo para ${mfaChallenge.email}.`
                  : `Ingresa uno de tus códigos de respaldo de un solo uso para ${mfaChallenge.email}.`
                : recoveryOpen
                ? recoveryTab === 'email'
                  ? emailStep === 'request'
                    ? 'Solicita un código temporal de un solo uso a tu correo corporativo para definir una nueva contraseña.'
                    : 'Ingresa el código de verificación recibido en tu correo y define tu nueva contraseña de acceso.'
                  : 'Valida tu identidad con tu aplicación autenticadora (TOTP) o un código de respaldo para restablecer tu contraseña al instante.'
                : 'Ingresa tus credenciales asignadas para acceder al panel operativo de AES Nexus.'}
            </p>
          </div>

          {redirectedFromPath &&
            redirectedFromPath !== '/' &&
            !errorMessage &&
            !mfaChallenge &&
            !recoveryOpen &&
            !loginSuccessBanner && (
              <div className="login-info-banner" role="status">
                <LockKeyhole size={15} />
                <span>
                  Inicia sesión para continuar hacia <strong>{redirectedFromPath}</strong>.
                </span>
              </div>
            )}

          {loginSuccessBanner && !recoveryOpen && !mfaChallenge && (
            <div className="login-info-banner login-success-banner" role="status">
              <CheckCircle2 size={15} />
              <span>{loginSuccessBanner}</span>
            </div>
          )}

          {recoveryOpen && recoveryInfoMessage && (
            <div className="login-info-banner" role="status">
              <CheckCircle2 size={15} />
              <span>{recoveryInfoMessage}</span>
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
          ) : passwordChangeChallenge ? (
            <form className="login-form" onSubmit={handleChangeExpiredPassword} noValidate>
              <div className="login-mfa-account-chip">
                <KeyRound size={16} />
                <div>
                  <strong>{passwordChangeChallenge.fullName}</strong>
                  <span>{passwordChangeChallenge.email}</span>
                </div>
              </div>

              <div className="login-info-banner" role="status">
                <AlertCircle size={15} />
                <span>
                  Por política de seguridad de la empresa, las contraseñas deben renovarse cada{' '}
                  <strong>{passwordChangeChallenge.maxAgeDays} días</strong>. Tu nueva clave debe ser distinta a la anterior.
                </span>
              </div>

              <label className="login-field">
                <span>Nueva contraseña (mín. 8 caracteres)</span>
                <div className="login-input-wrap">
                  <KeyRound size={15} className="login-input-icon" aria-hidden="true" />
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    name="expiredNewPassword"
                    autoComplete="new-password"
                    placeholder="Ingresa tu nueva contraseña"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    disabled={isSubmitting}
                    autoFocus
                  />
                  <button
                    type="button"
                    className="login-visibility-btn"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    tabIndex={-1}
                  >
                    {showNewPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              <PasswordStrengthMeter password={newPassword} />

              <label className="login-field">
                <span>Confirmar nueva contraseña</span>
                <div className="login-input-wrap">
                  <KeyRound size={15} className="login-input-icon" aria-hidden="true" />
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    name="expiredConfirmNewPassword"
                    autoComplete="new-password"
                    placeholder="Repite tu nueva contraseña"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    required
                    disabled={isSubmitting}
                  />
                </div>
              </label>

              <button
                type="submit"
                className="button button-primary login-submit-btn"
                disabled={isSubmitting}
              >
                <span>
                  {isSubmitting ? 'Actualizando contraseña...' : 'Guardar nueva contraseña y entrar'}
                </span>
                <ArrowRight size={15} />
              </button>

              <button
                type="button"
                className="button button-secondary login-install-trigger-btn"
                onClick={() => {
                  setPasswordChangeChallenge(null)
                  setNewPassword('')
                  setConfirmNewPassword('')
                  setShowNewPassword(false)
                  setErrorMessage('')
                }}
                disabled={isSubmitting}
              >
                <ArrowLeft size={14} />
                <span>Volver a iniciar sesión</span>
              </button>
            </form>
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

              <p className="login-mfa-help-note">
                Si perdiste tu autenticador y tus códigos de respaldo, solicita a un Administrador
                restablecer tu 2FA desde <strong>Configuración → Usuarios</strong>.
              </p>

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
          ) : recoveryOpen ? (
            <div className="login-form">
              <div className="login-recovery-tabs" role="tablist" aria-label="Método de recuperación">
                <button
                  type="button"
                  role="tab"
                  aria-selected={recoveryTab === 'email'}
                  className={`login-recovery-tab ${recoveryTab === 'email' ? 'is-active' : ''}`}
                  onClick={() => {
                    setErrorMessage('')
                    setRecoveryTab('email')
                  }}
                  disabled={isSubmitting}
                >
                  <Mail size={14} />
                  <span>Código por correo</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={recoveryTab === 'mfa'}
                  className={`login-recovery-tab ${recoveryTab === 'mfa' ? 'is-active' : ''}`}
                  onClick={() => {
                    setErrorMessage('')
                    setRecoveryTab('mfa')
                  }}
                  disabled={isSubmitting}
                >
                  <ShieldCheck size={14} />
                  <span>App 2FA / Respaldo</span>
                </button>
              </div>

              {recoveryTab === 'email' ? (
                emailStep === 'request' ? (
                  <form className="login-form" onSubmit={handleRequestEmailCode} noValidate>
                    {!emailResetAvailable && (
                      <div className="login-info-banner" role="status">
                        <AlertCircle size={15} />
                        <span>
                          El envío automático por correo (Resend) aún no está configurado en el servidor. Puedes usar la pestaña{' '}
                          <strong>App 2FA / Respaldo</strong> para restablecer tu clave ahora mismo.
                        </span>
                      </div>
                    )}

                    <label className="login-field">
                      <span>Correo electrónico de la cuenta</span>
                      <div className="login-input-wrap">
                        <Mail size={15} className="login-input-icon" aria-hidden="true" />
                        <input
                          type="email"
                          name="recoveryEmail"
                          autoComplete="email"
                          placeholder="nombre@empresa.com"
                          value={recoveryEmail}
                          onChange={(e) => setRecoveryEmail(e.target.value)}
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
                        {isSubmitting ? 'Enviando código...' : 'Enviar código de recuperación'}
                      </span>
                      <ArrowRight size={15} />
                    </button>

                    <div className="login-recovery-secondary-row">
                      <button
                        type="button"
                        className="login-forgot-btn"
                        onClick={() => {
                          setErrorMessage('')
                          setEmailStep('confirm')
                        }}
                        disabled={isSubmitting}
                      >
                        Ya tengo un código de verificación
                      </button>
                    </div>
                  </form>
                ) : (
                  <form className="login-form" onSubmit={handleConfirmEmailReset} noValidate>
                    <label className="login-field">
                      <span>Correo electrónico</span>
                      <div className="login-input-wrap">
                        <Mail size={15} className="login-input-icon" aria-hidden="true" />
                        <input
                          type="email"
                          name="recoveryEmailConfirm"
                          autoComplete="email"
                          placeholder="nombre@empresa.com"
                          value={recoveryEmail}
                          onChange={(e) => setRecoveryEmail(e.target.value)}
                          required
                          disabled={isSubmitting}
                        />
                      </div>
                    </label>

                    <label className="login-field">
                      <span>Código enviado por correo</span>
                      <div className="login-input-wrap">
                        <ShieldCheck size={15} className="login-input-icon" aria-hidden="true" />
                        <input
                          type="text"
                          name="emailCode"
                          autoComplete="one-time-code"
                          placeholder="Ej. ABCD-EFGH"
                          value={emailCode}
                          onChange={(e) => setEmailCode(e.target.value.toUpperCase())}
                          required
                          disabled={isSubmitting}
                          autoFocus
                        />
                      </div>
                    </label>

                    <label className="login-field">
                      <span>Nueva contraseña (mín. 8 caracteres)</span>
                      <div className="login-input-wrap">
                        <KeyRound size={15} className="login-input-icon" aria-hidden="true" />
                        <input
                          type={showNewPassword ? 'text' : 'password'}
                          name="newPasswordEmail"
                          autoComplete="new-password"
                          placeholder="Ingresa la nueva contraseña"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          required
                          disabled={isSubmitting}
                        />
                        <button
                          type="button"
                          className="login-visibility-btn"
                          onClick={() => setShowNewPassword((prev) => !prev)}
                          aria-label={showNewPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                          tabIndex={-1}
                        >
                          {showNewPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </label>

                    <PasswordStrengthMeter password={newPassword} />

                    <label className="login-field">
                      <span>Confirmar nueva contraseña</span>
                      <div className="login-input-wrap">
                        <KeyRound size={15} className="login-input-icon" aria-hidden="true" />
                        <input
                          type={showNewPassword ? 'text' : 'password'}
                          name="confirmNewPasswordEmail"
                          autoComplete="new-password"
                          placeholder="Repite la nueva contraseña"
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          required
                          disabled={isSubmitting}
                        />
                      </div>
                    </label>

                    <button
                      type="submit"
                      className="button button-primary login-submit-btn"
                      disabled={isSubmitting}
                    >
                      <span>{isSubmitting ? 'Actualizando clave...' : 'Actualizar contraseña'}</span>
                      <ArrowRight size={15} />
                    </button>

                    <div className="login-recovery-secondary-row">
                      <button
                        type="button"
                        className="login-forgot-btn"
                        onClick={() => {
                          setErrorMessage('')
                          setRecoveryInfoMessage('')
                          setEmailStep('request')
                        }}
                        disabled={isSubmitting}
                      >
                        Solicitar un nuevo código por correo
                      </button>
                    </div>
                  </form>
                )
              ) : (
                <form className="login-form" onSubmit={handleMfaPasswordReset} noValidate>
                  <label className="login-field">
                    <span>Correo electrónico</span>
                    <div className="login-input-wrap">
                      <Mail size={15} className="login-input-icon" aria-hidden="true" />
                      <input
                        type="email"
                        name="recoveryEmailMfa"
                        autoComplete="email"
                        placeholder="nombre@empresa.com"
                        value={recoveryEmail}
                        onChange={(e) => setRecoveryEmail(e.target.value)}
                        required
                        disabled={isSubmitting}
                        autoFocus
                      />
                    </div>
                  </label>

                  <label className="login-field">
                    <span>Código TOTP (6 dígitos) o código de respaldo</span>
                    <div className="login-input-wrap">
                      <ShieldCheck size={15} className="login-input-icon" aria-hidden="true" />
                      <input
                        type="text"
                        name="mfaRecoveryCode"
                        autoComplete="one-time-code"
                        placeholder="Ej. 123456 o ABCD-EFGH"
                        value={mfaRecoveryCode}
                        onChange={(e) => setMfaRecoveryCode(e.target.value)}
                        required
                        disabled={isSubmitting}
                      />
                    </div>
                  </label>

                  <label className="login-field">
                    <span>Nueva contraseña (mín. 8 caracteres)</span>
                    <div className="login-input-wrap">
                      <KeyRound size={15} className="login-input-icon" aria-hidden="true" />
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        name="newPasswordMfa"
                        autoComplete="new-password"
                        placeholder="Ingresa la nueva contraseña"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                        disabled={isSubmitting}
                      />
                      <button
                        type="button"
                        className="login-visibility-btn"
                        onClick={() => setShowNewPassword((prev) => !prev)}
                        aria-label={showNewPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        tabIndex={-1}
                      >
                        {showNewPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </label>

                  <PasswordStrengthMeter password={newPassword} />

                  <label className="login-field">
                    <span>Confirmar nueva contraseña</span>
                    <div className="login-input-wrap">
                      <KeyRound size={15} className="login-input-icon" aria-hidden="true" />
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        name="confirmNewPasswordMfa"
                        autoComplete="new-password"
                        placeholder="Repite la nueva contraseña"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        required
                        disabled={isSubmitting}
                      />
                    </div>
                  </label>

                  <button
                    type="submit"
                    className="button button-primary login-submit-btn"
                    disabled={isSubmitting}
                  >
                    <span>
                      {isSubmitting ? 'Restableciendo clave...' : 'Restablecer contraseña con 2FA'}
                    </span>
                    <ArrowRight size={15} />
                  </button>
                </form>
              )}

              <button
                type="button"
                className="button button-secondary login-install-trigger-btn"
                onClick={() => closePasswordRecovery()}
                disabled={isSubmitting}
              >
                <ArrowLeft size={14} />
                <span>Volver a iniciar sesión</span>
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
                <div className="login-field-head">
                  <span>Contraseña</span>
                  <button
                    type="button"
                    className="login-forgot-btn"
                    onClick={openPasswordRecovery}
                    disabled={isSubmitting}
                  >
                    ¿Olvidaste tu contraseña?
                  </button>
                </div>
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

              {canOpenFirstInstall && (
                <div className="login-install-divider">
                  <span>¿Primera instalación del sistema?</span>
                  <button
                    type="button"
                    className="button button-secondary login-install-trigger-btn"
                    onClick={() => {
                      setErrorMessage('')
                      setLoginSuccessBanner('')
                      setInstallMode(true)
                    }}
                  >
                    <UserPlus size={14} />
                    <span>Instalar nueva cuenta y empresa</span>
                  </button>
                </div>
              )}

              {needsCompanyFinishNotice && (
                <div className="login-info-banner" role="status">
                  <Building2 size={15} />
                  <span>
                    La cuenta administradora ya fue creada, pero falta constituir la empresa. Inicia
                    sesión para completar la verificación 2FA y los datos fiscales.
                  </span>
                </div>
              )}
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
