import { lazy } from "react"
import { CompassOutlined } from "@ant-design/icons"
import { definePlugin } from "../../core"

const KeyboardPanel = lazy(() =>
  import("./KeyboardPanel").then((m) => ({ default: m.KeyboardPanel }))
)

export const virtualKeyboardPlugin = definePlugin({
  meta: {
    id: "plugin-virtual-keyboard",
    name: "触屏拼音键盘",
    nameKey: "plugins.items.virtualKeyboard.name",
    version: "1.0.0",
    description:
      "专为大屏与触屏一体机打造的虚拟拼音软键盘，支持 T9 九宫格与 QWERTY 全键盘快速检索学生。",
    descriptionKey: "plugins.items.virtualKeyboard.description",
    category: "input",
    icon: <CompassOutlined />,
    defaultEnabled: true,
  },
  slots: {
    "home:search-keyboard": KeyboardPanel,
  },
})
