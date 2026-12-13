import { Service, Context } from "../kernel"

export type PermissionLevel = "admin" | "points" | "view"

export interface AuthStatus {
  permission: PermissionLevel
  hasAdminPassword: boolean
  hasPointsPassword: boolean
  hasRecoveryString: boolean
}

declare module "../kernel" {
  interface Context {
    auth: AuthService
  }
}

export class AuthService extends Service {
  constructor(ctx: Context) {
    super(ctx, "auth")
  }

  private get api() {
    return (window as any).api
  }

  async getStatus(): Promise<{ success: boolean; data?: AuthStatus; message?: string }> {
    if (!this.api) return { success: false }
    return await this.api.authGetStatus()
  }

  async login(
    password: string
  ): Promise<{ success: boolean; data?: { permission: PermissionLevel }; message?: string }> {
    if (!this.api) return { success: false }
    const res = await this.api.authLogin(password)
    if (res.success && res.data) {
      this.ctx.emit("auth:statusChanged", res.data.permission)
    }
    return res
  }

  async logout(): Promise<{
    success: boolean
    data?: { permission: PermissionLevel }
    message?: string
  }> {
    if (!this.api) return { success: false }
    const res = await this.api.authLogout()
    if (res.success && res.data) {
      this.ctx.emit("auth:statusChanged", res.data.permission)
    }
    return res
  }
}
