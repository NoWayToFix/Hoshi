import React, { useMemo, useState } from "react"
import {
  Button,
  Card,
  Col,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Row,
  Segmented,
  Space,
  Tag,
  Typography,
  message,
} from "antd"
import {
  ArrowLeftOutlined,
  BgColorsOutlined,
  CheckCircleFilled,
  CodeOutlined,
  DeleteOutlined,
  PlusOutlined,
  PictureOutlined,
  UndoOutlined,
} from "@ant-design/icons"
import { useTheme } from "../contexts/ThemeContext"
import { ThemeQuickSettings } from "./ThemeQuickSettings"
import { ThemeBackgroundSettings } from "./ThemeBackgroundSettings"
import { ThemeCompletenessCheck } from "./ThemeCompletenessCheck"
import type { BackgroundPatch } from "./ThemeBackgroundSettings"
import { useTranslation } from "react-i18next"
import { hasBackgroundImage } from "../theme/background"
import type { themeConfig } from "../preload/types"

const BUILTIN_DEFAULT_IDS = new Set(["light-default", "dark-default"])

export const ThemesCenter: React.FC = () => {
  const { t } = useTranslation()
  const { currentTheme, themes, setTheme, refreshThemes, applyTheme } = useTheme()
  const [messageApi, contextHolder] = message.useMessage()

  // "center" | "default-editor"
  const [view, setView] = useState<"center" | "default-editor">("center")

  // CSS 注入主题编辑弹窗状态
  const [cssModalOpen, setCssModalOpen] = useState(false)
  const [editingCssTheme, setEditingCssTheme] = useState<themeConfig | null>(null)
  const [savingCss, setSavingCss] = useState(false)

  const isDefaultThemeActive = currentTheme ? BUILTIN_DEFAULT_IDS.has(currentTheme.id) : true

  const cssThemes = useMemo(() => themes.filter((t) => !BUILTIN_DEFAULT_IDS.has(t.id)), [themes])

  /** 当前编辑主题同模式的内置默认主题，用作完整度检测的补全来源。 */
  const donorTheme = useMemo(() => {
    if (!editingCssTheme) return undefined
    const targetId = editingCssTheme.mode === "dark" ? "dark-default" : "light-default"
    return themes.find((t) => t.id === targetId)
  }, [editingCssTheme, themes])

  const handleActivateDefault = async () => {
    const targetId = currentTheme?.mode === "dark" ? "dark-default" : "light-default"
    await setTheme(targetId)
    messageApi.success(t("themesCenter.activated"))
  }

  const handleResetDefault = async () => {
    const targetId =
      currentTheme && BUILTIN_DEFAULT_IDS.has(currentTheme.id) ? currentTheme.id : "light-default"
    const res = await (window as any).api.resetTheme(targetId)
    if (res?.success) {
      await setTheme(targetId)
      messageApi.success(t("themesCenter.resetDone"))
    } else {
      messageApi.error(res?.message || t("themesCenter.resetFailed"))
    }
  }

  const openCreateCssTheme = () => {
    const base: themeConfig = {
      id: `css-theme-${Date.now()}`,
      name: "新 CSS 主题",
      mode: currentTheme?.mode || "light",
      config: {
        tdesign: {
          brandColor: currentTheme?.config?.tdesign?.brandColor || "#1677FF",
        },
        custom: {},
        customCss: `:root {\n  --ant-border-radius: 8px;\n}\n`,
      },
    }
    setEditingCssTheme(base)
    setCssModalOpen(true)
    applyTheme(base)
  }

  const openEditCssTheme = (theme: themeConfig) => {
    const cloned: themeConfig = JSON.parse(JSON.stringify(theme))
    setEditingCssTheme(cloned)
    setCssModalOpen(true)
    applyTheme(cloned)
  }

  const handleCloseCssModal = () => {
    setCssModalOpen(false)
    setEditingCssTheme(null)
    if (currentTheme) applyTheme(currentTheme)
  }

  /** 弹窗内改动统一走 applyTheme 预览，保证 CSS 与背景图都是实时所见。 */
  const updateDraft = (updater: (draft: themeConfig) => themeConfig) => {
    setEditingCssTheme((prev) => {
      if (!prev) return prev
      const next = updater(prev)
      applyTheme(next)
      return next
    })
  }

  const patchDraftBackground = (patch: BackgroundPatch) => {
    updateDraft((draft) => {
      const custom = { ...(draft.config?.custom || {}) }
      Object.entries(patch).forEach(([key, value]) => {
        if (value === undefined) delete custom[key]
        else custom[key] = value
      })
      return { ...draft, config: { ...draft.config, custom } }
    })
  }

  const handleSaveCssTheme = async () => {
    if (!editingCssTheme) return
    if (!editingCssTheme.name.trim()) {
      messageApi.warning(t("themesCenter.nameRequired"))
      return
    }
    setSavingCss(true)
    try {
      const res = await (window as any).api.saveTheme(editingCssTheme)
      if (res?.success) {
        await refreshThemes()
        await setTheme(editingCssTheme.id)
        setCssModalOpen(false)
        setEditingCssTheme(null)
        messageApi.success(t("themesCenter.saved"))
      } else {
        messageApi.error(res?.message || "保存失败")
      }
    } finally {
      setSavingCss(false)
    }
  }

  const handleDeleteCssTheme = async (themeId: string) => {
    const res = await (window as any).api.deleteTheme(themeId)
    if (res?.success) {
      await refreshThemes()
      messageApi.success(t("themesCenter.deleted"))
    } else {
      messageApi.error(res?.message || "删除失败")
    }
  }

  if (view === "default-editor") {
    return (
      <div>
        {contextHolder}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 16,
          }}
        >
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={() => setView("center")}>
              返回主题中心
            </Button>
            <Typography.Title level={5} style={{ margin: 0 }}>
              默认主题自定义
            </Typography.Title>
          </Space>
          <Popconfirm
            title={t("themesCenter.resetConfirm")}
            onConfirm={handleResetDefault}
            okText="恢复"
            cancelText="取消"
          >
            <Button icon={<UndoOutlined />} danger>
              恢复默认
            </Button>
          </Popconfirm>
        </div>
        <ThemeQuickSettings />
      </div>
    )
  }

  return (
    <div>
      {contextHolder}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
        }}
      >
        <div>
          <Typography.Title level={5} style={{ margin: 0 }}>
            Themes Center / 主题中心
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            选择默认主题做可视化配置，或新建 CSS 注入主题
          </Typography.Text>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreateCssTheme}>
          新建 CSS 主题
        </Button>
      </div>

      <Row gutter={[16, 16]}>
        {/* 默认主题卡片 */}
        <Col xs={24} sm={12} md={12}>
          <Card
            hoverable
            style={{
              borderColor: isDefaultThemeActive ? "var(--ant-color-primary)" : undefined,
              height: "100%",
            }}
            title={
              <Space>
                <BgColorsOutlined />
                <span>默认主题</span>
                {currentTheme && hasBackgroundImage(currentTheme.config?.custom) && (
                  <Tag icon={<PictureOutlined />} color="purple">
                    {t("theme.background.title")}
                  </Tag>
                )}
                {isDefaultThemeActive && (
                  <Tag color="processing" icon={<CheckCircleFilled />}>
                    当前使用
                  </Tag>
                )}
              </Space>
            }
            extra={
              !isDefaultThemeActive ? (
                <Button size="small" type="link" onClick={handleActivateDefault}>
                  应用
                </Button>
              ) : null
            }
          >
            <Typography.Paragraph type="secondary" style={{ fontSize: 13, minHeight: 40 }}>
              系统内置的默认主题，可以可视化配置浅色/深色模式、品牌主色、渐变背景等。
            </Typography.Paragraph>
            <Space>
              <Button type="primary" ghost onClick={() => setView("default-editor")}>
                自定义默认主题
              </Button>
            </Space>
          </Card>
        </Col>

        {/* 其他使用 CSS 注入的主题 */}
        {cssThemes.map((theme) => {
          const isActive = currentTheme?.id === theme.id
          return (
            <Col xs={24} sm={12} md={12} key={theme.id}>
              <Card
                hoverable
                style={{
                  borderColor: isActive ? "var(--ant-color-primary)" : undefined,
                  height: "100%",
                }}
                title={
                  <Space>
                    <CodeOutlined />
                    <span>{theme.name}</span>
                    <Tag>{theme.mode === "dark" ? "暗色" : "亮色"}</Tag>
                    {hasBackgroundImage(theme.config?.custom) && (
                      <Tag icon={<PictureOutlined />} color="purple">
                        {t("theme.background.title")}
                      </Tag>
                    )}
                    {isActive && (
                      <Tag color="processing" icon={<CheckCircleFilled />}>
                        当前使用
                      </Tag>
                    )}
                  </Space>
                }
                extra={
                  !isActive ? (
                    <Button size="small" type="link" onClick={() => setTheme(theme.id)}>
                      应用
                    </Button>
                  ) : null
                }
              >
                <Typography.Paragraph type="secondary" style={{ fontSize: 13, minHeight: 40 }}>
                  使用自定义 CSS 注入的主题（{theme.config?.customCss?.length || 0} 字符）
                </Typography.Paragraph>
                <Space>
                  <Button icon={<CodeOutlined />} onClick={() => openEditCssTheme(theme)}>
                    编辑 CSS
                  </Button>
                  <Popconfirm
                    title={t("themesCenter.deleteConfirm")}
                    onConfirm={() => handleDeleteCssTheme(theme.id)}
                    okText="删除"
                    cancelText="取消"
                  >
                    <Button danger icon={<DeleteOutlined />}>
                      删除
                    </Button>
                  </Popconfirm>
                </Space>
              </Card>
            </Col>
          )
        })}
      </Row>

      {cssThemes.length === 0 && (
        <div style={{ marginTop: 24 }}>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="还没有自定义 CSS 主题，点右上角「新建 CSS 主题」开始写"
          />
        </div>
      )}

      <Modal
        title={editingCssTheme ? `编辑 CSS 主题：${editingCssTheme.name}` : "编辑 CSS 主题"}
        open={cssModalOpen}
        onCancel={handleCloseCssModal}
        onOk={handleSaveCssTheme}
        confirmLoading={savingCss}
        okText="保存并应用"
        cancelText="取消"
        width={640}
        destroyOnHidden
      >
        {editingCssTheme && (
          <Space orientation="vertical" style={{ width: "100%" }} size="middle">
            <Row gutter={12}>
              <Col span={16}>
                <Typography.Text strong>主题名称</Typography.Text>
                <Input
                  style={{ marginTop: 6 }}
                  value={editingCssTheme.name}
                  onChange={(e) => updateDraft((draft) => ({ ...draft, name: e.target.value }))}
                  placeholder="输入主题名"
                />
              </Col>
              <Col span={8}>
                <Typography.Text strong>基础模式</Typography.Text>
                <div style={{ marginTop: 6 }}>
                  <Segmented
                    block
                    value={editingCssTheme.mode}
                    onChange={(val) =>
                      updateDraft((draft) => ({ ...draft, mode: val as "light" | "dark" }))
                    }
                    options={[
                      { label: "亮色", value: "light" },
                      { label: "暗色", value: "dark" },
                    ]}
                  />
                </div>
              </Col>
            </Row>

            <ThemeCompletenessCheck
              theme={editingCssTheme}
              donor={donorTheme}
              onApply={(completed) => updateDraft(() => completed)}
            />

            <div>
              <Typography.Text strong>{t("theme.background.title")}</Typography.Text>
              <div style={{ marginTop: 8 }}>
                <ThemeBackgroundSettings
                  custom={editingCssTheme.config?.custom}
                  customCss={editingCssTheme.config?.customCss}
                  mode={editingCssTheme.mode}
                  onPatch={patchDraftBackground}
                />
              </div>
            </div>

            <div>
              <Typography.Text strong>
                自定义 CSS 注入（可覆盖 --ant-* 和 --ss-* 变量，也支持任意选择器，改了立刻生效）
              </Typography.Text>
              <Input.TextArea
                rows={10}
                style={{ marginTop: 6, fontFamily: "monospace", fontSize: 12 }}
                value={editingCssTheme.config?.customCss || ""}
                onChange={(e) => {
                  const nextCss = e.target.value
                  updateDraft((draft) => ({
                    ...draft,
                    config: { ...draft.config, customCss: nextCss },
                  }))
                }}
                placeholder={`:root {\n  --ant-color-primary: #722ed1;\n  --ant-border-radius: 10px;\n}\n.ant-card {\n  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);\n}`}
              />
            </div>
          </Space>
        )}
      </Modal>
    </div>
  )
}
