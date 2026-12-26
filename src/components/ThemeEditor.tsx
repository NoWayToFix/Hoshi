import React, { useEffect } from "react"
import {
  Drawer,
  Form,
  Input,
  InputNumber,
  Select,
  Button,
  Space,
  Divider,
  Row,
  Col,
  ColorPicker,
} from "antd"
import type { Color } from "antd/es/color-picker"
import { useTranslation } from "react-i18next"
import { useThemeEditor } from "../contexts/ThemeEditorContext"
import { useTheme } from "../contexts/ThemeContext"
import { applyThemeToDocument } from "../theme/applyTheme"
import { ThemeBackgroundSettings } from "./ThemeBackgroundSettings"
import type { BackgroundPatch } from "./ThemeBackgroundSettings"

const RESETTABLE_THEME_IDS = new Set(["light-default", "dark-default"])

const variableGroups = {
  background: {
    titleKey: "groups.background",
    items: [
      { key: "--ss-bg-color", labelKey: "items.--ss-bg-color" },
      { key: "--ss-card-bg", labelKey: "items.--ss-card-bg" },
      { key: "--ss-header-bg", labelKey: "items.--ss-header-bg" },
      { key: "--ss-sidebar-bg", labelKey: "items.--ss-sidebar-bg" },
    ],
  },
  text: {
    titleKey: "groups.text",
    items: [
      { key: "--ss-text-main", labelKey: "items.--ss-text-main" },
      { key: "--ss-text-secondary", labelKey: "items.--ss-text-secondary" },
      { key: "--ss-sidebar-active-text", labelKey: "items.--ss-sidebar-active-text" },
    ],
  },
  border: {
    titleKey: "groups.border",
    items: [{ key: "--ss-border-color", labelKey: "items.--ss-border-color" }],
  },
  interaction: {
    titleKey: "groups.interaction",
    items: [
      { key: "--ss-item-hover", labelKey: "items.--ss-item-hover" },
      { key: "--ss-sidebar-active-bg", labelKey: "items.--ss-sidebar-active-bg" },
    ],
  },
}

