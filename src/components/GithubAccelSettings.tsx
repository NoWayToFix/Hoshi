import React, { useCallback, useEffect, useState } from "react"
import { Button, Divider, Input, Space, Switch, Tag, Typography, message } from "antd"
import {
  CheckCircleFilled,
  DeleteOutlined,
  PlusOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons"
import { useTranslation } from "react-i18next"
import { useService } from "../contexts/ServiceContext"
import type { AccelSource, SourceTestResult } from "../core/services/github"

const formatSpeed = (bytesPerSec?: number): string => {
  if (!bytesPerSec || bytesPerSec <= 0) return "-"
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / 1024 / 1024).toFixed(1)} MB/s`
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`
  return `${Math.round(bytesPerSec)} B/s`
}

/**
 * 「GitHub 加速」设置页。
 *
 * 底座能力（源管理 / 测速 / 回退）在 `core/services/github.ts`，
 * 这里只做展示与操作入口；写操作要求 admin，测速对所有权限开放。
 */
export const GithubAccelSettings: React.FC<{ canAdmin: boolean }> = ({ canAdmin }) => {
  const { t } = useTranslation()
  const ctx = useService()
  const github = (ctx as any).github
  const [messageApi, holder] = message.useMessage()

  const [sources, setSources] = useState<AccelSource[]>([])
  const [activeId, setActiveId] = useState<string>("direct")
  const [results, setResults] = useState<Record<string, SourceTestResult>>({})
  const [testingAll, setTestingAll] = useState(false)
  const [testingIds, setTestingIds] = useState<Set<string>>(new Set())

  const [newName, setNewName] = useState("")
  const [newPrefix, setNewPrefix] = useState("")
  const [adding, setAdding] = useState(false)

  const reload = useCallback(async () => {
    if (!github) return
    try {
      const list: AccelSource[] = await github.listSources()
      setSources(list)
      const active: string = await github.getActiveSourceId()
      setActiveId(active)
    } catch {
      // 服务不可用时保持空列表，不阻塞设置页
    }
  }, [github])

  useEffect(() => {
    reload()
  }, [reload])

  const markTesting = (id: string, on: boolean) => {
    setTestingIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const handleTestOne = async (id: string) => {
    if (!github) return
    markTesting(id, true)
    try {
      const result: SourceTestResult = await github.testSource(id)
      setResults((prev) => ({ ...prev, [id]: result }))
      if (result.ok) {
        messageApi.success(
          t("settings.github.testOk", { name: result.sourceId, ms: result.latencyMs })
        )
      } else {
        messageApi.error(result.error || t("settings.github.testFailed"))
      }
    } finally {
      markTesting(id, false)
    }
  }

  const handleTestAll = async () => {
    if (!github) return
    setTestingAll(true)
    try {
      const all: SourceTestResult[] = await github.testAllSources()
      const map: Record<string, SourceTestResult> = {}
      all.forEach((r) => (map[r.sourceId] = r))
      setResults(map)
      const okCount = all.filter((r) => r.ok).length
      if (okCount === 0) {
        messageApi.error(t("settings.github.allFailed"))
      } else {
        messageApi.success(t("settings.github.testAllDone", { ok: okCount, total: all.length }))
      }
    } finally {
      setTestingAll(false)
    }
  }

  const handlePickFastest = async () => {
    if (!github) return
    const picked: string | null = await github.pickFastest()
    if (picked) {
      setActiveId(picked)
      messageApi.success(t("settings.github.fastestPicked", { id: picked }))
    } else {
      messageApi.warning(t("settings.github.allFailed"))
    }
  }

  const handleSetActive = async (id: string) => {
    if (!github || !canAdmin) return
    await github.setActiveSourceId(id)
    setActiveId(id)
    messageApi.success(t("settings.github.activeSet"))
  }

  const handleToggle = async (id: string, enabled: boolean) => {
    if (!github || !canAdmin) return
    await github.setSourceEnabled(id, enabled)
    await reload()
  }

  const handleAdd = async () => {
    if (!github || !canAdmin) return
    const prefix = newPrefix.trim()
    if (!newName.trim()) {
      messageApi.warning(t("settings.github.custom.nameRequired"))
      return
    }
    if (!/^https?:\/\//.test(prefix)) {
      messageApi.warning(t("settings.github.custom.prefixInvalid"))
      return
    }
    setAdding(true)
    try {
      await github.addCustomSource({ name: newName.trim(), prefix })
      setNewName("")
      setNewPrefix("")
      await reload()
      messageApi.success(t("settings.github.custom.added"))
    } catch (e: any) {
      messageApi.error(e?.message || t("common.error"))
    } finally {
      setAdding(false)
    }
  }

  const handleRemove = async (id: string) => {
    if (!github || !canAdmin) return
    await github.removeCustomSource(id)
    await reload()
    messageApi.success(t("settings.github.custom.removed"))
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {holder}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <div>
          <Typography.Title level={5} style={{ margin: 0 }}>
            {t("settings.github.title")}
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t("settings.github.description")}
          </Typography.Text>
        </div>
        <Space wrap>
          <Button icon={<ThunderboltOutlined />} loading={testingAll} onClick={handleTestAll}>
            {t("settings.github.testAll")}
          </Button>
          <Button
            type="primary"
            ghost
            disabled={!canAdmin}
            loading={testingAll}
            onClick={handlePickFastest}
          >
            {t("settings.github.pickFastest")}
          </Button>
        </Space>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {sources.map((source) => {
          const result = results[source.id]
          const isActive = source.id === activeId
          const testing = testingIds.has(source.id)
          return (
            <div
              key={source.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "10px 12px",
                borderRadius: 8,
                border: isActive
                  ? "1px solid var(--ant-color-primary)"
                  : "1px solid var(--ss-border-color)",
                background: "var(--ss-card-bg)",
                flexWrap: "wrap",
              }}
            >
              <Switch
                size="small"
                checked={source.enabled}
                disabled={!canAdmin}
                onChange={(checked) => handleToggle(source.id, checked)}
              />
              <div style={{ minWidth: 140, flex: 1 }}>
                <Space size={6} wrap>
                  <Typography.Text strong>{source.name}</Typography.Text>
                  {source.builtin ? (
                    <Tag style={{ marginInlineEnd: 0 }}>{t("settings.github.builtin")}</Tag>
                  ) : (
                    <Tag color="purple" style={{ marginInlineEnd: 0 }}>
                      {t("settings.github.customTag")}
                    </Tag>
                  )}
                  {isActive && (
                    <Tag
                      color="processing"
                      icon={<CheckCircleFilled />}
                      style={{ marginInlineEnd: 0 }}
                    >
                      {t("settings.github.activeTag")}
                    </Tag>
                  )}
                </Space>
                {!source.builtin && source.prefix && (
                  <div
                    style={{
                      fontSize: 11,
                      color: "var(--ss-text-secondary)",
                      marginTop: 2,
                      wordBreak: "break-all",
                    }}
                  >
                    {source.prefix}
                  </div>
                )}
              </div>

              {result && (
                <Space size={4} wrap>
                  {result.ok ? (
                    <>
                      <Tag color="success" style={{ marginInlineEnd: 0 }}>
                        {result.latencyMs} ms
                      </Tag>
                      <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                        {formatSpeed(result.bytesPerSec)}
                      </Tag>
                    </>
                  ) : (
                    <Tag color="error" style={{ marginInlineEnd: 0 }}>
                      {t("settings.github.unreachable")}
                    </Tag>
                  )}
                </Space>
              )}

              <Space size={4}>
                <Button size="small" loading={testing} onClick={() => handleTestOne(source.id)}>
                  {t("settings.github.test")}
                </Button>
                {!isActive && (
                  <Button
                    size="small"
                    type="link"
                    disabled={!canAdmin}
                    onClick={() => handleSetActive(source.id)}
                  >
                    {t("settings.github.setActive")}
                  </Button>
                )}
                {!source.builtin && (
                  <Button
                    size="small"
                    type="text"
                    danger
                    disabled={!canAdmin}
                    icon={<DeleteOutlined />}
                    onClick={() => handleRemove(source.id)}
                  />
                )}
              </Space>
            </div>
          )
        })}
      </div>

      <Divider style={{ margin: "4px 0" }} />

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Typography.Text strong>{t("settings.github.custom.title")}</Typography.Text>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Input
            style={{ width: 180 }}
            placeholder={t("settings.github.custom.namePlaceholder")}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <Input
            style={{ flex: 1, minWidth: 240 }}
            placeholder={t("settings.github.custom.prefixPlaceholder")}
            value={newPrefix}
            onChange={(e) => setNewPrefix(e.target.value)}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            loading={adding}
            disabled={!canAdmin}
            onClick={handleAdd}
          >
            {t("settings.github.custom.addBtn")}
          </Button>
        </div>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t("settings.github.custom.prefixHint")}
        </Typography.Text>
      </div>
    </div>
  )
}
