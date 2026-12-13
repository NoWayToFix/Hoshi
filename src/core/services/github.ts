import { Service, Context } from "../kernel"
import { transportFetch, base64ToText, base64ToDataUrl } from "./githubTransport"

/**
 * 统一的「从 GitHub 拉取单个文件」底座。
 *
 * 所有需要访问 GitHub 原始文件的功能（主题远程拉取、未来的插件/资源更新等）
 * 都通过这个服务走同一套「源选择 → 加速 → 测速 → 回退」逻辑，
 * 避免每个功能各自拼 URL、各自处理国内直连失败。
 *
 * 加速源模型：
 * - `raw-prefix`：把 `https://raw.githubusercontent.com/...` 整体作为后缀拼到 prefix 后面，
 *   或用 `{url}` 占位符替换。ghproxy 系镜像属于这一类。
 * - `jsdelivr`：重写为 `https://cdn.jsdelivr.net/gh/<owner>/<repo>@<ref>/<path>`。
 * - `direct`：内置的「直连」源，prefix 为空，直接请求 raw.githubusercontent.com。
 */

export type GitHubResponseType = "text" | "json" | "dataUrl" | "bytes"

export interface GitHubFileRef {
  owner: string
  repo: string
  path: string
  /** 分支 / tag / commit；缺省为 `main`。 */
  ref?: string
}

export type AccelSourceKind = "raw-prefix" | "jsdelivr"

export interface AccelSource {
  id: string
  name: string
  kind: AccelSourceKind
  /**
   * raw-prefix 专用。支持 `{url}` 占位符；不含占位符时直接拼接。
   * 内置直连源的 prefix 为空字符串。
   */
  prefix: string
  builtin: boolean
  enabled: boolean
}

export interface FetchFileOptions {
  responseType?: GitHubResponseType
  /** 强制指定源；缺省用当前 active 源，失败自动回退。 */
  sourceId?: string
  /** 禁用回退，只用指定/active 源尝试一次。 */
  noFallback?: boolean
  timeoutMs?: number
  maxBytes?: number
}

export interface FetchFileResult<T = unknown> {
  data: T
  sourceId: string
  /** 实际请求的 URL（已应用加速前缀）。 */
  url: string
  elapsedMs: number
}

export interface SourceTestResult {
  sourceId: string
  ok: boolean
  latencyMs: number
  /** 吞吐（字节/秒），仅在成功且有载荷时给出。 */
  bytesPerSec?: number
  error?: string
}

const RAW_HOST = "https://raw.githubusercontent.com"
const DEFAULT_REF = "main"

/** 内置加速源。直连始终存在且排第一；镜像源允许被测速后重排优先级。 */
const BUILTIN_SOURCES: AccelSource[] = [
  {
    id: "direct",
    name: "直连 GitHub",
    kind: "raw-prefix",
    prefix: "",
    builtin: true,
    enabled: true,
  },
  {
    id: "ghproxy-net",
    name: "ghproxy.net",
    kind: "raw-prefix",
    prefix: "https://ghproxy.net/{url}",
    builtin: true,
    enabled: true,
  },
  {
    id: "gh-proxy-com",
    name: "gh-proxy.com",
    kind: "raw-prefix",
    prefix: "https://gh-proxy.com/{url}",
    builtin: true,
    enabled: true,
  },
  {
    id: "jsdelivr",
    name: "jsDelivr CDN",
    kind: "jsdelivr",
    prefix: "",
    builtin: true,
    enabled: true,
  },
]

/** 测速用的默认样本：GitHub 官方账号下稳定存在的小文件。 */
const DEFAULT_SAMPLE: GitHubFileRef = {
  owner: "octocat",
  repo: "Hello-World",
  path: "README",
  ref: "master",
}

const SOURCE_CACHE_TTL_MS = 5 * 60 * 1000

declare module "../kernel" {
  interface Context {
    github: GithubService
  }
}

