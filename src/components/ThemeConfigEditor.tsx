import React, { useEffect, useMemo, useState } from "react"
import { Button, ColorPicker, Col, Divider, Input, Row, Segmented, Space, Typography } from "antd"
import type { Color } from "antd/es/color-picker"
import { useTranslation } from "react-i18next"
import type { themeConfig } from "../preload/types"
import { ThemeBackgroundSettings } from "./ThemeBackgroundSettings"
import type { BackgroundPatch } from "./ThemeBackgroundSettings"
import { ThemeCompletenessCheck } from "./ThemeCompletenessCheck"
import {
  DEFAULT_BRAND_COLOR,
  buildGradient,
  matchPresetGradient,
  normalizeHex,
  presetGradients,
  presetPrimaryColors,
} from "../theme/presets"

export interface ThemeConfigEditorProps {
  /** 当前正在编辑的主题配置（受控）。每个主题的配置页各自持有独立副本。 */
  value: themeConfig
  onChange: (next: themeConfig) => void
  compact?: boolean
  /** 是否显示主题名称输入框。 */
  showIdentity?: boolean
  /** 是否显示完整度检测（仅在缺失时出现）。 */
  showCompleteness?: boolean
  /** 完整度检测的补全来源（通常是同模式的默认主题）。 */
  donor?: themeConfig
  /** 切换明暗模式；默认主题配置页用它切换到对应的默认主题。 */
  onModeChange?: (mode: "light" | "dark") => void
  /** 是否显示自定义 CSS 编辑区。 */
  showCss?: boolean
}

/**
 * 主题配置页共用的可视化编辑区。
 *
 * 只负责渲染与产出新的 themeConfig，不自己持久化，也不读取 currentTheme。
 * 调用方（ThemeConfigPage / ThemeQuickSettings）各自决定把改动保存到哪个主题 id，
 * 避免多个配置页之间串配置。
 */
