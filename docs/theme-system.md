# Hoshi 主题开发与分发规范

这份文档讲 Hoshi 的主题系统：数据结构、CSS 注入机制、Ant Design CSS-in-JS Token 约定，以及怎么在独立主题仓库里开发主题、怎么远程拉取。

## 1. 主题数据结构 (`themeConfig`)

每个主题以 JSON 对象描述，对应后端 `ThemeConfig` 与前端 `themeConfig`：

```json
{
  "id": "my-custom-theme",
  "name": "我的自定义主题",
  "mode": "light",
  "config": {
    "tdesign": {
      "brandColor": "#1677FF",
      "warningColor": "#ED7B2F",
      "errorColor": "#D54941",
      "successColor": "#2BA471"
    },
    "custom": {
      "--ss-bg-color": "#f8f9fc",
      "--ss-card-bg": "#ffffff",
      "--ss-text-main": "#181818",
      "--ss-text-secondary": "#666666",
      "--ss-border-color": "#dcdcdc"
    },
    "antdTokens": {
      "borderRadius": 8,
      "fontSize": 14,
      "colorBgContainer": "#ffffff"
    },
    "customCss": ":root {\n  --ant-border-radius: 8px;\n}\n.ant-card {\n  backdrop-filter: blur(8px);\n}"
  }
}
```

### 字段说明

- `id`: 主题唯一标识符。`light-default` 与 `dark-default` 为受保护的默认主题（不可删除，支持自定义与恢复默认）。
- `name`: 主题显示名称。
- `mode`: 基础明暗模式，可选 `"light"` 或 `"dark"`。
- `config.tdesign`: 基础语义色配置（`brandColor`、`warningColor`、`errorColor`、`successColor`）。
- `config.custom`: 应用级 CSS 变量（`--ss-*`），会注入到 `document.documentElement.style`。
- `config.antdTokens`: 透传给 Ant Design `<ConfigProvider theme={{ cssVar: {}, token }}>` 的 Design Token。
- `config.customCss`: 自定义 CSS 样式表文本，运行时通过 `<style id="hoshi-custom-theme-css">` 注入到 `<head>`。

带壁纸的主题只需在 `config.custom` 里补上背景变量，例如：

```json
"custom": {
  "--ss-bg-image": "url(\"data:image/jpeg;base64,...\")",
  "--ss-bg-blur": "24px",
  "--ss-bg-dim": "0.35",
  "--ss-bg-size": "cover"
}
```

壁纸变量的完整约定见第 4 节。

## 2. 主题中心与主题生命周期

「Themes Center / 主题中心」是主题的统一入口，主题分为两类：

| 类别         | 说明                                                                                                                                          |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 默认主题     | `light-default` / `dark-default`。可进入原有可视化界面自定义（品牌色、渐变背景、壁纸、`--ss-*` 变量等），并支持「恢复默认」。不可删除。     |
| CSS 注入主题 | 其余所有主题（包括内置的 `dark-cyan`、`light-pastel` 与用户新建主题）。可自由应用、编辑 CSS 与壁纸、删除。                                  |

- **保存**：`theme_save` 对任意主题 ID 做 upsert；若 ID 属于内置主题，则以自定义版本覆盖内置版本（`get_theme_list` 优先返回覆盖版本）。
- **恢复默认**：`theme_reset` 仅对 `light-default` / `dark-default` 生效，移除其覆盖版本。
- **删除**：`theme_delete` 可删除任意非默认主题（含内置主题）。内置主题的删除状态记录在设置键 `deleted_builtin_theme_ids` 中，重启后仍然生效；重新保存同 ID 主题会自动解除该删除状态。

## 3. CSS 注入与 CSS-in-JS 变量

Hoshi 启用了 Ant Design v6 的 `cssVar` 模式，所有组件样式均通过 CSS 变量驱动。在 `customCss` 中可以直接覆盖：

- **Ant Design 变量 (`--ant-*`)**：例如 `--ant-color-primary`、`--ant-border-radius`、`--ant-color-bg-container` 等。
- **品牌色阶 (`--ss-brand-*`)**：由 `brandColor` 自动派生，1 最浅、10 最深、6 为主色本身，另有 `--ss-brand-light/focus/disabled/hover/active` 语义别名。
- **Hoshi 应用变量 (`--ss-*`)**：
  - `--ss-bg-color`: 全局背景（支持渐变）
  - `--ss-app-bg`: 应用外壳背景，壁纸模式下自动置为 `transparent`
  - `--ss-card-bg`: 卡片背景
  - `--ss-header-bg`: 顶部栏背景
  - `--ss-sidebar-bg`: 侧边栏背景
  - `--ss-text-main`: 主要文字颜色
  - `--ss-text-secondary`: 次要文字颜色
  - `--ss-border-color`: 通用边框颜色
  - `--ss-item-hover`: 列表悬浮背景
  - `--ss-sidebar-active-bg` / `--ss-sidebar-active-text`: 侧边栏选中态

## 4. 自定义背景（壁纸）与模糊

背景图也以 CSS 变量的形式存放在 `config.custom` 里，所以主题 JSON 结构不用改。可视化编辑和 CSS 注入主题用的是同一份数据，不会出现两套真源。

| 变量                | 含义                                       | 缺省            |
| ------------------- | ------------------------------------------ | --------------- |
| `--ss-bg-image`     | `url("...")`，支持 data URL 与 http(s) 地址 | 无              |
| `--ss-bg-blur`      | 背景模糊半径，`px`                          | `16px`          |
| `--ss-bg-dim`       | 暗化遮罩强度，`0`~`0.9`                     | `0.18`（暗色 `0.32`） |
| `--ss-bg-opacity`   | 背景图自身不透明度，`0.05`~`1`              | `1`             |
| `--ss-bg-size`      | `cover` / `contain` / `auto`                | `cover`         |
| `--ss-bg-position`  | `center` / `top` / `bottom` / `left` / `right` | `center`     |

实现要点见 `src/theme/background.ts`、`src/theme/applyTheme.ts` 和 `src/assets/main.css`。

1. 有背景图时给 `<html>` 挂 `ss-has-bg-image` 类，用 `html::before` 渲染图片并施加 `filter: blur()`，用 `html::after` 渲染暗化遮罩。图片层用负 `inset` 往外扩一圈，免得模糊之后边缘出现透明毛边。
2. 这个模式下 `--ss-bg-color` 和 `--ss-app-bg` 都置为 `transparent`，应用外壳（`body`、`#root`、`.ant-layout`）全部让位给壁纸层。卡片底色被转成半透明，再叠一层 `backdrop-filter` 做毛玻璃，保证壁纸上面的文字还看得清。
3. 图片落库前会等比降采样到长边 1920px 再转 JPEG，不会把原始照片直接写进设置库。

## 5. 独立仓库分发建议

从独立主题仓库拉取主题时，仓库根目录最好放一个索引文件 `themes.json`：

```json
{
  "version": 1,
  "themes": [
    {
      "id": "nord-dark",
      "name": "Nord Dark",
      "mode": "dark",
      "entry": "./themes/nord-dark/theme.json"
    }
  ]
}
```

每个主题目录下放 `theme.json`，也可以附带一个 `style.css`，拉取时合并进 `config.customCss`。

宿主拉取时建议做这几项校验：

1. `id` 不能为空，不能重复，也不能占用 `light-default` / `dark-default`。
2. `mode` 只能是 `light` 或 `dark`。
3. `config.customCss` 长度要设上限，超大样式表会拖慢注入。
4. 拉取失败就保留本地主题列表，不要卡住应用启动。
