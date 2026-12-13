//! 自动加分引擎的集成测试：用真实的内存 SQLite 数据库跑一遍完整链路。
//!
//! 覆盖 `load_student_snapshots` / `apply_add_score` / `apply_add_tag` / `run_rule`，
//! 验证动作真的写库，而不只是逻辑上算对。

use sea_orm::entity::prelude::*;
use sea_orm::{ActiveModelTrait, ActiveValue::NotSet, QueryOrder, Set};

use crate::db::connection::DatabaseType;
use crate::db::entities::{score_events, student_tags, students, tags};
use crate::db::migration::run_migration;
use crate::services::auto_score::engine;
use crate::services::auto_score::{AutoScoreAction, AutoScoreRule, AutoScoreTrigger};

/// 建一个带完整表结构的内存库。
async fn setup_db() -> sea_orm::DatabaseConnection {
    let conn = sea_orm::Database::connect("sqlite::memory:")
        .await
        .expect("应能连上内存 SQLite");
    run_migration(&conn, DatabaseType::SQLite)
        .await
        .expect("应能建表");
    conn
}

async fn insert_student(conn: &sea_orm::DatabaseConnection, name: &str) -> i32 {
    let now = chrono::Utc::now()
        .format("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string();
    students::ActiveModel {
        id: NotSet,
        name: Set(name.to_string()),
        score: Set(0),
        reward_points: Set(0),
        tags: Set(String::new()),
        extra_json: Set(None),
        created_at: Set(now.clone()),
        updated_at: Set(now),
    }
    .insert(conn)
    .await
    .expect("应能插入学生")
    .id
}

async fn insert_tag(conn: &sea_orm::DatabaseConnection, name: &str) -> i32 {
    let now = chrono::Utc::now()
        .format("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string();
    tags::ActiveModel {
        id: NotSet,
        name: Set(name.to_string()),
        created_at: Set(now.clone()),
        updated_at: Set(now),
    }
    .insert(conn)
    .await
    .expect("应能插入标签")
    .id
}

async fn link_tag(conn: &sea_orm::DatabaseConnection, student_id: i32, tag_id: i32) {
    student_tags::ActiveModel {
        id: NotSet,
        student_id: Set(student_id),
        tag_id: Set(tag_id),
        created_at: Set(chrono::Utc::now()
            .format("%Y-%m-%dT%H:%M:%S%.3fZ")
            .to_string()),
    }
    .insert(conn)
    .await
    .expect("应能关联标签");
}

fn trigger(event: &str, value: Option<&str>, relation: Option<&str>) -> AutoScoreTrigger {
    AutoScoreTrigger {
        event: event.to_string(),
        value: value.map(|v| v.to_string()),
        relation: relation.map(|r| r.to_string()),
    }
}

fn action(event: &str, value: Option<&str>, reason: Option<&str>) -> AutoScoreAction {
    AutoScoreAction {
        event: event.to_string(),
        value: value.map(|v| v.to_string()),
        reason: reason.map(|r| r.to_string()),
    }
}

#[tokio::test]
async fn load_snapshots_reads_students_tags_and_last_score() {
    let conn = setup_db().await;
    let student_id = insert_student(&conn, "甲").await;
    let tag_id = insert_tag(&conn, "优秀学生").await;
    link_tag(&conn, student_id, tag_id).await;

    // 给「乙」加一次分，作为「最近加分时间」的来源
    let _ = insert_student(&conn, "乙").await;
    engine::apply_add_score(&conn, "乙", 5, "初始加分")
        .await
        .expect("应能加分");

    let snapshots = engine::load_student_snapshots(&conn)
        .await
        .expect("应能加载快照");

    let jia = snapshots.iter().find(|s| s.name == "甲").expect("应有甲");
    assert_eq!(jia.tags, vec!["优秀学生".to_string()]);
    assert!(jia.last_score_time.is_none(), "甲没加过分，应为 None");

    let yi = snapshots.iter().find(|s| s.name == "乙").expect("应有乙");
    assert!(yi.tags.is_empty());
    assert!(yi.last_score_time.is_some(), "乙加过分，应有时间戳");
}

#[tokio::test]
async fn load_snapshots_picks_latest_event_time_per_student() {
    let conn = setup_db().await;
    insert_student(&conn, "甲").await;

    // 同一个学生有多次加分，最后一次的时间应被选中
    engine::apply_add_score(&conn, "甲", 1, "第一次")
        .await
        .expect("应能加分");
    engine::apply_add_score(&conn, "甲", 1, "第二次")
        .await
        .expect("应能加分");

    let snapshots = engine::load_student_snapshots(&conn)
        .await
        .expect("应能加载快照");
    let jia = snapshots.iter().find(|s| s.name == "甲").expect("应有甲");

    let last = jia.last_score_time.as_deref().expect("应有时间戳");
    // 直接比对库里的最大 event_time
    let max_time = score_events::Entity::find()
        .order_by_desc(score_events::Column::EventTime)
        .one(&conn)
        .await
        .expect("应能查事件")
        .expect("应有事件")
        .event_time;
    assert_eq!(last, max_time, "应取最近一次加分时间");
}

#[tokio::test]
async fn load_snapshots_handles_students_without_events() {
    let conn = setup_db().await;
    insert_student(&conn, "从未加分").await;

    let snapshots = engine::load_student_snapshots(&conn)
        .await
        .expect("应能加载快照");
    let s = snapshots
        .iter()
        .find(|s| s.name == "从未加分")
        .expect("应有该学生");
    assert!(s.last_score_time.is_none(), "没加过分应为 None");
}

#[tokio::test]
async fn apply_add_score_writes_event_and_updates_student() {
    let conn = setup_db().await;
    insert_student(&conn, "甲").await;

    engine::apply_add_score(&conn, "甲", 7, "自动加分奖励")
        .await
        .expect("应能加分");

    // score_events 应该有记录，理由正确
    let events = score_events::Entity::find()
        .all(&conn)
        .await
        .expect("应能查事件");
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].delta, 7);
    assert_eq!(events[0].reason_content, "自动加分奖励");
    assert_eq!(events[0].val_prev, 0);
    assert_eq!(events[0].val_curr, 7);

    // students 的分数和积分点都应该更新
    let student = students::Entity::find()
        .filter(students::Column::Name.eq("甲"))
        .one(&conn)
        .await
        .expect("应能查学生")
        .expect("学生应存在");
    assert_eq!(student.score, 7);
    assert_eq!(student.reward_points, 7);

    // 再加一次，分数应该累加
    engine::apply_add_score(&conn, "甲", 3, "第二次")
        .await
        .expect("应能再次加分");
    let student = students::Entity::find()
        .filter(students::Column::Name.eq("甲"))
        .one(&conn)
        .await
        .expect("应能查学生")
        .expect("学生应存在");
    assert_eq!(student.score, 10);
    assert_eq!(student.reward_points, 10);
}

