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

| 类别         | 说明                                                                                                                                    |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| 默认主题     | `light-default` / `dark-default`。可进入原有可视化界面自定义（品牌色、渐变背景、壁纸、`--ss-*` 变量等），并支持「恢复默认」。不可删除。 |
| CSS 注入主题 | 其余所有主题（包括内置的 `dark-cyan`、`light-pastel` 与用户新建主题）。可自由应用、编辑 CSS 与壁纸、删除。                              |

- **保存**：`theme_save` 对任意主题 ID 做 upsert；若 ID 属于内置主题，则以自定义版本覆盖内置版本（`get_theme_list` 优先返回覆盖版本）。
- **恢复默认**：`theme_reset` 仅对 `light-default` / `dark-default` 生效，移除其覆盖版本。
- **删除**：`theme_delete` 可删除任意非默认主题（含内置主题）。内置主题的删除状态记录在设置键 `deleted_builtin_theme_ids` 中，重启后仍然生效；重新保存同 ID 主题会自动解除该删除状态。

### 2.1 主题配置页与配置隔离

所有主题（默认主题、内置 CSS 主题、用户新建主题）共用同一个配置页 `src/components/ThemeConfigPage.tsx`，页面内的编辑区是复用的 `src/components/ThemeConfigEditor.tsx`：

- 配置页与默认主题的可视化配置一致：明暗模式、品牌主色、渐变背景、自定义壁纸，以及**页面内嵌的自定义 CSS 编辑区**（不再有单独的 CSS 编辑弹窗）。
- **配置分开存储，不串配置**：每个配置页实例用主题自己的 `id` 作为 `key`，各自持有一份深拷贝的 draft；
  改动停顿约 350ms 后自动保存（也可点「保存」立即落库，离开页面时会补存未落库的改动），
  `theme_save` 只写回该主题自己的 `id`。编辑 `light-default` 会生成 `light-default` 的覆盖版本，
  不再把所有默认主题都合并到共享的 `custom-default`；页面组件可复用，配置状态互不共享。
- 新建主题时直接从当前全局主题深拷贝一份独立配置作为起点，后续修改只落在新主题自己的 id 下。

### 2.2 品牌色 / 背景检测与独立配置

`src/theme/detect.ts` 提供 `detectThemeEssentials()`：检查主题是否在自己的配置里定义了品牌色
（`config.tdesign.brandColor`，或 `customCss` 里声明 `--ant-color-primary` / `--ss-primary-color`）
和背景（`--ss-bg-color` / `--ss-bg-color-light` / `--ss-bg-color-dark` / `--ss-bg-image`，
或 `customCss` 里有对应声明）。

如果某个主题没有配置品牌色或背景：

- `resolveIndependentTheme()` 会从当前全局主题（同模式优先，缺失时回退同模式默认主题）**深拷贝**一份
  独立配置，只补缺失项、保留该主题已有的值、自己的 `customCss`、名称与模式；
- 生成的独立配置单独保存到该主题自己的 `id` 下，与 donor 和其它主题不共享引用；
- 触发时机：`ThemeContext` 在加载/应用主题时检测并落库；打开主题配置页时也会检测，
  发现缺失立即生成并单独存储（配置页顶部会提示已自动生成独立配置）；新建主题则直接以当前全局主题的
  独立深拷贝为起点。

## 3. CSS 注入与 CSS-in-JS 变量

Hoshi 启用了 Ant Design v6 的 `cssVar` 模式，所有组件样式均通过 CSS 变量驱动。在 `customCss` 中可以直接覆盖：

- **Ant Design 变量 (`--ant-*`)**：例如 `--ant-color-primary`、`--ant-border-radius`、`--ant-color-bg-container` 等。
- **品牌色阶 (`--ss-brand-*`)**：由 `brandColor` 自动派生，1 最浅、10 最深、6 为主色本身，另有 `--ss-brand-light/focus/disabled/hover/active` 语义别名。
- **Hoshi 应用变量 (`--ss-*`)**：完整清单见第 3.1 节。