export const ThemeConfigEditor: React.FC<ThemeConfigEditorProps> = ({
  value,
  onChange,
  compact,
  showIdentity = true,
  showCompleteness = false,
  donor,
  onModeChange,
  showCss = true,
}) => {
  const { t } = useTranslation()

  const config = value.config || { tdesign: {}, custom: {} }
  const tdesign = config.tdesign || {}
  const custom = config.custom || {}

  const brandColor = useMemo(
    () => normalizeHex(tdesign.brandColor || "") || DEFAULT_BRAND_COLOR,
    [tdesign.brandColor]
  )
  const [primaryInput, setPrimaryInput] = useState(tdesign.brandColor || "")

  // 切换主题（配置页实例）或外部值变化时同步输入框
  useEffect(() => {
    setPrimaryInput(tdesign.brandColor || "")
  }, [value.id, tdesign.brandColor])

  const [gradientDir, setGradientDir] = useState<"v" | "h" | "d">("v")
  const [g1, setG1] = useState<string>("#f7fbff")
  const [g2, setG2] = useState<string>("#f8f9fc")

  const currentBg = custom["--ss-bg-color"] || ""

  const updateConfig = (type: "tdesign" | "custom", key: string, val: string) => {
    onChange({
      ...value,
      config: {
        ...config,
        [type]: {
          ...(config[type] || {}),
          [key]: val,
        },
      },
    })
  }

  const commitPrimary = (raw: string) => {
    const normalized = normalizeHex(raw)
    if (!normalized) {
      setPrimaryInput(tdesign.brandColor || "")
      return
    }
    setPrimaryInput(normalized)
    updateConfig("tdesign", "brandColor", normalized)
  }

  const handleModeChange = (mode: "light" | "dark") => {
    if (mode === value.mode) return
    if (onModeChange) {
      onModeChange(mode)
      return
    }
    const nextCustom = { ...custom }
    const matched = matchPresetGradient(nextCustom["--ss-bg-color"])
    if (matched) {
      nextCustom["--ss-bg-color"] = matched[mode]
    }
    onChange({
      ...value,
      mode,
      config: { ...config, custom: nextCustom },
    })
  }

  const patchBackground = (patch: BackgroundPatch) => {
    const nextCustom = { ...custom }
    Object.entries(patch).forEach(([key, val]) => {
      if (val === undefined) delete nextCustom[key]
      else nextCustom[key] = val
    })
    onChange({
      ...value,
      config: { ...config, custom: nextCustom },
    })
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 12 : 16 }}>
      {showIdentity ? (
        <Row gutter={12}>
          <Col xs={24} sm={16}>
            <Typography.Text strong>{t("theme.name")}</Typography.Text>
            <Input
              style={{ marginTop: 6 }}
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              placeholder={t("theme.namePlaceholder")}
            />
          </Col>
          <Col xs={24} sm={8}>
            <Typography.Text strong>{t("theme.mode")}</Typography.Text>
            <div style={{ marginTop: 6 }}>
              <Segmented
                block
                value={value.mode}
                onChange={(v) => handleModeChange(v as "light" | "dark")}
                options={[
                  { label: t("settings.lightMode"), value: "light" },
                  { label: t("settings.darkMode"), value: "dark" },
                ]}
              />
            </div>
          </Col>
        </Row>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Typography.Text>{t("theme.mode")}</Typography.Text>
          <Segmented
            value={value.mode}
            onChange={(v) => handleModeChange(v as "light" | "dark")}
            options={[
              { label: t("settings.lightMode"), value: "light" },
              { label: t("settings.darkMode"), value: "dark" },
            ]}
          />
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Typography.Text>{t("settings.primaryColor")}</Typography.Text>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Input
            value={primaryInput}
            onChange={(e) => setPrimaryInput(e.target.value)}
            onBlur={() => commitPrimary(primaryInput)}
            style={{ width: 120 }}
          />
          {presetPrimaryColors.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => commitPrimary(c)}
              className="ss-swatch-btn"
              aria-label={c}
              style={{
                width: 18,
                height: 18,
                borderRadius: 999,
                border:
                  c === brandColor ? "2px solid rgba(0,0,0,0.35)" : "1px solid rgba(0,0,0,0.18)",
                background: c,
                cursor: "pointer",
                padding: 0,
                position: "relative",
              }}
            />
          ))}
          <ColorPicker
            value={brandColor}
            onChange={(color: Color) => {
              commitPrimary(color.toHexString().toUpperCase())
            }}
          />
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Typography.Text>{t("settings.backgroundGradient")}</Typography.Text>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 140px), 1fr))",
            gap: 10,
          }}
        >
          {presetGradients.map((g) => {
            const gradientValue = g[value.mode]
            const active = currentBg === gradientValue
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => updateConfig("custom", "--ss-bg-color", gradientValue)}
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
            onChange={(v) => setGradientDir(v as "v" | "h" | "d")}
            options={[
              { label: t("theme.gradientDirections.vertical"), value: "v" },
              { label: t("theme.gradientDirections.horizontal"), value: "h" },
              { label: t("theme.gradientDirections.diagonal"), value: "d" },
            ]}
          />
          <Space size="small">
            <ColorPicker value={g1} onChange={(c: Color) => setG1(c.toHexString())} />
            <ColorPicker value={g2} onChange={(c: Color) => setG2(c.toHexString())} />
            <Button
              onClick={() =>
                updateConfig("custom", "--ss-bg-color", buildGradient(g1, g2, gradientDir))
              }
            >
              {t("theme.generate")}
            </Button>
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

      {showCompleteness && donor && (
        <ThemeCompletenessCheck theme={value} donor={donor} onApply={onChange} hideWhenComplete />
      )}

      <Divider style={{ margin: `${compact ? 4 : 8}px 0` }} />

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Typography.Text strong>{t("theme.background.title")}</Typography.Text>
        <ThemeBackgroundSettings
          custom={custom}
          customCss={config.customCss}
          mode={value.mode}
          onPatch={patchBackground}
          compact={compact}
        />
      </div>

      {showCss && (
        <>
          <Divider style={{ margin: `${compact ? 4 : 8}px 0` }} />
          <div>
            <Typography.Text strong>{t("theme.css.title")}</Typography.Text>
            <Input.TextArea
              rows={compact ? 6 : 10}
              style={{ marginTop: 6, fontFamily: "monospace", fontSize: 12 }}
              value={config.customCss || ""}
              onChange={(e) =>
                onChange({
                  ...value,
                  config: { ...config, customCss: e.target.value },
                })
              }
              placeholder={`:root {\n  --ant-color-primary: #722ed1;\n  --ant-border-radius: 10px;\n}\n.ant-card {\n  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);\n}`}
            />
          </div>
        </>
      )}
    </div>
  )
}
