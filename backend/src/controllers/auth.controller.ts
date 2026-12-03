import type { Request, Response } from 'express'
import { z } from 'zod'
import { AuthService } from '../services/auth.service.ts'
import {
  assertCookieCsrfProtection,
  clearRefreshTokenCookie,
  getRefreshTokenFromCookie,
  setRefreshTokenCookie,
} from '../utils/authCookie.ts'
import { externalReferenceInputSchema } from '../validators/common.validator.ts'

const bootstrapAdminSchema = externalReferenceInputSchema.extend({
  email: z.string().trim().email().max(180),
  fullName: z.string().trim().min(2).max(160),
  password: z.string().min(8).max(128),
  passcode: z.string().max(128).optional(),
})

const loginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(128),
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

  login = async (req: Request, res: Response): Promise<void> => {
    const body = loginSchema.parse(req.body)
    const { refreshToken, ...publicPayload } = await this.authService.login(body)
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
