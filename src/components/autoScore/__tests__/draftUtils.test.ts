import { describe, it, expect } from "vitest"
import {
  buildRuleActions,
  buildRuleTriggers,
  createActionDraft,
  createTriggerDraft,
  detectRelationMode,
  formatIntervalDuration,
  parseIntervalMinutes,
  splitMinutesToUnit,
  storedActionsToDrafts,
  storedTriggersToDrafts,
  summarizeActionDraft,
  summarizeActionStored,
  summarizeTriggerDraft,
  summarizeTriggerStored,
  unitToMinutes,
  validateAutoScoreDraft,
  type TranslateFn,
} from "../draftUtils"

const t: TranslateFn = (key, options) => {
  const dict: Record<string, string> = {
    "autoScore.unitMinute": "分钟",
    "autoScore.unitHour": "小时",
    "autoScore.unitDay": "天",
    "autoScore.durationValue": "{{value}} {{unit}}",
    "autoScore.intervalSummary": "距上次加分超过 {{duration}}",
    "autoScore.tagTriggerSummary": "带有标签：{{tags}}",
    "autoScore.tagTriggerEmpty": "未选择标签",
    "autoScore.tagSeparator": "、",
    "autoScore.notSet": "未设置",
    "autoScore.actionScoreSummary": "{{delta}} 分",
    "autoScore.actionScoreWithReason": "{{delta}} 分 · 理由：{{reason}}",
    "autoScore.actionTagSummary": "添加标签：{{tag}}",
    "autoScore.actionTagEmpty": "未填写标签",
  }
  let out = dict[key] ?? key
  Object.entries(options || {}).forEach(([name, value]) => {
    out = out.replace(`{{${name}}}`, String(value))
  })
  return out
}

describe("interval helpers", () => {
  it("空值按引擎默认 30 分钟处理", () => {
    expect(parseIntervalMinutes(undefined)).toBe(30)
    expect(parseIntervalMinutes(null)).toBe(30)
    expect(parseIntervalMinutes("  ")).toBe(30)
  })

  it("正整数可解析，非法值返回 null", () => {
    expect(parseIntervalMinutes(" 90 ")).toBe(90)
    expect(parseIntervalMinutes("0")).toBeNull()
    expect(parseIntervalMinutes("-5")).toBeNull()
    expect(parseIntervalMinutes("1.5")).toBeNull()
    expect(parseIntervalMinutes("abc")).toBeNull()
  })

  it("分钟数拆成合适的数值与单位", () => {
    expect(splitMinutesToUnit(1440)).toEqual({ amount: 1, unit: "day" })
    expect(splitMinutesToUnit(120)).toEqual({ amount: 2, unit: "hour" })
    expect(splitMinutesToUnit(90)).toEqual({ amount: 90, unit: "minute" })
    expect(splitMinutesToUnit(null)).toEqual({ amount: 0, unit: "minute" })
  })

  it("数值 + 单位换算回分钟", () => {
    expect(unitToMinutes(2, "hour")).toBe(120)
    expect(unitToMinutes(1, "day")).toBe(1440)
    expect(unitToMinutes(null, "minute")).toBe(0)
  })

  it("时长格式化在未设置时显示占位文案", () => {
    expect(formatIntervalDuration(2, "hour", t)).toBe("2 小时")
    expect(formatIntervalDuration(null, "minute", t)).toBe("未设置")
  })
})

describe("stored to draft", () => {
  it("触发器按类型转换成配置草稿", () => {
    const drafts = storedTriggersToDrafts([
      { event: "interval_time_passed", value: "120", relation: "AND" },
      { event: "student_has_tag", value: " 值日 , 组长 ,", relation: "OR" },
      { event: "unknown_event", value: "x" },
    ])
    expect(drafts).toHaveLength(2)
    expect(drafts[0]).toMatchObject({
      event: "interval_time_passed",
      amount: 2,
      unit: "hour",
    })
    expect(drafts[1]).toMatchObject({
      event: "student_has_tag",
      tags: ["值日", "组长"],
    })
  })

  it("无效间隔值转成待填状态而不是悄悄改成默认值", () => {
    const [draft] = storedTriggersToDrafts([{ event: "interval_time_passed", value: "bad" }])
    expect(draft).toMatchObject({ event: "interval_time_passed", amount: null })
  })

  it("动作转换成配置草稿并跳过未知类型", () => {
    const drafts = storedActionsToDrafts([
      { event: "add_score", value: "2", reason: "值日" },
      { event: "add_score", value: "" },
      { event: "add_tag", value: " 已加分 " },
      { event: "unknown_action" },
    ])
    expect(drafts).toHaveLength(3)
    expect(drafts[0]).toMatchObject({ event: "add_score", delta: 2, reason: "值日" })
    expect(drafts[1]).toMatchObject({ event: "add_score", delta: null })
    expect(drafts[2]).toMatchObject({ event: "add_tag", tag: "已加分" })
  })
})

describe("relation mode", () => {
  it("没有后续 OR 时为 AND，有 OR 时为 OR", () => {
    expect(detectRelationMode([])).toBe("AND")
    expect(detectRelationMode([{ event: "interval_time_passed", relation: "AND" }])).toBe("AND")
    expect(
      detectRelationMode([
        { event: "interval_time_passed", relation: "AND" },
        { event: "student_has_tag", relation: "AND" },
      ])
    ).toBe("AND")
    expect(
      detectRelationMode([
        { event: "interval_time_passed", relation: "AND" },
        { event: "student_has_tag", relation: "OR" },
      ])
    ).toBe("OR")
  })
})

