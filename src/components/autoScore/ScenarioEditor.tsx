import React, { useRef, useState } from "react"
import {
  AutoComplete,
  Button,
  Card,
  Col,
  Divider,
  Input,
  InputNumber,
  Modal,
  Row,
  Segmented,
  Select,
  Typography,
  message,
} from "antd"
import {
  CheckOutlined,
  ClockCircleOutlined,
  CloseOutlined,
  DeleteOutlined,
  PlusCircleOutlined,
  PlusOutlined,
  RightOutlined,
  TagOutlined,
  TagsOutlined,
  ThunderboltFilled,
} from "@ant-design/icons"
import { useTranslation } from "react-i18next"
import {
  DRAFT_VALIDATION_MESSAGE_KEYS,
  buildRuleActions,
  buildRuleTriggers,
  createActionDraft,
  createTriggerDraft,
  detectRelationMode,
  storedActionsToDrafts,
  storedTriggersToDrafts,
  summarizeActionDraft,
  summarizeTriggerDraft,
  validateAutoScoreDraft,
  type ActionDraft,
  type ActionEventName,
  type AutoScoreDraftState,
  type AutoScoreRule,
  type AutoScoreRulePayload,
  type IntervalUnit,
  type RelationMode,
  type TriggerDraft,
  type TriggerEventName,
} from "./draftUtils"
import "./autoScore.css"

interface ScenarioEditorProps {
  initialRule: AutoScoreRule | null
  students: { id: number; name: string }[]
  tags: string[]
  onSubmit: (
    payload: AutoScoreRulePayload,
    ruleId: number | null,
    enabled: boolean
  ) => Promise<boolean>
  onCancel: () => void
}

type PickerKind = "trigger" | "action" | null

const snapshotOf = (state: AutoScoreDraftState): string =>
  JSON.stringify({
    name: state.name.trim(),
    studentNames: state.studentNames,
    relation: state.triggers.length > 1 ? state.relationMode : "AND",
    triggers: state.triggers.map((trigger) =>
      trigger.event === "interval_time_passed"
        ? { event: trigger.event, amount: trigger.amount, unit: trigger.unit }
        : { event: trigger.event, tags: trigger.tags }
    ),
    actions: state.actions.map((action) =>
      action.event === "add_score"
        ? { event: action.event, delta: action.delta, reason: action.reason }
        : { event: action.event, tag: action.tag }
    ),
  })

const TRIGGER_PICKER_OPTIONS: {
  event: TriggerEventName
  icon: React.ReactNode
  labelKey: string
  descKey: string
}[] = [
  {
    event: "interval_time_passed",
    icon: <ClockCircleOutlined />,
    labelKey: "autoScore.triggerIntervalTime",
    descKey: "autoScore.intervalDesc",
  },
  {
    event: "student_has_tag",
    icon: <TagOutlined />,
    labelKey: "autoScore.triggerStudentTag",
    descKey: "autoScore.tagTriggerDesc",
  },
]

const ACTION_PICKER_OPTIONS: {
  event: ActionEventName
  icon: React.ReactNode
  labelKey: string
  descKey: string
}[] = [
  {
    event: "add_score",
    icon: <PlusCircleOutlined />,
    labelKey: "autoScore.actionAddScore",
    descKey: "autoScore.addScoreDesc",
  },
  {
    event: "add_tag",
    icon: <TagsOutlined />,
    labelKey: "autoScore.actionAddTag",
    descKey: "autoScore.addTagActionDesc",
  },
]

interface TriggerCardProps {
  draft: TriggerDraft
  allTags: string[]
  onChange: (updater: (draft: TriggerDraft) => TriggerDraft) => void
  onRemove: () => void
}

