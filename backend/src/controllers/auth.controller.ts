import type { Request, Response } from 'express'
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server'
import { z } from 'zod'
import { AuthService } from '../services/auth.service.ts'
import {
  assertCookieCsrfProtection,
  clearRefreshTokenCookie,
  getRefreshTokenFromCookie,
  setRefreshTokenCookie,
} from '../utils/authCookie.ts'
import { resolveWebAuthnContext } from '../utils/webauthn.ts'
import { externalReferenceInputSchema } from '../validators/common.validator.ts'

const bootstrapAdminSchema = externalReferenceInputSchema.extend({
  email: z.string().trim().email().max(180),
  fullName: z.string().trim().min(2).max(160),
  password: z.string().min(8).max(128),
  passcode: z.string().max(128).optional(),
})

const installStartSchema = z.object({
  email: z.string().trim().email().max(180),
  fullName: z.string().trim().min(2).max(160),
  password: z.string().min(8).max(128),
  passcode: z.string().max(128).optional(),
})

const installMfaSetupSchema = z.object({
  regenerate: z.boolean().optional(),
})

const verifyInstallMfaSchema = z.object({
  code: z.string().trim().min(6).max(12),
})

const fido2RegisterOptionsSchema = z.object({
  label: z.string().trim().max(80).optional(),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
})

const fido2RegisterVerifySchema = z.object({
  label: z.string().trim().max(80).optional(),
  credential: z.record(z.string(), z.unknown()),
})

const installLocalizationSchema = z.object({
  mainCountry: z.string().trim().min(2).max(40),
  reportingCurrency: z.string().trim().min(3).max(6),
  language: z.enum(['es-MX', 'es-ES', 'en-US', 'pt-BR', 'es', 'en']).default('es-MX'),
  timezone: z.string().trim().min(2).max(80),
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']).default('DD/MM/YYYY'),
  numberFormat: z.enum(['comma_dot', 'dot_comma']).default('comma_dot'),
  firstDayOfWeek: z.enum(['monday', 'sunday']).default('monday'),
})

const completeCompanyInstallationSchema = z.object({
  workspaceName: z.string().trim().min(2).max(140),
  slug: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).default(''),
  mainCountry: z.string().trim().min(2).max(40),
  reportingCurrency: z.string().trim().min(3).max(6),
  primaryEmail: z.string().trim().email().max(180),
  phone: z.string().trim().max(40).default(''),
  website: z.string().trim().max(240).default(''),
  legalName: z.string().trim().min(2).max(180),
  rfc: z.string().trim().min(4).max(32),
  taxRegime: z.string().trim().min(2).max(160),
  legalRep: z.string().trim().min(2).max(160),
  fiscalStreet: z.string().trim().min(2).max(200),
  fiscalColony: z.string().trim().max(140).default(''),
  fiscalZip: z.string().trim().min(2).max(20),
  fiscalCity: z.string().trim().min(2).max(120),
  fiscalState: z.string().trim().min(2).max(120),
  fiscalCountry: z.string().trim().min(2).max(80),
  logoDataUrl: z.string().max(3_000_000).optional(),
  logoFileName: z.string().trim().max(180).optional(),
  language: z.enum(['es-MX', 'es-ES', 'en-US', 'pt-BR', 'es', 'en']).default('es-MX'),
  timezone: z.string().trim().min(2).max(80),
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']).default('DD/MM/YYYY'),
  numberFormat: z.enum(['comma_dot', 'dot_comma']).default('comma_dot'),
  firstDayOfWeek: z.enum(['monday', 'sunday']).default('monday'),
})

const loginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(128),
})

const loginMfaSchema = z.object({
  mfaChallengeToken: z.string().trim().min(10).max(2048),
  code: z.string().trim().min(6).max(24),
})

const loginFido2OptionsSchema = z.object({
  mfaChallengeToken: z.string().trim().min(10).max(2048),
})

const loginFido2VerifySchema = z.object({
  mfaChallengeToken: z.string().trim().min(10).max(2048),
  credential: z.record(z.string(), z.unknown()),
})

const passwordResetRequestSchema = z.object({
  email: z.string().trim().email().max(180),
})

const passwordResetConfirmSchema = z.object({
  email: z.string().trim().email().max(180),
  code: z.string().trim().min(6).max(32),
  newPassword: z.string().min(8).max(128),
})