/** 把 GitHubFileRef 转成 raw.githubusercontent.com 的原始 URL。 */
export function buildRawUrl(ref: GitHubFileRef): string {
  const branch = ref.ref || DEFAULT_REF
  const cleanPath = ref.path.replace(/^\/+/, "")
  return `${RAW_HOST}/${ref.owner}/${ref.repo}/${encodeURIComponent(branch)}/${cleanPath
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`
}

/** 把原始 URL 应用到某个加速源上，得到最终请求地址。 */
export function applySource(ref: GitHubFileRef, source: AccelSource): string {
  const rawUrl = buildRawUrl(ref)
  if (source.kind === "jsdelivr") {
    const branch = ref.ref || DEFAULT_REF
    const cleanPath = ref.path.replace(/^\/+/, "")
    return `https://cdn.jsdelivr.net/gh/${ref.owner}/${ref.repo}@${branch}/${cleanPath}`
  }
  if (!source.prefix) return rawUrl
  if (source.prefix.includes("{url}")) {
    return source.prefix.replace("{url}", rawUrl)
  }
  return source.prefix + rawUrl
}

/**
 * 从多种常见写法解析出 GitHubFileRef：
 * - `https://github.com/owner/repo/blob/ref/path...`
 * - `https://raw.githubusercontent.com/owner/repo/ref/path...`
 * - `owner/repo/path...`（缺省 ref=main）
 */
export function parseGitHubRef(input: string): GitHubFileRef | null {
  const s = input.trim()
  if (!s) return null

  const blobMatch = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/.exec(s)
  if (blobMatch) {
    return { owner: blobMatch[1], repo: blobMatch[2], ref: blobMatch[3], path: blobMatch[4] }
  }

  const rawMatch = /^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(
    s
  )
  if (rawMatch) {
    return { owner: rawMatch[1], repo: rawMatch[2], ref: rawMatch[3], path: rawMatch[4] }
  }

  const shortMatch = /^([\w.-]+)\/([\w.-]+)\/(.+)$/.exec(s)
  if (shortMatch) {
    return { owner: shortMatch[1], repo: shortMatch[2], path: shortMatch[3], ref: DEFAULT_REF }
  }

  return null
}

export class GithubService extends Service {
  private customSources: AccelSource[] = []
  private activeSourceId: string = "direct"
  /** 最近一次测速结果：sourceId -> result。 */
  private testResults = new Map<string, SourceTestResult & { testedAt: number }>()
  private settingsLoaded = false

  constructor(ctx: Context) {
    super(ctx, "github")
  }

  private get api() {
    return (window as any).api
  }

  // ── 设置持久化 ────────────────────────────────────────────────

  private async ensureSettingsLoaded() {
    if (this.settingsLoaded || !this.api) return
    try {
      const [sourcesRes, activeRes] = await Promise.all([
        this.api.getSetting("github_accel_sources"),
        this.api.getSetting("github_accel_active"),
      ])
      if (sourcesRes?.success && Array.isArray(sourcesRes.data)) {
        this.customSources = sourcesRes.data
          .filter((s: any) => s && typeof s.id === "string" && typeof s.prefix === "string")
          .map((s: any) => ({
            id: String(s.id),
            name: String(s.name || s.id),
            kind: s.kind === "jsdelivr" ? "jsdelivr" : "raw-prefix",
            prefix: String(s.prefix),
            builtin: false,
            enabled: s.enabled !== false,
          }))
      }
      if (activeRes?.success && typeof activeRes.data === "string" && activeRes.data) {
        this.activeSourceId = activeRes.data
      }
      this.settingsLoaded = true
    } catch {
      // 设置不可用时退化为内存态，不阻塞拉取
    }
  }