const TriggerCard: React.FC<TriggerCardProps> = ({ draft, allTags, onChange, onRemove }) => {
  const { t } = useTranslation()
  const isInterval = draft.event === "interval_time_passed"

  return (
    <Card className="auto-score-item-card" styles={{ body: { padding: 14 } }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <div className="auto-score-icon-badge" style={{ width: 40, height: 40, fontSize: 18 }}>
          {isInterval ? <ClockCircleOutlined /> : <TagOutlined />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, color: "var(--ss-text-main)" }}>
            {isInterval ? t("autoScore.triggerIntervalTime") : t("autoScore.triggerStudentTag")}
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {summarizeTriggerDraft(draft, t)}
          </Typography.Text>
        </div>
        <Button
          type="text"
          danger
          icon={<DeleteOutlined />}
          onClick={onRemove}
          aria-label={t("common.delete")}
        />
      </div>

      {draft.event === "interval_time_passed" ? (
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t("autoScore.intervalLabel")}
          </Typography.Text>
          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
            <InputNumber
              min={1}
              precision={0}
              value={draft.amount}
              onChange={(value) =>
                onChange((current) =>
                  current.event === "interval_time_passed"
                    ? { ...current, amount: typeof value === "number" ? value : null }
                    : current
                )
              }
              placeholder={t("autoScore.intervalPlaceholder")}
              style={{ flex: 1, minWidth: 80 }}
            />
            <Select
              value={draft.unit}
              onChange={(unit) =>
                onChange((current) =>
                  current.event === "interval_time_passed"
                    ? { ...current, unit: unit as IntervalUnit }
                    : current
                )
              }
              style={{ width: 96 }}
              options={[
                { value: "minute", label: t("autoScore.unitMinute") },
                { value: "hour", label: t("autoScore.unitHour") },
                { value: "day", label: t("autoScore.unitDay") },
              ]}
            />
          </div>
        </div>
      ) : (
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t("autoScore.tagsLabel")}
          </Typography.Text>
          <Select
            mode="multiple"
            showSearch
            allowClear
            value={draft.tags}
            onChange={(tags: string[]) =>
              onChange((current) =>
                current.event === "student_has_tag" ? { ...current, tags } : current
              )
            }
            options={allTags.map((tag) => ({ label: tag, value: tag }))}
            placeholder={t("autoScore.chooseTagsPlaceholder")}
            optionFilterProp="label"
            style={{ width: "100%", marginTop: 4 }}
          />
          {allTags.length === 0 && (
            <Typography.Text
              type="secondary"
              style={{ display: "block", fontSize: 12, marginTop: 4 }}
            >
              {t("autoScore.noTagsHint")}
            </Typography.Text>
          )}
        </div>
      )}
    </Card>
  )
}

interface ActionCardProps {
  draft: ActionDraft
  allTags: string[]
  onChange: (updater: (draft: ActionDraft) => ActionDraft) => void
  onRemove: () => void
}

const ActionCard: React.FC<ActionCardProps> = ({ draft, allTags, onChange, onRemove }) => {
  const { t } = useTranslation()
  const isScore = draft.event === "add_score"

  return (
    <Card className="auto-score-item-card" styles={{ body: { padding: 14 } }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <div className="auto-score-icon-badge" style={{ width: 40, height: 40, fontSize: 18 }}>
          {isScore ? <PlusCircleOutlined /> : <TagsOutlined />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, color: "var(--ss-text-main)" }}>
            {isScore ? t("autoScore.actionAddScore") : t("autoScore.actionAddTag")}
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {summarizeActionDraft(draft, t)}
          </Typography.Text>
        </div>
        <Button
          type="text"
          danger
          icon={<DeleteOutlined />}
          onClick={onRemove}
          aria-label={t("common.delete")}
        />
      </div>

      {draft.event === "add_score" ? (
        <Row gutter={[12, 12]}>
          <Col xs={24} sm={8}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t("autoScore.scoreLabel")}
            </Typography.Text>
            <InputNumber
              min={-999}
              max={999}
              precision={0}
              value={draft.delta}
              onChange={(value) =>
                onChange((current) =>
                  current.event === "add_score"
                    ? { ...current, delta: typeof value === "number" ? value : null }
                    : current
                )
              }
              placeholder={t("autoScore.scorePlaceholder")}
              style={{ width: "100%", marginTop: 4 }}
            />
          </Col>
          <Col xs={24} sm={16}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t("autoScore.reasonLabel")}
            </Typography.Text>
            <Input
              value={draft.reason}
              onChange={(e) =>
                onChange((current) =>
                  current.event === "add_score" ? { ...current, reason: e.target.value } : current
                )
              }
              placeholder={t("autoScore.reasonOptionalPlaceholder")}
              style={{ marginTop: 4 }}
            />
          </Col>
        </Row>
      ) : (
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t("autoScore.tagNameLabel")}
          </Typography.Text>
          <AutoComplete
            value={draft.tag}
            onChange={(value) =>
              onChange((current) =>
                current.event === "add_tag" ? { ...current, tag: value } : current
              )
            }
            options={allTags.map((tag) => ({ value: tag }))}
            placeholder={t("autoScore.tagNamePlaceholder")}
            allowClear
            style={{ width: "100%", marginTop: 4 }}
          />
          <Typography.Text
            type="secondary"
            style={{ display: "block", fontSize: 12, marginTop: 4 }}
          >
            {t("autoScore.tagAutoCreateHint")}
          </Typography.Text>
        </div>
      )}
    </Card>
  )
}