const passwordResetMfaSchema = z.object({
  email: z.string().trim().email().max(180),
  mfaCode: z.string().trim().min(6).max(32),
  newPassword: z.string().min(8).max(128),
})

const passwordExpiredChangeSchema = z.object({
  passwordChangeToken: z.string().trim().min(10).max(2048),
  newPassword: z.string().min(8).max(128),
})

const regenerateRecoveryCodesSchema = z
  .object({
    currentPassword: z.string().min(1).max(128).optional(),
    totpCode: z.string().trim().min(6).max(12).optional(),
  })
  .refine((d) => Boolean(d.currentPassword || d.totpCode), {
    message: 'Debes proporcionar tu contraseña actual o un código TOTP de 6 dígitos.',
  })

const issueApiKeySchema = z.object({
  name: z.string().trim().min(2).max(140),
  externalSystem: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9_.-]*$/),
  description: z.string().trim().max(400).optional(),
  roleId: z.string().trim().min(1).max(80),
  environment: z.enum(['production', 'sandbox']).default('production'),
  status: z.enum(['active', 'paused', 'revoked']).optional(),
  webhookCallbackUrl: z.string().trim().max(300).optional(),
  ipAllowlist: z.string().trim().max(300).optional(),
  rateLimitPerMin: z.number().int().min(1).max(100000).optional(),
  externalId: z.string().trim().min(1).max(120).nullable().optional(),
})

export class AuthController {
  private readonly authService = new AuthService()

  bootstrapStatus = async (_req: Request, res: Response): Promise<void> => {
    res.json(await this.authService.getBootstrapStatus())
  }

  bootstrapAdmin = async (req: Request, res: Response): Promise<void> => {
    const body = bootstrapAdminSchema.parse(req.body)
    const { refreshToken, ...publicPayload } = await this.authService.bootstrapAdmin(body)
    setRefreshTokenCookie(req, res, refreshToken)
    res.status(201).json(publicPayload)
  }

  installStart = async (req: Request, res: Response): Promise<void> => {
    const body = installStartSchema.parse(req.body)
    const { refreshToken, ...publicPayload } = await this.authService.startInstallation(body)
    setRefreshTokenCookie(req, res, refreshToken)
    res.status(201).json(publicPayload)
  }

  installMfaSetup = async (req: Request, res: Response): Promise<void> => {
    const body = installMfaSetupSchema.parse(req.body || {})
    res.json(await this.authService.getOrRegenerateInstallMfa(req.tenantContext!, Boolean(body.regenerate)))
  }

  verifyInstallMfa = async (req: Request, res: Response): Promise<void> => {
    const body = verifyInstallMfaSchema.parse(req.body)
    res.json(await this.authService.verifyInstallMfa(req.tenantContext!, body.code))
  }