describe("build payload", () => {
  it("草稿按整体关系模式写回服务端结构", () => {
    const interval = createTriggerDraft("interval_time_passed")
    interval.amount = 2
    interval.unit = "hour"
    const tag = createTriggerDraft("student_has_tag")
    tag.tags = [" 值日 ", "组长", ""]

    expect(buildRuleTriggers([interval, tag], "OR")).toEqual([
      { event: "interval_time_passed", value: "120", relation: "OR" },
      { event: "student_has_tag", value: "值日,组长", relation: "OR" },
    ])
  })

  it("动作包含分值 / 标签，空理由不写入 reason", () => {
    const score = createActionDraft("add_score")
    score.delta = -2
    score.reason = "  未交作业 "
    const scoreNoReason = createActionDraft("add_score")
    const tag = createActionDraft("add_tag")
    tag.tag = " 已加分 "

    expect(buildRuleActions([score, scoreNoReason, tag])).toEqual([
      { event: "add_score", value: "-2", reason: "未交作业" },
      { event: "add_score", value: "1" },
      { event: "add_tag", value: "已加分" },
    ])
  })
})

describe("validateAutoScoreDraft", () => {
  const validTrigger = {
    key: "t1",
    event: "interval_time_passed" as const,
    amount: 30,
    unit: "minute" as const,
  }
  const validAction = {
    key: "a1",
    event: "add_score" as const,
    delta: 1,
    reason: "",
  }

  it("名称、条件、任务为空分别报错", () => {
    expect(
      validateAutoScoreDraft({ name: " ", triggers: [validTrigger], actions: [validAction] })
    ).toBe("nameRequired")
    expect(validateAutoScoreDraft({ name: "规则", triggers: [], actions: [validAction] })).toBe(
      "triggerRequired"
    )
    expect(validateAutoScoreDraft({ name: "规则", triggers: [validTrigger], actions: [] })).toBe(
      "actionRequired"
    )
  })

  it("条件配置校验", () => {
    const badInterval = { ...validTrigger, amount: 0 }
    const badIntervalNull = { ...validTrigger, amount: null }
    const badTag = { key: "t2", event: "student_has_tag" as const, tags: [] }
    expect(
      validateAutoScoreDraft({
        name: "规则",
        triggers: [badInterval],
        actions: [validAction],
      })
    ).toBe("invalidInterval")
    expect(
      validateAutoScoreDraft({
        name: "规则",
        triggers: [badIntervalNull],
        actions: [validAction],
      })
    ).toBe("invalidInterval")
    expect(
      validateAutoScoreDraft({
        name: "规则",
        triggers: [badTag],
        actions: [validAction],
      })
    ).toBe("tagRequired")
  })

  it("任务配置校验", () => {
    expect(
      validateAutoScoreDraft({
        name: "规则",
        triggers: [validTrigger],
        actions: [{ ...validAction, delta: 0 }],
      })
    ).toBe("invalidScore")
    expect(
      validateAutoScoreDraft({
        name: "规则",
        triggers: [validTrigger],
        actions: [{ key: "a2", event: "add_tag", tag: " " }],
      })
    ).toBe("actionTagRequired")
  })

  it("完整草稿通过校验", () => {
    expect(
      validateAutoScoreDraft({
        name: "每日加分",
        triggers: [validTrigger, { key: "t2", event: "student_has_tag", tags: ["值日"] }],
        actions: [validAction, { key: "a2", event: "add_tag", tag: "已加分" }],
      })
    ).toBeNull()
  })
})

describe("summaries", () => {
  it("条件摘要", () => {
    const interval = createTriggerDraft("interval_time_passed")
    interval.amount = 2
    interval.unit = "hour"
    expect(summarizeTriggerDraft(interval, t)).toBe("距上次加分超过 2 小时")
    const tag = createTriggerDraft("student_has_tag")
    tag.tags = ["值日", "组长"]
    expect(summarizeTriggerDraft(tag, t)).toBe("带有标签：值日、组长")
    tag.tags = []
    expect(summarizeTriggerDraft(tag, t)).toBe("未选择标签")
  })

  it("服务端条件摘要", () => {
    expect(summarizeTriggerStored({ event: "interval_time_passed", value: "1440" }, t)).toBe(
      "距上次加分超过 1 天"
    )
    expect(summarizeTriggerStored({ event: "interval_time_passed", value: "bad" }, t)).toBe(
      "距上次加分超过 未设置"
    )
    expect(summarizeTriggerStored({ event: "student_has_tag", value: "值日" }, t)).toBe(
      "带有标签：值日"
    )
  })

  it("任务摘要", () => {
    const score = createActionDraft("add_score")
    score.delta = 2
    score.reason = "值日"
    expect(summarizeActionDraft(score, t)).toBe("+2 分 · 理由：值日")
    score.reason = ""
    expect(summarizeActionDraft(score, t)).toBe("+2 分")
    const tag = createActionDraft("add_tag")
    tag.tag = "已加分"
    expect(summarizeActionDraft(tag, t)).toBe("添加标签：已加分")
    tag.tag = ""
    expect(summarizeActionDraft(tag, t)).toBe("未填写标签")
  })

  it("服务端任务摘要", () => {
    expect(summarizeActionStored({ event: "add_score", value: "-1", reason: "缺勤" }, t)).toBe(
      "-1 分 · 理由：缺勤"
    )
    expect(summarizeActionStored({ event: "add_tag", value: "已加分" }, t)).toBe("添加标签：已加分")
  })
})
