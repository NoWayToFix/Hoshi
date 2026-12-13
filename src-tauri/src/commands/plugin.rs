use serde::Serialize;
use std::sync::Arc;
use tauri::State;

use crate::commands::response::IpcResponse;
use crate::services::plugin::{persist_registry_state, HoshiModule, SafePluginRegistry};
use crate::state::AppState;
use parking_lot::RwLock;

#[derive(Serialize)]
pub struct PluginStateView {
    pub id: String,
    pub enabled: bool,
}

fn snapshot_views(registry: &SafePluginRegistry) -> Vec<PluginStateView> {
    registry
        .read()
        .snapshot()
        .as_object()
        .map(|map| {
            map.iter()
                .map(|(id, enabled)| PluginStateView {
                    id: id.clone(),
                    enabled: enabled.as_bool().unwrap_or(false),
                })
                .collect()
        })
        .unwrap_or_default()
}

/// 返回后端可门控模块的当前启用状态（前端启动时校对）。
#[tauri::command]
pub async fn plugin_get_enabled(
    state: State<'_, Arc<RwLock<AppState>>>,
) -> Result<IpcResponse<Vec<PluginStateView>>, String> {
    let registry = {
        let guard = state.read();
        guard.plugins.clone()
    };
    Ok(IpcResponse::success(snapshot_views(&registry)))
}

/// 前端插件开关同步入口：整体替换启用集并持久化。
/// 对由启用变为停用的模块执行停止副作用（MCP / HTTP 服务关停）。
#[tauri::command]
pub async fn plugin_set_enabled(
    enabled_ids: Vec<String>,
    state: State<'_, Arc<RwLock<AppState>>>,
) -> Result<IpcResponse<Vec<PluginStateView>>, String> {
    let (turned_off, registry, app_state) = {
        let guard = state.read();
        let mut reg_guard = guard.plugins.write();
        let turned_off = reg_guard.apply_enabled_set(&enabled_ids);
        drop(reg_guard);
        (turned_off, guard.plugins.clone(), Arc::clone(&*state))
    };

    for module in &turned_off {
        match module {
            HoshiModule::Mcp => {
                if let Err(e) = crate::commands::mcp::stop_mcp_server_internal(&app_state).await {
                    eprintln!("[plugin] failed to stop MCP server: {}", e);
                }
            }
            HoshiModule::HttpServer => {
                if let Err(e) =
                    crate::commands::http_server::stop_http_server_internal(&app_state).await
                {
                    eprintln!("[plugin] failed to stop HTTP server: {}", e);
                }
            }
            _ => {}
        }
    }

    if let Err(e) = persist_registry_state(&app_state).await {
        eprintln!("[plugin] failed to persist plugin state: {}", e);
    }

    Ok(IpcResponse::success(snapshot_views(&registry)))
}
