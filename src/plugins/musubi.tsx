/**
 * Hoshi 插件：Musubi 集控接入（被控端 / Agent）
 *
 * 让 Hoshi 作为 Musubi 集控中心的一个「真实节点」接入生态：
 *   node.register → node.heartbeat(周期) → command.pull(长轮询) → handler → command.complete
 *   → node.unregister(退出)
 *
 * 传输：WebSocket（ws://host/v1/ws）。浏览器 WebSocket 不受 CORS 限制，
 * 但需在启动 hubd 时用 -allow-origin 放行 WebView 的 origin（tauri://localhost）。
 *
 * 暴露的指令（method 名即 capability）：
 *   echo / platform.info
 *   config.apply                    接收集控中心 config.push 下发的配置
 *   hoshi.students.list / create / update / delete
 *   hoshi.score.add / recent / revert
 *   hoshi.reasons.list / create / delete
 */

import { lazy, useCallback, useEffect, useMemo, useState } from "react"
import {
  Button,
  Card,
  Descriptions,
  Empty,
  Input,
  Space,
  Switch,
  Tag,
  Typography,
  message,
} from "antd"
import {
  ApiOutlined,
  CloudServerOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  StopOutlined,
} from "@ant-design/icons"
import { definePlugin } from "../core"
import type { PluginContext } from "../core"

const { Title, Text, Paragraph } = Typography

/* ------------------------------------------------------------------ */
/* 常量与类型                                                          */
/* ------------------------------------------------------------------ */

const CONFIG_KEY = "hoshi:musubi:config"

const CODE_NODE_NOT_FOUND = -32010
const CODE_NODE_OFFLINE = -32011
const CODE_METHOD_NOT_FOUND = -32601
const CODE_INTERNAL = -32603

const REQUEST_TIMEOUT_MS = 30000
const HEARTBEAT_MS = 10000
const PULL_WAIT_MS = 5000

interface MusubiConfig {
  url: string
  token: string
  nodeId: string
  name: string
  autoConnect: boolean
}

interface MusubiCommand {
  id?: string
  node_id?: string
  method?: string
  params?: Record<string, unknown>
  [key: string]: unknown
}

type AgentStatus = "stopped" | "connecting" | "registered" | "error"

interface MusubiAgentState {
  status: AgentStatus
  nodeId?: string
  lastHeartbeat?: string
  lastError?: string
  capabilities: string[]
}

class MusubiError extends Error {
  code: number
  constructor(code: number, message: string) {
    super(message)
    this.name = "MusubiError"
    this.code = code
  }
}

function isNodeGone(err: unknown): boolean {
  const code = (err as { code?: number }).code
  return code === CODE_NODE_NOT_FOUND || code === CODE_NODE_OFFLINE
}

// 将引擎错误码转成更友好的提示（尤其 RBAC 403 / token 401）。
function friendlierError(err: Error): string {
  const code = (err as { code?: number }).code
  if (code === -32004) {
    return "被拒绝（auth.forbidden）：控制端开启了 RBAC，节点注册需要 operator 及以上角色。请使用有权限的 Token 登录，或让集控管理员关闭 -rbac。"
  }
  if (code === -32001) {
    return "需要认证：控制端开启了 token/basic 鉴权，请在上方填写对应 Token 后再接入。"
  }
  if (code === -32002) {
    return "凭证无效：Token 不正确，请核对后重试。"
  }
  if (code === -32003) {
    return "凭证已过期：请重新登录或更新 Token。"
  }
  return err.message
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(t)
      resolve()
    }
    signal.addEventListener("abort", onAbort, { once: true })
  })
}

function normalizeUrl(url: string): string {
  const t = url.trim().replace(/\/+$/, "")
  if (/^https?:\/\//i.test(t)) return t
  return t ? `http://${t}` : ""
}

function toWsUrl(baseUrl: string): string {
  const b = baseUrl.trim().replace(/\/+$/, "")
  if (b.startsWith("ws://") || b.startsWith("wss://")) return `${b}/v1/ws`
  if (b.startsWith("https://")) return `${b.replace(/^https/, "wss")}/v1/ws`
  if (b.startsWith("http://")) return `${b.replace(/^http/, "ws")}/v1/ws`
  return `ws://${b}/v1/ws`
}

/* ------------------------------------------------------------------ */
/* 配置持久化                                                          */
/* ------------------------------------------------------------------ */

function defaultConfig(): MusubiConfig {
  return {
    url: "http://127.0.0.1:8080",
    token: "",
    nodeId: "hoshi-1",
    name: "Hoshi",
    autoConnect: false,
  }
}

function loadConfig(): MusubiConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (raw) return { ...defaultConfig(), ...(JSON.parse(raw) as Partial<MusubiConfig>) }
  } catch {
    /* ignore */
  }
  return defaultConfig()
}