### 3.1 CSS 变量规范（哪些变量管哪些、怎么写）

所有主题自定义都写进 `config.custom`（`--ss-*` 变量）与 `config.customCss`（CSS 文本），主题切换时 `applyThemeToDocument()` 会把 `config.custom` 整体写到 `document.documentElement.style` 上，并回收上一次写入的变量，所以主题之间不会互相残留。

**写法约定**

- 值就是合法的 CSS 值原样写：颜色用 `#rrggbb` / `rgba()` / 渐变函数，尺寸带单位（`px`、`em`），不要写 `var(...)` 引用其它 `--ss-*` 变量（消费端已有回退链，主题里不需要自己拼回退）。
- `--ss-bg-color` 之外还认两个明暗双值变量 `--ss-bg-color-light` / `--ss-bg-color-dark`：`applyThemeToDocument()` 会按当前 `mode` 选出实际值写进 `--ss-bg-color`，只写其中一个时另一个模式回退到它。
- 品牌色不要手写 `--ant-color-primary`：填 `config.tdesign.brandColor`，`applyTheme` 会自动派生整套 `--ant-color-primary*` 与 `--ss-brand-*` 色阶；直接写变量只作为检测兜底（`customCss` 里声明也算配置了品牌色）。
- 组件级微调（圆角、阴影、hover 效果）写在 `customCss` 里，用 `--ant-*` 变量和选择器；`--ss-*` 只管语义色，不要往里塞尺寸。
- **避免给 `.ant-input` 裸写边框**：带 prefix/allowClear 的输入框结构是 `.ant-input-affix-wrapper > input.ant-input`，同时给两层加边框会出现「框中框」。`main.css` 已全局剥掉内层 input 的边框/投影/内边距，主题 CSS 只需给外层 `.ant-input-affix-wrapper` 上样式。

**`--ss-*` 变量总表**

| 变量                            | 管什么                                       | 缺省 / 回退链                                                      |
| ------------------------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| `--ss-bg-color`                 | 全局背景（色值或渐变）                       | 无；壁纸模式下被置为 `transparent`                                 |
| `--ss-bg-color-light` / `-dark` | 按模式区分的背景双值                         | 由 applyTheme 解析后写进 `--ss-bg-color`                           |
| `--ss-app-bg`                   | 应用外壳背景                                 | `var(--ss-bg-color)`；壁纸模式下为 `transparent`                   |
| `--ss-card-bg`                  | 卡片背景                                     | 无；壁纸模式下自动转半透明 + 毛玻璃                                |
| `--ss-header-bg`                | 顶部栏背景                                   | 无                                                                 |
| `--ss-sidebar-bg`               | 侧边栏背景                                   | 无                                                                 |
| `--ss-sidebar-text`             | 侧边栏菜单 / 标题文字                        | `var(--ss-text-main)`                                              |
| `--ss-sidebar-item-hover`       | 侧边栏菜单项悬浮背景                         | `var(--ss-item-hover)` → `rgba(0,0,0,0.04)`                        |
| `--ss-sidebar-active-bg`        | 侧边栏选中项背景                             | 未配置时由 applyTheme 用品牌色推导（浅色 0.12 / 深色 0.22 透明度） |
| `--ss-sidebar-active-text`      | 侧边栏选中项文字                             | 未配置时回退品牌色                                                 |
| `--ss-sidebar-shadow`           | 悬浮展开侧边栏的投影（整个 box-shadow 值）   | `6px 0 18px rgba(0,0,0,0.12)`                                      |
| `--ss-sidebar-scrim`            | 悬浮展开侧边栏叠在半透明底上的明暗层         | 未配置时浅色模式叠白色 0.72、深色模式叠黑色 0.35                   |
| `--ss-sidebar-status-accent`    | 侧边栏远程数据库卡片图标强调色               | `#1890ff`                                                          |
| `--ss-text-main`                | 主要文字颜色                                 | `#181818`（对比度模块的兜底值）                                    |
| `--ss-text-secondary`           | 次要文字颜色                                 | 无                                                                 |
| `--ss-border-color`             | 通用边框颜色                                 | 无                                                                 |
| `--ss-item-hover`               | 通用列表 / 菜单悬浮背景                      | `transparent`                                                      |
| `--ss-primary-color`            | 品牌主色（供组件直接引用）                   | applyTheme 由 `brandColor` 写入，主题不要手写                      |
| `--ss-primary-rgb`              | 品牌主色的 `r, g, b`（供 `rgba()` 拼透明度） | 同上                                                               |
| `--ss-brand-1`…`--ss-brand-10`  | 品牌色阶，1 最浅 10 最深，6 是主色           | applyTheme 由 `brandColor` 派生，不要手写                          |
| `--ss-font-family`              | 全局字体                                     | `main.css` `:root` 里有默认字体栈                                  |

