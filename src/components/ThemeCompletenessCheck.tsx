import React, { useMemo } from "react"
import { Alert, Button, Space, Tag, Typography } from "antd"
import { CheckCircleFilled, ExclamationCircleFilled, ToolOutlined } from "@ant-design/icons"
import { useTranslation } from "react-i18next"
import type { themeConfig } from "../preload/types"
import {
  detectThemeCompleteness,
  buildCompletionPatch,
  applyCompletionPatch,
  CATEGORY_LABELS,
  type DetectionCategory,
} from "../theme/detect"

interface props {
  /** 正在编辑的主题。 */
  theme: themeConfig
  /** 同模式的内置默认主题，用作补全来源。 */
  donor?: themeConfig
  /** 补全后回调，把补全后的主题交给上层更新。 */
  onApply: (completed: themeConfig) => void
  /** 全部齐全时不渲染成功提示（配置页默认不占位）。 */
  hideWhenComplete?: boolean
}

/**
 * 主题完整度检测面板。
 *
 * 在 CSS 主题编辑弹窗里显示当前主题定义了哪些基础视觉项、缺了哪些，
 * 缺的可以一键从同模式的默认主题补全。
 */
export const ThemeCompletenessCheck: React.FC<props> = ({
  theme,
  donor,
  onApply,
  hideWhenComplete,
}) => {
  const { t } = useTranslation()

  const report = useMemo(() => detectThemeCompleteness(theme), [theme])
  const patch = useMemo(() => (donor ? buildCompletionPatch(theme, donor) : null), [theme, donor])

  const presentItems = useMemo(() => report.items.filter((i) => i.inConfig || i.inCss), [report])

  // 按类别分组展示缺失项
  const missingByCategory = useMemo(() => {
    const map = new Map<DetectionCategory, string[]>()
    for (const item of report.items) {
      if (item.inConfig || item.inCss) continue
      const list = map.get(item.category) || []
      list.push(item.label)
      map.set(item.category, list)
    }
    return map
  }, [report])

  if (report.complete) {
    if (hideWhenComplete) return null
    return (
      <Alert
        type="success"
        showIcon
        icon={<CheckCircleFilled />}
        message={t("theme.detect.complete")}
        style={{ borderRadius: 8 }}
      />
    )
  }

  return (
    <div
      style={{
        borderRadius: 8,
        border: "1px solid var(--ss-border-color)",
        padding: 12,
        background: "var(--ss-card-bg)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <ExclamationCircleFilled style={{ color: "var(--ant-color-warning)" }} />
        <Typography.Text strong>
          {t("theme.detect.missingTitle", { count: report.missingCount })}
        </Typography.Text>
      </div>

      {/* 缺失项按类别展示 */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 6,
          marginBottom: presentItems.length > 0 ? 8 : 0,
        }}
      >
        {Array.from(missingByCategory.entries()).map(([cat, labels]) => (
          <Tag key={cat} color="warning" style={{ marginInlineEnd: 0 }}>
            {CATEGORY_LABELS[cat]}：{labels.join("、")}
          </Tag>
        ))}
      </div>

      {/* 已有项折叠展示 */}
      {presentItems.length > 0 && (
        <div style={{ fontSize: 12, color: "var(--ss-text-secondary)", marginBottom: 8 }}>
          {t("theme.detect.present")}: {presentItems.map((i) => i.label).join("、")}
        </div>
      )}

      <Typography.Text
        type="secondary"
        style={{ fontSize: 12, display: "block", marginBottom: 10 }}
      >
        {t("theme.detect.hint")}
      </Typography.Text>

      <Space>
        <Button
          size="small"
          type="primary"
          icon={<ToolOutlined />}
          disabled={!patch || !donor}
          onClick={() => {
            if (!patch) return
            onApply(applyCompletionPatch(theme, patch))
          }}
        >
          {t("theme.detect.fillBtn")}
        </Button>
      </Space>
    </div>
  )
}
