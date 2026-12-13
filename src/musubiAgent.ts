import { Agent } from "@musubi/hub-sdk"

let started = false

export function startMusubiAgent(url = "http://127.0.0.1:18080") {
  if (started) return
  started = true

  const agent = new Agent({
    url,
    nodeId: "hoshi-1",
    name: "Hoshi 教育积分管理",
    tags: ["hoshi", "education", "desktop"],
  })

  agent.handle("echo", async (params) => {
    return { ok: true, echo: params ?? {} }
  })

  agent.handle("sys.info", async () => {
    return {
      app: "Hoshi",
      version: "1.0.0",
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
      url: typeof location !== "undefined" ? location.href : "",
      time: new Date().toISOString(),
    }
  })

  agent.handle("config.apply", async (params) => {
    console.info("[Musubi] config.apply received:", params)
    return { applied: true, config: params ?? {} }
  })

  agent.run().catch((err) => {
    console.warn("[Musubi] Agent stopped or failed to connect:", err)
  })
}
