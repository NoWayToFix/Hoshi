import React, { useCallback, useEffect, useRef, useState } from "react"
import { Button, Empty, Spin, Tag, Typography, message } from "antd"
import { PlusOutlined } from "@ant-design/icons"
import { useTranslation } from "react-i18next"
import { AutoScoreRuleCard } from "./autoScore/AutoScoreRuleCard"
import { ScenarioEditor } from "./autoScore/ScenarioEditor"
import type { AutoScoreRule, AutoScoreRulePayload } from "./autoScore/draftUtils"
import "./autoScore/autoScore.css"

interface EditorState {
  rule: AutoScoreRule | null
  key: number
}

export const AutoScoreManager: React.FC = () => {
  const { t } = useTranslation()
  const [messageApi, contextHolder] = message.useMessage()
  const [rules, setRules] = useState<AutoScoreRule[]>([])
  const [students, setStudents] = useState<{ id: number; name: string }[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [togglingId, setTogglingId] = useState<number | null>(null)
  const [editorState, setEditorState] = useState<EditorState | null>(null)
  const editorKeyRef = useRef(0)

  const ensureAdmin = useCallback(
    async (deniedMessageKey: string): Promise<boolean> => {
      try {
        const api = (window as any).api
        const authRes = await api?.authGetStatus?.()
        if (authRes && authRes.success && authRes.data) {
          if (authRes.data.permission !== "admin") {
            messageApi.error(t(deniedMessageKey))
            return false
          }
        }
      } catch (e) {
        console.warn("Auth check failed", e)
      }
      return true
    },
    [messageApi, t]
  )

  const fetchRules = useCallback(async () => {
    const api = (window as any).api
    if (!api) return

    setLoading(true)
    try {
      if (!(await ensureAdmin("autoScore.adminRequired"))) return

      const [rulesRes, studentsRes, tagsRes] = await Promise.all([
        api.invoke("auto-score:getRules", {}),
        api.queryStudents({}),
        api.tagsGetAll ? api.tagsGetAll() : Promise.resolve({ success: false, data: [] }),
      ])

      if (rulesRes?.success) {
        setRules(Array.isArray(rulesRes.data) ? rulesRes.data : [])
      } else {
        messageApi.error(rulesRes?.message || t("autoScore.fetchFailed"))
      }
      if (studentsRes?.success) {
        setStudents(Array.isArray(studentsRes.data) ? studentsRes.data : [])
      }
      if (tagsRes?.success && Array.isArray(tagsRes.data)) {
        setTags(
          tagsRes.data
            .map((tag: any) => String(tag?.name || "").trim())
            .filter((name: string) => Boolean(name))
        )
      }
    } catch (error) {
      console.error("Failed to fetch auto score rules:", error)
      messageApi.error(t("autoScore.fetchFailed"))
    } finally {
      setLoading(false)
    }
  }, [ensureAdmin, messageApi, t])

  useEffect(() => {
    fetchRules()
  }, [fetchRules])

  // 后台调度器执行规则后会触发数据更新，这时刷新一下，让「最后执行」时间跟上
  useEffect(() => {
    if (!(window as any).api?.onDataUpdated) return
    let unlisten: (() => void) | undefined
    let disposed = false

    ;(window as any).api
      .onDataUpdated((payload: { source?: string }) => {
        if (payload?.source === "auto-score") {
          fetchRules()
        }
      })
      .then((fn: () => void) => {
        if (disposed) {
          fn()
          return
        }
        unlisten = fn
      })
      .catch(() => void 0)

    return () => {
      disposed = true
      unlisten?.()
    }
  }, [fetchRules])

  const openEditor = (rule: AutoScoreRule | null) => {
    editorKeyRef.current += 1
    setEditorState({ rule, key: editorKeyRef.current })
  }

  const handleSubmitRule = useCallback(
    async (
      payload: AutoScoreRulePayload,
      ruleId: number | null,
      enabled: boolean
    ): Promise<boolean> => {
      const api = (window as any).api
      if (!api) return false
      if (!(await ensureAdmin("autoScore.adminCreateRequired"))) return false

      try {
        const body = { enabled, ...payload }
        const res =
          ruleId === null
            ? await api.invoke("auto-score:addRule", body)
            : await api.invoke("auto-score:updateRule", { id: ruleId, ...body })

        if (!res?.success) {
          messageApi.error(
            res?.message || t(ruleId === null ? "autoScore.createFailed" : "autoScore.updateFailed")
          )
          return false
        }
        messageApi.success(
          t(ruleId === null ? "autoScore.createSuccess" : "autoScore.updateSuccess")
        )
        setEditorState(null)
        await fetchRules()
        return true
      } catch (error) {
        console.error("Failed to submit auto score rule:", error)
        messageApi.error(t(ruleId === null ? "autoScore.createFailed" : "autoScore.updateFailed"))
        return false
      }
    },
    [ensureAdmin, fetchRules, messageApi, t]
  )

  const handleDelete = async (ruleId: number) => {
    const api = (window as any).api
    if (!api) return
    if (!(await ensureAdmin("autoScore.adminDeleteRequired"))) return

    try {
      const res = await api.invoke("auto-score:deleteRule", ruleId)
      if (res?.success) {
        messageApi.success(t("autoScore.deleteSuccess"))
        await fetchRules()
      } else {
        messageApi.error(res?.message || t("autoScore.deleteFailed"))
      }
    } catch (error) {
      console.error("Failed to delete auto score rule:", error)
      messageApi.error(t("autoScore.deleteFailed"))
    }
  }

  const handleToggle = async (ruleId: number, enabled: boolean) => {
    const api = (window as any).api
    if (!api) return
    if (!(await ensureAdmin("autoScore.adminToggleRequired"))) return

    setTogglingId(ruleId)
    try {
      const res = await api.invoke("auto-score:toggleRule", { ruleId, enabled })
      if (res?.success) {
        messageApi.success(enabled ? t("autoScore.enabled") : t("autoScore.disabled"))
        await fetchRules()
      } else {
        messageApi.error(
          res?.message || (enabled ? t("autoScore.enableFailed") : t("autoScore.disableFailed"))
        )
      }
    } catch (error) {
      console.error("Failed to toggle auto score rule:", error)
      messageApi.error(enabled ? t("autoScore.enableFailed") : t("autoScore.disableFailed"))
    } finally {
      setTogglingId(null)
    }
  }

  if (editorState) {
    return (
      <>
        {contextHolder}
        <ScenarioEditor
          key={editorState.key}
          initialRule={editorState.rule}
          students={students}
          tags={tags}
          onSubmit={handleSubmitRule}
          onCancel={() => setEditorState(null)}
        />
      </>
    )
  }

  const enabledCount = rules.filter((rule) => rule.enabled).length

  return (
    <div className="auto-score-page">
      {contextHolder}
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 16,
          marginBottom: 20,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Typography.Title level={2} style={{ margin: 0, color: "var(--ss-text-main)" }}>
              {t("autoScore.title")}
            </Typography.Title>
            <Tag style={{ marginInlineEnd: 0 }}>{rules.length}</Tag>
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            {t("autoScore.listSubtitle", { total: rules.length, enabled: enabledCount })}
          </Typography.Text>
        </div>
        <Button
          type="primary"
          size="large"
          icon={<PlusOutlined />}
          onClick={() => openEditor(null)}
          style={{ borderRadius: 12 }}
        >
          {t("autoScore.newAutomation")}
        </Button>
      </div>

      {loading && rules.length === 0 ? (
        <div style={{ display: "flex", justifyContent: "center", padding: "64px 0" }}>
          <Spin size="large" />
        </div>
      ) : rules.length === 0 ? (
        <div className="auto-score-editor-panel" style={{ padding: "48px 24px" }}>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t("autoScore.empty")}>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openEditor(null)}>
              {t("autoScore.newAutomation")}
            </Button>
          </Empty>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))",
            gap: 16,
          }}
        >
          {rules.map((rule) => (
            <AutoScoreRuleCard
              key={rule.id}
              rule={rule}
              toggling={togglingId === rule.id}
              onToggle={(enabled) => void handleToggle(rule.id, enabled)}
              onEdit={() => openEditor(rule)}
              onDelete={() => void handleDelete(rule.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
