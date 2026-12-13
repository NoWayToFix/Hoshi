//! 自动加分的后台调度器。
//!
//! 周期性唤醒 → 取出生效中的规则 → 判定并执行动作 → 更新 `last_executed` 并持久化。
//!
//! 调度器由 `setup_app()` 启动，随应用生命周期存活。

use parking_lot::RwLock;
use serde_json::json;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

use crate::commands::database::realtime_dual_write_sync;
use crate::services::auto_score::engine;
use crate::services::{SettingsKey, SettingsValue};
use crate::state::AppState;

/// 调度器的最小唤醒间隔。规则间隔比这更短时，也按这个粒度走，避免空转。
const MIN_TICK: Duration = Duration::from_secs(30);

/// 调度器的最大休眠间隔。没有规则时按这个间隔空转。
const MAX_IDLE_SLEEP: Duration = Duration::from_secs(60);

/// 启动自动加分的后台调度任务。
pub fn spawn_scheduler(app_handle: AppHandle, app_state: Arc<RwLock<AppState>>) {
    tauri::async_runtime::spawn(async move {
        loop {
            let sleep = tick_once(&app_handle, &app_state).await;
            tokio::time::sleep(sleep).await;
        }
    });
}

/// 执行一轮调度，返回下一轮该睡多久。
async fn tick_once(app_handle: &AppHandle, app_state: &Arc<RwLock<AppState>>) -> Duration {
    let db_conn = {
        let state_guard = app_state.read();
        let cloned = state_guard.db.read().clone();
        cloned
    };

    let Some(conn) = db_conn else {
        // 数据库还没连上，等下一轮
        return MAX_IDLE_SLEEP;
    };

    // 取出生效中的规则
    let (rules, auto_score_arc) = {
        let state_guard = app_state.read();
        let auto_score = state_guard.auto_score.clone();
        let rules: Vec<crate::services::AutoScoreRule> = auto_score
            .read()
            .get_rules()
            .iter()
            .filter(|r| r.enabled && !r.triggers.is_empty())
            .cloned()
            .collect();
        (rules, auto_score)
    };

    if rules.is_empty() {
        return MAX_IDLE_SLEEP;
    }

    let snapshots = match engine::load_student_snapshots(&conn).await {
        Ok(snapshots) => snapshots,
        Err(e) => {
            log_warn(
                app_state,
                "auto_score:snapshot_failed",
                json!({ "error": e }),
            );
            return MIN_TICK;
        }
    };

    let mut next_sleep = MAX_IDLE_SLEEP;
    let mut executed_any = false;

    for rule in &rules {
        // 只有含时间型触发器的规则才走定时判定；纯标签触发器由标签变更事件驱动
        let due_delay = {
            let auto_score = auto_score_arc.read();
            auto_score.next_due_delay_ms(rule)
        };

        if let Some(delay) = due_delay {
            if delay > 0 {
                // 还没到点，记住还要等多久
                next_sleep = next_sleep.min(Duration::from_millis(delay as u64).max(MIN_TICK));
                continue;
            }
        }

        let Some((matched, outcomes)) = engine::run_rule(&conn, rule, &snapshots).await else {
            continue;
        };

        let affected: usize = outcomes.iter().map(|o| o.affected).sum();
        if affected > 0 {
            executed_any = true;
        }

        // 更新 last_executed / last_matched 并持久化
        {
            let mut auto_score = auto_score_arc.write();
            auto_score.mark_rule_executed(rule.id);
            auto_score.mark_rule_matched(
                rule.id,
                engine::matched_signature(&matched.matched_students),
            );
        }

        log_info(
            app_state,
            "auto_score:rule_executed",
            engine::outcome_to_json(&matched, &outcomes),
        );
    }

    if executed_any {
        // 有写入才需要同步远端并通知前端
        if let Err(e) = realtime_dual_write_sync(app_state).await {
            log_warn(app_state, "auto_score:sync_failed", json!({ "error": e }));
        }

        let _ = app_handle.emit(
            "ss:data-updated",
            json!({
                "category": "all",
                "source": "auto-score",
            }),
        );

        persist_rules(app_state).await;
    }

    // 规则刚执行完，下一轮不用等太久
    if executed_any {
        return MIN_TICK;
    }

    next_sleep
}

/// 把内存中的规则写回 settings。
///
/// 注意：只在同步取数的阶段持有 `app_state` 读锁，await 之前就放掉，
/// 免得在数据库 IO 期间把整个应用状态锁住。
async fn persist_rules(app_state: &Arc<RwLock<AppState>>) {
    let (db_conn, rules_json, settings_arc) = {
        let state_guard = app_state.read();
        let db_conn = state_guard.db.read().clone();
        let auto_score = state_guard.auto_score.read();
        let rules_json = auto_score.get_rules_json();
        let settings_arc = state_guard.settings.clone();
        (db_conn, rules_json, settings_arc)
    };

    let mut settings = settings_arc.write();

    if let Some(conn) = db_conn {
        settings.attach_db(Some(conn));
    }
    if let Err(e) = settings.initialize().await {
        log_warn(
            app_state,
            "auto_score:persist_init_failed",
            json!({ "error": e.to_string() }),
        );
        return;
    }

    if let Err(e) = settings
        .set_value(SettingsKey::AutoScoreRules, SettingsValue::Json(rules_json))
        .await
    {
        log_warn(
            app_state,
            "auto_score:persist_failed",
            json!({ "error": e.to_string() }),
        );
    }
}

fn log_info(app_state: &Arc<RwLock<AppState>>, message: &str, meta: serde_json::Value) {
    let state_guard = app_state.read();
    let logger = state_guard.logger.read();
    logger.info_with_meta(message, meta);
}

fn log_warn(app_state: &Arc<RwLock<AppState>>, message: &str, meta: serde_json::Value) {
    let state_guard = app_state.read();
    let logger = state_guard.logger.read();
    logger.warn_with_meta(message, meta);
}

/// 应用启动时加载已保存的规则，并启动调度器。
pub async fn initialize(app_handle: &AppHandle, app_state: &Arc<RwLock<AppState>>) {
    // 读取持久化的规则
    let rules_json = {
        let state_guard = app_state.read();
        let settings = state_guard.settings.read();
        settings.get_value(SettingsKey::AutoScoreRules)
    };

    if let SettingsValue::Json(json_value) = rules_json {
        let state_guard = app_state.read();
        let mut auto_score = state_guard.auto_score.write();
        auto_score.load_rules(json_value);
        let count = auto_score.get_rules().len();
        drop(auto_score);
        drop(state_guard);

        if count > 0 {
            log_info(
                app_state,
                "auto_score:rules_loaded",
                json!({ "count": count }),
            );
        }
    }

    spawn_scheduler(app_handle.clone(), app_state.clone());
}
