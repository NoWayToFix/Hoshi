import { lazy } from "react"
import { GiftOutlined, AppstoreAddOutlined } from "@ant-design/icons"
import { definePlugin } from "../../core"

const RewardSettings = lazy(() =>
  import("../../components/RewardSettings").then((m) => ({ default: m.RewardSettings }))
)

export const rewardPlugin = definePlugin({
  meta: {
    id: "plugin-reward",
    name: "积分奖品商城",
    nameKey: "plugins.items.reward.name",
    version: "1.0.0",
    description: "通过累积的积分兑换实体或虚拟奖品，包含奖品阶梯定价、兑换记录与库存设置。",
    descriptionKey: "plugins.items.reward.description",
    category: "reward",
    icon: <GiftOutlined />,
    defaultEnabled: true,
  },
  routes: [
    {
      path: "/reward-settings",
      permission: ["admin"],
      render: ({ permission }) => <RewardSettings canEdit={permission === "admin"} />,
    },
  ],
  menuItems: [
    {
      key: "reward-settings",
      icon: <AppstoreAddOutlined />,
      label: "奖品设置",
      labelKey: "sidebar.rewardSettings",
      path: "/reward-settings",
      order: 20,
      permission: ["admin"],
    },
  ],
})
