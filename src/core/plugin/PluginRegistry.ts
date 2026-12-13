import React from "react"
import { invoke } from "@tauri-apps/api/core"
import { Context } from "../kernel"
import {
  PluginDefinition,
  PluginRoute,
  PluginMenuItem,
  PluginContext,
  PluginState,
  PluginScopeStatus,
  CoreServices,
} from "./types"

const STORAGE_KEY = "hoshi:plugins:enabled"
const CONFIGURED_KEY = "hoshi:plugins:configured"

export class PluginRegistry {
  private plugins: Map<string, PluginDefinition> = new Map()
  private enabledIds: Set<string> = new Set()
  private scopes: Map<string, Context> = new Map()
  private activeContexts: Map<string, PluginContext> = new Map()
  private statuses: Map<string, PluginScopeStatus> = new Map()
  private errors: Map<string, string> = new Map()
  private dynamicRoutes: Map<string, PluginRoute[]> = new Map()
  private dynamicMenuItems: Map<string, PluginMenuItem[]> = new Map()
  private dynamicSlots: Map<string, Map<string, React.ComponentType<any>[]>> = new Map()
  private listeners: Set<() => void> = new Set()

  constructor(
    private kernel: Context,
    private services: CoreServices
  ) {
    this.loadPersistedState()
  }

