import React from "react"
import { Card, Switch, Tag, Typography, Space, Row, Col, Empty, Badge } from "antd"
import { AppstoreOutlined, BlockOutlined } from "@ant-design/icons"
import { useTranslation } from "react-i18next"
import { usePlugins } from "../../plugin"
import { PluginCategory } from "../../plugin/types"

const { Title, Paragraph, Text } = Typography

const categoryLabelKeys: Record<PluginCategory, string> = {
  analytics: "plugins.categories.analytics",
  history: "plugins.categories.history",
  display: "plugins.categories.display",
  automation: "plugins.categories.automation",
  reward: "plugins.categories.reward",
  tagging: "plugins.categories.tagging",
  appearance: "plugins.categories.appearance",
  input: "plugins.categories.input",
  extension: "plugins.categories.extension",
}

const categoryColors: Record<PluginCategory, string> = {
  analytics: "blue",
  history: "purple",
  display: "cyan",
  automation: "orange",
  reward: "gold",
  tagging: "green",
  appearance: "magenta",
  input: "geekblue",
  extension: "default",
}

export const PluginManagerView: React.FC = () => {
  const { t } = useTranslation()
  const { plugins, togglePlugin } = usePlugins()

  const handleToggle = async (id: string) => {
    await togglePlugin(id)
  }

  return (
    <div style={{ padding: "24px", maxWidth: "1200px", margin: "0 auto" }}>
      <div style={{ marginBottom: "24px" }}>
        <Title
          level={3}
          style={{ marginBottom: "8px", display: "flex", alignItems: "center", gap: "8px" }}
        >
          <BlockOutlined /> {t("plugins.title")}
        </Title>
        <Paragraph type="secondary" style={{ margin: 0 }}>
          {t("plugins.subtitle")}
        </Paragraph>
      </div>

      {plugins.length === 0 ? (
        <Empty description={t("plugins.empty")} />
      ) : (
        <Row gutter={[16, 16]}>
          {plugins.map(({ meta, enabled, status, error }) => {
            const catLabel = categoryLabelKeys[meta.category]
              ? t(categoryLabelKeys[meta.category])
              : meta.category
            const catColor = categoryColors[meta.category] || "default"
            return (
              <Col xs={24} sm={12} lg={8} key={meta.id}>
                <Card
                  hoverable
                  style={{
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    borderRadius: "8px",
                    border: enabled
                      ? "1px solid var(--ant-color-primary, #1890ff)"
                      : "1px solid var(--ss-border-color, #e8e8e8)",
                    backgroundColor: "var(--ss-card-bg, #fff)",
                    opacity: enabled ? 1 : 0.75,
                    transition: "all 0.3s ease",
                  }}
                  styles={{
                    body: {
                      display: "flex",
                      flexDirection: "column",
                      height: "100%",
                      padding: "16px",
                    },
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        marginBottom: "12px",
                      }}
                    >
                      <Space size="middle">
                        <div
                          style={{
                            fontSize: "24px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            width: "40px",
                            height: "40px",
                            borderRadius: "8px",
                            backgroundColor: "var(--ss-header-bg, #f5f5f5)",
                            color: "var(--ant-color-primary, #1890ff)",
                          }}
                        >
                          {meta.icon || <AppstoreOutlined />}
                        </div>
                        <div>
                          <Text strong style={{ fontSize: "16px", display: "block" }}>
                            {meta.nameKey ? t(meta.nameKey, meta.name) : meta.name}
                          </Text>
                          <Space size={4} style={{ marginTop: "2px" }}>
                            <Tag color={catColor} style={{ margin: 0, fontSize: "11px" }}>
                              {catLabel}
                            </Tag>
                            <Text type="secondary" style={{ fontSize: "11px" }}>
                              v{meta.version}
                            </Text>
                          </Space>
                        </div>
                      </Space>

                      <Switch
                        checked={enabled}
                        onChange={() => handleToggle(meta.id)}
                        checkedChildren={t("plugins.enabled")}
                        unCheckedChildren={t("plugins.disabled")}
                      />
                    </div>

                    <Paragraph
                      type="secondary"
                      style={{
                        fontSize: "13px",
                        lineHeight: "1.5",
                        marginBottom: "12px",
                        minHeight: "40px",
                      }}
                    >
                      {meta.descriptionKey
                        ? t(meta.descriptionKey, meta.description)
                        : meta.description}
                    </Paragraph>
                  </div>

                  <div
                    style={{
                      borderTop: "1px solid var(--ss-border-color, #f0f0f0)",
                      paddingTop: "10px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "12px",
                    }}
                  >
                    <Text type="secondary">
                      ID: <code>{meta.id}</code>
                    </Text>
                    {!enabled ? (
                      <Badge status="default" text={t("plugins.statusDisabled")} />
                    ) : status === "failed" ? (
                      <Badge
                        status="error"
                        text={
                          error ? t("plugins.statusError", { error }) : t("plugins.statusFailed")
                        }
                      />
                    ) : status === "pending" ? (
                      <Badge status="warning" text={t("plugins.statusPending")} />
                    ) : (
                      <Badge
                        status={status === "active" ? "success" : "processing"}
                        text={
                          status === "active"
                            ? t("plugins.statusRunning")
                            : t("plugins.statusReady")
                        }
                      />
                    )}
                  </div>
                </Card>
              </Col>
            )
          })}
        </Row>
      )}
    </div>
  )
}
