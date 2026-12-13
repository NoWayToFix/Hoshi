//! 自动加分引擎：触发器判定与动作执行。
//!
//! 这里是 Rust 侧的执行核心，对应前端 `src/shared/autoScore/` 曾经的 TS 实现
//! （该目录已在本引擎落地后删除）。
//!
//! 触发器
//! - `interval_time_passed`：距上次加分（或建号）超过 N 分钟
//! - `student_has_tag`：学生带有指定标签（逗号分隔，命中任一即可）
//!
//! 多个触发器按 `relation` 组合：`AND` 取交集，`OR` 取并集。第一个触发器的
//! `relation` 视为与「恒真集合」的组合，因此只有第一个是 `OR` 时结果为其并集。
//!
//! 动作
//! - `add_score`：加分，`value` 是分值，`reason` 是加分理由
//! - `add_tag`：加标签，`value` 是标签名（不存在则自动创建）

use sea_orm::entity::prelude::*;
use sea_orm::{
    ActiveModelTrait, ActiveValue::NotSet, FromQueryResult, QuerySelect, Set, TransactionTrait,
};
use serde_json::json;
use std::collections::HashSet;
use uuid::Uuid;

use crate::db::entities::{score_events, student_tags, students, tags};
use crate::services::auto_score::{AutoScoreAction, AutoScoreRule, AutoScoreTrigger};

/// 参与判定的学生快照。
#[derive(Debug, Clone)]
pub struct StudentSnapshot {
    pub id: i32,
    pub name: String,
    /// 标签名列表
    pub tags: Vec<String>,
    /// 最近一次加分时间（ISO8601）。None 表示从未加分
    pub last_score_time: Option<String>,
}

/// 一次规则判定的结果。
#[derive(Debug, Clone)]
pub struct RuleMatch {
    pub rule_id: i32,
    pub rule_name: String,
    pub matched_students: Vec<StudentSnapshot>,
}

/// 动作执行的结果摘要。
#[derive(Debug, Clone, Default)]
pub struct ActionOutcome {
    /// 实际产生写入的学生数
    pub affected: usize,
    /// 执行过程中的错误（不影响其他动作继续执行）
    pub errors: Vec<String>,
}

/// 触发器之间的关系。
fn is_or(trigger: &AutoScoreTrigger) -> bool {
    trigger
        .relation
        .as_deref()
        .map(|r| r.eq_ignore_ascii_case("OR"))
        .unwrap_or(false)
}

/// `interval_time_passed`：距上次加分超过 N 分钟即命中。
///
/// 从未加过分的学生视为「距上次加分已过无穷久」，直接命中。
///
/// `value` 为 `None`（没填）时用默认 30 分钟；填了但解析不出正整数时，
/// 视为无效配置，不命中任何学生（与前端旧实现的行为一致）。
pub fn match_interval_trigger(students: &[StudentSnapshot], value: Option<&str>) -> HashSet<i32> {
    let minutes: i64 = match value {
        None => 30,
        Some(raw) => match raw.trim().parse::<i64>() {
            Ok(m) if m > 0 => m,
            _ => return HashSet::new(),
        },
    };

    let interval_ms = minutes * 60 * 1000;
    let now = chrono::Utc::now();
    let mut matched = HashSet::new();

    for student in students {
        let Some(last_str) = student.last_score_time.as_deref() else {
            matched.insert(student.id);
            continue;
        };

        let Ok(last) = chrono::DateTime::parse_from_rfc3339(last_str) else {
            // 时间戳无法解析时按「从未加分」处理，避免规则被永久卡住
            matched.insert(student.id);
            continue;
        };

        let elapsed_ms = now
            .signed_duration_since(last.with_timezone(&chrono::Utc))
            .num_milliseconds();
        if elapsed_ms >= interval_ms {
            matched.insert(student.id);
        }
    }

    matched
}

/// `student_has_tag`：学生带有指定标签（逗号分隔，命中任一即可）。
pub fn match_tag_trigger(students: &[StudentSnapshot], value: Option<&str>) -> HashSet<i32> {
    let required: Vec<&str> = value
        .map(|v| {
            v.split(',')
                .map(|t| t.trim())
                .filter(|t| !t.is_empty())
                .collect()
        })
        .unwrap_or_default();

    if required.is_empty() {
        return HashSet::new();
    }

    students
        .iter()
        .filter(|student| {
            required
                .iter()
                .any(|tag| student.tags.iter().any(|st| st == tag))
        })
        .map(|student| student.id)
        .collect()
}