壁纸变量（`--ss-bg-image` / `--ss-bg-blur` / `--ss-bg-dim` / `--ss-bg-opacity` / `--ss-bg-size` / `--ss-bg-position`）见第 4 节。

**优先级**：`applyThemeToDocument()` 的写入顺序是 品牌派生变量 → `config.custom` 原样 → 明暗背景解析 → 壁纸模式覆盖。也就是说 `config.custom` 里的值会盖掉品牌派生的同名变量，壁纸模式最后生效。

## 4. 自定义背景（壁纸）与模糊

背景图也以 CSS 变量的形式存放在 `config.custom` 里，所以主题 JSON 结构不用改。可视化编辑和 CSS 注入主题用的是同一份数据，不会出现两套真源。

| 变量               | 含义                                           | 缺省                  |
| ------------------ | ---------------------------------------------- | --------------------- |
| `--ss-bg-image`    | `url("...")`，支持 data URL 与 http(s) 地址    | 无                    |
| `--ss-bg-blur`     | 背景模糊半径，`px`                             | `16px`                |
| `--ss-bg-dim`      | 暗化遮罩强度，`0`~`0.9`                        | `0.18`（暗色 `0.32`） |
| `--ss-bg-opacity`  | 背景图自身不透明度，`0.05`~`1`                 | `1`                   |
| `--ss-bg-size`     | `cover` / `contain` / `auto`                   | `cover`               |
| `--ss-bg-position` | `center` / `top` / `bottom` / `left` / `right` | `center`              |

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

## 6. LLM 生成主题的提示词模板

用 AI 生成 / 改造主题时，把下面模板整段复制给模型：模板按「指示在前、需求在后」组织，中间用 `----------------------------------------------------` 分隔 —— 分隔线以上是给 AI 的规范（3.1 节的压缩版，原样保留即可），分隔线以下换成你自己的想法（风格、颜色倾向、参考图描述等）。

