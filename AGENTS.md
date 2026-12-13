# Hoshi 开发约定

面向所有 AI 助手（Claude Code、Cursor、Lingma、Cline 等）的项目级规则。

## 质量门禁

1. 完成任务前必须跑一遍检查：`npx tsc --noEmit`、`npx eslint --no-cache <改动文件>`、`npx vitest run`。
2. 涉及前端构建的改动还要跑 `npm run build`；涉及 Rust 的跑 `cd src-tauri && cargo check`。
3. 改动完成后跑一遍格式化（`npm 系 prettier`）。
4. 任务结束时详细说明做了什么，以及需要用户确认的问题（如有）。

## 错误处理

**检测到的错误无论是不是你引入的都要修。**

扫描代码、跑检查或读日志时发现的任何报错、类型错误、lint 告警、缺失的 i18n 键、失效的引用，只要在当前任务范围内能修就一并修掉，不要因为「不是本次改动造成的」而跳过或只做记录。

修的时候在最终汇报里区分说明：哪些是本次改动引入的、哪些是顺手修掉的既有问题。

## i18n

- 所有面向用户的文案走 `src/i18n/locales/zh-CN.json` 和 `en-US.json`，不要在组件里硬编码中文。
- 两个语言文件的键集合必须完全一致。新增键时两边同时加，删除键时两边同时删。
- 改动文案后跑一次键比对脚本，确认没有单边缺失：

  ```bash
  python3 -c "
  import json
  zh=json.load(open('src/i18n/locales/zh-CN.json'))
  en=json.load(open('src/i18n/locales/en-US.json'))
  def flat(d,p=''):
      o={}
      for k,v in d.items():
          n=f'{p}.{k}' if p else k
          o.update(flat(v,n)) if isinstance(v,dict) else o.update({n:v})
      return o
  fz,fe=flat(zh),flat(en)
  print('zh only:',sorted(set(fz)-set(fe)))
  print('en only:',sorted(set(fe)-set(fz)))
  "
  ```

  两个列表都应该是空的。

## 主题系统

- 主题应用只有一个入口：`src/theme/applyTheme.ts` 的 `applyThemeToDocument()`。不要在 `ThemeContext` 或任何组件里另写一套变量写入逻辑。
- 主题数据统一存放在 `config.custom`（`--ss-*` CSS 变量）、`config.customCss`（注入的 CSS 文本）、`config.antdTokens`（Ant Design token）三个字段里，勿新增平行字段。
- 壁纸相关的变量（`--ss-bg-image`、`--ss-bg-blur`、`--ss-bg-dim`、`--ss-bg-opacity`、`--ss-bg-size`、`--ss-bg-position`）由 `src/theme/background.ts` 统一读写。

## 插件与 core 的边界

- `src/core/` 只放**插件框架**（`core/plugin/` 的 types / PluginRegistry / PluginContext / Slot）和**基础服务**（Auth / Reason / Score / Student）。任何具体插件的业务逻辑都归 `src/plugins/<name>/`。
- core 的组件里不许出现具体插件的专有设置键。插件的启停由 `PluginRegistry` 统一管理（localStorage + `plugin_set_enabled` IPC），不要再造 `xxx_enabled` 这类设置键。
- 插件的开关状态走 `PluginRegistry`，插件的业务数据（如自动加分的规则）可以存 settings，但要和「是否启用」区分开。

## 自动加分的执行链路

- 引擎在 Rust 侧 `src-tauri/src/services/auto_score/`：
  - `engine.rs` —— 触发器判定（`interval_time_passed` / `student_has_tag`）、AND/OR 组合、动作执行（`add_score` / `add_tag`）
  - `scheduler.rs` —— 后台调度器，由 `setup_app()` 里的 `setup_auto_score()` 启动，周期唤醒执行规则
  - `engine_tests.rs` —— 纯逻辑单元测试；`engine_integration_tests.rs` —— 用内存 SQLite 跑真库验证
  - 都用 `cargo test --lib` 跑
- 前端只负责配置规则：`src/components/AutoScoreManager.tsx` + `src/components/autoScore/`。
- **前端与服务端的字段命名要一致**：服务端结构是 `event`（不是 `eventName`）、`relation`、`reason`。
  前端读回规则时用 `StoredTrigger` / `StoredAction` 类型转换，不要直接当成编辑器的 `TriggerItem` / `ActionItem`。
- `students` 表**没有** `last_score_time` 字段，学生最近加分时间从 `score_events` 表按 `event_time` 聚合取最大值
  （`engine::load_last_score_times`，走 SQL `GROUP BY`，别把整张事件表读进内存）。
- 触发器 `value` 填了但不是正整数时视为无效配置（不命中、不调度）；没填时 `interval_time_passed` 用默认 30 分钟。
- 加分走 `engine::apply_add_score`，与 `event_create` 命令保持一致（写 `score_events` + 更新 `students` 分数和积分点）。
  不要另写一套加分逻辑。
- 多个触发器用 `relation` 组合（`AND` 取交集、`OR` 取并集），第一个触发器的 `relation` 决定整体组合方式。
- 纯 `student_has_tag` 的规则靠 `lastMatched`（命中学生名排序后的签名）去重，避免标签还在就反复触发；
  带 `interval_time_passed` 的规则由时间条件节流，不做这个去重。
- 调度器里凡是 `await` 数据库操作，都不要持有 `app_state` 的读锁 —— 克隆 `Arc`（如 `settings.clone()`）再操作。

## GitHub 拉取

- 所有远程拉取走 `src/core/services/github.ts` 的 `GithubService`，底层传输在 `githubTransport.ts`。不要在业务代码里直接 `fetch` GitHub 地址。
- 加速源走双通道：原生侧 `net_fetch`（reqwest），Web 侧 `fetch` 兜底。拉取失败自动回退到下一个可用源。
