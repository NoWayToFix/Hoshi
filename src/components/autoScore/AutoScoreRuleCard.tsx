import React from "react"
import { Button, Card, Popconfirm, Popover, Space, Switch, Typography } from "antd"
import { DeleteOutlined, EditOutlined, ThunderboltFilled } from "@ant-design/icons"
import { useTranslation } from "react-i18next"
import { useResponsiveContext } from "../../contexts/ResponsiveContext"
import {
  detectRelationMode,
  formatRuleTime,
  summarizeActionStored,
  summarizeTriggerStored,
  type AutoScoreRule,
} from "./draftUtils"
import "./autoScore.css"

interface AutoScoreRuleCardProps {
  rule: AutoScoreRule
  toggling?: boolean
  onToggle: (enabled: boolean) => void
  onEdit: () => void
  onDelete: () => void
}

export const AutoScoreRuleCard: React.FC<AutoScoreRuleCardProps> = ({
  rule,
  toggling,
  onToggle,
  onEdit,
  onDelete,
}) => {
  const { t } = useTranslation()
  const { isMobile } = useResponsiveContext()

  const triggers = rule.triggers || []
  const actions = rule.actions || []
  const relationMode = detectRelationMode(triggers)
  const relationWord = t(relationMode === "OR" ? "autoScore.relationOr" : "autoScore.relationAnd")

  const triggerSummary =
    triggers.length > 0
      ? triggers.map((trigger) => summarizeTriggerStored(trigger, t)).join(` ${relationWord} `)
      : t("common.none")
  const actionSummary =
    actions.length > 0
      ? actions.map((action) => summarizeActionStored(action, t)).join(t("autoScore.tagSeparator"))
      : t("common.none")

  const executedTime = formatRuleTime(rule.lastExecuted)
  const lastExecutedText = executedTime
    ? t("autoScore.lastExecutedAt", { time: executedTime })
    : t("autoScore.notExecuted")

  const studentsText =
    rule.studentNames.length === 0
      ? t("autoScore.allStudents")
      : t("autoScore.studentCount", { count: rule.studentNames.length })

  return (
    <Card
      className={`auto-score-rule-card${rule.enabled ? "" : " is-disabled"}`}
      styles={{
        body: {
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 12,
          height: "100%",
          boxSizing: "border-box",
        },
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div className="auto-score-icon-badge">
          <ThunderboltFilled />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontWeight: 600,
              fontSize: 15,
              color: "var(--ss-text-main)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={rule.name}
          >
            {rule.name}
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {lastExecutedText}
          </Typography.Text>
        </div>
        <Switch checked={rule.enabled} loading={toggling} onChange={onToggle} />
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          fontSize: 13,
          color: "var(--ss-text-main)",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <span
            style={{
              flexShrink: 0,
              minWidth: 28,
              fontSize: 12,
              color: "var(--ss-text-secondary)",
            }}
          >
            {t("autoScore.whenLabel")}
          </span>
          {isMobile ? (
            // 触屏无 hover，title 不可达：摘要改 Popover 点按查看完整内容
            <Popover content={triggerSummary} placement="bottom">
              <span className="auto-score-summary-text">{triggerSummary}</span>
            </Popover>
          ) : (
            <span className="auto-score-summary-text" title={triggerSummary}>
              {triggerSummary}
            </span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <span
            style={{
              flexShrink: 0,
              minWidth: 28,
              fontSize: 12,
              color: "var(--ss-text-secondary)",
            }}
          >
            {t("autoScore.thenLabel")}
          </span>
          {isMobile ? (
            <Popover content={actionSummary} placement="bottom">
              <span className="auto-score-summary-text">{actionSummary}</span>
            </Popover>
          ) : (
            <span className="auto-score-summary-text" title={actionSummary}>
              {actionSummary}
            </span>
          )}
        </div>
      </div>

      <div
        style={{
          marginTop: "auto",
          paddingTop: 10,
          borderTop: "1px solid var(--ss-border-color)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        {isMobile && rule.studentNames.length > 0 ? (
          <Popover content={rule.studentNames.join("、")} placement="top">
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {studentsText}
            </Typography.Text>
          </Popover>
        ) : (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {studentsText}
          </Typography.Text>
        )}
        <Space size={isMobile ? 8 : 2}>
          <Button type="text" size="small" icon={<EditOutlined />} onClick={onEdit}>
            {t("common.edit")}
          </Button>
          <Popconfirm
            title={t("autoScore.deleteConfirm")}
            onConfirm={onDelete}
            okText={t("common.delete")}
            cancelText={t("common.cancel")}
          >
            <Button
              type="text"
              size="small"
              danger
              icon={<DeleteOutlined />}
              aria-label={t("common.delete")}
            />
          </Popconfirm>
        </Space>
      </div>
    </Card>
  )
}