function saveConfig(cfg: MusubiConfig) {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg))
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* WebSocket JSON-RPC 客户端（带自动重连与超时）                       */
/* ------------------------------------------------------------------ */

interface PendingCall {
  resolve: (v: unknown) => void
  reject: (e: Error) => void
  timer: ReturnType<typeof setTimeout>
}

class WsRpcClient {
  private ws: WebSocket | null = null
  private idSeq = 0
  private pending = new Map<number, PendingCall>()
  private connecting: Promise<void> | null = null

  constructor(
    private baseUrl: string,
    private token?: string
  ) {}

  private connect(): Promise<void> {
    if (this.ws && this.ws.readyState === 1) return Promise.resolve()
    if (this.connecting) return this.connecting

    this.connecting = new Promise<void>((resolve, reject) => {
      let ws: WebSocket
      try {
        ws = new WebSocket(toWsUrl(this.baseUrl))
      } catch (err) {
        this.connecting = null
        reject(new MusubiError(-1, `无法创建 WebSocket 连接：${(err as Error).message}`))
        return
      }
      this.ws = ws

      ws.onopen = () => {
        this.connecting = null
        resolve()
      }
      ws.onerror = () => {
        this.connecting = null
        this.rejectAll(new MusubiError(-1, "WebSocket 连接失败"))
        reject(new MusubiError(-1, "WebSocket 连接失败"))
      }
      ws.onclose = () => {
        this.connecting = null
        this.ws = null
        this.rejectAll(new MusubiError(-1, "WebSocket 连接断开"))
      }
      ws.onmessage = (ev) => this.handleMessage(ev)
    })
    return this.connecting
  }

  private handleMessage(ev: MessageEvent) {
    let msg: {
      id?: number
      result?: unknown
      error?: { code?: number; message?: string }
    }
    try {
      msg = JSON.parse(String(ev.data))
    } catch {
      return
    }
    if (typeof msg.id === "number") {
      const p = this.pending.get(msg.id)
      if (!p) return
      this.pending.delete(msg.id)
      clearTimeout(p.timer)
      if (msg.error && typeof msg.error.code === "number") {
        p.reject(new MusubiError(msg.error.code, msg.error.message ?? "未知错误"))
      } else {
        p.resolve(msg.result)
      }
    }
  }

  private rejectAll(err: Error) {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer)
      p.reject(err)
    }
    this.pending.clear()
  }

  call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    return this.connect().then(
      () =>
        new Promise<T>((resolve, reject) => {
          const ws = this.ws
          if (!ws || ws.readyState !== 1) {
            reject(new MusubiError(-1, "WebSocket 未连接"))
            return
          }
          const id = ++this.idSeq
          const timer = setTimeout(() => {
            this.pending.delete(id)
            reject(new MusubiError(-1, `请求超时（${REQUEST_TIMEOUT_MS}ms）：${method}`))
          }, REQUEST_TIMEOUT_MS)
          this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })

          const payload = {
            jsonrpc: "2.0" as const,
            id,
            method,
            params: {
              ...(params ?? {}),
              // 浏览器无法在 WS 握手设 Authorization 头，engine 支持 params.auth_token 认证
              ...(this.token ? { auth_token: this.token } : {}),
            },
          }
          try {
            ws.send(JSON.stringify(payload))
          } catch (err) {
            clearTimeout(timer)
            this.pending.delete(id)
            reject(new MusubiError(-1, (err as Error).message))
          }
        })
    )
  }
}

/* ------------------------------------------------------------------ */
/* Agent 控制器（被控端运行时）                                         */
/* ------------------------------------------------------------------ */

