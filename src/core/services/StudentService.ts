import { Service, Context } from "../kernel"

export interface Student {
  id: number
  name: string
  score: number
  reward_points?: number
  extra_json?: string | null
}

export interface StudentQueryParams {
  limit?: number
  offset?: number
  search?: string
}

declare module "../kernel" {
  interface Context {
    students: StudentService
  }
}

export class StudentService extends Service {
  constructor(ctx: Context) {
    super(ctx, "students")
  }

  private get api() {
    return (window as any).api
  }

  async findAll(
    params: StudentQueryParams = {}
  ): Promise<{ success: boolean; data: Student[]; message?: string }> {
    if (!this.api) return { success: false, data: [] }
    return await this.api.queryStudents(params)
  }

  async create(data: {
    name: string
  }): Promise<{ success: boolean; data?: number; message?: string }> {
    if (!this.api) return { success: false }
    const res = await this.api.createStudent(data)
    if (res.success) {
      this.ctx.emit("student:created", { name: data.name, id: res.data })
      this.ctx.emit("data:updated", { category: "students" })
    }
    return res
  }

  async update(id: number, data: any): Promise<{ success: boolean; message?: string }> {
    if (!this.api) return { success: false }
    const res = await this.api.updateStudent(id, data)
    if (res.success) {
      this.ctx.emit("student:updated", { id, data })
      this.ctx.emit("data:updated", { category: "students" })
    }
    return res
  }

  async delete(id: number): Promise<{ success: boolean; message?: string }> {
    if (!this.api) return { success: false }
    const res = await this.api.deleteStudent(id)
    if (res.success) {
      this.ctx.emit("student:deleted", { id })
      this.ctx.emit("data:updated", { category: "students" })
    }
    return res
  }

  async importFromXlsx(names: string[]): Promise<{
    success: boolean
    data?: { inserted: number; skipped: number; total: number }
    message?: string
  }> {
    if (!this.api) return { success: false }
    const res = await this.api.importStudentsFromXlsx({ names })
    if (res.success) {
      this.ctx.emit("student:imported", res.data)
      this.ctx.emit("data:updated", { category: "students" })
    }
    return res
  }
}
