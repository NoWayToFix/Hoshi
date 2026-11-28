import React, { Suspense } from "react"
import { usePlugins } from "./PluginContext"
import type { PluginRouteRenderContext } from "./types"

export interface SlotProps {
  name: string
  context?: any
  wrapper?: React.ComponentType<{ children: React.ReactNode }>
  fallback?: React.ReactNode
}

export const Slot: React.FC<SlotProps> = ({
  name,
  context,
  wrapper: Wrapper,
  fallback = null,
}) => {
  const { registry } = usePlugins()
  const components = registry.getSlotComponents(name)

  if (!components || components.length === 0) {
    return <>{fallback}</>
  }

  const rendered = components.map((Comp, index) => (
    <Comp key={`${name}-${index}`} {...context} />
  ))

  // 独立 Suspense 边界：插件的 lazy chunk 挂起时不影响宿主页面
  const content = <Suspense fallback={null}>{rendered}</Suspense>

  if (Wrapper) {
    return <Wrapper>{content}</Wrapper>
  }

  return content
}

/**
 * 判断某个插槽当前是否有插件占位。
 * core 页面用它决定按钮是否可用（例如标签功能被拆卸时禁用"编辑标签"）。
 */
export const useSlotAvailable = (name: string): boolean => {
  const { registry } = usePlugins()
  return registry.getSlotComponents(name).length > 0
}

/**
 * 插槽的渲染上下文类型，供 core 页面构造 context 时参考。
 */
export type SlotRenderContext = PluginRouteRenderContext
