import { describe, it, expect } from "vitest"
import {
  detectThemeCompleteness,
  buildCompletionPatch,
  applyCompletionPatch,
  detectThemeEssentials,
  buildIndependentThemeConfig,
  resolveIndependentTheme,
  buildIndependentDonorList,
} from "../detect"
import type { themeConfig } from "../../preload/types"

const makeTheme = (overrides: Partial<themeConfig["config"]> = {}): themeConfig => ({
  id: "test",
  name: "test",
  mode: "light",
  config: {
    tdesign: {},
    custom: {},
    ...overrides,
  },
})

const donor: themeConfig = {
  id: "light-default",
  name: "极简浅色",
  mode: "light",
  config: {
    tdesign: { brandColor: "#0052D9" },
    custom: {
      "--ss-bg-color": "linear-gradient(180deg, #f7fbff 0%, #f1f7ff 100%)",
      "--ss-card-bg": "#ffffff",
      "--ss-header-bg": "rgba(255,255,255,0.7)",
      "--ss-sidebar-bg": "rgba(255,255,255,0.88)",
      "--ss-text-main": "#181818",
      "--ss-text-secondary": "#666666",
      "--ss-border-color": "#dcdcdc",
    },
  },
}

describe("detectThemeCompleteness", () => {
  it("空主题全部缺失", () => {
    const report = detectThemeCompleteness(makeTheme())
    expect(report.complete).toBe(false)
    expect(report.missingCount).toBe(8)
  })

  it("config.custom 里定义了变量算作已有", () => {
    const report = detectThemeCompleteness(
      makeTheme({ custom: { "--ss-bg-color": "#fff", "--ss-card-bg": "#fff" } })
    )
    expect(report.missingCount).toBe(6)
    const bg = report.items.find((i) => i.key === "--ss-bg-color")
    expect(bg?.inConfig).toBe(true)
    expect(bg?.inCss).toBe(false)
  })

  it("customCss 里声明了变量算作已有", () => {
    const report = detectThemeCompleteness(
      makeTheme({ customCss: ":root { --ss-bg-color: #fff; --ss-text-main: #000; }" })
    )
    const bg = report.items.find((i) => i.key === "--ss-bg-color")
    expect(bg?.inCss).toBe(true)
    const text = report.items.find((i) => i.key === "--ss-text-main")
    expect(text?.inCss).toBe(true)
  })

  it("brandColor 在 tdesign 里算作已有", () => {
    const report = detectThemeCompleteness(makeTheme({ tdesign: { brandColor: "#1677FF" } }))
    const brand = report.items.find((i) => i.key === "brandColor")
    expect(brand?.inConfig).toBe(true)
  })

  it("brandColor 在 customCss 里用 --ant-color-primary 也算已有", () => {
    const report = detectThemeCompleteness(
      makeTheme({ customCss: ":root { --ant-color-primary: #722ed1; }" })
    )
    const brand = report.items.find((i) => i.key === "brandColor")
    expect(brand?.inCss).toBe(true)
  })

  it("全部齐了时 complete=true", () => {
    const report = detectThemeCompleteness(donor)
    expect(report.complete).toBe(true)
    expect(report.missingCount).toBe(0)
  })
})

describe("buildCompletionPatch", () => {
  it("不缺东西时返回 null", () => {
    expect(buildCompletionPatch(donor, donor)).toBeNull()
  })

  it("缺什么补什么，不覆盖已有的", () => {
    const theme = makeTheme({
      tdesign: { brandColor: "#FF0000" },
      custom: { "--ss-bg-color": "#mybg" },
    })
    const patch = buildCompletionPatch(theme, donor)
    expect(patch).not.toBeNull()
    // brandColor 已有，不补
    expect(patch!.tdesign).toBeUndefined()
    // bg-color 已有，不补
    expect(patch!.custom!["--ss-bg-color"]).toBeUndefined()
    // 缺的从 donor 补
    expect(patch!.custom!["--ss-card-bg"]).toBe("#ffffff")
    expect(patch!.custom!["--ss-text-main"]).toBe("#181818")
  })

  it("brandColor 缺了补到 tdesign", () => {
    const theme = makeTheme({ custom: { "--ss-bg-color": "#fff" } })
    const patch = buildCompletionPatch(theme, donor)
    expect(patch!.tdesign!.brandColor).toBe("#0052D9")
  })
})