/// 计算单个触发器命中的学生 id 集合。
fn match_trigger(trigger: &AutoScoreTrigger, students: &[StudentSnapshot]) -> Option<HashSet<i32>> {
    match trigger.event.as_str() {
        "interval_time_passed" => Some(match_interval_trigger(students, trigger.value.as_deref())),
        "student_has_tag" => Some(match_tag_trigger(students, trigger.value.as_deref())),
        // 未知事件：跳过该触发器
        _ => None,
    }
}

/// 按 `relation` 组合多个触发器的命中集合。
///
/// `AND` 取交集，`OR` 取并集。第一个触发器的 `relation` 决定整体组合方式，
/// 后续每个触发器用自己的 `relation` 与已有结果组合。
pub fn combine_trigger_results(
    results: &[(Option<&AutoScoreTrigger>, HashSet<i32>)],
) -> HashSet<i32> {
    let mut iter = results.iter();
    let Some((first_trigger, first_set)) = iter.next() else {
        return HashSet::new();
    };

    let mut combined = if first_trigger.map(is_or).unwrap_or(false) {
        first_set.clone()
    } else {
        first_set.clone()
    };

    for (trigger, set) in iter {
        if trigger.map(is_or).unwrap_or(false) {
            combined.extend(set.iter().copied());
        } else {
            combined = combined.intersection(set).copied().collect();
        }
    }

    combined
}

/// 判定一条规则，命中则返回匹配的学生列表。
pub fn evaluate_rule(rule: &AutoScoreRule, students: &[StudentSnapshot]) -> Option<RuleMatch> {
    if !rule.enabled || rule.triggers.is_empty() {
        return None;
    }

    let mut results: Vec<(Option<&AutoScoreTrigger>, HashSet<i32>)> = Vec::new();
    for trigger in &rule.triggers {
        let Some(matched) = match_trigger(trigger, students) else {
            continue;
        };
        results.push((Some(trigger), matched));
    }

    if results.is_empty() {
        return None;
    }

    let combined = combine_trigger_results(&results);
    if combined.is_empty() {
        return None;
    }

    let matched_students: Vec<StudentSnapshot> = students
        .iter()
        .filter(|s| combined.contains(&s.id))
        .cloned()
        .collect();

    if matched_students.is_empty() {
        return None;
    }

    Some(RuleMatch {
        rule_id: rule.id,
        rule_name: rule.name.clone(),
        matched_students,
    })
}

/// 从数据库加载参与判定的学生快照（含标签与最近加分时间）。
pub async fn load_student_snapshots(
    conn: &sea_orm::DatabaseConnection,
) -> Result<Vec<StudentSnapshot>, String> {
    let student_rows = students::Entity::find()
        .all(conn)
        .await
        .map_err(|e| e.to_string())?;

    // 一次性取回所有「学生-标签」关系，避免逐个学生查询
    let link_rows = student_tags::Entity::find()
        .all(conn)
        .await
        .map_err(|e| e.to_string())?;
    let tag_rows = tags::Entity::find()
        .all(conn)
        .await
        .map_err(|e| e.to_string())?;

    let tag_name_by_id: std::collections::HashMap<i32, String> =
        tag_rows.into_iter().map(|t| (t.id, t.name)).collect();

    let mut tags_by_student: std::collections::HashMap<i32, Vec<String>> =
        std::collections::HashMap::new();
    for link in link_rows {
        if let Some(name) = tag_name_by_id.get(&link.tag_id) {
            tags_by_student
                .entry(link.student_id)
                .or_default()
                .push(name.clone());
        }
    }

    // 最近一次加分时间：按学生名取 score_events 的最大 event_time。
    // 用 SQL 聚合而不是把整张事件表拉进内存 —— 调度器每轮都会调这里。
    let last_score_by_name: std::collections::HashMap<String, String> =
        load_last_score_times(conn).await?;

    Ok(student_rows
        .into_iter()
        .map(|student| {
            let name = student.name.clone();
            StudentSnapshot {
                id: student.id,
                name,
                tags: tags_by_student.remove(&student.id).unwrap_or_default(),
                last_score_time: last_score_by_name.get(&student.name).cloned(),
            }
        })
        .collect())
}