type MusubiHandler = (params: Record<string, unknown>) => unknown | Promise<unknown>

class MusubiAgentController {
  private services: PluginContext["services"] | null = null
  private ctx: PluginContext | null = null
  private abort: AbortController | null = null
  private handlers = new Map<string, MusubiHandler>()

  private state: MusubiAgentState = { status: "stopped", capabilities: [] }
  private listeners = new Set<() => void>()

  private cfg: MusubiConfig = defaultConfig()

  getState(): MusubiAgentState {
    return { ...this.state }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private setState(patch: Partial<MusubiAgentState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((fn) => {
      try {
        fn()
      } catch {
        /* isolate listeners */
      }
    })
  }

  attach(ctx: PluginContext) {
    this.services = ctx.services
    this.ctx = ctx
    this.registerHandlers()
  }

  private registerHandlers() {
    const services = this.services
    if (!services) return
    const cap: string[] = []

    const add = (method: string, handler: MusubiHandler) => {
      this.handlers.set(method, handler)
      cap.push(method)
    }
    const requireOk = (res: { success: boolean; message?: string; data?: unknown }): unknown => {
      if (!res.success) throw new MusubiError(CODE_INTERNAL, res.message ?? "操作失败")
      return res.data
    }
    const toInt = (v: unknown, def: number): number => {
      const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10)
      return Number.isFinite(n) ? n : def
    }
    const toStr = (v: unknown, def = ""): string => (typeof v === "string" ? v : def)

    add("echo", (p) => p)
    add("platform.info", () => ({
      node_id: this.state.nodeId,
      platform: {
        runtime: "electron",
        os: navigator.platform,
        runtime_version: navigator.userAgent,
      },
      agent: { runtime: "hoshi-plugin", version: "1.0.0" },
    }))

    // 集控中心 config.push 会向被控节点下发 config.apply（参数为合并后的配置对象）。
    // 这里把它透传为当前配置，供上层按需处理；handler 已注册即视为接收成功。
    add("config.apply", async (p) => {
      this.ctx?.emit("musubi:config:applied", p)
      return { applied: true, config: p }
    })

    add("hoshi.students.list", async (p) => {
      const res = await services.students.findAll({
        limit: toInt(p.limit, 100),
        search: toStr(p.search) || undefined,
      })
      return requireOk(res)
    })
    add("hoshi.students.create", async (p) => {
      const name = toStr(p.name)
      if (!name) throw new MusubiError(-32602, "name required")
      return requireOk(await services.students.create({ name }))
    })
    add("hoshi.students.update", async (p) => {
      const id = toInt(p.id, 0)
      if (!id) throw new MusubiError(-32602, "id required")
      return requireOk(
        await services.students.update(id, (p.data as Record<string, unknown>) ?? {})
      )
    })
    add("hoshi.students.delete", async (p) => {
      const id = toInt(p.id, 0)
      if (!id) throw new MusubiError(-32602, "id required")
      return requireOk(await services.students.delete(id))
    })

    add("hoshi.score.add", async (p) => {
      const studentName = toStr(p.student_name) || toStr(p.studentName)
      const delta = toInt(p.delta, 0)
      const reasonContent = toStr(p.reason_content) || toStr(p.reasonContent)
      if (!studentName || !reasonContent) {
        throw new MusubiError(-32602, "student_name and reason_content required")
      }
      return requireOk(await services.scores.addScore({ studentName, reasonContent, delta }))
    })
    add("hoshi.score.recent", async (p) => {
      return requireOk(await services.scores.queryRecentEvents(toInt(p.limit, 10)))
    })
    add("hoshi.score.revert", async (p) => {
      const uuid = toStr(p.uuid)
      if (!uuid) throw new MusubiError(-32602, "uuid required")
      return requireOk(await services.scores.revertEvent(uuid))
    })

    add("hoshi.reasons.list", async () => requireOk(await services.reasons.findAll()))
    add("hoshi.reasons.create", async (p) => {
      const content = toStr(p.content)
      if (!content) throw new MusubiError(-32602, "content required")
      return requireOk(
        await services.reasons.create({
          content,
          delta: toInt(p.delta, 0),
          category: toStr(p.category, "default"),
        })
      )
    })
    add("hoshi.reasons.delete", async (p) => {
      const id = toInt(p.id, 0)
      if (!id) throw new MusubiError(-32602, "id required")
      return requireOk(await services.reasons.delete(id))
    })

    this.state.capabilities = cap
  }

