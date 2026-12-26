import { BgColorsOutlined } from "@ant-design/icons"
import { definePlugin } from "../../core"
import { ThemeStudioSlot } from "./ThemeStudioSlot"

export const themeCustomizerPlugin = definePlugin({
  meta: {
    id: "plugin-theme-customizer",
    name: "主题工坊",
    nameKey: "plugins.items.themeCustomizer.name",
    version: "1.0.0",
    description: "提供高级调色盘、深浅色模式细腻微调、自定义 CSS 与个性化视觉背景设计能力。",
    descriptionKey: "plugins.items.themeCustomizer.description",
    category: "appearance",
    icon: <BgColorsOutlined />,
    defaultEnabled: true,
  },
  slots: {
    "settings:theme-editor": ThemeStudioSlot,
  },
})
