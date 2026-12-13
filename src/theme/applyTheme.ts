import { generateColorMap } from "../utils/color"
import type { themeConfig } from "../preload/types"

/**
 * 主题应用层（唯一入口）。
 *
 * 之前 ThemeContext 与 ThemeEditor 各自实现了一份「把主题写进 documentElement」的逻辑，
 * 且预览路径只写不清理，切换编辑对象时会残留上一份主题的 CSS 变量。
 * 这里收敛成单一实现，并统一记录本模块写入过的变量名，切换时精确回收。
 */

export const CUSTOM_THEME_STYLE_ID = "hoshi-custom-theme-css"

/** 存在背景图时挂在 <html> 上，驱动 main.css 里的背景层与半透明壳层。 */
export const BG_IMAGE_CLASS = "ss-has-bg-image"

/** 上一次由本模块写入 documentElement 的 CSS 变量名。 */
let appliedKeys: string[] = []

/** 注入 / 清空自定义 CSS 样式表。 */
export const applyCustomCss = (css?: string) => {
  let styleEl = document.getElementById(CUSTOM_THEME_STYLE_ID) as HTMLStyleElement | null
  if (!css || !css.trim()) {
    if (styleEl) styleEl.textContent = ""
    return
  }
  if (!styleEl) {
    styleEl = document.createElement("style")
    styleEl.id = CUSTOM_THEME_STYLE_ID
    document.head.appendChild(styleEl)
  }
  styleEl.textContent = css
}

/** 回收上一次写入的全部变量。 */
export const clearAppliedThemeVars = () => {
  const root = document.documentElement
  for (const key of appliedKeys) root.style.removeProperty(key)
  appliedKeys = []
}

const parseHex = (value?: string): [number, number, number] | null => {
  if (!value) return null
  const match = /^#?([0-9a-fA-F]{6})$/.exec(value.trim())
  if (!match) return null
  const hex = match[1]
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ]
}

const hasImageValue = (value?: string): boolean => {
  if (!value) return false
  const trimmed = value.trim()
  return trimmed !== "" && trimmed !== "none"
}

/** 壁纸模式下卡片的毛玻璃底：把十六进制卡片底色转成半透明。 */
const glassifyCardBg = (value: string | undefined, mode: "light" | "dark"): string | null => {
  const rgb = parseHex(value)
  if (!rgb) return null
  const alpha = mode === "dark" ? 0.74 : 0.68
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`
}

/**
 * 把主题完整应用到当前文档：
 * 1. 回收旧变量；2. 写入品牌色阶与语义色；3. 写入 `--ss-*` 自定义变量；
 * 4. 解析明暗双值的背景色；5. 补全侧边栏选中态兜底；6. 切换背景图类名；7. 注入自定义 CSS。
 */
export function applyThemeToDocument(theme: themeConfig | null | undefined) {
  const root = document.documentElement
  clearAppliedThemeVars()

  if (!theme) {
    root.removeAttribute("theme-mode")
    root.classList.remove(BG_IMAGE_CLASS)
    applyCustomCss(undefined)
    return
  }

  const mode: "light" | "dark" = theme.mode === "dark" ? "dark" : "light"
  const tdesign = theme.config?.tdesign || {}
  const custom = theme.config?.custom || {}

  const nextKeys: string[] = []
  const setVar = (key: string, value: string) => {
    root.style.setProperty(key, value)
    nextKeys.push(key)
  }

  root.setAttribute("theme-mode", mode)

  const brandColor = tdesign.brandColor || "#0052D9"
  setVar("--ss-primary-color", brandColor)

  const rgb = parseHex(brandColor)
  if (rgb) {
    const [r, g, b] = rgb
    setVar("--ss-primary-rgb", `${r}, ${g}, ${b}`)

    const colorMap = generateColorMap(brandColor, mode)
    Object.entries(colorMap).forEach(([key, value]) => setVar(key, value))

    setVar("--ant-color-primary", brandColor)
    setVar("--ant-color-primary-hover", `rgba(${r}, ${g}, ${b}, 0.85)`)
    setVar("--ant-color-primary-active", `rgba(${r}, ${g}, ${b}, 0.7)`)
    setVar("--ant-color-primary-bg", `rgba(${r}, ${g}, ${b}, 0.1)`)
    setVar("--ant-color-primary-bg-hover", `rgba(${r}, ${g}, ${b}, 0.2)`)
    setVar("--ant-color-primary-border", `rgba(${r}, ${g}, ${b}, 0.3)`)
  }

  if (tdesign.warningColor) setVar("--ant-color-warning", tdesign.warningColor)
  if (tdesign.errorColor) setVar("--ant-color-error", tdesign.errorColor)
  if (tdesign.successColor) setVar("--ant-color-success", tdesign.successColor)

  Object.entries(custom).forEach(([key, value]) => {
    if (value === undefined || value === null) return
    setVar(key, String(value))
  })

  const bgImageActive = hasImageValue(custom["--ss-bg-image"])

  // 明暗双值的背景色：按当前模式解析出实际生效值
  const bgLight = custom["--ss-bg-color-light"]
  const bgDark = custom["--ss-bg-color-dark"]
  if (bgLight || bgDark) {
    const resolved = mode === "dark" ? bgDark || bgLight : bgLight || bgDark
    if (resolved) setVar("--ss-bg-color", resolved)
  }

  // 壁纸模式：应用外壳透明，让壁纸层透出来；卡片改成毛玻璃底保证文字可读。
  if (bgImageActive) {
    setVar("--ss-bg-color", "transparent")
    const glass = glassifyCardBg(custom["--ss-card-bg"], mode)
    if (glass) setVar("--ss-card-bg", glass)
  }

  if (rgb) {
    const [r, g, b] = rgb
    if (!custom["--ss-sidebar-active-bg"]) {
      const alpha = mode === "dark" ? 0.22 : 0.12
      setVar("--ss-sidebar-active-bg", `rgba(${r}, ${g}, ${b}, ${alpha})`)
    }
    if (!custom["--ss-sidebar-active-text"]) {
      setVar("--ss-sidebar-active-text", brandColor)
    }
  }

  root.classList.toggle(BG_IMAGE_CLASS, bgImageActive)

  appliedKeys = nextKeys
  applyCustomCss(theme.config?.customCss)
}