/**
 * 单个自动化规则的编辑页，交互参考手机端场景编排：
 * 顶部「关闭 / 保存」+ 名称；主体分「当满足」「执行」两段，通过「添加条件 / 添加任务」挑选类型。
 */
export const ScenarioEditor: React.FC<ScenarioEditorProps> = ({
  initialRule,
  students,
  tags,
  onSubmit,
  onCancel,
}) => {
  const { t } = useTranslation()
  const [messageApi, contextHolder] = message.useMessage()

  const [initial] = useState(() => {
    const triggers = storedTriggersToDrafts(initialRule?.triggers)
    const actions = storedActionsToDrafts(initialRule?.actions)
    const relationMode = detectRelationMode(initialRule?.triggers)
    const state: AutoScoreDraftState = {
      name: initialRule?.name || "",
      studentNames: initialRule?.studentNames || [],
      triggers,
      actions,
      relationMode,
    }
    return { ...state, snapshot: snapshotOf(state) }
  })

  const [name, setName] = useState(initial.name)
  const [studentNames, setStudentNames] = useState<string[]>(initial.studentNames)
  const [triggers, setTriggers] = useState<TriggerDraft[]>(initial.triggers)
  const [actions, setActions] = useState<ActionDraft[]>(initial.actions)
  const [relationMode, setRelationMode] = useState<RelationMode>(initial.relationMode)
  const [picker, setPicker] = useState<PickerKind>(null)
  const [saving, setSaving] = useState(false)
  const initialSnapshotRef = useRef(initial.snapshot)

  const updateTrigger = (key: string, updater: (draft: TriggerDraft) => TriggerDraft) => {
    setTriggers((prev) => prev.map((item) => (item.key === key ? updater(item) : item)))
  }

  const updateAction = (key: string, updater: (draft: ActionDraft) => ActionDraft) => {
    setActions((prev) => prev.map((item) => (item.key === key ? updater(item) : item)))
  }

  const removeTrigger = (key: string) => {
    setTriggers((prev) => prev.filter((item) => item.key !== key))
  }

  const removeAction = (key: string) => {
    setActions((prev) => prev.filter((item) => item.key !== key))
  }

  const handlePickTrigger = (event: TriggerEventName) => {
    setTriggers((prev) => [...prev, createTriggerDraft(event)])
    setPicker(null)
  }

  const handlePickAction = (event: ActionEventName) => {
    setActions((prev) => [...prev, createActionDraft(event)])
    setPicker(null)
  }

  const handleClose = () => {
    const current = snapshotOf({ name, studentNames, triggers, actions, relationMode })
    if (current === initialSnapshotRef.current) {
      onCancel()
      return
    }
    Modal.confirm({
      title: t("autoScore.discardConfirm"),
      okText: t("autoScore.discard"),
      cancelText: t("common.cancel"),
      onOk: onCancel,
    })
  }

  const handleSave = async () => {
    const error = validateAutoScoreDraft({ name, triggers, actions })
    if (error) {
      messageApi.warning(t(DRAFT_VALIDATION_MESSAGE_KEYS[error]))
      return
    }
    const payload: AutoScoreRulePayload = {
      name: name.trim(),
      studentNames,
      triggers: buildRuleTriggers(triggers, relationMode),
      actions: buildRuleActions(actions),
    }
    setSaving(true)
    try {
      await onSubmit(payload, initialRule?.id ?? null, initialRule?.enabled ?? true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="auto-score-editor">
      {contextHolder}

      {/* 窄屏下标题+操作条吸顶：编辑页主体很长，滚到一半也能保存/退出 */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginBottom: 20,
          position: "sticky",
          top: 0,
          zIndex: 10,
          background: "var(--ss-app-bg, var(--ss-bg-color))",
          paddingTop: 8,
          paddingBottom: 8,
        }}
      >
        <Button
          shape="circle"
          icon={<CloseOutlined />}
          onClick={handleClose}
          aria-label={t("common.cancel")}
        />
        <Typography.Title level={3} style={{ margin: 0, flex: 1, color: "var(--ss-text-main)" }}>
          {initialRule ? t("autoScore.editAutomation") : t("autoScore.createAutomation")}
        </Typography.Title>
        <Button
          type="primary"
          shape="round"
          icon={<CheckOutlined />}
          loading={saving}
          onClick={handleSave}
        >
          {t("common.save")}
        </Button>
      </div>

      <div className="auto-score-editor-panel" style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div className="auto-score-icon-badge" style={{ width: 52, height: 52, fontSize: 24 }}>
            <ThunderboltFilled />
          </div>
          <Input
            variant="borderless"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("autoScore.editorNamePlaceholder")}
            maxLength={60}
            style={{ flex: 1, fontSize: 18, fontWeight: 600, padding: 0 }}
          />
        </div>
        <Divider style={{ margin: "14px 0" }} />
        <Typography.Text style={{ fontWeight: 500 }}>
          {t("autoScore.applicableStudents")}
        </Typography.Text>
        <Select
          mode="multiple"
          showSearch
          allowClear
          value={studentNames}
          onChange={setStudentNames}
          options={students.map((student) => ({ label: student.name, value: student.name }))}
          placeholder={t("autoScore.studentPlaceholder")}
          optionFilterProp="label"
          maxTagCount="responsive"
          style={{ width: "100%", marginTop: 8 }}
        />
        <Typography.Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 6 }}>
          {t("autoScore.studentsHint")}
        </Typography.Text>
      </div>

      <div style={{ marginBottom: 18 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            marginBottom: 10,
            flexWrap: "wrap",
          }}
        >
          <Typography.Title level={4} style={{ margin: 0, color: "var(--ss-text-main)" }}>
            {t("autoScore.whenSection")}
          </Typography.Title>
          {triggers.length > 1 && (
            <Segmented
              value={relationMode}
              onChange={(value) => setRelationMode(value as RelationMode)}
              options={[
                { label: t("autoScore.matchAll"), value: "AND" },
                { label: t("autoScore.matchAny"), value: "OR" },
              ]}
            />
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {triggers.length === 0 && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t("autoScore.noConditionsHint")}
            </Typography.Text>
          )}
          {triggers.map((trigger) => (
            <TriggerCard
              key={trigger.key}
              draft={trigger}
              allTags={tags}
              onChange={(updater) => updateTrigger(trigger.key, updater)}
              onRemove={() => removeTrigger(trigger.key)}
            />
          ))}
          <Button
            className="auto-score-add-btn"
            block
            icon={<PlusOutlined />}
            onClick={() => setPicker("trigger")}
          >
            {t("autoScore.addCondition")}
          </Button>
        </div>
      </div>

      <div>
        <Typography.Title level={4} style={{ margin: "0 0 10px", color: "var(--ss-text-main)" }}>
          {t("autoScore.thenSection")}
        </Typography.Title>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {actions.length === 0 && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t("autoScore.noActionsHint")}
            </Typography.Text>
          )}
          {actions.map((action) => (
            <ActionCard
              key={action.key}
              draft={action}
              allTags={tags}
              onChange={(updater) => updateAction(action.key, updater)}
              onRemove={() => removeAction(action.key)}
            />
          ))}
          <Button
            className="auto-score-add-btn"
            block
            icon={<PlusOutlined />}
            onClick={() => setPicker("action")}
          >
            {t("autoScore.addTask")}
          </Button>
        </div>
      </div>

      <Modal
        open={picker !== null}
        title={
          picker === "trigger" ? t("autoScore.pickConditionTitle") : t("autoScore.pickTaskTitle")
        }
        footer={null}
        onCancel={() => setPicker(null)}
        width={{ xs: "100%", sm: 420 }}
        centered
        destroyOnHidden
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 4 }}>
          {picker === "trigger"
            ? TRIGGER_PICKER_OPTIONS.map((option) => (
                <button
                  key={option.event}
                  type="button"
                  className="auto-score-picker-option"
                  onClick={() => handlePickTrigger(option.event)}
                >
                  <div
                    className="auto-score-icon-badge"
                    style={{ width: 40, height: 40, fontSize: 18 }}
                  >
                    {option.icon}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, color: "var(--ss-text-main)" }}>
                      {t(option.labelKey)}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: "var(--ss-text-secondary)",
                        marginTop: 2,
                      }}
                    >
                      {t(option.descKey)}
                    </div>
                  </div>
                  <RightOutlined style={{ color: "var(--ss-text-secondary)" }} />
                </button>
              ))
            : picker === "action"
              ? ACTION_PICKER_OPTIONS.map((option) => (
                  <button
                    key={option.event}
                    type="button"
                    className="auto-score-picker-option"
                    onClick={() => handlePickAction(option.event)}
                  >
                    <div
                      className="auto-score-icon-badge"
                      style={{ width: 40, height: 40, fontSize: 18 }}
                    >
                      {option.icon}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, color: "var(--ss-text-main)" }}>
                        {t(option.labelKey)}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: "var(--ss-text-secondary)",
                          marginTop: 2,
                        }}
                      >
                        {t(option.descKey)}
                      </div>
                    </div>
                    <RightOutlined style={{ color: "var(--ss-text-secondary)" }} />
                  </button>
                ))
              : null}
        </div>
      </Modal>
    </div>
  )
}
