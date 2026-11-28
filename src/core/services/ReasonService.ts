import { Service, Context } from "../kernel"

export interface Reason {
  id: number
  content: string
  delta: number
  category: string
}

declare module "../kernel" {
  interface Context {
    reasons: ReasonService
  }
}

export class ReasonService extends Service {
  constructor(ctx: Context) {
    super(ctx, "reasons")
  }

  private get api() {
    return (window as any).api
  }

  async findAll(): Promise<{ success: boolean; data: Reason[]; message?: string }> {
    if (!this.api) return { success: false, data: [] }
    return await this.api.queryReasons()
  }

  async create(data: { content: string; delta: number; category: string }): Promise<{
    success: boolean
    data?: number
    message?: string
  }> {
    if (!this.api) return { success: false }
    const res = await this.api.createReason(data)
    if (res.success) {
      this.ctx.emit("reason:created", res.data)
      this.ctx.emit("data:updated", { category: "reasons" })
    }
    return res
  }

  async update(
    id: number,
    data: { content?: string; delta?: number; category?: string }
  ): Promise<{ success: boolean; message?: string }> {
    if (!this.api) return { success: false }
    const res = await this.api.updateReason(id, data)
    if (res.success) {
      this.ctx.emit("reason:updated", { id, data })
      this.ctx.emit("data:updated", { category: "reasons" })
    }
    return res
  }

  async delete(id: number): Promise<{ success: boolean; message?: string }> {
    if (!this.api) return { success: false }
    const res = await this.api.deleteReason(id)
    if (res.success) {
      this.ctx.emit("reason:deleted", { id })
      this.ctx.emit("data:updated", { category: "reasons" })
    }
    return res
  }
}
