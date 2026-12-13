import React, { useCallback, useEffect, useMemo, useState } from "react"
import { Button, ColorPicker, Divider, Input, Segmented, Space, Typography, message } from "antd"
import type { Color } from "antd/es/color-picker"
import { useTranslation } from "react-i18next"
import { useTheme } from "../contexts/ThemeContext"
import { ThemeBackgroundSettings } from "./ThemeBackgroundSettings"
import type { BackgroundPatch } from "./ThemeBackgroundSettings"
import type { themeConfig } from "../preload/types"

type props = {
  compact?: boolean
}

const BUILTIN_DEFAULT_IDS = new Set(["light-default", "dark-default"])

const presetPrimaryColors = [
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

const presetGradients: {
  id: string
  labelKey: string
  light: string
  dark: string
}[] = [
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

const deepClone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

const normalizeHex = (value: string): string | null => {
  const s = String(value || "").trim()
  if (!s) return null
  const m = s.match(/^#?([0-9a-fA-F]{6})$/)
  if (!m) return null
  return `#${m[1].toUpperCase()}`
}

const buildGradient = (a: string, b: string, dir: "v" | "h" | "d"): string => {
  const angle = dir === "h" ? "90deg" : dir === "d" ? "135deg" : "180deg"
  return `linear-gradient(${angle}, ${a} 0%, ${b} 100%)`
}

export const ThemeQuickSettings: React.FC<props> = ({ compact }) => {
  const { t } = useTranslation()
  const { currentTheme, setTheme, themes, applyTheme } = useTheme()
  const [messageApi, holder] = message.useMessage()

  const [workingTheme, setWorkingTheme] = useState<themeConfig | null>(null)
  const [saving, setSaving] = useState(false)

  const [primaryInput, setPrimaryInput] = useState("")
  const primaryColor = useMemo(() => {
    const fromTheme = workingTheme?.config?.tdesign?.brandColor
    return normalizeHex(primaryInput) || normalizeHex(fromTheme || "") || "#0052D9"
  }, [primaryInput, workingTheme])

  const [gradientDir, setGradientDir] = useState<"v" | "h" | "d">("v")
  const [g1, setG1] = useState<string>("#f7fbff")
  const [g2, setG2] = useState<string>("#f8f9fc")

  const currentBg = workingTheme?.config?.custom?.["--ss-bg-color"] || ""

  useEffect(() => {
    if (!currentTheme) return
    const base = deepClone(currentTheme)
    const editable =
      base.id === "custom-default" || base.id.startsWith("custom-")
        ? base
        : { ...base, id: "custom-default", name: t("theme.myTheme") }
    setWorkingTheme(editable)
    setPrimaryInput(editable.config?.tdesign?.brandColor || "")
  }, [currentTheme, t])

  // 实时预览：走 ThemeContext 的统一应用逻辑，避免第二套写变量的实现
  useEffect(() => {
    if (!workingTheme) return
    applyTheme(workingTheme)
  }, [workingTheme, applyTheme])

  /**
   * 保存并激活当前工作主题。
   * 注意：不能在 setState 的 updater 里调用异步副作用（StrictMode 会重复执行 updater），
   * 因此所有变更都先在 updater 外部算出完整的新主题再提交。
   */
  const persist = useCallback(
    async (theme: themeConfig) => {
      if (!(window as any).api) return
      const exists = themes.some((x) => x.id === theme.id)
      const saveRes = await (window as any).api.saveTheme(theme)
      if (!saveRes?.success) {
        messageApi.error(saveRes?.message || t("theme.saveFailed"))
        return
      }
      if (currentTheme?.id !== theme.id || !exists) {
        await setTheme(theme.id)
      }
    },
    [currentTheme, messageApi, setTheme, t, themes]
  )

  const updateWorkingTheme = (mutate: (next: themeConfig) => void) => {
    setWorkingTheme((prev) => {
      if (!prev) return prev
      const next = deepClone(prev)
      mutate(next)
      return next
    })
  }

  const applyAndPersist = async (mutate: (next: themeConfig) => void) => {
    if (!workingTheme) return
    const next = deepClone(workingTheme)
    mutate(next)
    setWorkingTheme(next)
    await persist(next)
  }

  const save = async () => {
    if (!(window as any).api || !workingTheme) return
    setSaving(true)
    try {
      await persist(workingTheme)
      messageApi.success(t("theme.saved"))
    } catch (e: any) {
      messageApi.error(e?.message || t("theme.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const setPrimary = (hex: string) => {
    setPrimaryInput(hex)
    updateWorkingTheme((next) => {
      next.config = next.config || ({} as any)
      next.config.tdesign = { ...(next.config.tdesign || {}), brandColor: hex }
    })
  }

  const commitPrimary = async () => {
    await applyAndPersist((next) => {
      next.config = next.config || ({} as any)
      next.config.tdesign = { ...(next.config.tdesign || {}), brandColor: primaryColor }
    })
  }

  const setGradientPreset = async (value: string) => {
    await applyAndPersist((next) => {
      next.config = next.config || ({} as any)
      next.config.custom = { ...(next.config.custom || {}), "--ss-bg-color": value }
    })
  }

  const setGradientFromPickers = async () => {
    await applyAndPersist((next) => {
      next.config = next.config || ({} as any)
      next.config.custom = {
        ...(next.config.custom || {}),
        "--ss-bg-color": buildGradient(g1, g2, gradientDir),
      }
    })
  }

  const patchBackground = async (patch: BackgroundPatch) => {
    await applyAndPersist((next) => {
      next.config = next.config || ({} as any)
      const custom = { ...(next.config.custom || {}) }
      Object.entries(patch).forEach(([key, value]) => {
        if (value === undefined) delete custom[key]
        else custom[key] = value
      })
      next.config.custom = custom
    })
  }

  /**
   * 切换明暗模式。
   *
   * 旧实现无论当前在编辑什么都跳到 light-default / dark-default，会把用户的定制丢掉。
   * 新语义：
   * - 当前是受保护的默认主题 → 切换到对应的默认主题（该主题本身就是某个模式的权威版本）；
   * - 当前是自定义主题 → 就地修改它的 `mode` 并持久化，保留全部定制。
   */
  const setMode = async (mode: "light" | "dark") => {
    const editingBuiltinDefault = !currentTheme || BUILTIN_DEFAULT_IDS.has(currentTheme.id)
    if (editingBuiltinDefault) {
      await setTheme(mode === "light" ? "light-default" : "dark-default")
      return
    }
    await applyAndPersist((next) => {
      const prevMode = next.mode
      next.mode = mode
      if (prevMode === mode) return
      // 若当前背景是某个预设渐变，则同步换成新模式下同一套渐变，避免深色模式套浅色底
      const custom = { ...(next.config?.custom || {}) }
      const current = custom["--ss-bg-color"]
      if (current) {
        const matched = presetGradients.find((g) => g.light === current || g.dark === current)
        if (matched) custom["--ss-bg-color"] = matched[mode]
      }
      next.config = { ...(next.config || {}), custom }
    })
  }

  if (!workingTheme) return null

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 12 : 16 }}>
      {holder}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Typography.Text strong>{t("theme.colorAndBackground")}</Typography.Text>
        <Space>
          <Button type="primary" loading={saving} onClick={save}>
            {t("common.save")}
          </Button>
        </Space>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Typography.Text>{t("theme.mode")}</Typography.Text>
        <Segmented
          value={workingTheme.mode}
          onChange={(v) => setMode(v as any)}
          options={[
            { label: t("settings.lightMode"), value: "light" },
            { label: t("settings.darkMode"), value: "dark" },
          ]}
        />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Typography.Text>{t("settings.primaryColor")}</Typography.Text>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Input
            value={primaryInput}
            onChange={(e) => setPrimaryInput(e.target.value)}
            onBlur={() => {
              const n = normalizeHex(primaryInput)
              if (n) {
                setPrimary(n)
                commitPrimary()
              } else {
                setPrimary(primaryColor)
              }
            }}
            style={{ width: 120 }}
          />
          {presetPrimaryColors.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setPrimary(c)
                commitPrimary()
              }}
              style={{
                width: 18,
                height: 18,
                borderRadius: 999,
                border:
                  c === primaryColor ? "2px solid rgba(0,0,0,0.35)" : "1px solid rgba(0,0,0,0.18)",
                background: c,
                cursor: "pointer",
                padding: 0,
              }}
            />
          ))}
          <ColorPicker
            value={primaryColor}
            onChange={(color: Color) => {
              setPrimary(color.toHexString().toUpperCase())
              commitPrimary()
            }}
          />
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Typography.Text>{t("settings.backgroundGradient")}</Typography.Text>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
            gap: 10,
          }}
        >
          {presetGradients.map((g) => {
            const gradientValue = g[workingTheme.mode]
            const active = currentBg === gradientValue
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setGradientPreset(gradientValue)}
                style={{
                  borderRadius: 10,
                  border: active
                    ? "2px solid var(--ant-color-primary)"
                    : "1px solid var(--ss-border-color)",
                  padding: 10,
                  background: "transparent",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <div
                  style={{
                    height: 56,
                    borderRadius: 8,
                    border: "1px solid var(--ss-border-color)",
                    background: gradientValue,
                  }}
                />
                <div style={{ marginTop: 8, fontSize: 12, color: "var(--ss-text-secondary)" }}>
                  {t(`theme.gradientLabels.${g.labelKey}`)}
                </div>
              </button>
            )
          })}
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Segmented
            value={gradientDir}
            onChange={(v) => setGradientDir(v as any)}
            options={[
              { label: t("theme.gradientDirections.vertical"), value: "v" },
              { label: t("theme.gradientDirections.horizontal"), value: "h" },
              { label: t("theme.gradientDirections.diagonal"), value: "d" },
            ]}
          />
          <Space size="small">
            <ColorPicker value={g1} onChange={(c: Color) => setG1(c.toHexString())} />
            <ColorPicker value={g2} onChange={(c: Color) => setG2(c.toHexString())} />
            <Button onClick={setGradientFromPickers}>{t("theme.generate")}</Button>
          </Space>
          <div
            style={{
              width: 160,
              height: 32,
              borderRadius: 8,
              border: "1px solid var(--ss-border-color)",
              background: buildGradient(g1, g2, gradientDir),
            }}
          />
        </div>
      </div>

      <Divider style={{ margin: `${compact ? 4 : 8}px 0` }} />

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Typography.Text strong>{t("theme.background.title")}</Typography.Text>
        <ThemeBackgroundSettings
          custom={workingTheme.config?.custom}
          customCss={workingTheme.config?.customCss}
          mode={workingTheme.mode}
          onPatch={patchBackground}
          compact={compact}
        />
      </div>
    </div>
  )
}
