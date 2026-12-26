import React, { createContext, useContext, useEffect, useMemo, useState } from "react"
import { useResponsive } from "../hooks/useResponsive"

interface ResponsiveContextValue {
  /** 当前视口断点（antd Grid 口径，matchMedia 实时订阅，旋转屏/窗口缩放都会更新）。 */
  breakpoint: ReturnType<typeof useResponsive>
  /** 窄屏（xs/sm，<576px）：移动端形态，Sider 退场、TabBar + 抽屉导航。 */
  isMobile: boolean
  /** 竖屏/窄窗形态：紧凑行布局、底部加分抽屉等。与 isMobile 同口径但语义不同，保留独立字段。 */
  isPortraitMode: boolean
  /** 桌面侧边栏是否收起（仅 ≥576px 有意义；窄屏 Sider 不渲染）。 */
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean | ((prev: boolean) => boolean)) => void
  /** 窄屏「更多」抽屉是否展开（完整菜单）。 */
  mobileMenuOpen: boolean
  setMobileMenuOpen: (open: boolean) => void
}

const ResponsiveContext = createContext<ResponsiveContextValue | null>(null)

const NARROW_QUERY = "(max-width: 575px)"

/**
 * 视口驱动的响应式状态，全应用唯一来源。
 *
 * 历史问题：App.tsx 用 UA + useState 固定初值判定 isPortraitMode（旋转屏不更新），
 * 各页面又各自用视口断点的 useResponsive，两套口径分裂。这里统一为视口驱动：
 * matchMedia 订阅窄屏状态 + useResponsive 订阅完整断点，旋转屏 / iPad 分屏 /
 * 桌面窗口拖窄都会实时触发更新。
 */
export const ResponsiveProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const breakpoint = useResponsive()
  const [isNarrow, setIsNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  useEffect(() => {
    const mql = window.matchMedia(NARROW_QUERY)
    const onChange = (event: MediaQueryListEvent) => {
      setIsNarrow(event.matches)
    }
    mql.addEventListener("change", onChange)
    return () => mql.removeEventListener("change", onChange)
  }, [])

  // 进出窄屏时重置 transient 状态：窄屏下桌面侧边栏无意义；回到宽屏时
  // 清掉窄屏攒下的 collapsed / 移动菜单状态，避免污染宽屏布局。
  useEffect(() => {
    setSidebarCollapsed(false)
    setMobileMenuOpen(false)
  }, [isNarrow])

  const value = useMemo<ResponsiveContextValue>(
    () => ({
      breakpoint,
      isMobile: breakpoint === "xs" || breakpoint === "sm",
      isPortraitMode: breakpoint === "xs" || breakpoint === "sm",
      sidebarCollapsed,
      setSidebarCollapsed,
      mobileMenuOpen,
      setMobileMenuOpen,
    }),
    [breakpoint, sidebarCollapsed, mobileMenuOpen]
  )

  return <ResponsiveContext.Provider value={value}>{children}</ResponsiveContext.Provider>
}

export const useResponsiveContext = (): ResponsiveContextValue => {
  const ctx = useContext(ResponsiveContext)
  if (!ctx) throw new Error("useResponsiveContext must be used within ResponsiveProvider")
  return ctx
}