/// 查每个学生最近一次加分的时间。
///
/// 走 SQL 聚合（`GROUP BY`），避免把整张 `score_events` 表读进内存 ——
/// 调度器每轮都会调这个函数。
async fn load_last_score_times(
    conn: &sea_orm::DatabaseConnection,
) -> Result<std::collections::HashMap<String, String>, String> {
    #[derive(FromQueryResult)]
    struct LastScoreRow {
        student_name: String,
        last_time: String,
    }

    let rows = score_events::Entity::find()
        .select_only()
        .column(score_events::Column::StudentName)
        .column_as(score_events::Column::EventTime.max(), "last_time")
        .group_by(score_events::Column::StudentName)
        .into_model::<LastScoreRow>()
        .all(conn)
        .await
        .map_err(|e| e.to_string())?;

    Ok(rows
        .into_iter()
        .map(|r| (r.student_name, r.last_time))
        .collect())
}

/// 给单个学生加分。
///
/// 与 `event_create` 命令保持一致：写 score_events、更新 students 分数与积分点。
pub async fn apply_add_score(
    conn: &sea_orm::DatabaseConnection,
    student_name: &str,
    delta: i32,
    reason: &str,
) -> Result<(), String> {
    let student = students::Entity::find()
        .filter(students::Column::Name.eq(student_name))
        .one(conn)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("Student not found: {}", student_name))?;

    let val_prev = student.score;
    let val_curr = val_prev + delta;
    let reward_curr = student.reward_points + delta;
    let now = chrono::Utc::now()
        .format("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string();

    let txn = conn.begin().await.map_err(|e| e.to_string())?;

    score_events::ActiveModel {
        id: NotSet,
        uuid: Set(Uuid::new_v4().to_string()),
        student_name: Set(student_name.to_string()),
        reason_content: Set(reason.trim().to_string()),
        delta: Set(delta),
        val_prev: Set(val_prev),
        val_curr: Set(val_curr),
        event_time: Set(now.clone()),
        settlement_id: Set(None),
    }
    .insert(&txn)
    .await
    .map_err(|e| e.to_string())?;

    let mut active: students::ActiveModel = student.into();
    active.score = Set(val_curr);
    active.reward_points = Set(reward_curr);
    active.updated_at = Set(now);
    active.update(&txn).await.map_err(|e| e.to_string())?;

    txn.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}

/// 给单个学生加标签（标签不存在则创建，重复则跳过）。
pub async fn apply_add_tag(
    conn: &sea_orm::DatabaseConnection,
    student_id: i32,
    tag_name: &str,
) -> Result<bool, String> {
    let tag_name = tag_name.trim();
    if tag_name.is_empty() {
        return Ok(false);
    }

    let tag = match tags::Entity::find()
        .filter(tags::Column::Name.eq(tag_name))
        .one(conn)
        .await
        .map_err(|e| e.to_string())?
    {
        Some(tag) => tag,
        None => tags::ActiveModel {
            id: NotSet,
            name: Set(tag_name.to_string()),
            created_at: Set(chrono::Utc::now()
                .format("%Y-%m-%dT%H:%M:%S%.3fZ")
                .to_string()),
            updated_at: Set(chrono::Utc::now()
                .format("%Y-%m-%dT%H:%M:%S%.3fZ")
                .to_string()),
        }
        .insert(conn)
        .await
        .map_err(|e| e.to_string())?,
    };

    let existing = student_tags::Entity::find()
        .filter(student_tags::Column::StudentId.eq(student_id))
        .filter(student_tags::Column::TagId.eq(tag.id))
        .one(conn)
        .await
        .map_err(|e| e.to_string())?;

    if existing.is_some() {
        return Ok(false);
    }

    student_tags::ActiveModel {
        id: NotSet,
        student_id: Set(student_id),
        tag_id: Set(tag.id),
        created_at: Set(chrono::Utc::now()
            .format("%Y-%m-%dT%H:%M:%S%.3fZ")
            .to_string()),
    }
    .insert(conn)
    .await
    .map_err(|e| e.to_string())?;

    Ok(true)
}

