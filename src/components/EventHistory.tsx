import React, { useState, useEffect } from "react"
import { Table, Tag, List, Empty } from "antd"
import type { ColumnsType } from "antd/es/table"
import { useTranslation } from "react-i18next"
import { useResponsiveContext } from "../contexts/ResponsiveContext"

interface scoreEvent {
  id: number
  uuid: string
  student_name: string
  reason_content: string
  delta: number
  val_prev: number
  val_curr: number
  event_time: string
}

export const EventHistory: React.FC = () => {
  const { t } = useTranslation()
  const { isMobile } = useResponsiveContext()
  const [data, setData] = useState<scoreEvent[]>([])
  const [loading, setLoading] = useState(false)

  const fetchEvents = async () => {
    if (!(window as any).api) return
    setLoading(true)
    const res = await (window as any).api.queryEvents({ limit: 100 })
    if (res.success && res.data) {
      setData(res.data)
    }
    setLoading(false)
  }

  useEffect(() => {
    fetchEvents()
  }, [])

  const renderDeltaTag = (delta: number) => (
    <Tag color={delta > 0 ? "success" : "error"}>{delta > 0 ? `+${delta}` : delta}</Tag>
  )

  const columns: ColumnsType<scoreEvent> = [
    {
      title: t("score.student"),
      dataIndex: "student_name",
      key: "student_name",
      width: 120,
      fixed: "start",
    },
    { title: t("score.reason"), dataIndex: "reason_content", key: "reason_content", width: 200 },
    {
      title: t("score.change"),
      dataIndex: "delta",
      key: "delta",
      width: 100,
      render: renderDeltaTag,
    },
    { title: t("score.prevScore"), dataIndex: "val_prev", key: "val_prev", width: 100 },
    { title: t("score.currScore"), dataIndex: "val_curr", key: "val_curr", width: 100 },
    {
      title: t("score.time"),
      dataIndex: "event_time",
      key: "event_time",
      width: 180,
      fixed: "end",
      render: (time: string) => new Date(time).toLocaleString(),
    },
  ]

  if (isMobile) {
    // 窄屏：记录查阅类换 List 卡片双视图（同一数据源，不用 CSS display hack，保无障碍）
    return (
      <div style={{ padding: "12px" }}>
        <h2 style={{ marginBottom: "16px", color: "var(--ss-text-main)" }}>
          {t("score.historyTitle")}
        </h2>
        <List
          dataSource={data}
          rowKey="uuid"
          loading={loading}
          pagination={{ pageSize: 20 }}
          locale={{ emptyText: <Empty description={t("score.noRecords")} /> }}
          renderItem={(row) => (
            <List.Item style={{ paddingInline: 0 }}>
              <List.Item.Meta
                title={
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <span>{row.student_name}</span>
                    {renderDeltaTag(row.delta)}
                  </div>
                }
                description={
                  <div style={{ fontSize: 12, color: "var(--ss-text-secondary)" }}>
                    <div>{row.reason_content}</div>
                    <div>
                      {t("score.prevScore")} {row.val_prev} → {t("score.currScore")} {row.val_curr}
                    </div>
                    <div>{new Date(row.event_time).toLocaleString()}</div>
                  </div>
                }
              />
            </List.Item>
          )}
        />
      </div>
    )
  }

  return (
    <div style={{ padding: "24px" }}>
      <h2 style={{ marginBottom: "16px", color: "var(--ss-text-main)" }}>
        {t("score.historyTitle")}
      </h2>
      <Table
        dataSource={data}
        columns={columns}
        rowKey="uuid"
        loading={loading}
        bordered
        scroll={{ x: "max-content" }}
        pagination={{ pageSize: 50, total: data.length, defaultCurrent: 1 }}
        style={{ backgroundColor: "var(--ss-card-bg)", color: "var(--ss-text-main)" }}
      />
    </div>
  )
}
