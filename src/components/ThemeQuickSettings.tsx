import React, { useCallback, useEffect, useState } from "react"
import { Button, Space, Typography, message } from "antd"
import { useTranslation } from "react-i18next"
import { useTheme } from "../contexts/ThemeContext"
import { ThemeConfigEditor } from "./ThemeConfigEditor"
import { matchPresetGradient } from "../theme/presets"
import type { themeConfig } from "../preload/types"

type props = {
  compact?: boolean
}

const BUILTIN_DEFAULT_IDS = new Set(["light-default", "dark-default"])

const deepClone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/**
 * 快速主题设置（首次向导等场景使用）。
 *
 * 可视化编辑区复用 ThemeConfigEditor；配置写回当前主题自己的 id，
 * 不再把所有默认主题都挤到 custom-default 这一份共享配置里。
 */
export const ThemeQuickSettings: React.FC<props> = ({ compact }) => {
  const { t } = useTranslation()
  const { currentTheme, setTheme, applyTheme } = useTheme()
  const [messageApi, holder] = message.useMessage()

  const [workingTheme, setWorkingTheme] = useState<themeConfig | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!currentTheme) return
    setWorkingTheme(deepClone(currentTheme))
  }, [currentTheme])

  // 实时预览：走 ThemeContext 的统一应用逻辑
  useEffect(() => {
    if (!workingTheme) return
    applyTheme(workingTheme)
  }, [workingTheme, applyTheme])

  const persist = useCallback(
    async (theme: themeConfig) => {
      const api = (window as any).api
      if (!api) return false
      const saveRes = await api.saveTheme(theme)
      if (!saveRes?.success) {
        messageApi.error(saveRes?.message || t("theme.saveFailed"))
        return false
      }
      if (currentTheme?.id !== theme.id) {
        await setTheme(theme.id)
      }
      return true
    },
    [currentTheme?.id, messageApi, setTheme, t]
  )

  const handleChange = (next: themeConfig) => {
    setWorkingTheme(next)
    if (next.id && next.name?.trim()) {
      void persist(next)
    }
  }

  const save = async () => {
    if (!(window as any).api || !workingTheme) return
    setSaving(true)
    try {
      const ok = await persist(workingTheme)
      if (ok) messageApi.success(t("theme.saved"))
    } catch (e: any) {
      messageApi.error(e?.message || t("theme.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const handleModeChange = async (mode: "light" | "dark") => {
    if (!workingTheme) return
    if (BUILTIN_DEFAULT_IDS.has(workingTheme.id)) {
      await setTheme(mode === "light" ? "light-default" : "dark-default")
      return
    }
    const next = deepClone(workingTheme)
    const prevMode = next.mode
    next.mode = mode
    if (prevMode !== mode) {
      const custom = { ...(next.config?.custom || {}) }
      const matched = matchPresetGradient(custom["--ss-bg-color"])
      if (matched) custom["--ss-bg-color"] = matched[mode]
      next.config = { ...(next.config || {}), custom }
    }
    handleChange(next)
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

      <ThemeConfigEditor
        value={workingTheme}
        onChange={handleChange}
        compact={compact}
        showIdentity={false}
        showCompleteness={false}
        onModeChange={handleModeChange}
        showCss={false}
      />
    </div>
  )
}