export const ThemeEditor: React.FC = () => {
  const { t } = useTranslation()
  const {
    isEditing,
    editingTheme,
    updateEditingTheme,
    updateConfig,
    updateCustomCss,
    updateAntdTokens,
    resetEditingTheme,
    saveEditingTheme,
    cancelEditing,
  } = useThemeEditor()

  const { currentTheme } = useTheme()

  // 预览与正式应用共用同一套实现：切换编辑对象时会精确回收上一份主题写入的变量，
  // 不会在 documentElement 上残留脏数据。
  useEffect(() => {
    if (isEditing && editingTheme) {
      applyThemeToDocument(editingTheme)
      return
    }
    if (!isEditing && currentTheme) {
      applyThemeToDocument(currentTheme)
    }
  }, [editingTheme, isEditing, currentTheme])

  const patchBackground = (patch: BackgroundPatch) => {
    if (!editingTheme) return
    const custom = { ...(editingTheme.config?.custom || {}) }
    Object.entries(patch).forEach(([key, value]) => {
      if (value === undefined) delete custom[key]
      else custom[key] = value
    })
    updateEditingTheme({ config: { ...editingTheme.config, custom } })
  }

  if (!editingTheme) return null

  const label = (key: string) => t(`settings.themeEditor.${key}`)

  return (
    <Drawer
      title={label("title")}
      open={isEditing}
      onClose={cancelEditing}
      size={500}
      footer={
        <Space wrap>
          <Button type="primary" onClick={saveEditingTheme}>
            {label("saveTheme")}
          </Button>
          {RESETTABLE_THEME_IDS.has(editingTheme.id) && (
            <Button danger onClick={resetEditingTheme}>
              {label("resetDefault")}
            </Button>
          )}
          <Button onClick={cancelEditing}>{label("cancel")}</Button>
        </Space>
      }
      destroyOnHidden
    >
      <Form layout="vertical">
        <Space orientation="vertical" style={{ width: "100%" }} size="large">
          <div>
            <Divider>{label("basicInfo")}</Divider>
            <Row gutter={[16, 16]}>
              <Col xs={24} sm={12}>
                <Form.Item label={label("themeName")}>
                  <Input
                    value={editingTheme.name}
                    onChange={(e) => updateEditingTheme({ name: e.target.value })}
                    placeholder={label("themeNamePlaceholder")}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item label={label("colorMode")}>
                  <Select
                    value={editingTheme.mode}
                    onChange={(v) => updateEditingTheme({ mode: v as "light" | "dark" })}
                    options={[
                      { label: label("lightModeOption"), value: "light" },
                      { label: label("darkModeOption"), value: "dark" },
                    ]}
                  />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item label={label("themeId")} help={label("themeIdHelp")}>
                  <Input
                    value={editingTheme.id}
                    onChange={(e) => updateEditingTheme({ id: e.target.value })}
                    placeholder={label("themeIdPlaceholder")}
                  />
                </Form.Item>
              </Col>
            </Row>
          </div>

          <div>
            <Divider>{label("brandSection")}</Divider>
            <Form.Item label={label("brandColor")} help={label("brandColorHelp")}>
              <ColorPicker
                value={editingTheme.config.tdesign.brandColor}
                onChange={(color: Color) =>
                  updateConfig("tdesign", "brandColor", color.toHexString())
                }
                showText
              />
            </Form.Item>
          </div>

          <div>
            <Divider>{label("customSection")}</Divider>
            {Object.entries(variableGroups).map(([groupKey, group]) => (
              <div key={groupKey} style={{ marginBottom: 24 }}>
                <div
                  style={{
                    fontSize: "13px",
                    fontWeight: 600,
                    marginBottom: "12px",
                    color: "var(--ss-text-main)",
                  }}
                >
                  {label(group.titleKey)}
                </div>
                <Row gutter={[12, 12]}>
                  {group.items.map((item) => (
                    <Col xs={12} sm={groupKey === "background" ? 12 : 6} key={item.key}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <div
                          style={{
                            fontSize: "12px",
                            color: "var(--ss-text-secondary)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                          title={label(item.labelKey)}
                        >
                          {label(item.labelKey)}
                        </div>
                        {groupKey === "background" ? (
                          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                            <div
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: 6,
                                border: "1px solid var(--ss-border-color)",
                                background: editingTheme.config.custom[item.key] || "#ffffff",
                                flexShrink: 0,
                              }}
                            />
                            <Input
                              value={editingTheme.config.custom[item.key] || ""}
                              onChange={(e) => updateConfig("custom", item.key, e.target.value)}
                              placeholder={label("bgColorPlaceholder")}
                            />
                          </div>
                        ) : (
                          <ColorPicker
                            value={editingTheme.config.custom[item.key] || "#ffffff"}
                            onChange={(color: Color) =>
                              updateConfig("custom", item.key, color.toHexString())
                            }
                            showText
                          />
                        )}
                      </div>
                    </Col>
                  ))}
                </Row>
              </div>
            ))}
          </div>

          <div>
            <Divider>{label("tokenSection")}</Divider>
            <Row gutter={[16, 16]}>
              <Col xs={24} sm={12}>
                <Form.Item label={label("borderRadius")}>
                  <InputNumber
                    min={0}
                    max={24}
                    style={{ width: "100%" }}
                    value={editingTheme.config.antdTokens?.borderRadius ?? 6}
                    onChange={(val) =>
                      updateAntdTokens({ borderRadius: val === null ? 6 : Number(val) })
                    }
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item label={label("fontSize")}>
                  <InputNumber
                    min={12}
                    max={20}
                    style={{ width: "100%" }}
                    value={editingTheme.config.antdTokens?.fontSize ?? 14}
                    onChange={(val) =>
                      updateAntdTokens({ fontSize: val === null ? 14 : Number(val) })
                    }
                  />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item label={label("colorBgContainer")}>
                  <Input
                    value={editingTheme.config.antdTokens?.colorBgContainer || ""}
                    onChange={(e) =>
                      updateAntdTokens({
                        colorBgContainer: e.target.value || undefined,
                      })
                    }
                    placeholder={label("colorBgContainerPlaceholder")}
                  />
                </Form.Item>
              </Col>
            </Row>
          </div>

          <div>
            <Divider>{label("wallpaperSection")}</Divider>
            <ThemeBackgroundSettings
              custom={editingTheme.config?.custom}
              customCss={editingTheme.config?.customCss}
              mode={editingTheme.mode}
              onPatch={patchBackground}
            />
          </div>

          <div>
            <Divider>{label("cssSection")}</Divider>
            <Form.Item label={label("cssLabel")}>
              <Input.TextArea
                rows={8}
                value={editingTheme.config.customCss || ""}
                onChange={(e) => updateCustomCss(e.target.value)}
                placeholder={`:root {\n  --ant-border-radius: 8px;\n}\n.ant-card {\n  backdrop-filter: blur(8px);\n}`}
                style={{ fontFamily: "monospace", fontSize: 12 }}
              />
            </Form.Item>
          </div>
        </Space>
      </Form>
    </Drawer>
  )
}