describe("applyCompletionPatch", () => {
  it("合并补丁不丢原有字段", () => {
    const theme = makeTheme({
      tdesign: { brandColor: "#FF0000" },
      custom: { "--ss-bg-color": "#mybg", "--ss-card-bg": "#mycard" },
    })
    const patch = buildCompletionPatch(theme, donor)!
    const result = applyCompletionPatch(theme, patch)
    // 原有值保留
    expect(result.config.tdesign.brandColor).toBe("#FF0000")
    expect(result.config.custom["--ss-bg-color"]).toBe("#mybg")
    expect(result.config.custom["--ss-card-bg"]).toBe("#mycard")
    // 补全的值进来
    expect(result.config.custom["--ss-text-main"]).toBe("#181818")
    expect(result.config.custom["--ss-border-color"]).toBe("#dcdcdc")
  })
})

const globalTheme: themeConfig = {
  id: "light-default",
  name: "极简浅色",
  mode: "light",
  config: {
    tdesign: { brandColor: "#123456", warningColor: "#ED7B2F" },
    custom: {
      "--ss-bg-color": "linear-gradient(180deg, #f7fbff 0%, #f8f9fc 100%)",
      "--ss-card-bg": "#ffffff",
      "--ss-text-main": "#181818",
    },
    customCss: ".global-theme {}",
  },
}

const darkDefault: themeConfig = {
  id: "dark-default",
  name: "极客深蓝",
  mode: "dark",
  config: {
    tdesign: { brandColor: "#654321" },
    custom: {
      "--ss-bg-color": "linear-gradient(180deg, #0f1220 0%, #0b0d16 100%)",
      "--ss-card-bg": "#1e1e1e",
      "--ss-text-main": "#ffffff",
    },
  },
}

describe("detectThemeEssentials", () => {
  it("空主题品牌色和背景都缺失", () => {
    const status = detectThemeEssentials(makeTheme())
    expect(status.brandConfigured).toBe(false)
    expect(status.backgroundConfigured).toBe(false)
    expect(status.needsIndependentConfig).toBe(true)
  })

  it("config 里配置了品牌色和背景算齐全", () => {
    const status = detectThemeEssentials(globalTheme)
    expect(status.brandConfigured).toBe(true)
    expect(status.backgroundConfigured).toBe(true)
    expect(status.needsIndependentConfig).toBe(false)
  })

  it("customCss 里声明品牌色和背景也算配置", () => {
    const status = detectThemeEssentials(
      makeTheme({
        customCss:
          ":root { --ant-color-primary: #722ed1; --ss-bg-color: linear-gradient(#fff, #eee); }",
      })
    )
    expect(status.brandConfigured).toBe(true)
    expect(status.backgroundConfigured).toBe(true)
    expect(status.needsIndependentConfig).toBe(false)
  })

  it("背景图算作背景配置", () => {
    const status = detectThemeEssentials(
      makeTheme({ custom: { "--ss-bg-image": 'url("data:image/jpeg;base64,abc")' } })
    )
    expect(status.backgroundConfigured).toBe(true)
    expect(status.missingBrandColor).toBe(true)
  })
})

describe("buildIndependentThemeConfig", () => {
  it("缺品牌色和背景时从全局主题深拷贝补全，同时保留自己的 CSS", () => {
    const target = makeTheme({ customCss: ".target {}" })
    const result = buildIndependentThemeConfig(target, [globalTheme])
    expect(result).not.toBeNull()
    expect(result!.id).toBe("test")
    expect(result!.config.tdesign.brandColor).toBe("#123456")
    expect(result!.config.custom["--ss-bg-color"]).toBe(globalTheme.config.custom["--ss-bg-color"])
    expect(result!.config.custom["--ss-card-bg"]).toBe("#ffffff")
    expect(result!.config.customCss).toBe(".target {}")
  })

  it("结果与 donor、原主题都是深拷贝，不共享引用", () => {
    const target = makeTheme()
    const result = buildIndependentThemeConfig(target, [globalTheme])!
    result.config.custom["--ss-card-bg"] = "#000000"
    result.config.tdesign.brandColor = "#ffffff"
    expect(globalTheme.config.custom["--ss-card-bg"]).toBe("#ffffff")
    expect(globalTheme.config.tdesign.brandColor).toBe("#123456")
    expect(target.config.custom["--ss-card-bg"]).toBeUndefined()
    expect(target.config.tdesign.brandColor).toBeUndefined()
  })

  it("已有的品牌色 / 背景保留，只补缺失项", () => {
    const target = makeTheme({
      tdesign: { brandColor: "#FF0000" },
      custom: {},
    })
    const result = buildIndependentThemeConfig(target, [globalTheme])!
    expect(result.config.tdesign.brandColor).toBe("#FF0000")
    expect(result.config.custom["--ss-bg-color"]).toBe(globalTheme.config.custom["--ss-bg-color"])
  })

  it("齐全的主题返回 null", () => {
    expect(buildIndependentThemeConfig(globalTheme, [darkDefault])).toBeNull()
  })

  it("donor 只在 customCss 里声明品牌色和背景时也能提取补全", () => {
    const cssDonor: themeConfig = {
      ...makeTheme(),
      id: "css-donor",
      config: {
        tdesign: {},
        custom: {},
        customCss:
          ":root { --ant-color-primary: #722ed1; --ss-bg-color: linear-gradient(180deg, #fff, #eee); }",
      },
    }
    const target = makeTheme({ customCss: ".target {}" })
    const result = buildIndependentThemeConfig(target, [cssDonor])!
    expect(result.config.tdesign.brandColor).toBe("#722ed1")
    expect(result.config.custom["--ss-bg-color"]).toContain("linear-gradient")
    expect(result.config.customCss).toBe(".target {}")
  })
})

