import type { themeConfig } from "../preload/types"

/**
 * 主题完整度检测。
 *
 * 用户自己写的 CSS 主题经常只覆盖一两个变量（比如只改了圆角和卡片阴影），
 * 没有定义品牌色、背景、文字色这些基础项。应用之后界面会fallback到
 * applyThemeToDocument 里的硬编码缺省值，跟当前明暗模式不一定搭。
 *
 * 这里把「这个主题到底定义了哪些视觉基础项」检测出来，缺的从同模式的
 * 内置默认主题（light-default / dark-default）里补，让 CSS 主题也有完整的底色。
 */

export type DetectionCategory = "brand" | "background" | "text" | "surface" | "border"

export interface DetectionItem {
  key: string
  label: string
  category: DetectionCategory
  /** 在 config.custom 或 config.tdesign 里有没有。 */
  inConfig: boolean
  /** 在 customCss 文本里有没有声明。 */
  inCss: boolean
}

export interface DetectionReport {
  items: DetectionItem[]
  /** 有多少项缺失。 */
  missingCount: number
  /** 全部齐了没有。 */
  complete: boolean
}

/** 要检测的变量清单。 */
const DETECTION_KEYS: Omit<DetectionItem, "inConfig" | "inCss">[] = [
  { key: "brandColor", label: "品牌主色", category: "brand" },
  { key: "--ss-bg-color", label: "全局背景", category: "background" },
  { key: "--ss-card-bg", label: "卡片背景", category: "surface" },
  { key: "--ss-header-bg", label: "顶部栏背景", category: "surface" },
  { key: "--ss-sidebar-bg", label: "侧边栏背景", category: "surface" },
  { key: "--ss-text-main", label: "主要文字", category: "text" },
  { key: "--ss-text-secondary", label: "次要文字", category: "text" },
  { key: "--ss-border-color", label: "边框颜色", category: "border" },
]

/** 从 customCss 文本里提取所有 `--xxx: yyy` 声明的变量名。 */
const extractCssVarNames = (css?: string): Set<string> => {
  const result = new Set<string>()
  if (!css) return result
  const regex = /(--[a-zA-Z0-9-]+)\s*:/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(css)) !== null) {
    result.add(match[1])
  }
  return result
}

/** 检测一个主题定义了哪些基础视觉项，缺了哪些。 */
export function detectThemeCompleteness(theme: themeConfig): DetectionReport {
  const custom = theme.config?.custom || {}
  const tdesign = theme.config?.tdesign || {}
  const cssVars = extractCssVarNames(theme.config?.customCss)

  const items: DetectionItem[] = DETECTION_KEYS.map((def) => {
    if (def.key === "brandColor") {
      return {
        ...def,
        inConfig: Boolean(tdesign.brandColor),
        inCss: cssVars.has("--ant-color-primary") || cssVars.has("--ss-primary-color"),
      }
    }
    return {
      ...def,
      inConfig: Boolean(custom[def.key]),
      inCss: cssVars.has(def.key),
    }
  })

  const missingCount = items.filter((i) => !i.inConfig && !i.inCss).length
  return { items, missingCount, complete: missingCount === 0 }
}

/**
 * 从 donor 主题（通常是 light-default / dark-default）里取出缺失项的值，
 * 生成一个补丁，可以 merge 进被检测主题的 config。
 *
 * brandColor 缺了就补到 tdesign，其余补到 custom。
 */
export function buildCompletionPatch(
  theme: themeConfig,
  donor: themeConfig
): { tdesign?: Record<string, string>; custom?: Record<string, string> } | null {
  const report = detectThemeCompleteness(theme)
  if (report.complete) return null

  const donorCustom = donor.config?.custom || {}
  const donorTdesign = donor.config?.tdesign || {}

  const tdesignPatch: Record<string, string> = {}
  const customPatch: Record<string, string> = {}

  for (const item of report.items) {
    if (item.inConfig || item.inCss) continue

    if (item.key === "brandColor") {
      if (donorTdesign.brandColor) tdesignPatch.brandColor = donorTdesign.brandColor
    } else if (donorCustom[item.key]) {
      customPatch[item.key] = donorCustom[item.key]
    }
  }

  if (Object.keys(tdesignPatch).length === 0 && Object.keys(customPatch).length === 0) {
    return null
  }

  return {
    tdesign: Object.keys(tdesignPatch).length > 0 ? tdesignPatch : undefined,
    custom: Object.keys(customPatch).length > 0 ? customPatch : undefined,
  }
}

/** 把补丁合并进一个主题，返回新主题（不修改原对象）。 */
export function applyCompletionPatch(
  theme: themeConfig,
  patch: { tdesign?: Record<string, string>; custom?: Record<string, string> }
): themeConfig {
  const next: themeConfig = {
    ...theme,
    config: {
      ...theme.config,
      tdesign: { ...(theme.config?.tdesign || {}), ...(patch.tdesign || {}) },
      custom: { ...(theme.config?.custom || {}), ...(patch.custom || {}) },
    },
  }
  return next
}

const CATEGORY_LABELS: Record<DetectionCategory, string> = {
  brand: "品牌色",
  background: "背景",
  text: "文字",
  surface: "面板",
  border: "边框",
}

export { CATEGORY_LABELS }
