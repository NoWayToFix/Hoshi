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

/**
 * 从 customCss 文本里提取变量名到值的映射（用于补全只写在 CSS 里的品牌色 / 背景）。
 * 值里可能包含 url("data:image/...;base64,...") 这类带引号/分号的内容，扫描时按引号与括号配对处理。
 */
const extractCssVarValues = (css?: string): Record<string, string> => {
  const result: Record<string, string> = {}
  if (!css) return result
  const regex = /(--[a-zA-Z0-9-]+)\s*:/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(css)) !== null) {
    const key = match[1]
    let i = regex.lastIndex
    let depth = 0
    let quote: string | null = null
    let raw = ""
    for (; i < css.length; i++) {
      const ch = css[i]
      if (quote) {
        raw += ch
        if (ch === "\\" && i + 1 < css.length) {
          raw += css[++i]
        } else if (ch === quote) {
          quote = null
        }
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        raw += ch
        continue
      }
      if (ch === "(") {
        depth++
        raw += ch
        continue
      }
      if (ch === ")") {
        if (depth > 0) depth--
        raw += ch
        continue
      }
      if (depth === 0 && (ch === ";" || ch === "}")) break
      raw += ch
    }
    const value = raw.trim()
    if (value && result[key] === undefined) result[key] = value
    regex.lastIndex = Math.max(regex.lastIndex, i)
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

// ────────────────────────────────────────────────────────────
// 品牌色 / 背景检测与独立配置生成
// ────────────────────────────────────────────────────────────

export interface ThemeEssentialsStatus {
  /** 主题是否已经定义了自己的品牌色（config.tdesign 或 customCss 里声明）。 */
  brandConfigured: boolean
  /** 主题是否已经定义了自己的背景（背景色 / 背景图变量或 customCss 里声明）。 */
  backgroundConfigured: boolean
  missingBrandColor: boolean
  missingBackground: boolean
  /** 品牌色或背景任一缺失时，需要为它生成独立配置。 */
  needsIndependentConfig: boolean
}

const BRAND_CSS_VARS = ["--ant-color-primary", "--ss-primary-color"]
const BACKGROUND_CSS_VARS = [
  "--ss-bg-color",
  "--ss-bg-color-light",
  "--ss-bg-color-dark",
  "--ss-bg-image",
]
const BACKGROUND_CUSTOM_KEYS = [
  "--ss-bg-color",
  "--ss-bg-color-light",
  "--ss-bg-color-dark",
  "--ss-bg-image",
  "--ss-bg-blur",
  "--ss-bg-dim",
  "--ss-bg-opacity",
  "--ss-bg-size",
  "--ss-bg-position",
]

const hasText = (value?: string): boolean => Boolean(value && value.trim())

const hasBackgroundValue = (value?: string): boolean => {
  if (!hasText(value)) return false
  const normalized = value!.trim().toLowerCase()
  return normalized !== "none"
}

const hasBackgroundInCustom = (custom?: Record<string, string>): boolean => {
  if (!custom) return false
  return (
    hasText(custom["--ss-bg-color"]) ||
    hasText(custom["--ss-bg-color-light"]) ||
    hasText(custom["--ss-bg-color-dark"]) ||
    hasBackgroundValue(custom["--ss-bg-image"])
  )
}

/** 检测主题自身是否配置了品牌色与背景。 */
export function detectThemeEssentials(theme: themeConfig): ThemeEssentialsStatus {
  const custom = theme.config?.custom || {}
  const tdesign = theme.config?.tdesign || {}
  const cssValues = extractCssVarValues(theme.config?.customCss)

  const brandConfigured =
    hasText(tdesign.brandColor) || BRAND_CSS_VARS.some((key) => hasText(cssValues[key]))
  const backgroundConfigured =
    hasBackgroundInCustom(custom) ||
    BACKGROUND_CSS_VARS.some((key) =>
      key === "--ss-bg-image" ? hasBackgroundValue(cssValues[key]) : hasText(cssValues[key])
    )

  return {
    brandConfigured,
    backgroundConfigured,
    missingBrandColor: !brandConfigured,
    missingBackground: !backgroundConfigured,
    needsIndependentConfig: !brandConfigured || !backgroundConfigured,
  }
}

const cloneValue = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const mergeNonEmpty = (
  base: Record<string, string>,
  override?: Record<string, string>
): Record<string, string> => {
  const next = { ...base }
  Object.entries(override || {}).forEach(([key, value]) => {
    if (typeof value !== "string") return
    if (!value.trim()) return
    if (value.trim().toLowerCase() === "none") return
    next[key] = value
  })
  return next
}

/**
 * 为「缺品牌色 / 背景」的主题挑选补全 donor，按优先级排列：
 * 1. 当前全局主题（同模式时，用户最直观想拿到它现在的样子）
 * 2. 同模式的内置默认主题
 * 3. 当前全局主题（跨模式兜底）
 * 4. 其余主题
 */
export function buildIndependentDonorList(
  target: themeConfig,
  themes: themeConfig[],
  currentTheme?: themeConfig | null
): themeConfig[] {
  const result: themeConfig[] = []
  const add = (candidate?: themeConfig | null) => {
    if (!candidate || !candidate.config) return
    if (candidate.id === target.id) return
    if (result.some((item) => item.id === candidate.id)) return
    result.push(candidate)
  }

  if (currentTheme && currentTheme.mode === target.mode) add(currentTheme)
  const sameModeDefaultId = target.mode === "dark" ? "dark-default" : "light-default"
  add(themes.find((item) => item.id === sameModeDefaultId))
  add(currentTheme)
  const otherModeDefaultId = target.mode === "dark" ? "light-default" : "dark-default"
  add(themes.find((item) => item.id === otherModeDefaultId))
  themes.forEach(add)

  return result
}

/**
 * 从 donor 里深拷贝一份独立配置给 target：
 * - 只补 target 缺失的品牌色 / 背景，target 已有的值不覆盖；
 * - 深拷贝 donor 的 tdesign / custom / antdTokens，避免与任何其他主题共享引用；
 * - 保留 target 自己的 id / name / mode / customCss；target 没有 customCss 时沿用 donor 的。
 * 不需要补全或 donor 不够用时返回 null。
 */
export function buildIndependentThemeConfig(
  target: themeConfig,
  donors: themeConfig | themeConfig[]
): themeConfig | null {
  const status = detectThemeEssentials(target)
  if (!status.needsIndependentConfig) return null

  const donorList = (Array.isArray(donors) ? donors : [donors]).filter(
    (donor) => donor && donor.config && donor.id !== target.id
  )
  if (donorList.length === 0) return null

  const primary = donorList[0]
  const brandDonor = status.missingBrandColor
    ? donorList.find((donor) => detectThemeEssentials(donor).brandConfigured)
    : undefined
  const backgroundDonor = status.missingBackground
    ? donorList.find((donor) => detectThemeEssentials(donor).backgroundConfigured)
    : undefined

  if (status.missingBrandColor && !brandDonor) return null
  if (status.missingBackground && !backgroundDonor) return null

  const primaryTdesign = cloneValue(primary.config?.tdesign || {})
  const brandDonorTdesign = brandDonor ? cloneValue(brandDonor.config?.tdesign || {}) : {}
  const tdesignBase =
    status.missingBrandColor && brandDonor
      ? {
          ...brandDonorTdesign,
          ...primaryTdesign,
        }
      : primaryTdesign
  // donor 的品牌色可能被 primary 的空串覆盖，或只写在 customCss 里，需要兜底取回来
  if (status.missingBrandColor && brandDonor && !hasText(tdesignBase.brandColor)) {
    if (hasText(brandDonorTdesign.brandColor)) {
      tdesignBase.brandColor = brandDonorTdesign.brandColor
    } else {
      const donorCssVars = extractCssVarValues(brandDonor.config?.customCss)
      const brandFromCss = donorCssVars["--ant-color-primary"] || donorCssVars["--ss-primary-color"]
      if (brandFromCss) tdesignBase.brandColor = brandFromCss
    }
  }
  const tdesign = mergeNonEmpty(tdesignBase, target.config?.tdesign)

  const primaryCustom = cloneValue(primary.config?.custom || {})
  const customBase =
    status.missingBackground && backgroundDonor
      ? {
          ...cloneValue(backgroundDonor.config?.custom || {}),
          ...primaryCustom,
        }
      : primaryCustom
  // 背景 donor 的 custom 可能比 primary 更全，但 primary 已有的变量优先。
  // 保证背景相关键在 primary 缺失时由 backgroundDonor 补齐。
  if (status.missingBackground && backgroundDonor && !hasBackgroundInCustom(customBase)) {
    const backgroundCustom = backgroundDonor.config?.custom || {}
    BACKGROUND_CUSTOM_KEYS.forEach((key) => {
      if (backgroundCustom[key] !== undefined) customBase[key] = backgroundCustom[key]
    })
    if (!hasBackgroundInCustom(customBase)) {
      const donorCssVars = extractCssVarValues(backgroundDonor.config?.customCss)
      BACKGROUND_CUSTOM_KEYS.forEach((key) => {
        if (donorCssVars[key] !== undefined) customBase[key] = donorCssVars[key]
      })
    }
  }
  const custom = mergeNonEmpty(customBase, target.config?.custom)

  const antdTokens = {
    ...cloneValue(primary.config?.antdTokens || {}),
    ...cloneValue(target.config?.antdTokens || {}),
  }

  const targetCss = target.config?.customCss
  const customCss = hasText(targetCss) ? targetCss : primary.config?.customCss

  const nextConfig: themeConfig["config"] = { tdesign, custom }
  if (customCss !== undefined) nextConfig.customCss = customCss
  if (Object.keys(antdTokens).length > 0) nextConfig.antdTokens = antdTokens

  const next: themeConfig = {
    ...target,
    config: nextConfig,
  }

  const after = detectThemeEssentials(next)
  if (status.missingBrandColor && after.missingBrandColor) return null
  if (status.missingBackground && after.missingBackground) return null

  return next
}

export interface IndependentThemeResolution {
  theme: themeConfig
  /** 是否生成了新的独立配置（true 时调用方需要把 theme 持久化到目标主题自己的 id 下）。 */
  created: boolean
}

/** 检测并在需要时为单个主题生成独立配置（纯函数，不落库）。 */
export function resolveIndependentTheme(
  theme: themeConfig,
  themes: themeConfig[],
  currentTheme?: themeConfig | null
): IndependentThemeResolution {
  const status = detectThemeEssentials(theme)
  if (!status.needsIndependentConfig) return { theme, created: false }
  const donors = buildIndependentDonorList(theme, themes, currentTheme)
  const next = buildIndependentThemeConfig(theme, donors)
  if (!next) return { theme, created: false }
  return { theme: next, created: true }
}