describe("resolveIndependentTheme", () => {
  it("优先用同模式的当前全局主题作深拷贝来源", () => {
    const target: themeConfig = {
      ...makeTheme(),
      id: "css-theme",
      mode: "light",
    }
    const { theme, created } = resolveIndependentTheme(
      target,
      [globalTheme, darkDefault],
      globalTheme
    )
    expect(created).toBe(true)
    expect(theme.id).toBe("css-theme")
    expect(theme.config.tdesign.brandColor).toBe("#123456")
    expect(theme.config.custom["--ss-bg-color"]).toBe(globalTheme.config.custom["--ss-bg-color"])
  })

  it("当前全局主题缺背景时从同模式默认主题补齐", () => {
    const incompleteCurrent: themeConfig = {
      ...makeTheme({ tdesign: { brandColor: "#111111" } }),
      id: "current",
      mode: "light",
    }
    const target: themeConfig = { ...makeTheme(), id: "target", mode: "light" }
    const { theme, created } = resolveIndependentTheme(
      target,
      [incompleteCurrent, globalTheme, darkDefault],
      incompleteCurrent
    )
    expect(created).toBe(true)
    expect(theme.config.tdesign.brandColor).toBe("#111111")
    expect(theme.config.custom["--ss-bg-color"]).toBe(globalTheme.config.custom["--ss-bg-color"])
  })

  it("完整主题不重复生成", () => {
    const { theme, created } = resolveIndependentTheme(globalTheme, [darkDefault], darkDefault)
    expect(created).toBe(false)
    expect(theme).toBe(globalTheme)
  })

  it("donor 列表会排除目标主题自身", () => {
    const list = buildIndependentDonorList(globalTheme, [globalTheme, darkDefault], globalTheme)
    expect(list.some((item) => item.id === globalTheme.id)).toBe(false)
    expect(list[0]?.id).toBe("dark-default")
  })
})

describe("independent config edge cases", () => {
  it("primary 的空品牌色 / 空背景不会覆盖 donor 的有效值", () => {
    const primary: themeConfig = {
      ...makeTheme({ tdesign: { brandColor: "" }, custom: { "--ss-bg-color": "" } }),
      id: "empty-primary",
    }
    const target: themeConfig = { ...makeTheme(), id: "target" }
    const result = buildIndependentThemeConfig(target, [primary, globalTheme])!
    expect(result.config.tdesign.brandColor).toBe("#123456")
    expect(result.config.custom["--ss-bg-color"]).toBe(globalTheme.config.custom["--ss-bg-color"])
  })

  it("CSS 里含分号的背景图 data URL 也能完整提取", () => {
    const dataUrl = 'url("data:image/jpeg;base64,AAAA")'
    const cssDonor: themeConfig = {
      ...makeTheme(),
      id: "css-donor",
      config: {
        tdesign: { brandColor: "#111111" },
        custom: {},
        customCss: `:root { --ss-bg-image: ${dataUrl}; }`,
      },
    }
    const target = makeTheme({ customCss: ".target {}" })
    const result = buildIndependentThemeConfig(target, [cssDonor])!
    expect(result.config.custom["--ss-bg-image"]).toBe(dataUrl)
  })
})