```text
你在为一个 React + Ant Design v6 + Tauri 应用「Hoshi」设计主题。主题以 JSON 描述，由你输出一份可直接导入的 themeConfig，之后会由用户粘贴进主题配置页。

# 你的任务
根据下方「设计要求」产出主题 JSON：先满足全部规范与硬性约束，再落实设计要求；两者冲突时以规范为准。

# 输出格式
只输出一个 JSON 对象，不要输出任何解释文字：
{
  "id": "my-theme",            // 小写英文加连字符，不能占用 light-default / dark-default
  "name": "主题显示名",
  "mode": "light" | "dark",
  "config": {
    "tdesign": { "brandColor": "#rrggbb", "warningColor": "#rrggbb", "errorColor": "#rrggbb", "successColor": "#rrggbb" },
    "custom": { "--ss-变量名": "CSS 值", ... },
    "customCss": "……CSS 文本……"
  }
}

# 主题数据结构
- config.tdesign：语义色。brandColor 必填，应用会由它自动派生 --ss-brand-1..10 色阶和整套 --ant-color-primary* 变量，不要手写这些派生变量。
- config.custom：应用级 CSS 变量（--ss-*），运行时写到 <html> 的 style 上，主题间自动回收，不会串配置。值写合法 CSS 值原样（#hex / rgba() / 渐变），不要写 var(...) 回退链，消费端已带回退。
- config.antdTokens（可选）：透传给 Ant Design ConfigProvider 的 Design Token，如 borderRadius、fontSize。
- config.customCss（可选）：注入 <head> 的样式表文本，做组件级微调（圆角、阴影、hover、滚动条等），只能引用变量和选择器，不要引入 @import 外部资源。

# CSS 变量规范（--ss-* 管哪些、怎么写）
背景与表面：
- --ss-bg-color：全局背景，支持渐变；也可只写 --ss-bg-color-light / --ss-bg-color-dark 双值，应用按 mode 自动选。
- --ss-app-bg：应用外壳背景，缺省回退 --ss-bg-color；壁纸模式自动透明，不要写。
- --ss-card-bg：卡片背景。壁纸模式下会被自动转半透明并加毛玻璃。
- --ss-header-bg：顶部栏背景。
侧边栏：
- --ss-sidebar-bg：侧边栏背景；--ss-sidebar-text：菜单/标题文字。
- --ss-sidebar-item-hover：菜单项悬浮背景，缺省回退 --ss-item-hover。
- --ss-sidebar-active-bg / --ss-sidebar-active-text：选中项背景/文字；不写时应用用品牌色自动推导。
- --ss-sidebar-shadow：悬浮展开面板投影，整个 box-shadow 值。
- --ss-sidebar-scrim：悬浮展开面板的明暗叠加层，整个 background 值。
- --ss-sidebar-status-accent：远程数据库状态图标强调色。
文字与通用：
- --ss-text-main：主要文字；--ss-text-secondary：次要文字。
- --ss-border-color：通用边框；--ss-item-hover：列表悬浮背景。
- --ss-primary-color / --ss-primary-rgb：品牌主色及其 r,g,b 分量，由 brandColor 写入，不要手写。
- --ss-font-family：全局字体，可覆盖。
壁纸（可选，写在 custom 里即可）：
- --ss-bg-image: url(...)（支持 data URL 与 http(s)）；--ss-bg-blur: 16px；--ss-bg-dim: 0.18（深色 0.32）；--ss-bg-opacity: 1；--ss-bg-size: cover|contain|auto；--ss-bg-position: center 等。
- 壁纸模式下 --ss-bg-color 被强制透明、卡片自动毛玻璃，别指望不透明卡片。

# 硬性约束
1. 所有文字色（--ss-text-main / --ss-sidebar-text 等）与背景（--ss-bg-color / --ss-card-bg）必须保证可读对比度，不要造出浅色文字配浅色背景。
2. 不要给 .ant-input 裸写边框：带 prefix/allowClear 的输入框是 .ant-input-affix-wrapper > input.ant-input 双层结构，两层都加边框会出现「框中框」；输入框样式只写外层 .ant-input-affix-wrapper。
3. 不要覆盖 --ant-* 变量去实现品牌色，品牌色一律走 brandColor；覆盖其它 --ant-*（圆角、容器底色）是允许的。
4. 选择器只针对 Ant Design 类名（.ant-xxx）与 .ss-sidebar 等应用类名，不要依赖 DOM 结构以外的东西。
5. customCss 控制在几百行以内，避免通配符 * 选择器和大面积 !important。
6. mode 决定组件默认配色，light 主题请给偏浅的 custom 值，dark 主题给偏深的值。
----------------------------------------------------
# 设计要求
（在这里原样保留你自己的设计大纲/要求，例如：参考图、风格关键词、目标情绪、明暗模式、品牌色倾向、需要毛玻璃还是纯色等）
```
