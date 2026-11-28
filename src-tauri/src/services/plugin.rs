use parking_lot::RwLock;
use serde_json::json;
use std::collections::HashMap;
use std::sync::Arc;

use crate::services::settings::SettingsValue;
use crate::state::SafeAppState;

/// 后端可门控的功能模块。
///
/// 与前端 `src/plugins/*` 的插件 id 一一对应（前缀 `plugin-` 去掉后即模块 id）。
/// core 通过本注册表向插件系统暴露"可拆卸"能力：
/// - 命令门控：`HoshiModule::guard()` 在各模块命令入口检查启用状态
/// - 服务生命周期：MCP / HTTP 服务在模块停用时被强制关停
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum HoshiModule {
    Reward,
    AutoScore,
    Board,
    Mcp,
    HttpServer,
}

impl HoshiModule {
    pub const ALL: [HoshiModule; 5] = [
        HoshiModule::Reward,
        HoshiModule::AutoScore,
        HoshiModule::Board,
        HoshiModule::Mcp,
        HoshiModule::HttpServer,
    ];

    pub fn id(&self) -> &'static str {
        match self {
            HoshiModule::Reward => "reward",
            HoshiModule::AutoScore => "auto-score",
            HoshiModule::Board => "board",
            HoshiModule::Mcp => "mcp",
            HoshiModule::HttpServer => "http-server",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        Self::ALL.iter().copied().find(|m| m.id() == id)
    }

    /// 未收到前端启用集之前的默认状态（保持历史行为：全部可用）
    pub fn default_enabled(&self) -> bool {
        true
    }

    /// 命令入口门控。返回错误字符串与各模块命令的 `Result<IpcResponse<_>, String>` 兼容。
    pub fn guard(&self, registry: &PluginRegistry) -> Result<(), String> {
        if registry.is_enabled(self) {
            Ok(())
        } else {
            Err(format!("功能模块「{}」已停用", self.id()))
        }
    }
}

/// 启用集持久化使用的 settings key（走 raw 通道，避免扩展 SettingsKey 枚举）
pub const PLUGIN_STATE_KEY: &str = "plugin_enabled_state";

pub struct PluginRegistry {
    enabled: HashMap<&'static str, bool>,
    /// 是否已收到过前端/持久化的启用集；未收到前按 default_enabled 处理
    synced: bool,
}

impl Default for PluginRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl PluginRegistry {
    pub fn new() -> Self {
        let mut enabled = HashMap::new();
        for module in HoshiModule::ALL {
            enabled.insert(module.id(), module.default_enabled());
        }
        Self {
            enabled,
            synced: false,
        }
    }

    pub fn is_enabled(&self, module: &HoshiModule) -> bool {
        if self.synced {
            self.enabled.get(module.id()).copied().unwrap_or(false)
        } else {
            module.default_enabled()
        }
    }

    pub fn is_synced(&self) -> bool {
        self.synced
    }

    /// 用前端下发的启用集整体替换本地状态。
    /// 返回本次由启用变为停用的模块列表（供调用方执行服务关停等副作用）。
    pub fn apply_enabled_set(&mut self, ids: &[String]) -> Vec<HoshiModule> {
        let mut turned_off = Vec::new();
        for module in HoshiModule::ALL {
            let next = ids.iter().any(|id| {
                let normalized = id.strip_prefix("plugin-").unwrap_or(id.as_str());
                normalized == module.id()
            });
            let prev = self.is_enabled(&module);
            if prev && !next {
                turned_off.push(module);
            }
            self.enabled.insert(module.id(), next);
        }
        self.synced = true;
        turned_off
    }

    /// 从 settings 持久化值恢复启用集（JSON 字符串数组）。
    pub fn load_from_raw(&mut self, raw: &str) -> bool {
        if raw.trim().is_empty() {
            return false;
        }
        match serde_json::from_str::<Vec<String>>(raw) {
            Ok(ids) => {
                self.apply_enabled_set(&ids);
                true
            }
            Err(_) => false,
        }
    }

    pub fn snapshot(&self) -> serde_json::Value {
        let mut map = serde_json::Map::new();
        for module in HoshiModule::ALL {
            map.insert(module.id().to_string(), json!(self.is_enabled(&module)));
        }
        serde_json::Value::Object(map)
    }
}

/// 应用级插件注册表句柄
pub type SafePluginRegistry = Arc<RwLock<PluginRegistry>>;

/// 启动时从 settings 恢复启用集（在 settings.initialize() 之后调用）。
pub fn restore_registry_from_settings(state: &SafeAppState) {
    let (raw, registry) = {
        let guard = state.read();
        let settings_guard = guard.settings.read();
        let raw = settings_guard.get_raw(PLUGIN_STATE_KEY);
        drop(settings_guard);
        (raw, guard.plugins.clone())
    };
    if registry.write().load_from_raw(&raw) {
        eprintln!(
            "Plugin registry restored from settings: {}",
            registry.read().snapshot()
        );
    }
}

/// 将当前启用集持久化到 settings 表（raw 通道）。
pub async fn persist_registry_state(state: &SafeAppState) -> Result<(), String> {
    let (settings, registry) = {
        let guard = state.read();
        (guard.settings.clone(), guard.plugins.clone())
    };

    let ids: Vec<String> = {
        let reg = registry.read();
        HoshiModule::ALL
            .iter()
            .filter(|m| reg.is_enabled(m))
            .map(|m| m.id().to_string())
            .collect()
    };
    let raw = serde_json::to_string(&ids).map_err(|e| e.to_string())?;

    let mut settings_guard = settings.write();
    settings_guard
        .set_raw(PLUGIN_STATE_KEY, &SettingsValue::String(raw).to_raw())
        .await
}

/// 模块命令入口门控宏。模块停用时返回 IpcResponse::error，与模块命令返回类型一致。
///
/// 用法：`module_guard!(HoshiModule::Reward, state);`
#[macro_export]
macro_rules! module_guard {
    ($module:expr, $state:expr) => {
        if let Err(__guard_err) = $module.guard(&$state.read().plugins.read()) {
            return Ok($crate::commands::response::IpcResponse::error(&__guard_err));
        }
    };
}
