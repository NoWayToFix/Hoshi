# Hoshi GitHub 文件拉取底座

这份文档讲 `core` 层的 GitHub 远程文件拉取服务。源选择、加速镜像（ghproxy 一类）、测速和失败回退都由它统一负责。主题远程拉取、插件和资源更新，凡是需要从 GitHub 拿原始文件的功能都走它，不必各自拼 URL、各自处理国内直连不通的问题。

## 1. 架构

```
调用方（主题中心 / 插件 / 未来的资源更新）
        │  ctx.github.fetchFile(ref)
        ▼
GithubService (src/core/services/github.ts)
  ├─ 源管理：内置源 + 自定义源，持久化到设置键
  ├─ 测速：单源/全源测延迟与吞吐，5 分钟缓存排行
  └─ 拉取：active 源 → 测速排行 → 列表顺序，逐源回退
        │  transportFetch(url)
        ▼
传输层 (src/core/services/githubTransport.ts)
  ├─ native: invoke("net_fetch")   ← Tauri 运行时优先，reqwest 直连，无 CORS 限制
  └─ web: fetch + AbortController  ← 纯浏览器降级通道
        │
        ▼
Rust net_fetch (src-tauri/src/commands/net.rs)
  reqwest(rustls-tls) + 超时 + 大小上限，body 以 base64 回传
```

## 2. 服务 API

服务实例挂在 `ctx.github` 上（`ClientContext`），React 组件用 `useService().github` 拿到它：

```ts
const github = (useService() as any).github

// 拉取单个文件（最常用）
const { data, sourceId, elapsedMs } = await github.fetchFile<string>({
  owner: "some-user",
  repo: "hoshi-themes",
  path: "themes/nord-dark/theme.json",
})
// 简写：也接受 URL 或 owner/repo/path 字符串
await github.fetchFile("https://github.com/u/r/blob/main/a.json")
await github.fetchFile("u/r/a.json") // ref 缺省 main

// 响应类型
await github.fetchFile<any>(ref, { responseType: "json" })   // 解析后的 JSON
await github.fetchFile<string>(ref, { responseType: "dataUrl" }) // data:image/...;base64
await github.fetchFile<Uint8Array>(ref, { responseType: "bytes" })

// 指定源 / 禁用回退
await github.fetchFile(ref, { sourceId: "ghproxy-net" })
await github.fetchFile(ref, { noFallback: true, timeoutMs: 8000 })
```

源管理与测速：

```ts
await github.listSources() // AccelSource[]
await github.getActiveSourceId()
await github.setActiveSourceId("ghproxy-net")
await github.setSourceEnabled("direct", false)
await github.addCustomSource({ name: "我的镜像", prefix: "https://mirror.example.com/{url}" })
await github.removeCustomSource("custom-1700000000000")

await github.testSource("ghproxy-net")   // { ok, latencyMs, bytesPerSec }
await github.testAllSources()            // 全部并发测速，按延迟升序
await github.pickFastest()               // 测速缓存里最快的可用源设为默认
```

## 3. 加速源模型

```ts
interface AccelSource {
  id: string
  name: string
  kind: "raw-prefix" | "jsdelivr"
  prefix: string
  builtin: boolean
  enabled: boolean
}
```

- **raw-prefix**：把 `https://raw.githubusercontent.com/...` 整体接到 prefix 后。
  - prefix 含 `{url}` → 替换占位符（ghproxy 风格：`https://ghproxy.net/{url}`）
  - 不含 → 直接拼接（`https://mirror.example.com/` + raw URL）
- **jsdelivr**：重写为 `https://cdn.jsdelivr.net/gh/<owner>/<repo>@<ref>/<path>`。
  注意 jsDelivr 不支持带斜杠的分支名，且内容有 CDN 缓存延迟。
- **direct**（内置）：prefix 为空，直连 raw.githubusercontent.com。

内置源：`direct`、`ghproxy.net`、`gh-proxy.com`、`jsdelivr`。

## 4. 持久化

| 设置键                   | 类型     | 默认     | 说明                           |
| ------------------------ | -------- | -------- | ------------------------------ |
| `github_accel_sources`  | JSON 数组 | `[]`     | 自定义源；同 id 记录覆盖内置源的 enabled |
| `github_accel_active`   | 字符串   | `direct` | 当前默认源 id                  |

两个键均为 Admin 写权限（复用 `settings_set` 的权限校验）。

## 5. UI 入口

设置页里多了一个「GitHub 加速」标签页，对应 `src/components/GithubAccelSettings.tsx`。页面上能开关每个源、单独或批量测速、把某个源设为默认，也能加自定义源。写操作需要 Admin 权限。

## 6. 调用方约定

`fetchFile` 失败时会抛一个聚合错误，把每个源各自错在哪都列出来，调用方自己 try/catch。默认大小上限 8 MB，用 `maxBytes` 可以调，最高 64 MB，超了直接报错。测速默认拿 `octocat/Hello-World/README`（`master` 分支）当样本，参数可以换。测速结果只存在内存里，5 分钟过期；重启后第一次拉取按 active 源往后回退，不读上次的测速排行。
