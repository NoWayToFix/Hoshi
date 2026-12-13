/**
 * 壁纸模式下文字对比度检测与自适应。
 *
 * 壁纸铺满全屏，侧边栏和顶部栏的文字直接坐在壁纸上（卡片有毛玻璃底，
 * 相对安全）。如果壁纸某块区域跟文字色亮度接近，文字就看不清。
 *
 * 做法：把壁纸图加载进 canvas，在文字常出现的几个区域（侧边栏 / 顶部栏 /
 * 内容区）分别采样平均亮度，算出叠加 opacity 与 dim 遮罩之后的有效背景
 * 亮度，再跟当前文字色算 WCAG 对比度。
 *
 * 文字色完全由背景采样亮度决定：
 * - 采样过暗 → 文字改成亮色（白）；
 * - 采样过亮 → 文字改成黑色；
 * - 亮度居中 → 保持当前文字色（只做对比度提示）。
 */

/** sRGB 相对亮度，0（纯黑）~ 1（纯白）。 */
const relativeLuminance = (r: number, g: number, b: number): number => {
  const ch = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}

/** WCAG 对比度，1（无差别）~ 21（黑白）。 */
const contrastRatio = (lum1: number, lum2: number): number => {
  const light = Math.max(lum1, lum2)
  const dark = Math.min(lum1, lum2)
  return (light + 0.05) / (dark + 0.05)
}

const hexToRgb = (hex: string): [number, number, number] => {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim())
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [24, 24, 24]
}

/** 从 rgba(...) / #hex 解析出 RGB。 */
const parseColor = (value: string): [number, number, number] => {
  const s = value.trim()
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s)
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])]
  return hexToRgb(s)
}

/** 文字常出现的区域，归一化坐标。侧边栏 + 顶部栏 + 内容区中部。 */
export type SampleRegion = "sidebar" | "topbar" | "content"

const SAMPLE_REGIONS: { region: SampleRegion; x: number; y: number; w: number; h: number }[] = [
  { region: "sidebar", x: 0.02, y: 0.15, w: 0.16, h: 0.7 }, // 侧边栏
  { region: "topbar", x: 0.0, y: 0.02, w: 1.0, h: 0.06 }, // 顶部栏
  { region: "content", x: 0.3, y: 0.3, w: 0.4, h: 0.4 }, // 内容区
]

/** 有效背景亮度低于此值算「过暗」，文字该用亮色。 */
const DARK_BG_THRESHOLD = 0.15
/** 有效背景亮度高于此值算「过亮」，文字该用黑色。 */
const BRIGHT_BG_THRESHOLD = 0.4

/** 文字色调。light = 亮色（白），dark = 黑色，none = 保持现状。 */
export type TextTone = "light" | "dark" | "none"

/** 单个采样区域的检测结果。 */
export interface BackgroundSample {
  region: SampleRegion
  /** 图片原始亮度（0~1），不含 opacity / dim 衰减。 */
  luminance: number
  /** 叠加 opacity 与 dim 之后的有效亮度（0~1）。 */
  effectiveLuminance: number
  /** 该区域按亮度得出的文字色调。 */
  tone: TextTone
}

/** 按有效背景亮度判定文字该用亮色还是黑色。 */
export const resolveTone = (effectiveLuminance: number): TextTone => {
  if (effectiveLuminance < DARK_BG_THRESHOLD) return "light"
  if (effectiveLuminance > BRIGHT_BG_THRESHOLD) return "dark"
  return "none"
}

/** 亮色文字用的具体色值。 */
const LIGHT_TEXT_MAIN = "#ffffff"
const LIGHT_TEXT_SECONDARY = "rgba(255,255,255,0.65)"
/** 黑色（深色）文字用的具体色值。 */
const DARK_TEXT_MAIN = "#181818"
const DARK_TEXT_SECONDARY = "#666666"

const toneColor = (tone: TextTone, secondary: boolean): string => {
  if (tone === "light") return secondary ? LIGHT_TEXT_SECONDARY : LIGHT_TEXT_MAIN
  if (tone === "dark") return secondary ? DARK_TEXT_SECONDARY : DARK_TEXT_MAIN
  return ""
}

export interface ContrastCheckResult {
  /** 内容区的有效背景亮度（已叠加 opacity 和 dim）。 */
  effectiveBgLuminance: number
  /** 当前文字色亮度。 */
  textLuminance: number
  /** WCAG 对比度（当前文字色 vs 内容区背景）。 */
  ratio: number
  /** 对比度够不够（≥ 3 算够，对应 WCAG AA 大字标准）。 */
  readable: boolean
  /** 建议的主要文字色（空串表示不改动）。 */
  suggestedTextMain: string
  /** 建议的次要文字色（空串表示不改动）。 */
  suggestedTextSecondary: string
  /** 建议的侧边栏文字色（空串表示不改动）。 */
  suggestedSidebarText: string
  /** 按背景采样亮度得出的建议方向。 */
  suggestion: TextTone
  /** 当前文字色是否已经符合建议方向。 */
  textMatchesSuggestion: boolean
  /** 各区域采样明细。 */
  samples: BackgroundSample[]
}

/**
 * 把壁纸图加载进 canvas，在文字常出现的几个区域采样平均亮度。
 * 返回各区域的原始亮度（0~1），不含 dim 和 opacity 衰减。
 */
