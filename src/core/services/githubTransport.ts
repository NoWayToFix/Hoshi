import { invoke } from "@tauri-apps/api/core"

/**
 * GitHub 拉取的传输层。
 *
 * 双通道策略：
 * - 桌面/移动端 Tauri 运行时优先走原生 `net_fetch`（reqwest），规避 WebView `fetch`
 *   的 CORS 限制，并支持大二进制。
 * - 纯浏览器开发环境（`npm run dev` 直接开网页）降级到 WebView `fetch`。
 * 两条通道返回统一的 `TransportResult`，body 一律 base64，调用方再解码。
 */

export type TransportResponseType = "base64"

export interface TransportResult {
  ok: boolean
  status: number
  /** base64 编码的响应体（非 2xx 时可能为空）。 */
  bodyBase64: string
  contentType?: string
  /** 传输耗时（毫秒），原生通道用后端计时，Web 通道用 performance.now()。 */
  elapsedMs: number
  /** 实际使用的通道。 */
  channel: "native" | "web"
  error?: string
}

export interface TransportOptions {
  timeoutMs?: number
  maxBytes?: number
}

const isTauriRuntime = (): boolean => {
  return typeof window !== "undefined" && "__TAURI__" in window
}

const nowMs = () =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now()

async function nativeFetch(url: string, opts: TransportOptions): Promise<TransportResult> {
  const res = await invoke<{
    success: boolean
    data?: { status: number; body_base64: string; elapsed_ms: number; content_type?: string }
    message?: string
  }>("net_fetch", {
    url,
    timeoutMs: opts.timeoutMs ?? 15000,
    maxBytes: opts.maxBytes ?? 8 * 1024 * 1024,
  })

  if (!res.success || !res.data) {
    return {
      ok: false,
      status: 0,
      bodyBase64: "",
      elapsedMs: 0,
      channel: "native",
      error: res.message || "native fetch failed",
    }
  }

  return {
    ok: res.data.status >= 200 && res.data.status < 300,
    status: res.data.status,
    bodyBase64: res.data.body_base64,
    contentType: res.data.content_type || undefined,
    elapsedMs: res.data.elapsed_ms,
    channel: "native",
  }
}

async function webFetch(url: string, opts: TransportOptions): Promise<TransportResult> {
  const timeoutMs = opts.timeoutMs ?? 15000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const started = nowMs()

  try {
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" })
    const buf = await response.arrayBuffer()
    const elapsed = Math.round(nowMs() - started)

    if (buf.byteLength > (opts.maxBytes ?? 8 * 1024 * 1024)) {
      return {
        ok: false,
        status: response.status,
        bodyBase64: "",
        elapsedMs: elapsed,
        channel: "web",
        error: "response too large",
      }
    }

    let binary = ""
    const bytes = new Uint8Array(buf)
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }

    return {
      ok: response.ok,
      status: response.status,
      bodyBase64: btoa(binary),
      contentType: response.headers.get("content-type") || undefined,
      elapsedMs: elapsed,
      channel: "web",
    }
  } catch (e: any) {
    return {
      ok: false,
      status: 0,
      bodyBase64: "",
      elapsedMs: Math.round(nowMs() - started),
      channel: "web",
      error: e?.name === "AbortError" ? "timeout" : String(e?.message || e),
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 原生优先、Web 回退。
 * 若当前不是 Tauri 运行时（纯浏览器），直接用 Web 通道。
 * 若原生通道因「网络/CORS 以外」的原因失败（例如命令不存在），回退 Web。
 */
export async function transportFetch(
  url: string,
  opts: TransportOptions = {}
): Promise<TransportResult> {
  if (isTauriRuntime()) {
    try {
      const native = await nativeFetch(url, opts)
      if (native.ok || native.status !== 0) return native
      // status === 0 表示网络层失败（DNS/超时/命令缺失），回退 Web 再试一次
      const web = await webFetch(url, opts)
      // 若原生有错误信息但 Web 反而成功了，采用 Web；否则优先展示原生错误
      return web.ok ? web : native.error ? native : web
    } catch {
      // invoke 自身抛错（命令未注册等），回退 Web
      return webFetch(url, opts)
    }
  }
  return webFetch(url, opts)
}

/** base64 → UTF-8 文本。 */
export function base64ToText(base64: string): string {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder("utf-8").decode(bytes)
}

/** base64 → data URL（供壁纸等二进制场景使用）。 */
export function base64ToDataUrl(base64: string, contentType = "application/octet-stream"): string {
  return `data:${contentType};base64,${base64}`
}
