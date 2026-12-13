//! 自动加分引擎的单元测试。
//!
//! 覆盖触发器判定、AND/OR 组合、规则作用域限定，以及 serde 字段兼容性
//! （前端提交 `relation` / `reason`，必须能正确传到 Rust 侧）。

use crate::services::auto_score::engine::{
    combine_trigger_results, evaluate_rule, match_interval_trigger, match_tag_trigger,
};
use crate::services::auto_score::{AutoScoreAction, AutoScoreRule, AutoScoreTrigger};

fn student(
    id: i32,
    name: &str,
    tags: &[&str],
    last_score_time: Option<&str>,
) -> crate::services::auto_score::StudentSnapshot {
    crate::services::auto_score::StudentSnapshot {
        id,
        name: name.to_string(),
        tags: tags.iter().map(|t| t.to_string()).collect(),
        last_score_time: last_score_time.map(|t| t.to_string()),
    }
}

fn trigger(event: &str, value: Option<&str>, relation: Option<&str>) -> AutoScoreTrigger {
    AutoScoreTrigger {
        event: event.to_string(),
        value: value.map(|v| v.to_string()),
        relation: relation.map(|r| r.to_string()),
    }
}

fn rule(triggers: Vec<AutoScoreTrigger>, actions: Vec<AutoScoreAction>) -> AutoScoreRule {
    AutoScoreRule {
        id: 1,
        name: "测试规则".to_string(),
        enabled: true,
        student_names: Vec::new(),
        triggers,
        actions,
        last_executed: None,
        last_matched: None,
    }
}

fn action(event: &str, value: Option<&str>, reason: Option<&str>) -> AutoScoreAction {
    AutoScoreAction {
        event: event.to_string(),
        value: value.map(|v| v.to_string()),
        reason: reason.map(|r| r.to_string()),
    }
}

/// 生成 N 分钟前的时间戳（ISO8601）
fn minutes_ago(minutes: i64) -> String {
    (chrono::Utc::now() - chrono::Duration::minutes(minutes)).to_rfc3339()
}

#[test]
fn interval_trigger_matches_students_without_history() {
    // 从未加过分的学生应立即命中
    let students = vec![
        student(1, "甲", &[], None),
        student(2, "乙", &[], Some(&minutes_ago(1))),
    ];

    let matched = match_interval_trigger(&students, Some("30"));
    assert!(matched.contains(&1), "无加分记录的学生应命中");
    assert!(!matched.contains(&2), "刚加过分的学生不应命中");
}

#[test]
fn interval_trigger_respects_threshold() {
    let students = vec![student(1, "甲", &[], Some(&minutes_ago(45)))];

    // 30 分钟阈值：45 分钟前加过分，应命中
    assert!(match_interval_trigger(&students, Some("30")).contains(&1));
    // 60 分钟阈值：45 分钟前加过分，不应命中
    assert!(!match_interval_trigger(&students, Some("60")).contains(&1));
}

#[test]
fn interval_trigger_rejects_invalid_minutes() {
    let students = vec![student(1, "甲", &[], None)];
    assert!(match_interval_trigger(&students, Some("0")).is_empty());
    assert!(match_interval_trigger(&students, Some("-5")).is_empty());
    assert!(match_interval_trigger(&students, Some("abc")).is_empty());
}

#[test]
fn interval_trigger_defaults_to_30_minutes() {
    let students = vec![student(1, "甲", &[], Some(&minutes_ago(10)))];
    // 默认 30 分钟：10 分钟前加过分，不命中
    assert!(!match_interval_trigger(&students, None).contains(&1));
}

#[test]
fn tag_trigger_matches_any_of_comma_separated_tags() {
    let students = vec![
        student(1, "甲", &["优秀学生"], None),
        student(2, "乙", &["班长"], None),
        student(3, "丙", &["普通"], None),
    ];

    let matched = match_tag_trigger(&students, Some("优秀学生, 班长"));
    assert!(matched.contains(&1));
    assert!(matched.contains(&2));
    assert!(!matched.contains(&3), "不匹配的标签不应命中");
}

