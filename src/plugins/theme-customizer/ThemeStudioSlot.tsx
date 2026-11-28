import React from "react"
import { Button } from "antd"
import { useTranslation } from "react-i18next"
import { ThemeEditorProvider, useThemeEditor } from "../../contexts/ThemeEditorContext"

/**
 * 插槽 `settings:theme-editor` 的实现：自包含的主题工坊入口 + 编辑抽屉。
 * ThemeEditorProvider 由插件自己持有，core 页面无需知道编辑器上下文的存在。
 */

// 抽屉本体保持懒加载，插件被拆卸时该 chunk 不可达
const ThemeEditorLazy = React.lazy(() =>
  import("../../components/ThemeEditor").then((m) => ({ default: m.ThemeEditor }))
)

const ThemeEditorLauncher: React.FC<{ canAdmin?: boolean }> = ({ canAdmin = true }) => {
  const { t } = useTranslation()
  const { startEditing } = useThemeEditor()

  if (!canAdmin) return null

  return (
    <div style={{ marginTop: 12 }}>
      <Button onClick={() => startEditing()}>
        {t("settings.themeEditor.open", "高级主题编辑")}
      </Button>
    </div>
  )
}

const ThemeStudioInner: React.FC<{ canAdmin?: boolean }> = ({ canAdmin }) => {
  return (
    <>
      <ThemeEditorLauncher canAdmin={canAdmin} />
      <ThemeEditorLazy />
    </>
  )
}

export const ThemeStudioSlot: React.FC<{ canAdmin?: boolean }> = ({ canAdmin }) => (
  <ThemeEditorProvider>
    <React.Suspense fallback={null}>
      <ThemeStudioInner canAdmin={canAdmin} />
    </React.Suspense>
  </ThemeEditorProvider>
)