  private async persistCustomSources() {
    if (!this.api) return
    const payload = this.customSources.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      prefix: s.prefix,
      enabled: s.enabled,
    }))
    await this.api.setSetting("github_accel_sources", payload)
  }

  // ── 源管理 ──────────────────────────────────────────────────

  async listSources(): Promise<AccelSource[]> {
    await this.ensureSettingsLoaded()
    // 内置源固定顺序在前；同 id 的自定义记录仅用于覆盖 enabled 状态，不重复展示。
    const builtins = BUILTIN_SOURCES.map((b) => {
      const override = this.customSources.find((c) => c.id === b.id)
      return override ? { ...b, enabled: override.enabled } : b
    })
    const customs = this.customSources.filter((c) => !BUILTIN_SOURCES.some((b) => b.id === c.id))
    return [...builtins, ...customs]
  }

  async getActiveSourceId(): Promise<string> {
    await this.ensureSettingsLoaded()
    return this.activeSourceId
  }

  async setActiveSourceId(id: string) {
    await this.ensureSettingsLoaded()
    this.activeSourceId = id
    if (this.api) await this.api.setSetting("github_accel_active", id)
  }

  async addCustomSource(input: { name: string; prefix: string; kind?: AccelSourceKind }) {
    await this.ensureSettingsLoaded()
    const prefix = input.prefix.trim()
    if (!prefix) throw new Error("prefix 不能为空")
    if (!/^https?:\/\//.test(prefix)) throw new Error("prefix 必须是 http/https 地址")

    const id = `custom-${Date.now()}`
    const source: AccelSource = {
      id,
      name: input.name.trim() || prefix,
      kind: input.kind === "jsdelivr" ? "jsdelivr" : "raw-prefix",
      prefix,
      builtin: false,
      enabled: true,
    }
    this.customSources.push(source)
    await this.persistCustomSources()
    return source
  }

  async removeCustomSource(id: string) {
    await this.ensureSettingsLoaded()
    const before = this.customSources.length
    this.customSources = this.customSources.filter((s) => s.id !== id || s.builtin)
    if (this.customSources.length !== before) {
      await this.persistCustomSources()
      if (this.activeSourceId === id) await this.setActiveSourceId("direct")
    }
  }

  async setSourceEnabled(id: string, enabled: boolean) {
    await this.ensureSettingsLoaded()
    const builtin = BUILTIN_SOURCES.find((b) => b.id === id)
    if (builtin) {
      // 内置源：通过一条同 id 的自定义记录覆盖 enabled
      const existing = this.customSources.find((c) => c.id === id)
      if (existing) existing.enabled = enabled
      else this.customSources.push({ ...builtin, builtin: false, enabled })
      await this.persistCustomSources()
      return
    }
    const custom = this.customSources.find((c) => c.id === id)
    if (custom) {
      custom.enabled = enabled
      await this.persistCustomSources()
    }
  }

  // ── 拉取 ────────────────────────────────────────────────────

  private decode<T>(base64: string, contentType: string | undefined, type: GitHubResponseType): T {
    switch (type) {
      case "text":
        return base64ToText(base64) as T
      case "json":
        return JSON.parse(base64ToText(base64)) as T
      case "dataUrl":
        return base64ToDataUrl(base64, contentType) as T
      case "bytes": {
        const binary = atob(base64)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        return bytes as T
      }
    }
  }

  async fetchFile<T = string>(
    refInput: GitHubFileRef | string,
    opts: FetchFileOptions = {}
  ): Promise<FetchFileResult<T>> {
    await this.ensureSettingsLoaded()
    const ref = typeof refInput === "string" ? parseGitHubRef(refInput) : refInput
    if (!ref) throw new Error("无法解析 GitHub 文件地址")

    const responseType = opts.responseType || "text"
    const sources = await this.listSources()
    const enabled = sources.filter((s) => s.enabled)

    // 确定尝试顺序：指定源 > active 源 > 最近测速最快的源 > 其余按列表顺序
    let ordered: AccelSource[]
    if (opts.sourceId) {
      const target = enabled.find((s) => s.id === opts.sourceId)
      if (!target) throw new Error(`源 ${opts.sourceId} 不存在或已禁用`)
      ordered = opts.noFallback ? [target] : [target, ...enabled.filter((s) => s.id !== target.id)]
    } else {
      const active = enabled.find((s) => s.id === this.activeSourceId)
      const rest = enabled.filter((s) => s.id !== this.activeSourceId)
      const ranked = this.rankBySpeed(rest)
      ordered = opts.noFallback ? (active ? [active] : []) : active ? [active, ...ranked] : ranked
    }

    if (ordered.length === 0) throw new Error("没有可用的加速源")

    const errors: string[] = []
    for (const source of ordered) {
      const url = applySource(ref, source)
      try {
        const res = await transportFetch(url, {
          timeoutMs: opts.timeoutMs,
          maxBytes: opts.maxBytes,
        })
        if (!res.ok) {
          errors.push(`${source.name}: HTTP ${res.status || res.error || "失败"}`)
          continue
        }
        const data = this.decode<T>(res.bodyBase64, res.contentType, responseType)
        return { data, sourceId: source.id, url, elapsedMs: res.elapsedMs }
      } catch (e: any) {
        errors.push(`${source.name}: ${e?.message || String(e)}`)
      }
    }

    throw new Error(`所有加速源均拉取失败：\n${errors.join("\n")}`)
  }

  // ── 测速 ────────────────────────────────────────────────────

  private rankBySpeed(sources: AccelSource[]): AccelSource[] {
    const now = Date.now()
    return [...sources].sort((a, b) => {
      const ra = this.testResults.get(a.id)
      const rb = this.testResults.get(b.id)
      const aFresh = ra && now - ra.testedAt < SOURCE_CACHE_TTL_MS
      const bFresh = rb && now - rb.testedAt < SOURCE_CACHE_TTL_MS
      if (aFresh && bFresh) {
        if (ra.ok && rb.ok) return ra.latencyMs - rb.latencyMs
        if (ra.ok) return -1
        if (rb.ok) return 1
      } else if (aFresh && ra.ok) {
        return -1
      } else if (bFresh && rb.ok) {
        return 1
      }
      return 0
    })
  }

  async testSource(
    sourceId: string,
    sample: GitHubFileRef = DEFAULT_SAMPLE
  ): Promise<SourceTestResult> {
    await this.ensureSettingsLoaded()
    const sources = await this.listSources()
    const source = sources.find((s) => s.id === sourceId)
    if (!source) return { sourceId, ok: false, latencyMs: 0, error: "源不存在" }

    const url = applySource(sample, source)
    const started = Date.now()
    try {
      const res = await transportFetch(url, { timeoutMs: 10000, maxBytes: 256 * 1024 })
      const latencyMs = res.elapsedMs || Date.now() - started
      const result: SourceTestResult = res.ok
        ? {
            sourceId,
            ok: true,
            latencyMs,
            bytesPerSec:
              res.bodyBase64.length > 0 && latencyMs > 0
                ? Math.round((res.bodyBase64.length * 0.75 * 1000) / latencyMs)
                : undefined,
          }
        : { sourceId, ok: false, latencyMs, error: `HTTP ${res.status} ${res.error || ""}`.trim() }
      this.testResults.set(sourceId, { ...result, testedAt: Date.now() })
      return result
    } catch (e: any) {
      const result = {
        sourceId,
        ok: false,
        latencyMs: Date.now() - started,
        error: e?.message || String(e),
      }
      this.testResults.set(sourceId, { ...result, testedAt: Date.now() })
      return result
    }
  }

  async testAllSources(sample?: GitHubFileRef): Promise<SourceTestResult[]> {
    const sources = await this.listSources()
    const enabled = sources.filter((s) => s.enabled)
    const results = await Promise.all(enabled.map((s) => this.testSource(s.id, sample)))
    return results.sort((a, b) => {
      if (a.ok && b.ok) return a.latencyMs - b.latencyMs
      if (a.ok) return -1
      if (b.ok) return 1
      return 0
    })
  }

  /** 基于最近一次测速，把 active 源切到最快的可用源；返回选中的源 id。 */
  async pickFastest(): Promise<string | null> {
    const sources = await this.listSources()
    const enabled = sources.filter((s) => s.enabled)
    const ranked = this.rankBySpeed(enabled)
    const best = ranked.find((s) => this.testResults.get(s.id)?.ok)
    if (best) {
      await this.setActiveSourceId(best.id)
      return best.id
    }
    return null
  }

  getCachedTestResult(sourceId: string) {
    return this.testResults.get(sourceId)
  }
}