#[test]
fn tag_trigger_trims_whitespace_and_ignores_empty() {
    let students = vec![student(1, "甲", &["优秀学生"], None)];
    assert!(match_tag_trigger(&students, Some(" 优秀学生 , ")).contains(&1));
    assert!(match_tag_trigger(&students, Some("")).is_empty());
    assert!(match_tag_trigger(&students, None).is_empty());
}

#[test]
fn combine_and_takes_intersection() {
    let a = trigger("interval_time_passed", Some("30"), Some("AND"));
    let b = trigger("student_has_tag", Some("优秀学生"), Some("AND"));
    let set_a: std::collections::HashSet<i32> = [1, 2, 3].into_iter().collect();
    let set_b: std::collections::HashSet<i32> = [2, 3, 4].into_iter().collect();

    let combined = combine_trigger_results(&[(Some(&a), set_a), (Some(&b), set_b)]);
    assert_eq!(combined, [2, 3].into_iter().collect());
}

#[test]
fn combine_or_takes_union() {
    let a = trigger("interval_time_passed", Some("30"), Some("OR"));
    let b = trigger("student_has_tag", Some("优秀学生"), Some("OR"));
    let set_a: std::collections::HashSet<i32> = [1, 2].into_iter().collect();
    let set_b: std::collections::HashSet<i32> = [3, 4].into_iter().collect();

    let combined = combine_trigger_results(&[(Some(&a), set_a), (Some(&b), set_b)]);
    assert_eq!(combined, [1, 2, 3, 4].into_iter().collect());
}

#[test]
fn combine_mixed_relations() {
    // 第一个 AND，第二个 OR：先取交集再并入
    let a = trigger("interval_time_passed", Some("30"), Some("AND"));
    let b = trigger("student_has_tag", Some("优秀学生"), Some("OR"));
    let set_a: std::collections::HashSet<i32> = [1, 2].into_iter().collect();
    let set_b: std::collections::HashSet<i32> = [2, 3].into_iter().collect();

    let combined = combine_trigger_results(&[(Some(&a), set_a), (Some(&b), set_b)]);
    assert_eq!(combined, [1, 2, 3].into_iter().collect());
}

#[test]
fn evaluate_rule_skips_disabled_and_empty() {
    let students = vec![student(1, "甲", &[], None)];

    let mut disabled = rule(
        vec![trigger("interval_time_passed", Some("30"), None)],
        vec![action("add_score", Some("5"), None)],
    );
    disabled.enabled = false;
    assert!(evaluate_rule(&disabled, &students).is_none());

    let no_trigger = rule(vec![], vec![action("add_score", Some("5"), None)]);
    assert!(evaluate_rule(&no_trigger, &students).is_none());
}

#[test]
fn evaluate_rule_ignores_unknown_trigger_events() {
    let students = vec![student(1, "甲", &[], None)];
    let unknown = rule(
        vec![trigger("not_a_real_event", Some("x"), None)],
        vec![action("add_score", Some("5"), None)],
    );
    assert!(evaluate_rule(&unknown, &students).is_none());
}

#[test]
fn evaluate_rule_returns_matched_students() {
    let students = vec![
        student(1, "甲", &["优秀学生"], None),
        student(2, "乙", &[], Some(&minutes_ago(1))),
    ];

    let r = rule(
        vec![
            trigger("interval_time_passed", Some("30"), Some("AND")),
            trigger("student_has_tag", Some("优秀学生"), Some("AND")),
        ],
        vec![action("add_score", Some("5"), Some("自动加分"))],
    );

    let matched = evaluate_rule(&r, &students).expect("应命中甲");
    assert_eq!(matched.matched_students.len(), 1);
    assert_eq!(matched.matched_students[0].name, "甲");
}

