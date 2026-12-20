import React, { useMemo, useState } from "react"
import { Button, Card, Col, Empty, Popconfirm, Row, Space, Tag, Typography, message } from "antd"
import {
  BgColorsOutlined,
  CheckCircleFilled,
  CodeOutlined,
  DeleteOutlined,
  PlusOutlined,
  PictureOutlined,
  SettingOutlined,
} from "@ant-design/icons"
import { useTranslation } from "react-i18next"
import { useTheme } from "../contexts/ThemeContext"
import { ThemeConfigPage } from "./ThemeConfigPage"
import { hasBackgroundImage } from "../theme/background"
import { resolveIndependentTheme } from "../theme/detect"
import type { themeConfig } from "../preload/types"

const BUILTIN_DEFAULT_IDS = new Set(["light-default", "dark-default"])

const cloneTheme = (theme: themeConfig): themeConfig =>
  JSON.parse(JSON.stringify(theme)) as themeConfig

type ThemesCenterView =
  | { kind: "center" }
  | { kind: "editor"; theme: themeConfig; isNew?: boolean; key: string }

export const ThemesCenter: React.FC = () => {
  const { t } = useTranslation()
  const { currentTheme, themes, setTheme, refreshThemes } = useTheme()
  const [messageApi, contextHolder] = message.useMessage()
  const [view, setView] = useState<ThemesCenterView>({ kind: "center" })

  const isDefaultThemeActive = currentTheme ? BUILTIN_DEFAULT_IDS.has(currentTheme.id) : true

  const cssThemes = useMemo(
    () => themes.filter((theme) => !BUILTIN_DEFAULT_IDS.has(theme.id)),
    [themes]
  )

  const handleActivateDefault = async () => {
    const targetId = currentTheme?.mode === "dark" ? "dark-default" : "light-default"
    await setTheme(targetId)
    messageApi.success(t("themesCenter.activated"))
  }

  const openThemeConfig = (theme: themeConfig) => {
    setView({
      kind: "editor",
      theme: cloneTheme(theme),
      key: `${theme.id}-${Date.now()}`,
    })
  }

  const openDefaultConfig = () => {
    const targetId =
      currentTheme && BUILTIN_DEFAULT_IDS.has(currentTheme.id)
        ? currentTheme.id
        : currentTheme?.mode === "dark"
          ? "dark-default"
          : "light-default"
    const target =
      themes.find((theme) => theme.id === targetId) ||
      themes.find((theme) => theme.id === "light-default")
    if (target) openThemeConfig(target)
  }

  /**
   * 新建主题时直接从当前全局主题深拷贝一份独立配置作为起点（缺省从同模式默认主题补），
   * 后续只会在保存时写到自己的新 id 下，不会影响任何已有主题。
   */
  const createNewThemeDraft = (): themeConfig => {
    const mode = currentTheme?.mode || "light"
    const base: themeConfig = {
      id: `css-theme-${Date.now()}`,
      name: t("themesCenter.newThemeName"),
      mode,
      config: {
        tdesign: {},
        custom: {},
        customCss: `:root {\n  --ant-border-radius: 8px;\n}\n`,
      },
    }
    const { theme: resolved, created } = resolveIndependentTheme(base, themes, currentTheme)
    return created ? cloneTheme(resolved) : base
  }

  const openCreateTheme = () => {
    const draft = createNewThemeDraft()
    setView({ kind: "editor", theme: draft, isNew: true, key: `new-${draft.id}` })
  }

  const handleDeleteTheme = async (themeId: string) => {
    const res = await (window as any).api.deleteTheme(themeId)
    if (res?.success) {
      await refreshThemes()
      messageApi.success(t("themesCenter.deleted"))
    } else {
      messageApi.error(res?.message || t("themesCenter.deleteFailed"))
    }
  }

  if (view.kind === "editor") {
    return (
      <ThemeConfigPage
        key={view.key}
        theme={view.theme}
        isNew={view.isNew}
        onBack={() => setView({ kind: "center" })}
        onSwitchTheme={(themeId) => {
          const target = themes.find((theme) => theme.id === themeId)
          if (target) {
            setView({
              kind: "editor",
              theme: cloneTheme(target),
              key: `${themeId}-${Date.now()}`,
            })
          }
        }}
      />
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
            {t("themesCenter.centerTitle")}
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t("themesCenter.centerSubtitle")}
          </Typography.Text>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreateTheme}>
          {t("themesCenter.newCssTheme")}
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
                <span>{t("themesCenter.defaultTheme")}</span>
                {currentTheme && hasBackgroundImage(currentTheme.config?.custom) && (
                  <Tag icon={<PictureOutlined />} color="purple">
                    {t("theme.background.title")}
                  </Tag>
                )}
                {isDefaultThemeActive && (
                  <Tag color="processing" icon={<CheckCircleFilled />}>
                    {t("themesCenter.activeTag")}
                  </Tag>
                )}
              </Space>
            }
            extra={
              !isDefaultThemeActive ? (
                <Button size="small" type="link" onClick={handleActivateDefault}>
                  {t("themesCenter.apply")}
                </Button>
              ) : null
            }
          >
            <Typography.Paragraph type="secondary" style={{ fontSize: 13, minHeight: 40 }}>
              {t("themesCenter.defaultThemeDesc")}
            </Typography.Paragraph>
            <Space>
              <Button type="primary" ghost icon={<SettingOutlined />} onClick={openDefaultConfig}>
                {t("themesCenter.configureDefault")}
              </Button>
            </Space>
          </Card>
        </Col>

        {/* 其他主题 */}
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
                    <Tag>
                      {theme.mode === "dark"
                        ? t("themesCenter.modeTagDark")
                        : t("themesCenter.modeTagLight")}
                    </Tag>
                    {hasBackgroundImage(theme.config?.custom) && (
                      <Tag icon={<PictureOutlined />} color="purple">
                        {t("theme.background.title")}
                      </Tag>
                    )}
                    {isActive && (
                      <Tag color="processing" icon={<CheckCircleFilled />}>
                        {t("themesCenter.activeTag")}
                      </Tag>
                    )}
                  </Space>
                }
                extra={
                  !isActive ? (
                    <Button size="small" type="link" onClick={() => setTheme(theme.id)}>
                      {t("themesCenter.apply")}
                    </Button>
                  ) : null
                }
              >
                <Typography.Paragraph type="secondary" style={{ fontSize: 13, minHeight: 40 }}>
                  {t("themesCenter.cssThemeDesc", {
                    count: theme.config?.customCss?.length || 0,
                  })}
                </Typography.Paragraph>
                <Space>
                  <Button icon={<SettingOutlined />} onClick={() => openThemeConfig(theme)}>
                    {t("themesCenter.configureTheme")}
                  </Button>
                  <Popconfirm
                    title={t("themesCenter.deleteConfirm")}
                    onConfirm={() => handleDeleteTheme(theme.id)}
                    okText={t("themesCenter.delete")}
                    cancelText={t("common.cancel")}
                  >
                    <Button danger icon={<DeleteOutlined />}>
                      {t("themesCenter.delete")}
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
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t("themesCenter.emptyThemes")} />
        </div>
      )}
    </div>
  )
}