export async function sampleBackgroundRegions(
  imageSrc: string
): Promise<BackgroundSample[] | null> {
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => resolve(null)
    i.crossOrigin = "anonymous"
    i.src = imageSrc
  })
  if (!img) return null

  // 缩到 120px 宽采样，够用且快
  const scale = Math.min(1, 120 / (img.naturalWidth || 120))
  const cw = Math.max(1, Math.round((img.naturalWidth || 1) * scale))
  const ch = Math.max(1, Math.round((img.naturalHeight || 1) * scale))

  const canvas = document.createElement("canvas")
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, cw, ch)

  const samples: BackgroundSample[] = []

  for (const region of SAMPLE_REGIONS) {
    const rx = Math.max(0, Math.floor(region.x * cw))
    const ry = Math.max(0, Math.floor(region.y * ch))
    const rw = Math.max(1, Math.min(cw - rx, Math.floor(region.w * cw)))
    const rh = Math.max(1, Math.min(ch - ry, Math.floor(region.h * ch)))
    if (rw <= 0 || rh <= 0) continue
    let totalLum = 0
    let totalPixels = 0
    try {
      const data = ctx.getImageData(rx, ry, rw, rh).data
      for (let i = 0; i < data.length; i += 4) {
        totalLum += relativeLuminance(data[i], data[i + 1], data[i + 2])
        totalPixels++
      }
    } catch {
      // 跨域 canvas 读不到像素，跳过这个区域
    }
    if (totalPixels === 0) continue
    const luminance = totalLum / totalPixels
    samples.push({ region: region.region, luminance, effectiveLuminance: luminance, tone: "none" })
  }

  return samples.length > 0 ? samples : null
}

/** 叠加 opacity 与 dim 遮罩后的有效背景亮度。 */
const applyBackdrop = (raw: number, opacity: number, dim: number): number =>
  raw * opacity * (1 - dim)

/** 当前文字色是否已经符合该色调（亮色 / 黑色）。 */
const matchesTone = (color: string, tone: TextTone): boolean => {
  if (tone === "none") return true
  const [r, g, b] = parseColor(color)
  const lum = relativeLuminance(r, g, b)
  return tone === "light" ? lum >= 0.5 : lum <= 0.2
}

/**
 * 检测文字对比度，给出建议。
 *
 * @param textMainColor 当前主要文字色（hex 或 rgba）
 * @param samples 各区域的背景采样（原始亮度）
 * @param opacity 壁纸不透明度（0~1）
 * @param dim 暗化遮罩强度（0~1）
 */
export function checkTextContrast(
  textMainColor: string,
  samples: BackgroundSample[],
  opacity: number,
  dim: number
): ContrastCheckResult {
  const regions = samples.map((sample) => {
    const effective = applyBackdrop(sample.luminance, opacity, dim)
    return { ...sample, effectiveLuminance: effective, tone: resolveTone(effective) }
  })

  const content = regions.find((r) => r.region === "content")
  const topbar = regions.find((r) => r.region === "topbar")
  const sidebar = regions.find((r) => r.region === "sidebar")

  const contentEffective = content?.effectiveLuminance ?? 0

  // 主要文字（顶部栏 + 内容区）：哪一侧明显偏暗/偏亮就按那一侧定调
  const contentTone = content?.tone ?? "none"
  const topTone = topbar?.tone ?? "none"
  let mainTone: TextTone = "none"
  if (contentTone !== "none") mainTone = contentTone
  else if (topTone !== "none") mainTone = topTone

  const sidebarTone = sidebar?.tone ?? "none"

  const [tr, tg, tb] = parseColor(textMainColor)
  const textLuminance = relativeLuminance(tr, tg, tb)
  const ratio = contrastRatio(textLuminance, contentEffective)

  // 3:1 是 WCAG AA 大字最低标准；UI 文字多数够大，用这个阈值
  const readable = ratio >= 3

  const suggestedTextMain = toneColor(mainTone, false)
  const suggestedTextSecondary = toneColor(mainTone, true)
  const suggestedSidebarText = toneColor(sidebarTone, false) || toneColor(mainTone, false)

  return {
    effectiveBgLuminance: contentEffective,
    textLuminance,
    ratio,
    readable,
    suggestedTextMain,
    suggestedTextSecondary,
    suggestedSidebarText,
    suggestion: mainTone,
    textMatchesSuggestion: matchesTone(textMainColor, mainTone),
    samples: regions,
  }
}

/** 生成文字色补丁，用于写入 config.custom。 */
export function buildTextContrastPatch(result: ContrastCheckResult): Record<string, string> | null {
  if (result.suggestion === "none") return null
  const patch: Record<string, string> = {}
  if (result.suggestedTextMain) patch["--ss-text-main"] = result.suggestedTextMain
  if (result.suggestedTextSecondary) patch["--ss-text-secondary"] = result.suggestedTextSecondary
  if (result.suggestedSidebarText) patch["--ss-sidebar-text"] = result.suggestedSidebarText
  return Object.keys(patch).length > 0 ? patch : null
}

/** 各文字色变量在「没设置」时的实际生效值。 */
const VAR_FALLBACK: Record<string, string> = {
  "--ss-text-main": "#181818",
  "--ss-text-secondary": "",
  "--ss-sidebar-text": "",
}

/** 从当前 documentElement 读取实际生效的 CSS 变量值。 */
export function getEffectiveVar(name: string, fallback = ""): string {
  const root = document.documentElement
  const value = getComputedStyle(root).getPropertyValue(name).trim()
  return value || VAR_FALLBACK[name] || fallback
}

/** 从当前 documentElement 读取实际生效的主要文字色。 */
export function getEffectiveTextColor(): string {
  return getEffectiveVar("--ss-text-main", "#181818")
}

/**
 * 去掉与当前生效值相同的变量，只留下真正需要改的部分，
 * 避免重复写入同一个色值触发无谓的主题更新。
 */
export function filterChangedVars(patch: Record<string, string>): Record<string, string> {
  const changed: Record<string, string> = {}
  Object.entries(patch).forEach(([key, value]) => {
    if (getEffectiveVar(key) !== value) changed[key] = value
  })
  return changed
}
