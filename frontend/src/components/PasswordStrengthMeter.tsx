import { Check, Circle } from 'lucide-react'

export interface PasswordStrengthEvaluation {
  hasMinLength: boolean
  hasUpper: boolean
  hasLower: boolean
  hasNumber: boolean
  hasSpecial: boolean
  categoriesMet: number
  level: 0 | 1 | 2 | 3 | 4
  tone: 'empty' | 'weak' | 'fair' | 'good' | 'strong'
  label: string
}

export function evaluatePasswordStrength(password: string): PasswordStrengthEvaluation {
  const hasMinLength = password.length >= 8
  const hasUpper = /[A-Z]/.test(password)
  const hasLower = /[a-z]/.test(password)
  const hasNumber = /[0-9]/.test(password)
  const hasSpecial = /[^A-Za-z0-9]/.test(password)

  const categoriesMet = [hasUpper, hasLower, hasNumber, hasSpecial].filter(Boolean).length

  if (!password) {
    return {
      hasMinLength,
      hasUpper,
      hasLower,
      hasNumber,
      hasSpecial,
      categoriesMet,
      level: 0,
      tone: 'empty',
      label: 'Sin definir',
    }
  }

  if (!hasMinLength || categoriesMet <= 1) {
    return {
      hasMinLength,
      hasUpper,
      hasLower,
      hasNumber,
      hasSpecial,
      categoriesMet,
      level: 1,
      tone: 'weak',
      label: 'Débil',
    }
  }

  if (categoriesMet === 2) {
    return {
      hasMinLength,
      hasUpper,
      hasLower,
      hasNumber,
      hasSpecial,
      categoriesMet,
      level: 2,
      tone: 'fair',
      label: 'Aceptable',
    }
  }

  if (categoriesMet === 3) {
    return {
      hasMinLength,
      hasUpper,
      hasLower,
      hasNumber,
      hasSpecial,
      categoriesMet,
      level: 3,
      tone: 'good',
      label: 'Buena',
    }
  }

  return {
    hasMinLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSpecial,
    categoriesMet,
    level: 4,
    tone: 'strong',
    label: password.length >= 12 ? 'Muy fuerte' : 'Fuerte',
  }
}

interface PasswordStrengthMeterProps {
  password: string
  className?: string
}

export function PasswordStrengthMeter({ password, className = '' }: PasswordStrengthMeterProps) {
  const result = evaluatePasswordStrength(password)

  const criteria = [
    { key: 'length', label: 'Mín. 8 caracteres', met: result.hasMinLength },
    { key: 'upper', label: 'Mayúscula (A-Z)', met: result.hasUpper },
    { key: 'lower', label: 'Minúscula (a-z)', met: result.hasLower },
    { key: 'number', label: 'Número (0-9)', met: result.hasNumber },
    { key: 'special', label: 'Carácter especial (!@#...)', met: result.hasSpecial },
  ]

  return (
    <div
      className={`password-strength-meter is-${result.tone}${className ? ` ${className}` : ''}`}
      aria-live="polite"
    >
      <div className="password-strength-header">
        <span className="password-strength-title">Seguridad de la contraseña</span>
        <span className={`password-strength-label is-${result.tone}`}>{result.label}</span>
      </div>

      <div className="password-strength-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={`password-strength-bar${
              result.level >= segment ? ` is-active is-${result.tone}` : ''
            }`}
          />
        ))}
      </div>

      <ul className="password-strength-criteria">
        {criteria.map((item) => (
          <li key={item.key} className={`password-strength-criterion${item.met ? ' is-met' : ''}`}>
            {item.met ? (
              <Check size={12} className="password-strength-criterion-icon" aria-hidden="true" />
            ) : (
              <Circle size={10} className="password-strength-criterion-icon" aria-hidden="true" />
            )}
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
