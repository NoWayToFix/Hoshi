import { lazy } from "react"
import { TrophyOutlined } from "@ant-design/icons"
import { definePlugin } from "../../core"

const Leaderboard = lazy(() =>
  import("../../components/Leaderboard").then((m) => ({ default: m.Leaderboard }))
)

export const leaderboardPlugin = definePlugin({
  meta: {
    id: "plugin-leaderboard",
    name: "积分排行榜",
    nameKey: "plugins.items.leaderboard.name",
    version: "1.0.0",
    description: "提供日、周、月等多时间跨度的积分排名、统计对比及 Excel 导出功能。",
    descriptionKey: "plugins.items.leaderboard.description",
    category: "analytics",
    icon: <TrophyOutlined />,
    defaultEnabled: true,
  },
  routes: [
    {
      path: "/leaderboard",
      render: () => <Leaderboard />,
    },
  ],
  menuItems: [
    {
      key: "leaderboard",
      icon: <TrophyOutlined />,
      label: "排行榜",
      labelKey: "sidebar.leaderboard",
      path: "/leaderboard",
      order: 30,
    },
  ],
})