#[tokio::test]
async fn apply_add_score_fails_for_unknown_student() {
    let conn = setup_db().await;
    let result = engine::apply_add_score(&conn, "查无此人", 5, "理由").await;
    assert!(result.is_err(), "不存在的学生应报错");
}

#[tokio::test]
async fn apply_add_tag_creates_tag_and_is_idempotent() {
    let conn = setup_db().await;
    let student_id = insert_student(&conn, "甲").await;

    // 标签不存在，应自动创建并关联
    let created = engine::apply_add_tag(&conn, student_id, "三好学生")
        .await
        .expect("应能加标签");
    assert!(created, "首次加标签应返回 true");

    // 重复加应跳过
    let again = engine::apply_add_tag(&conn, student_id, "三好学生")
        .await
        .expect("应能再次加标签");
    assert!(!again, "重复加标签应返回 false");

    // 「三好学生」应该只关联到该学生一次
    let tag = tags::Entity::find()
        .filter(tags::Column::Name.eq("三好学生"))
        .one(&conn)
        .await
        .expect("应能查标签")
        .expect("「三好学生」应存在");
    let links = student_tags::Entity::find()
        .filter(student_tags::Column::TagId.eq(tag.id))
        .all(&conn)
        .await
        .expect("应能查关联");
    assert_eq!(links.len(), 1, "不应产生重复关联");
    assert_eq!(links[0].student_id, student_id);

    // 库里只能有一个「三好学生」标签
    let same_name = tags::Entity::find()
        .filter(tags::Column::Name.eq("三好学生"))
        .all(&conn)
        .await
        .expect("应能查标签");
    assert_eq!(same_name.len(), 1, "不应重复创建同名标签");
}

