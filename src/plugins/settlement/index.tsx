import { lazy } from "react"
import { HistoryOutlined } from "@ant-design/icons"
import { definePlugin } from "../../core"

const SettlementHistory = lazy(() =>
  import("../../components/SettlementHistory").then((m) => ({ default: m.SettlementHistory }))
)

export const settlementPlugin = definePlugin({
  meta: {
    id: "plugin-settlement",
    name: "结算与历史归档",
    nameKey: "plugins.items.settlement.name",
    version: "1.0.0",
    description: "支持周期性结算、学生积分重置清零，并对各阶段积分历史与排行榜进行归档查阅。",
    descriptionKey: "plugins.items.settlement.description",
    category: "history",
    icon: <HistoryOutlined />,
    defaultEnabled: true,
  },
  routes: [
    {
      path: "/settlements",
      render: () => <SettlementHistory />,
    },
  ],
  menuItems: [
    {
      key: "settlements",
      icon: <HistoryOutlined />,
      label: "结算历史",
      labelKey: "sidebar.settlements",
      path: "/settlements",
      order: 40,
    },
  ],
})
