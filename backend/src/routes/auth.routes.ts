import { Router } from 'express'
import { AuthController } from '../controllers/auth.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'

export const authRouter = Router()
const controller = new AuthController()

authRouter.get('/bootstrap-status', controller.bootstrapStatus)
authRouter.post('/bootstrap-admin', controller.bootstrapAdmin)
authRouter.post('/install/start', controller.installStart)
authRouter.post('/login', controller.login)
authRouter.post('/login/mfa', controller.loginMfa)
authRouter.post('/login/fido2/options', controller.loginFido2Options)
authRouter.post('/login/fido2/verify', controller.loginFido2Verify)
authRouter.post('/password-reset/request', controller.requestPasswordReset)
authRouter.post('/password-reset/confirm', controller.confirmPasswordReset)
authRouter.post('/password-reset/mfa', controller.resetPasswordWithMfa)
authRouter.post('/password-expired/change', controller.changeExpiredPassword)
authRouter.post('/refresh', controller.refresh)
authRouter.post('/logout', controller.logout)

authRouter.get('/mfa/status', authenticateTenantMiddleware, controller.mfaStatus)
authRouter.post(
  '/mfa/fido2/register-options',
  authenticateTenantMiddleware,
  controller.fido2RegisterOptions
)
authRouter.post(
  '/mfa/fido2/register-verify',
  authenticateTenantMiddleware,
  controller.fido2RegisterVerify
)
authRouter.delete(
  '/mfa/fido2/:credentialId',
  authenticateTenantMiddleware,
  controller.deleteFido2Key
)
authRouter.post(
  '/mfa/recovery-codes/regenerate',
  authenticateTenantMiddleware,
  controller.regenerateRecoveryCodes
)

authRouter.post('/install/mfa-setup', authenticateTenantMiddleware, controller.installMfaSetup)
authRouter.post('/install/verify-mfa', authenticateTenantMiddleware, controller.verifyInstallMfa)
authRouter.put('/install/localization', authenticateTenantMiddleware, controller.installLocalization)
authRouter.post(
  '/install/complete-company',
  authenticateTenantMiddleware,
  controller.completeCompanyInstallation
)

authRouter.get('/me', authenticateTenantMiddleware, controller.me)
authRouter.post(
  '/api-keys',
  authenticateTenantMiddleware,
  requireSectionAccess('Configuración', 'Integraciones', 'create'),
  controller.issueApiKey
)
