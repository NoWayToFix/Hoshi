import React from "react"
import { Context } from "../kernel"
import { StudentService } from "../services/StudentService"
import { ScoreService } from "../services/ScoreService"
import { ReasonService } from "../services/ReasonService"
import { AuthService, PermissionLevel } from "../services/AuthService"

export type PluginCategory =
  | "analytics" // 排行榜、统计分析
  | "history" // 结算、历史记录
  | "display" // 大屏展示、看板
  | "automation" // 自动打分、规则引擎
  | "reward" // 奖品兑换、激励体系
  | "tagging" // 标签、分组
  | "appearance" // 主题定制、外观美化
  | "input" // 虚拟键盘、输入助手
  | "extension" // 其他扩展

export interface PluginMetadata {
  id: string
  name: string
  /** i18n key；存在时优先用它翻译（插件管理页展示），name 作为 fallback */
  nameKey?: string
  version: string
  description: string
  /** i18n key；存在时优先用它翻译（插件管理页展示），description 作为 fallback */
  descriptionKey?: string
  author?: string
  icon?: React.ReactNode
  category: PluginCategory
  defaultEnabled?: boolean
}

export type PluginPermission = PermissionLevel[]

export type PluginScopeStatus = "inactive" | "pending" | "active" | "failed"

export interface PluginRouteRenderContext {
  permission: PermissionLevel
}

export interface PluginRoute {
  path: string
  /** 允许访问该路由的权限级别；缺省 = 不限制 */
  permission?: PluginPermission
  /**
   * 惰性渲染：每次渲染时以当前权限调用，避免注册时固化权限。
   * 与静态 `element` 二选一；同时提供时以 render 为准。
   */
  render?: (ctx: PluginRouteRenderContext) => React.ReactNode
  element?: React.ReactNode
}

export interface PluginMenuItem {
  key: string
  icon: React.ReactNode
  label: string
  /** i18n key；存在时优先用它翻译，label 作为 fallback */
  labelKey?: string
  path: string
  disabled?: boolean
  order?: number
  /** 允许看到/进入该菜单项的权限级别；缺省 = 不限制 */
  permission?: PluginPermission
}

export interface CoreServices {
  students: StudentService
  scores: ScoreService
  reasons: ReasonService
  auth: AuthService
  [key: string]: any
}

export interface PluginContext {
  pluginId: string
  kernel: Context
  services: CoreServices
  effect: (callback: () => void) => () => void
  registerRoute: (route: PluginRoute) => () => void
  registerMenuItem: (item: PluginMenuItem) => () => void
  registerSlot: (slotName: string, component: React.ComponentType<any>) => () => void
  registerService: <T = any>(name: string, service: T) => () => void
  on: (event: string, listener: (...args: any[]) => void) => () => void
  emit: (event: string, ...args: any[]) => boolean
}

export interface PluginDefinition {
  meta: PluginMetadata
  /** 声明依赖的服务名（如 ["students", "scores"]）；缺失时插件保持 pending，待服务就绪后自动激活 */
  inject?: string[]
  routes?: PluginRoute[]
  menuItems?: PluginMenuItem[]
  slots?: Record<string, React.ComponentType<any>>
  setup?: (ctx: PluginContext) => void | (() => void) | Promise<void | (() => void)>
  teardown?: (ctx: PluginContext) => void | Promise<void>
}

export interface PluginState {
  meta: PluginMetadata
  enabled: boolean
  active: boolean
  status: PluginScopeStatus
  error?: string
}