  mfaStatus = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.authService.getMfaStatus(req.tenantContext!))
  }

  fido2RegisterOptions = async (req: Request, res: Response): Promise<void> => {
    const body = fido2RegisterOptionsSchema.parse(req.body || {})
    const webauthnCtx = resolveWebAuthnContext(req)
    res.json(await this.authService.getFido2RegistrationOptions(req.tenantContext!, webauthnCtx, body))
  }

  fido2RegisterVerify = async (req: Request, res: Response): Promise<void> => {
    const body = fido2RegisterVerifySchema.parse(req.body)
    res.json(
      await this.authService.verifyFido2Registration(req.tenantContext!, {
        label: body.label,
        credential: body.credential as unknown as RegistrationResponseJSON,
      })
    )
  }

  deleteFido2Key = async (req: Request, res: Response): Promise<void> => {
    const credentialId = String(req.params.credentialId || '').trim()
    res.json(await this.authService.deleteFido2Credential(req.tenantContext!, credentialId))
  }

  regenerateRecoveryCodes = async (req: Request, res: Response): Promise<void> => {
    const body = regenerateRecoveryCodesSchema.parse(req.body || {})
    res.json(await this.authService.regenerateRecoveryCodes(req.tenantContext!, body))
  }

  installLocalization = async (req: Request, res: Response): Promise<void> => {
    const body = installLocalizationSchema.parse(req.body)
    res.json(await this.authService.saveInstallLocalization(req.tenantContext!, body))
  }

  completeCompanyInstallation = async (req: Request, res: Response): Promise<void> => {
    const body = completeCompanyInstallationSchema.parse(req.body)
    const { refreshToken, ...publicPayload } = await this.authService.completeCompanyInstallation(
      req.tenantContext!,
      body
    )
    setRefreshTokenCookie(req, res, refreshToken)
    res.json(publicPayload)
  }

  login = async (req: Request, res: Response): Promise<void> => {
    const body = loginSchema.parse(req.body)
    const result = await this.authService.login(body)
    if (result.requiresMfa || result.requiresPasswordChange) {
      res.json(result)
      return
    }
    const { refreshToken, ...publicPayload } = result
    setRefreshTokenCookie(req, res, refreshToken)
    res.json(publicPayload)
  }

  loginMfa = async (req: Request, res: Response): Promise<void> => {
    const body = loginMfaSchema.parse(req.body)
    const result = await this.authService.verifyLoginMfa(body)
    if (result.requiresPasswordChange) {
      res.json(result)
      return
    }
    const { refreshToken, ...publicPayload } = result
    setRefreshTokenCookie(req, res, refreshToken)
    res.json(publicPayload)
  }

  loginFido2Options = async (req: Request, res: Response): Promise<void> => {
    const body = loginFido2OptionsSchema.parse(req.body)
    const webauthnCtx = resolveWebAuthnContext(req)
    res.json(await this.authService.getLoginFido2Options(body.mfaChallengeToken, webauthnCtx))
  }

  loginFido2Verify = async (req: Request, res: Response): Promise<void> => {
    const body = loginFido2VerifySchema.parse(req.body)
    const result = await this.authService.verifyLoginFido2({
      mfaChallengeToken: body.mfaChallengeToken,
      credential: body.credential as unknown as AuthenticationResponseJSON,
    })
    if (result.requiresPasswordChange) {
      res.json(result)
      return
    }
    const { refreshToken, ...publicPayload } = result
    setRefreshTokenCookie(req, res, refreshToken)
    res.json(publicPayload)
  }

  requestPasswordReset = async (req: Request, res: Response): Promise<void> => {
    const body = passwordResetRequestSchema.parse(req.body)
    res.json(await this.authService.requestPasswordReset(body))
  }

  confirmPasswordReset = async (req: Request, res: Response): Promise<void> => {
    const body = passwordResetConfirmSchema.parse(req.body)
    res.json(await this.authService.confirmPasswordResetWithEmailCode(body))
  }

  resetPasswordWithMfa = async (req: Request, res: Response): Promise<void> => {
    const body = passwordResetMfaSchema.parse(req.body)
    res.json(await this.authService.resetPasswordWithMfa(body))
  }

  changeExpiredPassword = async (req: Request, res: Response): Promise<void> => {
    const body = passwordExpiredChangeSchema.parse(req.body)
    const { refreshToken, ...publicPayload } = await this.authService.changeExpiredPassword(body)
    setRefreshTokenCookie(req, res, refreshToken)
    res.json(publicPayload)
  }

  refresh = async (req: Request, res: Response): Promise<void> => {
    assertCookieCsrfProtection(req)
    const rawRefreshToken = getRefreshTokenFromCookie(req)
    try {
      const { refreshToken, ...publicPayload } = await this.authService.refreshSession(rawRefreshToken)
      setRefreshTokenCookie(req, res, refreshToken)
      res.json(publicPayload)
    } catch (err) {
      if (rawRefreshToken) {
        clearRefreshTokenCookie(req, res)
      }
      throw err
    }
  }

  logout = async (req: Request, res: Response): Promise<void> => {
    assertCookieCsrfProtection(req)
    const rawRefreshToken = getRefreshTokenFromCookie(req)
    await this.authService.logout(rawRefreshToken)
    clearRefreshTokenCookie(req, res)
    res.json({ ok: true })
  }

  me = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.authService.getCurrentContext(req.tenantContext!))
  }

  issueApiKey = async (req: Request, res: Response): Promise<void> => {
    const body = issueApiKeySchema.parse(req.body)
    const created = await this.authService.issueApiKey(req.tenantContext!, body)
    res.status(201).json(created)
  }
}