  private loadPersistedState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed)) {
          this.enabledIds = new Set(parsed)
        }
      }
    } catch (e) {
      console.warn("Failed to read persisted plugin state:", e)
    }
  }

  private savePersistedState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(this.enabledIds)))
    } catch (e) {
      console.warn("Failed to persist plugin state:", e)
    }
    this.syncBackendEnabledState()
  }

  private syncBackendEnabledState() {
    if (typeof window === "undefined" || !(window as any).__TAURI_INTERNALS__) return
    invoke("plugin_set_enabled", { enabledIds: Array.from(this.enabledIds) }).catch(() => void 0)
  }

  private notify() {
    this.listeners.forEach((listener) => {
      try {
        listener()
      } catch (e) {
        console.error("Error in PluginRegistry listener:", e)
      }
    })
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  register(plugin: PluginDefinition): this {
    if (this.plugins.has(plugin.meta.id)) {
      console.warn(`Plugin "${plugin.meta.id}" is already registered.`)
      return this
    }
    this.plugins.set(plugin.meta.id, plugin)
    this.statuses.set(plugin.meta.id, "inactive")

    // 用户从未主动配置过（首次安装 / 新增插件）时，按 defaultEnabled 决定初始状态；
    // 已配置过的插件保持用户选择不变。
    const configured = localStorage.getItem(CONFIGURED_KEY) === "1"
    if (!configured && plugin.meta.defaultEnabled !== false) {
      this.enabledIds.add(plugin.meta.id)
      this.savePersistedState()
    }

    if (this.enabledIds.has(plugin.meta.id)) {
      this.activatePlugin(plugin)
    }

    this.notify()
    return this
  }

  private hasMissingDependencies(plugin: PluginDefinition): boolean {
    if (!plugin.inject || plugin.inject.length === 0) return false
    return plugin.inject.some((dep) => (this.services as any)[dep] === undefined)
  }

  /** 当新服务注册或注销时，重新调度处于 pending 或依赖该服务的插件 */
  private reconcileDependencies() {
    this.plugins.forEach((plugin, id) => {
      if (!this.enabledIds.has(id)) return
      const status = this.statuses.get(id)
      const missing = this.hasMissingDependencies(plugin)
      if (status === "pending" && !missing) {
        this.activatePlugin(plugin)
      } else if (status === "active" && missing) {
        this.deactivatePlugin(id, "pending")
      }
    })
  }

  private createContext(pluginId: string, scope: Context): PluginContext {
    return {
      pluginId,
      kernel: scope,
      services: this.services,
      effect: (callback: () => void) => scope.effect(callback),
      registerRoute: (route: PluginRoute) => {
        if (!this.dynamicRoutes.has(pluginId)) {
          this.dynamicRoutes.set(pluginId, [])
        }
        this.dynamicRoutes.get(pluginId)!.push(route)
        this.notify()

        return scope.effect(() => {
          const routes = this.dynamicRoutes.get(pluginId) || []
          this.dynamicRoutes.set(
            pluginId,
            routes.filter((r) => r.path !== route.path)
          )
          this.notify()
        })
      },
      registerMenuItem: (item: PluginMenuItem) => {
        if (!this.dynamicMenuItems.has(pluginId)) {
          this.dynamicMenuItems.set(pluginId, [])
        }
        this.dynamicMenuItems.get(pluginId)!.push(item)
        this.notify()

        return scope.effect(() => {
          const items = this.dynamicMenuItems.get(pluginId) || []
          this.dynamicMenuItems.set(
            pluginId,
            items.filter((i) => i.key !== item.key)
          )
          this.notify()
        })
      },
      registerSlot: (slotName: string, component: React.ComponentType<any>) => {
        if (!this.dynamicSlots.has(pluginId)) {
          this.dynamicSlots.set(pluginId, new Map())
        }
        const pluginSlotMap = this.dynamicSlots.get(pluginId)!
        if (!pluginSlotMap.has(slotName)) {
          pluginSlotMap.set(slotName, [])
        }
        pluginSlotMap.get(slotName)!.push(component)
        this.notify()

        return scope.effect(() => {
          const comps = pluginSlotMap.get(slotName) || []
          pluginSlotMap.set(
            slotName,
            comps.filter((c) => c !== component)
          )
          this.notify()
        })
      },
      registerService: <T = any>(name: string, service: T) => {
        ;(this.services as any)[name] = service
        this.reconcileDependencies()

        return scope.effect(() => {
          if ((this.services as any)[name] === service) {
            delete (this.services as any)[name]
            this.reconcileDependencies()
          }
        })
      },
      on: (event: string, listener: (...args: any[]) => void) => {
        scope.on(event, listener)
        return () => {
          scope.off(event, listener)
        }
      },
      emit: (event: string, ...args: any[]) => {
        return scope.emit(event, ...args)
      },
    }
  }

  private activatePlugin(plugin: PluginDefinition) {
    const pluginId = plugin.meta.id
    if (this.scopes.has(pluginId)) {
      this.deactivatePlugin(pluginId)
    }

    this.errors.delete(pluginId)

    if (this.hasMissingDependencies(plugin)) {
      this.statuses.set(pluginId, "pending")
      this.notify()
      return
    }

    // 为每个插件创建独立的 EffectScope（子 Context），卸载时一键 dispose
    const scope = this.kernel.extend()
    const ctx = this.createContext(pluginId, scope)

    this.scopes.set(pluginId, scope)
    this.activeContexts.set(pluginId, ctx)
    this.statuses.set(pluginId, "active")

    if (plugin.routes && plugin.routes.length > 0) {
      plugin.routes.forEach((r) => ctx.registerRoute(r))
    }

    if (plugin.menuItems && plugin.menuItems.length > 0) {
      plugin.menuItems.forEach((m) => ctx.registerMenuItem(m))
    }

    if (plugin.slots) {
      Object.entries(plugin.slots).forEach(([slotName, comp]) => {
        ctx.registerSlot(slotName, comp)
      })
    }

    try {
      if (plugin.setup) {
        const result = plugin.setup(ctx)
        if (typeof result === "function") {
          scope.effect(result)
        } else if (result && typeof (result as any).then === "function") {
          ;(result as Promise<any>)
            .then((fn) => {
              if (!this.scopes.has(pluginId)) {
                if (typeof fn === "function") fn()
                return
              }
              if (typeof fn === "function") scope.effect(fn)
            })
            .catch((err) => {
              console.error(`Async setup error for plugin "${pluginId}":`, err)
              this.errors.set(pluginId, err instanceof Error ? err.message : String(err))
              this.deactivatePlugin(pluginId, "failed")
              this.notify()
            })
        }
      }
    } catch (e) {
      console.error(`Error during plugin setup for "${pluginId}":`, e)
      this.errors.set(pluginId, e instanceof Error ? e.message : String(e))
      this.deactivatePlugin(pluginId, "failed")
    }
  }

  private deactivatePlugin(pluginId: string, nextStatus: PluginScopeStatus = "inactive") {
    const scope = this.scopes.get(pluginId)
    this.scopes.delete(pluginId)

    const plugin = this.plugins.get(pluginId)
    const ctx = this.activeContexts.get(pluginId)
    this.activeContexts.delete(pluginId)

    if (plugin?.teardown && ctx) {
      try {
        plugin.teardown(ctx)
      } catch (e) {
        console.error(`Error during teardown for plugin "${pluginId}":`, e)
      }
    }

    if (scope) {
      try {
        scope.dispose()
      } catch (e) {
        console.error(`Error disposing scope for plugin "${pluginId}":`, e)
      }
    }

    this.dynamicRoutes.delete(pluginId)
    this.dynamicMenuItems.delete(pluginId)
    this.dynamicSlots.delete(pluginId)
    this.statuses.set(pluginId, nextStatus)
  }

  async enable(pluginId: string): Promise<boolean> {
    const plugin = this.plugins.get(pluginId)
    if (!plugin) return false

    if (!this.enabledIds.has(pluginId)) {
      this.enabledIds.add(pluginId)
      this.markConfigured()
      this.savePersistedState()
      this.activatePlugin(plugin)
      this.notify()
    }
    return true
  }

  async disable(pluginId: string): Promise<boolean> {
    if (this.enabledIds.has(pluginId)) {
      this.enabledIds.delete(pluginId)
      this.markConfigured()
      this.savePersistedState()
      this.errors.delete(pluginId)
      this.deactivatePlugin(pluginId, "inactive")
      this.notify()
    }
    return true
  }

  private markConfigured() {
    try {
      localStorage.setItem(CONFIGURED_KEY, "1")
    } catch {
      void 0
    }
  }

  async toggle(pluginId: string): Promise<boolean> {
    if (this.isEnabled(pluginId)) {
      return this.disable(pluginId)
    } else {
      return this.enable(pluginId)
    }
  }

  isEnabled(pluginId: string): boolean {
    return this.enabledIds.has(pluginId)
  }

  getEnabledIds(): string[] {
    return Array.from(this.enabledIds)
  }

  getPlugins(): PluginState[] {
    const list: PluginState[] = []
    this.plugins.forEach((plugin, id) => {
      const status = this.statuses.get(id) ?? "inactive"
      list.push({
        meta: plugin.meta,
        enabled: this.enabledIds.has(id),
        active: status === "active",
        status,
        error: this.errors.get(id),
      })
    })
    return list
  }

  getActiveRoutes(): PluginRoute[] {
    const routes: PluginRoute[] = []
    this.dynamicRoutes.forEach((list) => {
      routes.push(...list)
    })
    return routes
  }

  getActiveMenuItems(): PluginMenuItem[] {
    const items: PluginMenuItem[] = []
    this.dynamicMenuItems.forEach((list) => {
      items.push(...list)
    })
    return items.sort((a, b) => (a.order ?? 100) - (b.order ?? 100))
  }

  getSlotComponents(slotName: string): React.ComponentType<any>[] {
    const comps: React.ComponentType<any>[] = []
    this.dynamicSlots.forEach((slotMap) => {
      const list = slotMap.get(slotName)
      if (list) {
        comps.push(...list)
      }
    })
    return comps
  }
}
