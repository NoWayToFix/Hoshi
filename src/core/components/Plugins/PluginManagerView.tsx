import React from "react"
import { Card, Switch, Tag, Typography, Space, Row, Col, Empty, Badge } from "antd"
import { AppstoreOutlined, BlockOutlined } from "@ant-design/icons"
import { usePlugins } from "../../plugin"
import { PluginCategory } from "../../plugin/types"

const { Title, Paragraph, Text } = Typography

const categoryLabels: Record<PluginCategory, { label: string; color: string }> = {
  analytics: { label: "统计与排行", color: "blue" },
  history: { label: "归档与结算", color: "purple" },
  display: { label: "大屏与展示", color: "cyan" },
  automation: { label: "自动化规则", color: "orange" },
  reward: { label: "激励与奖品", color: "gold" },
  tagging: { label: "标签与分组", color: "green" },
  appearance: { label: "外观与主题", color: "magenta" },
  input: { label: "输入辅助", color: "geekblue" },
  extension: { label: "通用扩展", color: "default" },
}

export const PluginManagerView: React.FC = () => {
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
          <BlockOutlined /> 功能模块与插件管理
        </Title>
        <Paragraph type="secondary" style={{ margin: 0 }}>
          Hoshi
          采用模块化微内核架构，除核心积分体系外，所有附加功能均作为独立插件运行。您可以随时拆卸或按需启用对应模块。
        </Paragraph>
      </div>

      {plugins.length === 0 ? (
        <Empty description="暂无可用插件" />
      ) : (
        <Row gutter={[16, 16]}>
          {plugins.map(({ meta, enabled, status, error }) => {
            const cat = categoryLabels[meta.category] || { label: meta.category, color: "default" }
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
                            {meta.name}
                          </Text>
                          <Space size={4} style={{ marginTop: "2px" }}>
                            <Tag color={cat.color} style={{ margin: 0, fontSize: "11px" }}>
                              {cat.label}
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
                        checkedChildren="已启用"
                        unCheckedChildren="已卸载"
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
                      {meta.description}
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
                      <Badge status="default" text="已停用" />
                    ) : status === "failed" ? (
                      <Badge status="error" text={error ? `异常: ${error}` : "启动失败"} />
                    ) : status === "pending" ? (
                      <Badge status="warning" text="等待依赖服务" />
                    ) : (
                      <Badge
                        status={status === "active" ? "success" : "processing"}
                        text={status === "active" ? "运行中" : "就绪"}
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
