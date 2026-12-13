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
import { useThemeEditor } from "../contexts/ThemeEditorContext"
import { useTheme } from "../contexts/ThemeContext"
import { applyThemeToDocument } from "../theme/applyTheme"
import { ThemeBackgroundSettings } from "./ThemeBackgroundSettings"
import type { BackgroundPatch } from "./ThemeBackgroundSettings"

const RESETTABLE_THEME_IDS = new Set(["light-default", "dark-default"])

const variableGroups = {
  background: {
    title: "背景颜色",
    items: [
      { key: "--ss-bg-color", label: "全局背景" },
      { key: "--ss-card-bg", label: "卡片背景" },
      { key: "--ss-header-bg", label: "顶部栏背景" },
      { key: "--ss-sidebar-bg", label: "侧边栏背景" },
    ],
  },
  text: {
    title: "文字颜色",
    items: [
      { key: "--ss-text-main", label: "主要文字" },
      { key: "--ss-text-secondary", label: "次要文字" },
      { key: "--ss-sidebar-active-text", label: "侧边栏选中文字" },
    ],
  },
  border: {
    title: "边框与分割线",
    items: [{ key: "--ss-border-color", label: "通用边框" }],
  },
  interaction: {
    title: "交互状态",
    items: [
      { key: "--ss-item-hover", label: "列表悬浮" },
      { key: "--ss-sidebar-active-bg", label: "侧边栏选中背景" },
    ],
  },
}

export const ThemeEditor: React.FC = () => {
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

  return (
    <Drawer
      title="编辑主题"
      open={isEditing}
      onClose={cancelEditing}
      width={500}
      footer={
        <Space>
          <Button type="primary" onClick={saveEditingTheme}>
            保存主题
          </Button>
          {RESETTABLE_THEME_IDS.has(editingTheme.id) && (
            <Button danger onClick={resetEditingTheme}>
              恢复默认
            </Button>
          )}
          <Button onClick={cancelEditing}>取消</Button>
        </Space>
      }
      destroyOnHidden
    >
      <Form layout="vertical">
        <Space orientation="vertical" style={{ width: "100%" }} size="large">
          <div>
            <Divider>基本信息</Divider>
            <Row gutter={[16, 16]}>
              <Col span={12}>
                <Form.Item label="主题名称">
                  <Input
                    value={editingTheme.name}
                    onChange={(e) => updateEditingTheme({ name: e.target.value })}
                    placeholder="填主题名"
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item label="色彩模式">
                  <Select
                    value={editingTheme.mode}
                    onChange={(v) => updateEditingTheme({ mode: v as "light" | "dark" })}
                    options={[
                      { label: "浅色 (Light)", value: "light" },
                      { label: "深色 (Dark)", value: "dark" },
                    ]}
                  />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item label="主题 ID（唯一标识）" help="建议用英文，比如 my-theme">
                  <Input
                    value={editingTheme.id}
                    onChange={(e) => updateEditingTheme({ id: e.target.value })}
                    placeholder="填主题 ID"
                  />
                </Form.Item>
              </Col>
            </Row>
          </div>

          <div>
            <Divider>品牌色 (Brand)</Divider>
            <Form.Item label="主品牌色" help="会自动派生色阶">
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
            <Divider>界面配色 (Custom)</Divider>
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
                  {group.title}
                </div>
                <Row gutter={[12, 12]}>
                  {group.items.map((item) => (
                    <Col span={groupKey === "background" ? 12 : 6} key={item.key}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <div
                          style={{
                            fontSize: "12px",
                            color: "var(--ss-text-secondary)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                          title={item.label}
                        >
                          {item.label}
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
                              placeholder="比如 #ffffff 或 linear-gradient(...)"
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
            <Divider>Ant Design Token (CSS-in-JS)</Divider>
            <Row gutter={[16, 16]}>
              <Col span={12}>
                <Form.Item label="圆角大小 (borderRadius)">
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
              <Col span={12}>
                <Form.Item label="基础字号 (fontSize)">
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
                <Form.Item label="容器背景色 (colorBgContainer)">
                  <Input
                    value={editingTheme.config.antdTokens?.colorBgContainer || ""}
                    onChange={(e) =>
                      updateAntdTokens({
                        colorBgContainer: e.target.value || undefined,
                      })
                    }
                    placeholder="留空则用默认值，比如 #ffffff 或 #1f1f1f"
                  />
                </Form.Item>
              </Col>
            </Row>
          </div>

          <div>
            <Divider>自定义背景（壁纸）</Divider>
            <ThemeBackgroundSettings
              custom={editingTheme.config?.custom}
              customCss={editingTheme.config?.customCss}
              mode={editingTheme.mode}
              onPatch={patchBackground}
            />
          </div>

          <div>
            <Divider>自定义 CSS 注入</Divider>
            <Form.Item label="CSS 样式表（可覆盖 --ant-* 和 --ss-* 变量，也支持任意选择器，改了立刻生效）">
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