#[tokio::test]
async fn apply_add_tag_ignores_empty_name() {
    let conn = setup_db().await;
    let student_id = insert_student(&conn, "甲").await;
    let result = engine::apply_add_tag(&conn, student_id, "   ")
        .await
        .expect("空标签名不应报错");
    assert!(!result, "空标签名应返回 false");
}

#[tokio::test]
async fn run_rule_adds_score_to_matching_students() {
    let conn = setup_db().await;
    let tagged_id = insert_student(&conn, "甲").await;
    insert_student(&conn, "乙").await;
    let tag_id = insert_tag(&conn, "优秀学生").await;
    link_tag(&conn, tagged_id, tag_id).await;

    let snapshots = engine::load_student_snapshots(&conn)
        .await
        .expect("应能加载快照");

    let rule = AutoScoreRule {
        id: 1,
        name: "优秀学生加分".to_string(),
        enabled: true,
        student_names: Vec::new(),
        triggers: vec![trigger("student_has_tag", Some("优秀学生"), None)],
        actions: vec![action("add_score", Some("5"), Some("优秀奖励"))],
        last_executed: None,
        last_matched: None,
    };

    let (matched, outcomes) = engine::run_rule(&conn, &rule, &snapshots)
        .await
        .expect("应命中");

    assert_eq!(matched.matched_students.len(), 1);
    assert_eq!(matched.matched_students[0].name, "甲");
    assert_eq!(outcomes[0].affected, 1);
    assert!(outcomes[0].errors.is_empty());

    // 甲被加了 5 分，乙没动
    let jia = students::Entity::find()
        .filter(students::Column::Name.eq("甲"))
        .one(&conn)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(jia.score, 5);

    let yi = students::Entity::find()
        .filter(students::Column::Name.eq("乙"))
        .one(&conn)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(yi.score, 0);
}

#[tokio::test]
async fn run_rule_respects_student_scope() {
    let conn = setup_db().await;
    let tagged_id = insert_student(&conn, "甲").await;
    insert_student(&conn, "乙").await;
    let tag_id = insert_tag(&conn, "优秀学生").await;
    link_tag(&conn, tagged_id, tag_id).await;

    let snapshots = engine::load_student_snapshots(&conn)
        .await
        .expect("应能加载快照");

    // 规则限定只对「乙」生效，但乙没有标签，所以不该命中
    let rule = AutoScoreRule {
        id: 1,
        name: "限定学生".to_string(),
        enabled: true,
        student_names: vec!["乙".to_string()],
        triggers: vec![trigger("student_has_tag", Some("优秀学生"), None)],
        actions: vec![action("add_score", Some("5"), None)],
        last_executed: None,
        last_matched: None,
    };

    assert!(
        engine::run_rule(&conn, &rule, &snapshots).await.is_none(),
        "限定范围外的学生不该命中"
    );
}

