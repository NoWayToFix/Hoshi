import { useEffect, useState } from "react"
import { Grid } from "antd"

const { useBreakpoint } = Grid

export type Breakpoint = "xs" | "sm" | "md" | "lg" | "xl" | "xxl"

/**
 * 断点阈值与 antd Grid 断点对齐（xs <576、sm ≥576、md ≥768、lg ≥992、xl ≥1200、xxl ≥1600）。
 * 历史上这里是自研的一套（xs:480），与 antd 组件级断点（Table responsive 列、
 * Row/Col、Form 自动竖排）同名不同义，会导致「组件按 antd 断点隐藏、布局按自研断点切换」错位，
 * 故统一收敛到 antd 口径。
 */
const BREAKPOINT_WIDTHS: Record<Exclude<Breakpoint, "xs">, number> = {
  sm: 576,
  md: 768,
  lg: 992,
  xl: 1200,
  xxl: 1600,
}

/** 按视口宽度计算断点（与 antd matchMedia 断点等价，用于首帧兜底）。 */
export function breakpointFromWidth(width: number): Breakpoint {
  if (width < BREAKPOINT_WIDTHS.sm) return "xs"
  if (width < BREAKPOINT_WIDTHS.md) return "sm"
  if (width < BREAKPOINT_WIDTHS.lg) return "md"
  if (width < BREAKPOINT_WIDTHS.xl) return "lg"
  if (width < BREAKPOINT_WIDTHS.xxl) return "xl"
  return "xxl"
}

/**
 * 当前视口断点。基于 antd `Grid.useBreakpoint()`（matchMedia 实时订阅，
 * 旋转屏 / Tauri 窗口缩放都会触发更新）。
 *
 * antd 的实现首帧返回空对象（订阅在 effect 里建立），这里用视口宽度兜底，
 * 避免首帧按错误断点渲染造成布局跳变。
 */
export function useResponsive(): Breakpoint {
  const screens = useBreakpoint()
  const matched = (["xxl", "xl", "lg", "md", "sm", "xs"] as const).find((key) => screens[key])
  if (matched) return matched
  return breakpointFromWidth(window.innerWidth)
}

export function useScreenSize() {
  // 惰性初始化：首帧即取真实视口尺寸，避免 (0,0) → 实际值 的两段渲染
  const [screenSize, setScreenSize] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }))

  useEffect(() => {
    const handleResize = () => {
      setScreenSize({
        width: window.innerWidth,
        height: window.innerHeight,
      })
    }

    window.addEventListener("resize", handleResize)
    return () => window.removeEventListener("resize", handleResize)
  }, [])

  return screenSize
}

/** 窄屏（antd xs/sm，<576px）——移动端形态判定，与 ResponsiveContext.isMobile 同口径。 */
export function useIsMobile() {
  const breakpoint = useResponsive()
  return breakpoint === "xs" || breakpoint === "sm"
}

export function useIsTablet() {
  const breakpoint = useResponsive()
  return breakpoint === "md"
}

export function useIsDesktop() {
  const breakpoint = useResponsive()
  return breakpoint === "lg" || breakpoint === "xl" || breakpoint === "xxl"
}