  isRunning(): boolean {
    return this.abort !== null
  }

  async start(cfg: MusubiConfig): Promise<void> {
    this.stop()
    if (!this.services) {
      this.setState({ status: "error", lastError: "插件服务尚未就绪" })
      return
    }
    if (!normalizeUrl(cfg.url)) {
      this.setState({ status: "error", lastError: "请填写集控引擎地址" })
      return
    }

    this.cfg = { ...cfg, url: normalizeUrl(cfg.url) }
    saveConfig(this.cfg)

    this.abort = new AbortController()
    const signal = this.abort.signal
    const client = new WsRpcClient(this.cfg.url, this.cfg.token)
    this.setState({
      status: "connecting",
      nodeId: this.cfg.nodeId || undefined,
      lastError: undefined,
    })

    void this.run(client, signal)
  }

  stop() {
    this.abort?.abort()
    this.abort = null
    this.setState({ status: "stopped" })
  }

  private async run(client: WsRpcClient, signal: AbortSignal) {
    let nodeId: string | undefined = this.cfg.nodeId || undefined

    // 注册（指数退避重试）
    let delay = 1000
    let registered = false
    while (!signal.aborted && !registered) {
      try {
        const res = await client.call<{ node?: { id?: string } }>("node.register", {
          ...(nodeId ? { node_id: nodeId } : {}),
          name: this.cfg.name,
          capabilities: this.state.capabilities,
          tags: ["hoshi", "electron", "education"],
          platform: {
            runtime: "electron",
            os: navigator.platform,
            runtime_version: navigator.userAgent,
            agent_version: "1.0.0",
          },
        })
        nodeId = res.node?.id ?? nodeId
        registered = true
      } catch (err) {
        if (signal.aborted) return
        this.setState({ status: "error", lastError: friendlierError(err as Error) })
        await sleep(delay, signal)
        delay = Math.min(delay * 2, 30000)
      }
    }
    if (signal.aborted) return

    this.setState({
      status: "registered",
      nodeId,
      lastError: undefined,
      lastHeartbeat: new Date().toISOString(),
    })

    const heartbeat = this.heartbeatLoop(client, signal, () => nodeId)
    const pull = this.pullLoop(client, signal, () => nodeId)

    await new Promise<void>((resolve) => {
      signal.addEventListener("abort", () => resolve(), { once: true })
    })
    await Promise.allSettled([heartbeat, pull])

    if (nodeId) {
      try {
        await client.call("node.unregister", { node_id: nodeId })
      } catch {
        /* 已离线/不存在则忽略 */
      }
    }
  }

  private async heartbeatLoop(
    client: WsRpcClient,
    signal: AbortSignal,
    getNodeId: () => string | undefined
  ): Promise<void> {
    while (!signal.aborted) {
      await sleep(HEARTBEAT_MS, signal)
      if (signal.aborted) return
      const id = getNodeId()
      if (!id) continue
      try {
        await client.call("node.heartbeat", { node_id: id })
        this.setState({ lastHeartbeat: new Date().toISOString() })
      } catch (err) {
        if (signal.aborted) return
        if (isNodeGone(err)) await this.reRegister(client, signal)
        else this.setState({ lastError: (err as Error).message })
      }
    }
  }

  private async pullLoop(
    client: WsRpcClient,
    signal: AbortSignal,
    getNodeId: () => string | undefined
  ): Promise<void> {
    while (!signal.aborted) {
      const id = getNodeId()
      if (!id) {
        await sleep(1000, signal)
        continue
      }
      try {
        const res = await client.call<{ commands?: MusubiCommand[] }>("command.pull", {
          node_id: id,
          limit: 1,
          wait: PULL_WAIT_MS,
        })
        const commands = res.commands ?? []
        for (const cmd of commands) {
          if (signal.aborted) return
          await this.execute(client, cmd)
        }
      } catch (err) {
        if (signal.aborted) return
        if (isNodeGone(err)) {
          await this.reRegister(client, signal)
          continue
        }
        this.setState({ lastError: (err as Error).message })
        await sleep(1000, signal)
      }
    }
  }

