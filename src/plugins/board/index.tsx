import { lazy } from "react"
import { ApartmentOutlined } from "@ant-design/icons"
import { definePlugin } from "../../core"

const BoardManager = lazy(() =>
  import("../../components/BoardManager").then((m) => ({ default: m.BoardManager }))
)

export const boardPlugin = definePlugin({
  meta: {
    id: "plugin-board",
    name: "大屏看板",
    nameKey: "plugins.items.board.name",
    version: "1.0.0",
    description: "适用于教室大屏与投影仪的实时积分看板，支持分组展示与全屏沉浸模式。",
    descriptionKey: "plugins.items.board.description",
    category: "display",
    icon: <ApartmentOutlined />,
    defaultEnabled: true,
  },
  routes: [
    {
      path: "/boards",
      permission: ["admin"],
      render: ({ permission }) => <BoardManager canManage={permission === "admin"} />,
    },
  ],
  menuItems: [
    {
      key: "boards",
      icon: <ApartmentOutlined />,
      label: "大屏看板",
      labelKey: "sidebar.boards",
      path: "/boards",
      order: 25,
    },
  ],
})