/// 执行单个动作。
pub async fn execute_action(
    conn: &sea_orm::DatabaseConnection,
    action: &AutoScoreAction,
    matched: &[StudentSnapshot],
    rule_name: &str,
) -> ActionOutcome {
    let mut outcome = ActionOutcome::default();

    match action.event.as_str() {
        "add_score" => {
            let delta = action
                .value
                .as_deref()
                .and_then(|v| v.trim().parse::<i32>().ok())
                .unwrap_or(0);
            let reason = action
                .reason
                .as_deref()
                .map(|r| r.trim().to_string())
                .filter(|r| !r.is_empty())
                .unwrap_or_else(|| format!("自动化加分 - {}", rule_name));

            for student in matched {
                match apply_add_score(conn, &student.name, delta, &reason).await {
                    Ok(()) => outcome.affected += 1,
                    Err(e) => outcome.errors.push(format!("{}: {}", student.name, e)),
                }
            }
        }
        "add_tag" => {
            let Some(tag_name) = action.value.as_deref().map(|v| v.trim()) else {
                return outcome;
            };
            if tag_name.is_empty() {
                return outcome;
            }

            for student in matched {
                match apply_add_tag(conn, student.id, tag_name).await {
                    Ok(true) => outcome.affected += 1,
                    Ok(false) => {}
                    Err(e) => outcome.errors.push(format!("{}: {}", student.name, e)),
                }
            }
        }
        other => {
            outcome.errors.push(format!("未知动作事件: {}", other));
        }
    }

    outcome
}

/// 命中学生集合的稳定签名（学生名排序后拼接）。
///
/// 用来判断「这次命中的人跟上次是不是同一批」。
pub fn matched_signature(students: &[StudentSnapshot]) -> String {
    let mut names: Vec<&str> = students.iter().map(|s| s.name.as_str()).collect();
    names.sort_unstable();
    names.join(",")
}

/// 一条规则是否含时间型触发器。
pub fn has_interval_trigger(rule: &AutoScoreRule) -> bool {
    rule.triggers
        .iter()
        .any(|t| t.event == "interval_time_passed")
}

/// 一条规则的完整执行：判定 + 动作。
///
/// 纯 `student_has_tag` 的规则会去重：命中集合与上次完全相同时跳过，
/// 避免标签还在就反复触发。带 `interval_time_passed` 的规则由时间条件节流，
/// 不做这个去重（时间到了就该再执行一次）。
pub async fn run_rule(
    conn: &sea_orm::DatabaseConnection,
    rule: &AutoScoreRule,
    snapshots: &[StudentSnapshot],
) -> Option<(RuleMatch, Vec<ActionOutcome>)> {
    // 规则限定了学生范围时，只在这些学生里判定
    let scoped: Vec<StudentSnapshot> = if rule.student_names.is_empty() {
        snapshots.to_vec()
    } else {
        snapshots
            .iter()
            .filter(|s| rule.student_names.iter().any(|n| n == &s.name))
            .cloned()
            .collect()
    };

    let matched = evaluate_rule(rule, &scoped)?;

    // 纯标签规则：命中的人跟上次一样就跳过
    if !has_interval_trigger(rule) {
        let signature = matched_signature(&matched.matched_students);
        if rule.last_matched.as_deref() == Some(signature.as_str()) {
            return None;
        }
    }

    let mut outcomes = Vec::new();
    for action in &rule.actions {
        outcomes.push(execute_action(conn, action, &matched.matched_students, &rule.name).await);
    }

    Some((matched, outcomes))
}

/// 把执行结果整理成日志用的 JSON。
pub fn outcome_to_json(matched: &RuleMatch, outcomes: &[ActionOutcome]) -> serde_json::Value {
    let total_affected: usize = outcomes.iter().map(|o| o.affected).sum();
    let errors: Vec<&String> = outcomes.iter().flat_map(|o| o.errors.iter()).collect();

    json!({
        "rule_id": matched.rule_id,
        "rule_name": matched.rule_name,
        "matched_students": matched.matched_students.iter().map(|s| &s.name).collect::<Vec<_>>(),
        "affected": total_affected,
        "errors": errors,
    })
}