#[tokio::test]
async fn run_rule_dedupes_pure_tag_rules() {
    let conn = setup_db().await;
    let tagged_id = insert_student(&conn, "甲").await;
    let tag_id = insert_tag(&conn, "优秀学生").await;
    link_tag(&conn, tagged_id, tag_id).await;

    let snapshots = engine::load_student_snapshots(&conn)
        .await
        .expect("应能加载快照");

    let mut rule = AutoScoreRule {
        id: 1,
        name: "纯标签规则".to_string(),
        enabled: true,
        student_names: Vec::new(),
        triggers: vec![trigger("student_has_tag", Some("优秀学生"), None)],
        actions: vec![action("add_score", Some("5"), None)],
        last_executed: None,
        last_matched: None,
    };

    // 第一次应执行
    assert!(
        engine::run_rule(&conn, &rule, &snapshots).await.is_some(),
        "首次应执行"
    );

    // 记录上次的命中签名后，第二次应跳过
    rule.last_matched = Some(engine::matched_signature(
        &snapshots
            .iter()
            .filter(|s| s.name == "甲")
            .cloned()
            .collect::<Vec<_>>(),
    ));
    assert!(
        engine::run_rule(&conn, &rule, &snapshots).await.is_none(),
        "命中集合没变时纯标签规则应跳过"
    );

    // 命中集合变了（多了一个学生）就应重新执行
    rule.last_matched = Some("别的学生".to_string());
    assert!(
        engine::run_rule(&conn, &rule, &snapshots).await.is_some(),
        "命中集合变化时应重新执行"
    );
}

#[tokio::test]
async fn run_rule_with_interval_trigger_ignores_dedup() {
    let conn = setup_db().await;
    insert_student(&conn, "甲").await;

    let snapshots = engine::load_student_snapshots(&conn)
        .await
        .expect("应能加载快照");

    // 带时间触发器的规则不受 last_matched 去重影响
    let rule = AutoScoreRule {
        id: 1,
        name: "带间隔的规则".to_string(),
        enabled: true,
        student_names: Vec::new(),
        triggers: vec![trigger("interval_time_passed", Some("30"), None)],
        actions: vec![action("add_score", Some("5"), None)],
        last_executed: None,
        last_matched: Some("甲".to_string()),
    };

    assert!(
        engine::run_rule(&conn, &rule, &snapshots).await.is_some(),
        "带时间触发器的规则应无视去重状态"
    );
}

#[tokio::test]
async fn run_rule_adds_tag_action() {
    let conn = setup_db().await;
    let student_id = insert_student(&conn, "甲").await;
    let tag_id = insert_tag(&conn, "优秀学生").await;
    link_tag(&conn, student_id, tag_id).await;

    let snapshots = engine::load_student_snapshots(&conn)
        .await
        .expect("应能加载快照");

    let rule = AutoScoreRule {
        id: 1,
        name: "授标规则".to_string(),
        enabled: true,
        student_names: Vec::new(),
        triggers: vec![trigger("student_has_tag", Some("优秀学生"), None)],
        actions: vec![action("add_tag", Some("三好学生"), None)],
        last_executed: None,
        last_matched: None,
    };

    let (_, outcomes) = engine::run_rule(&conn, &rule, &snapshots)
        .await
        .expect("应命中");
    assert_eq!(outcomes[0].affected, 1);

    // 「三好学生」应被新建并关联到甲
    let new_tag = tags::Entity::find()
        .filter(tags::Column::Name.eq("三好学生"))
        .one(&conn)
        .await
        .expect("应能查标签")
        .expect("「三好学生」应存在");

    let links = student_tags::Entity::find()
        .filter(student_tags::Column::TagId.eq(new_tag.id))
        .all(&conn)
        .await
        .expect("应能查关联");
    assert_eq!(links.len(), 1, "甲应有「三好学生」标签");
    assert_eq!(links[0].student_id, student_id);
}

#[tokio::test]
async fn execute_action_reports_unknown_event() {
    let conn = setup_db().await;
    insert_student(&conn, "甲").await;
    let snapshots = engine::load_student_snapshots(&conn)
        .await
        .expect("应能加载快照");

    let outcome = engine::execute_action(
        &conn,
        &action("不存在的动作", None, None),
        &snapshots,
        "测试",
    )
    .await;
    assert_eq!(outcome.affected, 0);
    assert!(!outcome.errors.is_empty(), "未知动作应记录错误");
}
