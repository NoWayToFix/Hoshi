/**
 * 自定义背景（壁纸）相关的变量约定与工具。
 *
 * 背景完全以 CSS 变量的形式存放在 `themeConfig.config.custom` 里，
 * 因此不改变主题 JSON 结构，独立主题仓库只要写这几个变量就能带壁纸。
 */

export const BG_VARS = {
  image: "--ss-bg-image",
  blur: "--ss-bg-blur",
  dim: "--ss-bg-dim",
  opacity: "--ss-bg-opacity",
  size: "--ss-bg-size",
  position: "--ss-bg-position",
} as const

export type BackgroundSize = "cover" | "contain" | "auto"
export type BackgroundPosition = "center" | "top" | "bottom" | "left" | "right"

export interface ThemeBackground {
  /** 原始图片地址（data URL 或 http(s) 地址）；空串表示没有背景图。 */
  image: string
  /** 模糊半径，px。 */
  blur: number
  /** 暗化遮罩强度，0~1。 */
  dim: number
  /** 背景图自身不透明度，0~1。 */
  opacity: number
  size: BackgroundSize
  position: BackgroundPosition
}

export const DEFAULT_BACKGROUND: ThemeBackground = {
  image: "",
  blur: 16,
  dim: 0.18,
  opacity: 1,
  size: "cover",
  position: "center",
}

export const BACKGROUND_SIZE_OPTIONS: BackgroundSize[] = ["cover", "contain", "auto"]

export const BACKGROUND_POSITION_OPTIONS: BackgroundPosition[] = [
  "center",
  "top",
  "bottom",
  "left",
  "right",
]

const clamp = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min

const toNumber = (raw: string | undefined, fallback: number) => {
  if (raw === undefined || raw === null || raw.trim() === "") return fallback
  const parsed = Number.parseFloat(raw)
  return Number.isFinite(parsed) ? parsed : fallback
}

/** 从 `url("...")` 里取出地址；也兼容直接存裸地址的写法。 */
export const extractUrl = (raw?: string): string => {
  if (!raw) return ""
  const trimmed = raw.trim()
  if (trimmed === "" || trimmed === "none") return ""
  const match = /^url\(\s*(['"]?)([\s\S]*)\1\s*\)$/i.exec(trimmed)
  return match ? match[2] : trimmed
}

/** 把地址包装成 CSS `url()` 字面量。 */
export const toCssUrl = (url: string): string => {
  const trimmed = url.trim()
  if (!trimmed) return ""
  return `url("${trimmed.replace(/"/g, '\\"')}")`
}

/** 该主题是否启用了自定义背景图。 */
export const hasBackgroundImage = (custom?: Record<string, string>): boolean =>
  Boolean(extractUrl(custom?.[BG_VARS.image]))

export const parseBackground = (
  custom: Record<string, string> | undefined,
  mode: "light" | "dark" = "light"
): ThemeBackground => {
  const map = custom || {}
  const sizeRaw = (map[BG_VARS.size] || "").trim()
  const positionRaw = (map[BG_VARS.position] || "").trim()
  const sizes: BackgroundSize[] = ["cover", "contain", "auto"]
  const positions: BackgroundPosition[] = ["center", "top", "bottom", "left", "right"]

  return {
    image: extractUrl(map[BG_VARS.image]),
    blur: clamp(toNumber(map[BG_VARS.blur], DEFAULT_BACKGROUND.blur), 0, 80),
    dim: clamp(toNumber(map[BG_VARS.dim], mode === "dark" ? 0.32 : DEFAULT_BACKGROUND.dim), 0, 0.9),
    opacity: clamp(toNumber(map[BG_VARS.opacity], DEFAULT_BACKGROUND.opacity), 0.05, 1),
    size: sizes.includes(sizeRaw as BackgroundSize) ? (sizeRaw as BackgroundSize) : "cover",
    position: positions.includes(positionRaw as BackgroundPosition)
      ? (positionRaw as BackgroundPosition)
      : "center",
  }
}

/** 生成写入 `custom` 的补丁；值为 undefined 表示删除该变量。 */
export const buildBackgroundPatch = (
  background: ThemeBackground
): Record<string, string | undefined> => ({
  [BG_VARS.image]: background.image ? toCssUrl(background.image) : undefined,
  [BG_VARS.blur]: `${Math.round(clamp(background.blur, 0, 80))}px`,
  [BG_VARS.dim]: String(clamp(background.dim, 0, 0.9)),
  [BG_VARS.opacity]: String(clamp(background.opacity, 0.05, 1)),
  [BG_VARS.size]: background.size,
  [BG_VARS.position]: background.position,
})

/** 清空背景图相关变量。 */
export const buildClearBackgroundPatch = (): Record<string, string | undefined> => ({
  [BG_VARS.image]: undefined,
  [BG_VARS.blur]: undefined,
  [BG_VARS.dim]: undefined,
  [BG_VARS.opacity]: undefined,
  [BG_VARS.size]: undefined,
  [BG_VARS.position]: undefined,
})

export const MAX_BACKGROUND_FILE_SIZE = 12 * 1024 * 1024
/** 降采样后的长边上限，控制落库体积。 */
export const MAX_BACKGROUND_EDGE = 1920
/** 估算落库体积的告警阈值。 */
export const MAX_BACKGROUND_DATA_URL_LENGTH = 1_800_000

const loadImageElement = (objectUrl: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error("image-decode-failed"))
    img.src = objectUrl
  })

/**
 * 读取用户选择的图片，等比降采样后转成 JPEG data URL。
 * 直接存原图会让 `themes_custom` 里的 JSON 膨胀到几十 MB，因此必须压缩。
 */
export const fileToBackgroundDataUrl = async (
  file: File,
  maxEdge = MAX_BACKGROUND_EDGE,
  quality = 0.82
): Promise<string> => {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await loadImageElement(objectUrl)
    const width = img.naturalWidth || img.width
    const height = img.naturalHeight || img.height
    if (!width || !height) throw new Error("image-empty")

    const scale = Math.min(1, maxEdge / Math.max(width, height))
    const targetW = Math.max(1, Math.round(width * scale))
    const targetH = Math.max(1, Math.round(height * scale))

    const canvas = document.createElement("canvas")
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("canvas-unavailable")
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"
    ctx.drawImage(img, 0, 0, targetW, targetH)

    return canvas.toDataURL("image/jpeg", quality)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
