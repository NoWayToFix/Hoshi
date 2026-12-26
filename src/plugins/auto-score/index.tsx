import { lazy } from "react"
import { SyncOutlined } from "@ant-design/icons"
import { definePlugin } from "../../core"
import { AutoScoreService } from "../../services/AutoScoreService"

const AutoScoreManager = lazy(() =>
  import("../../components/AutoScoreManager").then((m) => ({ default: m.AutoScoreManager }))
)

export const autoScorePlugin = definePlugin({
  meta: {
    id: "plugin-auto-score",
    name: "自动积分引擎",
    nameKey: "plugins.items.autoScore.name",
    version: "1.0.0",
    description: "基于事件驱动与定时器的自动化加扣分规则引擎，支持可视化规则编排与条件判定。",
    descriptionKey: "plugins.items.autoScore.description",
    category: "automation",
    icon: <SyncOutlined />,
    defaultEnabled: true,
  },
  routes: [
    {
      path: "/auto-score",
      permission: ["admin"],
      render: () => <AutoScoreManager />,
    },
  ],
  menuItems: [
    {
      key: "auto-score",
      icon: <SyncOutlined />,
      label: "自动积分",
      labelKey: "sidebar.autoScore",
      path: "/auto-score",
      order: 35,
      permission: ["admin"],
    },
  ],
  setup(ctx) {
    const service = new AutoScoreService(ctx.kernel as any)
    ctx.registerService("autoScore", service)
  },
})
