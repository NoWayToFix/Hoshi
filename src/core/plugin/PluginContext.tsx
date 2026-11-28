import React, { createContext, useContext, useEffect, useState, useMemo } from "react"
import { PluginRegistry } from "./PluginRegistry"
import { PluginRoute, PluginMenuItem, PluginState } from "./types"

interface PluginContextValue {
  registry: PluginRegistry
  plugins: PluginState[]
  routes: PluginRoute[]
  menuItems: PluginMenuItem[]
  enablePlugin: (id: string) => Promise<boolean>
  disablePlugin: (id: string) => Promise<boolean>
  togglePlugin: (id: string) => Promise<boolean>
  isPluginEnabled: (id: string) => boolean
}

const PluginReactContext = createContext<PluginContextValue | null>(null)

export const PluginProvider: React.FC<{
  registry: PluginRegistry
  children: React.ReactNode
}> = ({ registry, children }) => {
  const [, setTick] = useState(0)

  useEffect(() => {
    return registry.subscribe(() => {
      setTick((t) => t + 1)
    })
  }, [registry])

  const plugins = useMemo(() => registry.getPlugins(), [registry, setTick])
  const routes = useMemo(() => registry.getActiveRoutes(), [registry, setTick])
  const menuItems = useMemo(() => registry.getActiveMenuItems(), [registry, setTick])

  const value: PluginContextValue = useMemo(
    () => ({
      registry,
      plugins,
      routes,
      menuItems,
      enablePlugin: (id: string) => registry.enable(id),
      disablePlugin: (id: string) => registry.disable(id),
      togglePlugin: (id: string) => registry.toggle(id),
      isPluginEnabled: (id: string) => registry.isEnabled(id),
    }),
    [registry, plugins, routes, menuItems]
  )

  return (
    <PluginReactContext.Provider value={value}>
      {children}
    </PluginReactContext.Provider>
  )
}

export const usePlugins = () => {
  const ctx = useContext(PluginReactContext)
  if (!ctx) throw new Error("usePlugins must be used within a PluginProvider")
  return ctx
}

export const useActiveRoutes = () => {
  const { routes } = usePlugins()
  return routes
}

export const useActiveMenuItems = () => {
  const { menuItems } = usePlugins()
  return menuItems
}