#[test]
fn serde_accepts_relation_and_reason_from_frontend() {
    // 前端提交的结构：trigger 带 relation，action 带 reason
    let json = serde_json::json!({
        "id": 1,
        "name": "每日签到",
        "enabled": true,
        "studentNames": ["甲"],
        "triggers": [
            { "event": "interval_time_passed", "value": "1440", "relation": "AND" },
            { "event": "student_has_tag", "value": "签到", "relation": "OR" }
        ],
        "actions": [
            { "event": "add_score", "value": "5", "reason": "每日签到奖励" }
        ],
        "lastExecuted": null
    });

    let parsed: AutoScoreRule = serde_json::from_value(json).expect("应能解析前端提交的结构");
    assert_eq!(parsed.triggers.len(), 2);
    assert_eq!(parsed.triggers[0].relation.as_deref(), Some("AND"));
    assert_eq!(parsed.triggers[1].relation.as_deref(), Some("OR"));
    assert_eq!(parsed.actions[0].reason.as_deref(), Some("每日签到奖励"));
    assert_eq!(parsed.student_names, vec!["甲".to_string()]);
}

#[test]
fn serde_works_without_relation_and_reason() {
    // 旧数据没有这两个字段，应该用默认值而不是报错
    let json = serde_json::json!({
        "id": 1,
        "name": "旧规则",
        "enabled": true,
        "studentNames": [],
        "triggers": [{ "event": "interval_time_passed", "value": "60" }],
        "actions": [{ "event": "add_score", "value": "1" }],
        "lastExecuted": null
    });

    let parsed: AutoScoreRule = serde_json::from_value(json).expect("应能解析旧结构");
    assert!(parsed.triggers[0].relation.is_none());
    assert!(parsed.actions[0].reason.is_none());
}

#[test]
fn matched_signature_is_order_independent() {
    let a = vec![student(1, "乙", &[], None), student(2, "甲", &[], None)];
    let b = vec![student(2, "甲", &[], None), student(1, "乙", &[], None)];
    assert_eq!(
        crate::services::auto_score::engine::matched_signature(&a),
        crate::services::auto_score::engine::matched_signature(&b)
    );
}

#[test]
fn has_interval_trigger_distinguishes_rule_types() {
    use crate::services::auto_score::engine::has_interval_trigger;

    let tag_only = rule(
        vec![trigger("student_has_tag", Some("优秀学生"), None)],
        vec![action("add_score", Some("5"), None)],
    );
    assert!(!has_interval_trigger(&tag_only));

    let with_interval = rule(
        vec![
            trigger("interval_time_passed", Some("30"), None),
            trigger("student_has_tag", Some("优秀学生"), None),
        ],
        vec![action("add_score", Some("5"), None)],
    );
    assert!(has_interval_trigger(&with_interval));
}

#[test]
fn serde_keeps_last_matched_across_round_trip() {
    let mut original = rule(
        vec![trigger("student_has_tag", Some("优秀学生"), None)],
        vec![action("add_score", Some("5"), None)],
    );
    original.last_matched = Some("甲,乙".to_string());

    let json = serde_json::to_value(&original).expect("应能序列化");
    assert_eq!(json["lastMatched"], "甲,乙");

    let parsed: AutoScoreRule = serde_json::from_value(json).expect("应能反序列化");
    assert_eq!(parsed.last_matched.as_deref(), Some("甲,乙"));
}

#[test]
fn serde_defaults_last_matched_for_old_data() {
    let json = serde_json::json!({
        "id": 1,
        "name": "旧规则",
        "enabled": true,
        "studentNames": [],
        "triggers": [{ "event": "student_has_tag", "value": "优秀学生" }],
        "actions": [],
        "lastExecuted": null
    });

    let parsed: AutoScoreRule = serde_json::from_value(json).expect("应能解析旧结构");
    assert!(parsed.last_matched.is_none());
}

#[test]
fn serde_round_trips_rule_for_persistence() {
    let original = rule(
        vec![trigger("student_has_tag", Some("优秀学生"), Some("OR"))],
        vec![action("add_tag", Some("三好学生"), Some("自动授标"))],
    );

    let json = serde_json::to_value(&original).expect("应能序列化");
    let parsed: AutoScoreRule = serde_json::from_value(json).expect("应能反序列化");

    assert_eq!(parsed.triggers[0].relation.as_deref(), Some("OR"));
    assert_eq!(parsed.actions[0].reason.as_deref(), Some("自动授标"));
    assert_eq!(parsed.actions[0].value.as_deref(), Some("三好学生"));
}
