import { Service, Context } from "../kernel"

export interface ScoreEvent {
  id: number
  uuid: string
  student_name: string
  reason_content: string
  delta: number
  val_prev: number
  val_curr: number
  event_time: string
}

export interface AddScoreParams {
  studentName: string
  reasonContent: string
  delta: number
}

declare module "../kernel" {
  interface Context {
    scores: ScoreService
  }
}

export class ScoreService extends Service {
  constructor(ctx: Context) {
    super(ctx, "scores")
  }

  private get api() {
    return (window as any).api
  }

  async addScore(
    params: AddScoreParams
  ): Promise<{ success: boolean; data?: number; message?: string }> {
    if (!this.api) return { success: false }
    const res = await this.api.createEvent(params)
    if (res.success) {
      this.ctx.emit("score:changed", { ...params, id: res.data })
      this.ctx.emit("data:updated", { category: "events" })
    }
    return res
  }

  async batchAddScore(
    studentNames: string[],
    delta: number,
    reasonContent: string
  ): Promise<{ success: boolean; succeeded: string[]; failed: string[]; message?: string }> {
    const succeeded: string[] = []
    const failed: string[] = []

    for (const name of studentNames) {
      try {
        const res = await this.addScore({
          studentName: name,
          delta,
          reasonContent,
        })
        if (res.success) {
          succeeded.push(name)
        } else {
          failed.push(name)
        }
      } catch {
        failed.push(name)
      }
    }

    return {
      success: failed.length === 0,
      succeeded,
      failed,
    }
  }

  async revertEvent(uuid: string): Promise<{ success: boolean; message?: string }> {
    if (!this.api) return { success: false }
    const res = await this.api.deleteEvent(uuid)
    if (res.success) {
      this.ctx.emit("score:reverted", { uuid })
      this.ctx.emit("data:updated", { category: "events" })
    }
    return res
  }

  async queryRecentEvents(
    limit: number = 10
  ): Promise<{ success: boolean; data: ScoreEvent[]; message?: string }> {
    if (!this.api) return { success: false, data: [] }
    return await this.api.queryEvents({ limit })
  }

  async queryEventsByStudent(
    studentName: string,
    limit: number = 50,
    startTime?: string
  ): Promise<{ success: boolean; data: ScoreEvent[]; message?: string }> {
    if (!this.api) return { success: false, data: [] }
    return await this.api.queryEventsByStudent({ studentName, limit, startTime })
  }
}
