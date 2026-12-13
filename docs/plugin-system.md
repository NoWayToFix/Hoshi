# Hoshi 插件开发与分发规范

本文档描述 Hoshi 的前端插件系统架构、核心接口与独立仓库分发规范。应用内「主题工坊」插件可作为参考实现。

## 1. 插件定义结构

插件系统位于 `src/core/plugin/`，每个插件通过 `definePlugin()` 声明一个 `PluginDefinition`：

```ts
import { BgColorsOutlined } from "@ant-design/icons"
import { definePlugin } from "../../core"
import { MySlot } from "./MySlot"

export const myPlugin = definePlugin({
  meta: {
    id: "plugin-my-feature",
    name: "我的功能",
    version: "1.0.0",
    description: "插件功能描述",
    author: "you",
    category: "extension",
    icon: <BgColorsOutlined />,
    defaultEnabled: true,
  },
  inject: [],
  routes: [],
  menuItems: [],
  slots: {
    "settings:theme-editor": MySlot,
  },
  setup(ctx) {
    const off = ctx.on("some:event", () => {})
    return () => off()
  },
})
```

### 字段说明

- `meta.id`: 插件唯一标识符，建议使用 `plugin-<name>` 前缀。
- `meta.category`: `analytics` / `history` / `display` / `automation` / `reward` / `tagging` / `appearance` / `input` / `extension`。
- `inject`: 声明依赖的核心服务名（如 `["students", "scores"]`），服务就绪后插件才会激活。
- `routes`: 注册路由，支持 `render(ctx)` 惰性渲染或静态 `element`，可用 `permission` 限定权限。
- `menuItems`: 注册侧边栏菜单项（`key`、`icon`、`label`、`labelKey`、`path`、`order`、`permission`）。
- `slots`: 组件插槽映射，`key` 为宿主定义的插槽名（如 `settings:theme-editor`）。
- `setup(ctx)` / `teardown(ctx)`: 生命周期钩子，`setup` 可返回清理函数。

### `PluginContext` 提供的能力

| 方法                                  | 说明                                                   |
| ------------------------------------- | ------------------------------------------------------ |
| `ctx.services`                        | 核心服务（`students`、`scores`、`reasons`、`auth` 等） |
| `ctx.effect(fn)`                      | 注册可清理的副作用                                     |
| `ctx.registerRoute(route)`            | 动态注册路由，返回注销函数                             |
| `ctx.registerMenuItem(item)`          | 动态注册菜单项，返回注销函数                           |
| `ctx.registerSlot(name, comp)`        | 动态注册插槽组件，返回注销函数                         |
| `ctx.registerService(name, svc)`      | 注册服务供其他插件注入使用                             |
| `ctx.on(event, fn)` / `ctx.emit(...)` | 插件间事件总线                                         |

插件需在 `src/plugins/builtins.ts` 中注册，才能被打包进应用。

> 注意：`slots` 组件的 Props 由宿主插槽决定；插件自身所需的 React Context 应放在插件内部（例如主题工坊自行持有 `ThemeEditorProvider`）。

## 2. 独立仓库分发建议

当主题与插件迁往独立仓库并从远程拉取时，建议仓库根目录提供 `plugins.json` 索引：

```json
{
  "version": 1,
  "plugins": [
    {
      "id": "plugin-my-feature",
      "name": "我的功能",
      "version": "1.0.0",
      "category": "extension",
      "entry": "./plugins/my-feature/index.js"
    }
  ]
}
```

每个插件目录应包含：

1. `manifest.json`: 元信息（`id`、`name`、`version`、`category`、`inject`、`defaultEnabled`、`minAppVersion`、`permissions`）。
2. `index.js`（ESM）：默认导出符合 `PluginDefinition` 结构的对象，插槽组件可一并打包。
3. `README.md`: 功能说明、截图、宿主版本要求。

宿主拉取时建议校验 `id` 唯一性、`version` 语义化格式与 `minAppVersion` 兼容性，并在加载失败时将该插件状态标记为 `failed` 而非影响其他插件。
