/**
 * 主题编辑器共用的预设色板 / 渐变预设与颜色工具。
 *
 * 这些常量同时被「快速主题设置」「主题配置页」等复用组件使用，
 * 放在一起避免两份预设列表漂移。
 */

export const DEFAULT_BRAND_COLOR = "#0052D9"

export const presetPrimaryColors = [
  "#1677FF",
  "#2F54EB",
  "#722ED1",
  "#EB2F96",
  "#F5222D",
  "#FA8C16",
  "#FADB14",
  "#52C41A",
  "#13C2C2",
]

export interface GradientPreset {
  id: string
  labelKey: string
  light: string
  dark: string
}

export const presetGradients: GradientPreset[] = [
  {
    id: "blue",
    labelKey: "blue",
    light: "linear-gradient(180deg, #f7fbff 0%, #f1f7ff 55%, #f8f9fc 100%)",
    dark: "linear-gradient(180deg, #0f1220 0%, #101524 55%, #0b0d16 100%)",
  },
  {
    id: "pink",
    labelKey: "pink",
    light: "linear-gradient(180deg, #fff7f1 0%, #fff1f1 55%, #f7f7fb 100%)",
    dark: "linear-gradient(180deg, #1a0f14 0%, #1d1218 55%, #120c10 100%)",
  },
  {
    id: "cyan",
    labelKey: "cyan",
    light: "linear-gradient(180deg, #f0f9ff 0%, #e0f2fe 55%, #f0f9ff 100%)",
    dark: "linear-gradient(180deg, #050b10 0%, #06121a 55%, #05070a 100%)",
  },
  {
    id: "purple",
    labelKey: "purple",
    light: "linear-gradient(180deg, #faf5ff 0%, #f3e8ff 55%, #faf5ff 100%)",
    dark: "linear-gradient(180deg, #0f0a14 0%, #151020 55%, #0d0910 100%)",
  },
]

export const normalizeHex = (value: string): string | null => {
  const s = String(value || "").trim()
  if (!s) return null
  const m = s.match(/^#?([0-9a-fA-F]{6})$/)
  if (!m) return null
  return `#${m[1].toUpperCase()}`
}

export const buildGradient = (a: string, b: string, dir: "v" | "h" | "d"): string => {
  const angle = dir === "h" ? "90deg" : dir === "d" ? "135deg" : "180deg"
  return `linear-gradient(${angle}, ${a} 0%, ${b} 100%)`
}

/** 若当前背景正好是某个内置预设渐变，切换明暗时顺手换成同预设的另一套色。 */
export const matchPresetGradient = (value?: string): GradientPreset | undefined => {
  if (!value) return undefined
  return presetGradients.find((g) => g.light === value || g.dark === value)
}
