import React from "react"
import { Context } from "../kernel"
import {
  PluginDefinition,
  PluginRoute,
  PluginMenuItem,
  PluginContext,
  PluginState,
  CoreServices,
} from "./types"

const STORAGE_KEY = "hoshi:plugins:enabled"
const CONFIGURED_KEY = "hoshi:plugins:configured"

export class PluginRegistry {
  private plugins: Map<string, PluginDefinition> = new Map()
  private enabledIds: Set<string> = new Set()
  private cleanupFns: Map<string, (() => void)[]> = new Map()
  private activeContexts: Map<string, PluginContext> = new Map()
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

  private createContext(pluginId: string): {
    ctx: PluginContext
    cleanups: (() => void)[]
  } {
    const cleanups: (() => void)[] = []
    const self = this

    const ctx: PluginContext = {
      pluginId,
      kernel: this.kernel,
      services: this.services,
      registerRoute(route: PluginRoute) {
        if (!self.dynamicRoutes.has(pluginId)) {
          self.dynamicRoutes.set(pluginId, [])
        }
        self.dynamicRoutes.get(pluginId)!.push(route)
        self.notify()

        const cleanup = () => {
          const routes = self.dynamicRoutes.get(pluginId) || []
          self.dynamicRoutes.set(
            pluginId,
            routes.filter((r) => r.path !== route.path)
          )
          self.notify()
        }
        cleanups.push(cleanup)
        return cleanup
      },
      registerMenuItem(item: PluginMenuItem) {
        if (!self.dynamicMenuItems.has(pluginId)) {
          self.dynamicMenuItems.set(pluginId, [])
        }
        self.dynamicMenuItems.get(pluginId)!.push(item)
        self.notify()

        const cleanup = () => {
          const items = self.dynamicMenuItems.get(pluginId) || []
          self.dynamicMenuItems.set(
            pluginId,
            items.filter((i) => i.key !== item.key)
          )
          self.notify()
        }
        cleanups.push(cleanup)
        return cleanup
      },
      registerSlot(slotName: string, component: React.ComponentType<any>) {
        if (!self.dynamicSlots.has(pluginId)) {
          self.dynamicSlots.set(pluginId, new Map())
        }
        const pluginSlotMap = self.dynamicSlots.get(pluginId)!
        if (!pluginSlotMap.has(slotName)) {
          pluginSlotMap.set(slotName, [])
        }
        pluginSlotMap.get(slotName)!.push(component)
        self.notify()

        const cleanup = () => {
          const comps = pluginSlotMap.get(slotName) || []
          pluginSlotMap.set(
            slotName,
            comps.filter((c) => c !== component)
          )
          self.notify()
        }
        cleanups.push(cleanup)
        return cleanup
      },
      registerService<T = any>(name: string, service: T) {
        ;(self.services as any)[name] = service
        self.kernel.effect(() => {
          if ((self.services as any)[name] === service) {
            delete (self.services as any)[name]
          }
        })
        const cleanup = () => {
          if ((self.services as any)[name] === service) {
            delete (self.services as any)[name]
          }
        }
        cleanups.push(cleanup)
        return cleanup
      },
      on(event: string, listener: (...args: any[]) => void) {
        self.kernel.on(event, listener)
        const cleanup = () => {
          self.kernel.off(event, listener)
        }
        cleanups.push(cleanup)
        return cleanup
      },
      emit(event: string, ...args: any[]) {
        return self.kernel.emit(event, ...args)
      },
    }

    return { ctx, cleanups }
  }

  private activatePlugin(plugin: PluginDefinition) {
    const pluginId = plugin.meta.id
    if (this.cleanupFns.has(pluginId)) {
      this.deactivatePlugin(pluginId)
    }

    const { ctx, cleanups } = this.createContext(pluginId)

    // 注册静态声明的路由
    if (plugin.routes && plugin.routes.length > 0) {
      plugin.routes.forEach((r) => ctx.registerRoute(r))
    }

    // 注册静态声明的菜单项
    if (plugin.menuItems && plugin.menuItems.length > 0) {
      plugin.menuItems.forEach((m) => ctx.registerMenuItem(m))
    }

    // 注册静态声明的插槽
    if (plugin.slots) {
      Object.entries(plugin.slots).forEach(([slotName, comp]) => {
        ctx.registerSlot(slotName, comp)
      })
    }

    // 执行 setup
    try {
      if (plugin.setup) {
        const result = plugin.setup(ctx)
        if (typeof result === "function") {
          cleanups.push(result)
        } else if (result && typeof (result as any).then === "function") {
          ;(result as Promise<any>).then((fn) => {
            if (typeof fn === "function") cleanups.push(fn)
          })
        }
      }
    } catch (e) {
      console.error(`Error during plugin setup for "${pluginId}":`, e)
    }

    this.cleanupFns.set(pluginId, cleanups)
    this.activeContexts.set(pluginId, ctx)
  }

  private deactivatePlugin(pluginId: string) {
    const cleanups = this.cleanupFns.get(pluginId) || []
    cleanups.forEach((fn) => {
      try {
        fn()
      } catch (e) {
        console.error(`Error cleaning up plugin "${pluginId}":`, e)
      }
    })
    this.cleanupFns.delete(pluginId)
    this.dynamicRoutes.delete(pluginId)
    this.dynamicMenuItems.delete(pluginId)
    this.dynamicSlots.delete(pluginId)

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
      this.deactivatePlugin(pluginId)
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
      list.push({
        meta: plugin.meta,
        enabled: this.enabledIds.has(id),
        active: this.cleanupFns.has(id),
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