  private async reRegister(client: WsRpcClient, signal: AbortSignal): Promise<void> {
    try {
      await client.call("node.register", {
        ...(this.cfg.nodeId ? { node_id: this.cfg.nodeId } : {}),
        name: this.cfg.name,
        capabilities: this.state.capabilities,
        tags: ["hoshi", "electron", "education"],
        platform: { runtime: "electron", agent_version: "1.0.0" },
      })
      this.setState({ status: "registered", lastError: undefined })
    } catch (err) {
      if (!signal.aborted) this.setState({ lastError: (err as Error).message })
    }
  }

  private async execute(client: WsRpcClient, cmd: MusubiCommand): Promise<void> {
    const nodeId = cmd.node_id
    const commandId = cmd.id
    if (!nodeId || !commandId) return

    const handler = this.handlers.get(cmd.method ?? "")
    if (!handler) {
      await this.complete(client, nodeId, commandId, "failed", undefined, {
        code: CODE_METHOD_NOT_FOUND,
        message: `method not supported: ${cmd.method ?? ""}`,
      })
      return
    }

    try {
      const result = await handler(cmd.params ?? {})
      await this.complete(client, nodeId, commandId, "succeeded", result)
    } catch (err) {
      const code = (err as { code?: number }).code ?? CODE_INTERNAL
      const message = err instanceof Error ? err.message : String(err)
      await this.complete(client, nodeId, commandId, "failed", undefined, { code, message })
    }
  }

  private async complete(
    client: WsRpcClient,
    nodeId: string,
    commandId: string,
    status: "succeeded" | "failed",
    result?: unknown,
    error?: { code: number; message: string }
  ): Promise<void> {
    try {
      await client.call("command.complete", {
        node_id: nodeId,
        command_id: commandId,
        status,
        ...(result !== undefined ? { result } : {}),
        ...(error ? { error } : {}),
      })
    } catch {
      /* 回执失败交由引擎看门狗/超时兜底 */
    }
  }
}

/* ------------------------------------------------------------------ */
/* 单例控制器                                                          */
/* ------------------------------------------------------------------ */

const controller = new MusubiAgentController()

/* ------------------------------------------------------------------ */
/* 配置视图                                                             */
/* ------------------------------------------------------------------ */

