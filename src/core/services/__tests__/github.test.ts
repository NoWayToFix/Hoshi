import { describe, it, expect } from "vitest"
import { buildRawUrl, applySource, parseGitHubRef, type AccelSource } from "../github"

const directSource: AccelSource = {
  id: "direct",
  name: "直连",
  kind: "raw-prefix",
  prefix: "",
  builtin: true,
  enabled: true,
}

const ghproxySource: AccelSource = {
  id: "ghproxy-net",
  name: "ghproxy.net",
  kind: "raw-prefix",
  prefix: "https://ghproxy.net/{url}",
  builtin: true,
  enabled: true,
}

const concatSource: AccelSource = {
  id: "concat",
  name: "拼接式镜像",
  kind: "raw-prefix",
  prefix: "https://mirror.example.com/",
  builtin: false,
  enabled: true,
}

const jsdelivrSource: AccelSource = {
  id: "jsdelivr",
  name: "jsDelivr",
  kind: "jsdelivr",
  prefix: "",
  builtin: true,
  enabled: true,
}

describe("buildRawUrl", () => {
  it("补齐缺省 ref 为 main", () => {
    expect(buildRawUrl({ owner: "o", repo: "r", path: "themes/nord/theme.json" })).toBe(
      "https://raw.githubusercontent.com/o/r/main/themes/nord/theme.json"
    )
  })

  it("保留显式 ref 并清理路径前导斜杠", () => {
    expect(buildRawUrl({ owner: "o", repo: "r", path: "/a/b.json", ref: "v1.2" })).toBe(
      "https://raw.githubusercontent.com/o/r/v1.2/a/b.json"
    )
  })

  it("对路径段做 URL 编码", () => {
    expect(buildRawUrl({ owner: "o", repo: "r", path: "dir with space/file.json" })).toBe(
      "https://raw.githubusercontent.com/o/r/main/dir%20with%20space/file.json"
    )
  })
})

describe("applySource", () => {
  const ref = { owner: "o", repo: "r", path: "t/theme.json", ref: "main" }

  it("直连源返回原始 raw URL", () => {
    expect(applySource(ref, directSource)).toBe(
      "https://raw.githubusercontent.com/o/r/main/t/theme.json"
    )
  })

  it("{url} 占位符替换为完整 raw URL", () => {
    expect(applySource(ref, ghproxySource)).toBe(
      "https://ghproxy.net/https://raw.githubusercontent.com/o/r/main/t/theme.json"
    )
  })

  it("不含占位符时直接拼接", () => {
    expect(applySource(ref, concatSource)).toBe(
      "https://mirror.example.com/https://raw.githubusercontent.com/o/r/main/t/theme.json"
    )
  })

  it("jsDelivr 重写为 CDN 路径", () => {
    expect(applySource(ref, jsdelivrSource)).toBe(
      "https://cdn.jsdelivr.net/gh/o/r@main/t/theme.json"
    )
  })
})

describe("parseGitHubRef", () => {
  it("解析 github.com blob URL", () => {
    expect(parseGitHubRef("https://github.com/owner/repo/blob/v2/themes/nord/theme.json")).toEqual({
      owner: "owner",
      repo: "repo",
      ref: "v2",
      path: "themes/nord/theme.json",
    })
  })

  it("解析 raw.githubusercontent.com URL", () => {
    expect(parseGitHubRef("https://raw.githubusercontent.com/owner/repo/master/README.md")).toEqual(
      {
        owner: "owner",
        repo: "repo",
        ref: "master",
        path: "README.md",
      }
    )
  })

  it("解析 owner/repo/path 简写，缺省 ref=main", () => {
    expect(parseGitHubRef("owner/repo/themes/a.json")).toEqual({
      owner: "owner",
      repo: "repo",
      path: "themes/a.json",
      ref: "main",
    })
  })

  it("空白或无法识别的输入返回 null", () => {
    expect(parseGitHubRef("")).toBeNull()
    expect(parseGitHubRef("just-a-string")).toBeNull()
    expect(parseGitHubRef("https://example.com/a/b/c")).toBeNull()
  })
})
