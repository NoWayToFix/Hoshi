import { describe, it, expect } from "vitest"
import {
  checkTextContrast,
  buildTextContrastPatch,
  resolveTone,
  type BackgroundSample,
  type SampleRegion,
} from "../contrast"

/** 构造一组采样：三个区域亮度相同。 */
const samples = (luminance: number): BackgroundSample[] =>
  (["sidebar", "topbar", "content"] as SampleRegion[]).map((region) => ({
    region,
    luminance,
    effectiveLuminance: luminance,
    tone: "none" as const,
  }))

describe("resolveTone", () => {
  it("过暗 → light", () => {
    expect(resolveTone(0.05)).toBe("light")
  })

  it("过亮 → dark", () => {
    expect(resolveTone(0.8)).toBe("dark")
  })

  it("居中 → none", () => {
    expect(resolveTone(0.25)).toBe("none")
  })
})

describe("checkTextContrast", () => {
  it("深色文字 on 浅色背景 → 对比度高，可读", () => {
    const result = checkTextContrast("#181818", samples(0.9), 1, 0)
    expect(result.readable).toBe(true)
    expect(result.ratio).toBeGreaterThan(3)
    expect(result.suggestion).toBe("dark")
    expect(result.suggestedTextMain).toBe("#181818")
  })

  it("深色文字 on 深色背景 → 对比度低，建议浅色", () => {
    const result = checkTextContrast("#181818", samples(0.05), 1, 0)
    expect(result.readable).toBe(false)
    expect(result.suggestion).toBe("light")
    expect(result.suggestedTextMain).toBe("#ffffff")
  })

  it("浅色文字 on 浅色背景 → 对比度低，建议深色", () => {
    const result = checkTextContrast("#ffffff", samples(0.85), 1, 0)
    expect(result.readable).toBe(false)
    expect(result.suggestion).toBe("dark")
    expect(result.suggestedTextMain).toBe("#181818")
  })

  it("浅色文字 on 深色背景 → 对比度高，可读", () => {
    const result = checkTextContrast("#ffffff", samples(0.05), 1, 0)
    expect(result.readable).toBe(true)
    expect(result.suggestion).toBe("light")
  })

  it("dim 遮罩压低有效背景亮度", () => {
    // 浅色背景 + 高 dim → 有效背景变暗 → 文字该换成浅色
    const noDim = checkTextContrast("#181818", samples(0.8), 1, 0)
    const highDim = checkTextContrast("#181818", samples(0.8), 1, 0.9)
    expect(noDim.suggestion).toBe("dark")
    expect(highDim.suggestion).toBe("light")
    // effectiveLum = 0.8 * 1 * (1 - 0.9) = 0.08
    expect(highDim.effectiveBgLuminance).toBeCloseTo(0.08, 3)
  })

  it("opacity 降低也会影响对比度", () => {
    const result = checkTextContrast("#ffffff", samples(0.4), 0.3, 0)
    // effectiveLum = 0.4 * 0.3 = 0.12
    expect(result.effectiveBgLuminance).toBeCloseTo(0.12, 3)
  })

  it("rgba 文字色也能解析", () => {
    const result = checkTextContrast("rgba(255, 255, 255, 1)", samples(0.05), 1, 0)
    expect(result.readable).toBe(true)
  })

  it("当前文字色已符合建议方向时标记为匹配", () => {
    const light = checkTextContrast("#ffffff", samples(0.05), 1, 0)
    expect(light.textMatchesSuggestion).toBe(true)

    const dark = checkTextContrast("#181818", samples(0.85), 1, 0)
    expect(dark.textMatchesSuggestion).toBe(true)

    const mismatch = checkTextContrast("#ffffff", samples(0.05), 1, 0)
    expect(mismatch.textMatchesSuggestion).toBe(true)
  })

  it("侧边栏独立采样，单独给出建议色", () => {
    const mixed: BackgroundSample[] = [
      { region: "sidebar", luminance: 0.05, effectiveLuminance: 0.05, tone: "none" },
      { region: "topbar", luminance: 0.8, effectiveLuminance: 0.8, tone: "none" },
      { region: "content", luminance: 0.8, effectiveLuminance: 0.8, tone: "none" },
    ]
    const result = checkTextContrast("#181818", mixed, 1, 0)
    // 主文字按内容区定调（偏亮 → 深色），侧边栏偏暗 → 浅色
    expect(result.suggestion).toBe("dark")
    expect(result.suggestedTextMain).toBe("#181818")
    expect(result.suggestedSidebarText).toBe("#ffffff")
  })

  it("亮度居中时不改文字色", () => {
    const result = checkTextContrast("#181818", samples(0.25), 1, 0)
    expect(result.suggestion).toBe("none")
    expect(result.suggestedTextMain).toBe("")
  })
})

describe("buildTextContrastPatch", () => {
  it("不需要调整时返回 null", () => {
    const result = checkTextContrast("#181818", samples(0.25), 1, 0)
    expect(buildTextContrastPatch(result)).toBeNull()
  })

  it("需要调整时返回文字色补丁", () => {
    const result = checkTextContrast("#181818", samples(0.05), 1, 0)
    const patch = buildTextContrastPatch(result)
    expect(patch).not.toBeNull()
    expect(patch!["--ss-text-main"]).toBe("#ffffff")
    expect(patch!["--ss-sidebar-text"]).toBe("#ffffff")
    expect(patch!["--ss-text-secondary"]).toBeTruthy()
  })
})