function MusubiConfigView() {
  const [messageApi, contextHolder] = message.useMessage()
  const [cfg, setCfg] = useState<MusubiConfig>(() => loadConfig())
  const [state, setState] = useState<MusubiAgentState>(() => controller.getState())

  useEffect(() => controller.subscribe(() => setState(controller.getState())), [])

  const running = state.status === "connecting" || state.status === "registered"

  const handleStart = useCallback(() => {
    if (!normalizeUrl(cfg.url)) {
      messageApi.error("请填写集控引擎地址")
      return
    }
    saveConfig({ ...cfg })
    void controller.start(cfg)
  }, [cfg, messageApi])

  const handleStop = useCallback(() => controller.stop(), [])

  const statusTag = useMemo(() => {
    switch (state.status) {
      case "registered":
        return <Tag color="success">已接入（在线节点）</Tag>
      case "connecting":
        return <Tag color="processing">接入中…</Tag>
      case "error":
        return <Tag color="error">接入失败</Tag>
      default:
        return <Tag>未启动</Tag>
    }
  }, [state.status])

  return (
    <div style={{ padding: "24px", maxWidth: "1100px", margin: "0 auto" }}>
      {contextHolder}
      <Title level={3} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <CloudServerOutlined /> Musubi 集控接入
      </Title>
      <Paragraph type="secondary" style={{ marginTop: 0 }}>
        将本机 Hoshi 注册为 Musubi 集控中心的一个被控节点，接受集控下发的指令。
      </Paragraph>

      <Card size="small" title="连接配置" style={{ marginBottom: 16 }}>
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Space wrap>
            <div>
              <div style={{ fontSize: 12, color: "var(--ss-text-secondary)" }}>引擎地址</div>
              <Input
                style={{ width: 280 }}
                placeholder="http://127.0.0.1:8080"
                value={cfg.url}
                onChange={(e) => setCfg((prev) => ({ ...prev, url: e.target.value }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--ss-text-secondary)" }}>Token（可选）</div>
              <Input
                style={{ width: 220 }}
                placeholder="token/basic 或 RBAC 模式需填写"
                value={cfg.token}
                onChange={(e) => setCfg((prev) => ({ ...prev, token: e.target.value }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--ss-text-secondary)" }}>节点 ID</div>
              <Input
                style={{ width: 180 }}
                placeholder="hoshi-1"
                value={cfg.nodeId}
                onChange={(e) => setCfg((prev) => ({ ...prev, nodeId: e.target.value }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--ss-text-secondary)" }}>节点名称</div>
              <Input
                style={{ width: 180 }}
                placeholder="Hoshi"
                value={cfg.name}
                onChange={(e) => setCfg((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>
          </Space>
          <Space>
            <Switch
              checked={cfg.autoConnect}
              onChange={(checked) => setCfg((prev) => ({ ...prev, autoConnect: checked }))}
            />
            <Text type="secondary">应用启动后自动接入</Text>
          </Space>
          <Space>
            {!running ? (
              <Button type="primary" icon={<PlayCircleOutlined />} onClick={handleStart}>
                接入集控
              </Button>
            ) : (
              <Button danger icon={<StopOutlined />} onClick={handleStop}>
                断开
              </Button>
            )}
            <Button icon={<ReloadOutlined />} onClick={() => setState(controller.getState())}>
              刷新状态
            </Button>
            {statusTag}
          </Space>
        </Space>
      </Card>

      <Card size="small" title="节点状态">
        {state.status === "stopped" ? (
          <Empty
            description={
              <span>
                尚未接入。启动集控引擎（如{" "}
                <Text code>{'hubd -addr :8080 -demo 3 -allow-origin "*"'}</Text>
                ）后点击「接入集控」。
              </span>
            }
          />
        ) : (
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Descriptions column={2} size="small" bordered>
              <Descriptions.Item label="状态">{statusTag}</Descriptions.Item>
              <Descriptions.Item label="节点 ID">{state.nodeId || "-"}</Descriptions.Item>
              <Descriptions.Item label="最近心跳">{state.lastHeartbeat || "-"}</Descriptions.Item>
              <Descriptions.Item label="最近错误">
                <Text type={state.lastError ? "danger" : "secondary"}>
                  {state.lastError || "无"}
                </Text>
              </Descriptions.Item>
            </Descriptions>
            <div>
              <Text type="secondary">暴露能力（capabilities）：</Text>
              <div style={{ marginTop: 8 }}>
                {state.capabilities.length === 0 ? (
                  <Text type="secondary">-</Text>
                ) : (
                  state.capabilities.map((c) => (
                    <Tag key={c} style={{ marginBottom: 4 }}>
                      {c}
                    </Tag>
                  ))
                )}
              </div>
            </div>
            <div>
              <ApiOutlined />{" "}
              <Text type="secondary">
                集控中心里按 <Text code>runtime=electron</Text> 分组即可看到本节点。
              </Text>
            </div>
          </Space>
        )}
      </Card>
    </div>
  )
}

const MusubiLazy = lazy(() => Promise.resolve({ default: MusubiConfigView }))

/* ------------------------------------------------------------------ */
/* 插件定义                                                             */
/* ------------------------------------------------------------------ */

export const musubiPlugin = definePlugin({
  meta: {
    id: "plugin-musubi",
    name: "Musubi 集控接入",
    version: "1.0.0",
    description: "让 Hoshi 作为被控节点接入 Musubi 多平台集控中心，接受集控下发的指令。",
    category: "extension",
    icon: <CloudServerOutlined />,
    defaultEnabled: true,
  },
  routes: [
    {
      path: "/musubi",
      permission: ["admin"],
      render: () => <MusubiLazy />,
    },
  ],
  menuItems: [
    {
      key: "musubi",
      icon: <CloudServerOutlined />,
      label: "集控接入",
      path: "/musubi",
      order: 45,
      permission: ["admin"],
    },
  ],
  setup(ctx: PluginContext) {
    controller.attach(ctx)
    const cfg = loadConfig()
    if (cfg.autoConnect && cfg.url) {
      void controller.start(cfg)
    }
    return () => {
      controller.stop()
    }
  },
})
