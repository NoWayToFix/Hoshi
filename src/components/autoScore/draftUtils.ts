/**
 * 自动加分规则的编辑草稿与持久化结构之间的转换工具。
 *
 * 服务端结构保持 `triggers: [{ event, value, relation }]` / `actions: [{ event, value, reason }]`，
 * 编辑器内部用更适合表单展示的 TriggerDraft / ActionDraft（带 key、时间单位、标签数组）。
 */

export type TriggerEventName = "interval_time_passed" | "student_has_tag"
export type ActionEventName = "add_score" | "add_tag"
export type RelationMode = "AND" | "OR"
export type IntervalUnit = "minute" | "hour" | "day"

export interface StoredTrigger {
  event: string
  value?: string | null
  relation?: string | null
}

export interface StoredAction {
  event: string
  value?: string | null
  reason?: string | null
}

export interface AutoScoreRule {
  id: number
  enabled: boolean
  name: string
  studentNames: string[]
  lastExecuted?: string | null
  /** 上次命中的学生集合签名（服务端维护，前端只读） */
  lastMatched?: string | null
  triggers?: StoredTrigger[]
  actions?: StoredAction[]
}

export interface IntervalTriggerDraft {
  key: string
  event: "interval_time_passed"
  /** 间隔数值；null 表示还没填（校验会拦截） */
  amount: number | null
  unit: IntervalUnit
}

export interface TagTriggerDraft {
  key: string
  event: "student_has_tag"
  tags: string[]
}

export type TriggerDraft = IntervalTriggerDraft | TagTriggerDraft

export interface ScoreActionDraft {
  key: string
  event: "add_score"
  delta: number | null
  reason: string
}

export interface TagActionDraft {
  key: string
  event: "add_tag"
  tag: string
}

export type ActionDraft = ScoreActionDraft | TagActionDraft

export interface AutoScoreRulePayload {
  name: string
  studentNames: string[]
  triggers: StoredTrigger[]
  actions: StoredAction[]
}

export interface AutoScoreDraftState {
  name: string
  studentNames: string[]
  triggers: TriggerDraft[]
  actions: ActionDraft[]
  relationMode: RelationMode
}

export const DEFAULT_INTERVAL_MINUTES = 30
export const INTERVAL_UNITS: IntervalUnit[] = ["minute", "hour", "day"]
const UNIT_FACTORS: Record<IntervalUnit, number> = {
  minute: 1,
  hour: 60,
  day: 1440,
}

let draftKeySeed = 0

export const nextDraftKey = (): string => {
  draftKeySeed += 1
  return `auto-score-draft-${draftKeySeed}`
}

export const unitToMinutes = (amount: number | null, unit: IntervalUnit): number => {
  if (amount === null || !Number.isFinite(amount)) return 0
  return Math.trunc(amount) * UNIT_FACTORS[unit]
}

/** 解析服务端的分钟值：空值按默认 30 分钟；正整数以外视为无效（null）。 */
export const parseIntervalMinutes = (raw?: string | null): number | null => {
  if (raw === undefined || raw === null || raw.trim() === "") {
    return DEFAULT_INTERVAL_MINUTES
  }
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const parsed = Number.parseInt(trimmed, 10)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

export const parseTags = (raw?: string | null): string[] =>
  (raw || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)

export const parseScoreDelta = (raw?: string | null): number | null => {
  if (raw === undefined || raw === null || raw.trim() === "") return null
  const trimmed = raw.trim()
  if (!/^-?\d+$/.test(trimmed)) return null
  const parsed = Number.parseInt(trimmed, 10)
  return Number.isSafeInteger(parsed) ? parsed : null
}

/** 把分钟数拆成编辑时更友好的数值 + 单位（能整除天/小时就优先用大单位）。 */
export const splitMinutesToUnit = (
  minutes: number | null
): { amount: number; unit: IntervalUnit } => {
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) {
    return { amount: 0, unit: "minute" }
  }
  const whole = Math.trunc(minutes)
  if (whole % UNIT_FACTORS.day === 0) {
    return { amount: whole / UNIT_FACTORS.day, unit: "day" }
  }
  if (whole % UNIT_FACTORS.hour === 0) {
    return { amount: whole / UNIT_FACTORS.hour, unit: "hour" }
  }
  return { amount: whole, unit: "minute" }
}

/** 从服务端 triggers 推断整体组合方式：后续触发器里有一个 OR 就按任一满足。 */
export const detectRelationMode = (triggers?: StoredTrigger[] | null): RelationMode => {
  if (!triggers || triggers.length <= 1) return "AND"
  return triggers
    .slice(1)
    .some((trigger) => String(trigger.relation || "AND").toUpperCase() === "OR")
    ? "OR"
    : "AND"
}

export const storedTriggersToDrafts = (triggers?: StoredTrigger[] | null): TriggerDraft[] => {
  const drafts: TriggerDraft[] = []
  for (const trigger of triggers || []) {
    if (trigger.event === "interval_time_passed") {
      const minutes = parseIntervalMinutes(trigger.value)
      if (minutes === null) {
        drafts.push({
          key: nextDraftKey(),
          event: "interval_time_passed",
          amount: null,
          unit: "minute",
        })
      } else {
        const { amount, unit } = splitMinutesToUnit(minutes)
        drafts.push({ key: nextDraftKey(), event: "interval_time_passed", amount, unit })
      }
    } else if (trigger.event === "student_has_tag") {
      drafts.push({
        key: nextDraftKey(),
        event: "student_has_tag",
        tags: parseTags(trigger.value),
      })
    }
  }
  return drafts
}

export const storedActionsToDrafts = (actions?: StoredAction[] | null): ActionDraft[] => {
  const drafts: ActionDraft[] = []
  for (const action of actions || []) {
    if (action.event === "add_score") {
      drafts.push({
        key: nextDraftKey(),
        event: "add_score",
        delta: parseScoreDelta(action.value),
        reason: action.reason || "",
      })
    } else if (action.event === "add_tag") {
      drafts.push({
        key: nextDraftKey(),
        event: "add_tag",
        tag: (action.value || "").trim(),
      })
    }
  }
  return drafts
}

export function createTriggerDraft(event: "interval_time_passed"): IntervalTriggerDraft
export function createTriggerDraft(event: "student_has_tag"): TagTriggerDraft
export function createTriggerDraft(event: TriggerEventName): TriggerDraft
export function createTriggerDraft(event: TriggerEventName): TriggerDraft {
  if (event === "interval_time_passed") {
    return {
      key: nextDraftKey(),
      event,
      amount: DEFAULT_INTERVAL_MINUTES,
      unit: "minute",
    }
  }
  return { key: nextDraftKey(), event, tags: [] }
}

export function createActionDraft(event: "add_score"): ScoreActionDraft
export function createActionDraft(event: "add_tag"): TagActionDraft
export function createActionDraft(event: ActionEventName): ActionDraft
export function createActionDraft(event: ActionEventName): ActionDraft {
  if (event === "add_score") {
    return { key: nextDraftKey(), event, delta: 1, reason: "" }
  }
  return { key: nextDraftKey(), event, tag: "" }
}

/** 把编辑草稿转回服务端结构；relation 统一按当前整体模式写入。 */
export const buildRuleTriggers = (
  drafts: TriggerDraft[],
  relationMode: RelationMode
): StoredTrigger[] =>
  drafts.map((draft) => {
    if (draft.event === "interval_time_passed") {
      return {
        event: draft.event,
        value: String(unitToMinutes(draft.amount, draft.unit)),
        relation: relationMode,
      }
    }
    const tags = draft.tags.map((tag) => tag.trim()).filter(Boolean)
    return {
      event: draft.event,
      value: tags.join(","),
      relation: relationMode,
    }
  })

export const buildRuleActions = (drafts: ActionDraft[]): StoredAction[] =>
  drafts.map((draft) => {
    if (draft.event === "add_score") {
      const action: StoredAction = {
        event: draft.event,
        value: String(draft.delta === null ? 0 : Math.trunc(draft.delta)),
      }
      const reason = draft.reason.trim()
      if (reason) action.reason = reason
      return action
    }
    return { event: draft.event, value: draft.tag.trim() }
  })

export type DraftValidationError =
  | "nameRequired"
  | "triggerRequired"
  | "actionRequired"
  | "invalidInterval"
  | "tagRequired"
  | "invalidScore"
  | "actionTagRequired"

export const DRAFT_VALIDATION_MESSAGE_KEYS: Record<DraftValidationError, string> = {
  nameRequired: "autoScore.nameRequired",
  triggerRequired: "autoScore.triggerRequired",
  actionRequired: "autoScore.actionRequired",
  invalidInterval: "autoScore.invalidInterval",
  tagRequired: "autoScore.tagRequired",
  invalidScore: "autoScore.invalidScore",
  actionTagRequired: "autoScore.actionTagRequired",
}

export const validateAutoScoreDraft = (input: {
  name: string
  triggers: TriggerDraft[]
  actions: ActionDraft[]
}): DraftValidationError | null => {
  if (!input.name.trim()) return "nameRequired"
  if (input.triggers.length === 0) return "triggerRequired"
  if (input.actions.length === 0) return "actionRequired"

  for (const trigger of input.triggers) {
    if (trigger.event === "interval_time_passed") {
      if (trigger.amount === null || !Number.isInteger(trigger.amount) || trigger.amount <= 0) {
        return "invalidInterval"
      }
    } else if (trigger.tags.map((tag) => tag.trim()).filter(Boolean).length === 0) {
      return "tagRequired"
    }
  }

  for (const action of input.actions) {
    if (action.event === "add_score") {
      if (action.delta === null || !Number.isInteger(action.delta) || action.delta === 0) {
        return "invalidScore"
      }
    } else if (!action.tag.trim()) {
      return "actionTagRequired"
    }
  }

  return null
}

export type TranslateFn = (key: string, options?: Record<string, unknown>) => string

const intervalUnitKey = (unit: IntervalUnit): string =>
  unit === "day"
    ? "autoScore.unitDay"
    : unit === "hour"
      ? "autoScore.unitHour"
      : "autoScore.unitMinute"

export const formatIntervalDuration = (
  amount: number | null,
  unit: IntervalUnit,
  t: TranslateFn
): string => {
  if (amount === null || !Number.isFinite(amount) || amount <= 0) {
    return t("autoScore.notSet")
  }
  return t("autoScore.durationValue", {
    value: Math.trunc(amount),
    unit: t(intervalUnitKey(unit)),
  })
}

export const summarizeInterval = (
  amount: number | null,
  unit: IntervalUnit,
  t: TranslateFn
): string =>
  t("autoScore.intervalSummary", {
    duration: formatIntervalDuration(amount, unit, t),
  })

export const summarizeTriggerDraft = (draft: TriggerDraft, t: TranslateFn): string => {
  if (draft.event === "interval_time_passed") {
    return summarizeInterval(draft.amount, draft.unit, t)
  }
  const tags = draft.tags.map((tag) => tag.trim()).filter(Boolean)
  return tags.length
    ? t("autoScore.tagTriggerSummary", { tags: tags.join(t("autoScore.tagSeparator")) })
    : t("autoScore.tagTriggerEmpty")
}

export const summarizeTriggerStored = (trigger: StoredTrigger, t: TranslateFn): string => {
  if (trigger.event === "interval_time_passed") {
    const minutes = parseIntervalMinutes(trigger.value)
    if (minutes === null) {
      return t("autoScore.intervalSummary", { duration: t("autoScore.notSet") })
    }
    const { amount, unit } = splitMinutesToUnit(minutes)
    return summarizeInterval(amount, unit, t)
  }
  if (trigger.event === "student_has_tag") {
    const tags = parseTags(trigger.value)
    return tags.length
      ? t("autoScore.tagTriggerSummary", { tags: tags.join(t("autoScore.tagSeparator")) })
      : t("autoScore.tagTriggerEmpty")
  }
  return trigger.event
}

export const formatScoreDelta = (delta: number | null): string => {
  if (delta === null || !Number.isFinite(delta)) return "0"
  const whole = Math.trunc(delta)
  return whole > 0 ? `+${whole}` : String(whole)
}

export const summarizeActionDraft = (draft: ActionDraft, t: TranslateFn): string => {
  if (draft.event === "add_score") {
    const delta = formatScoreDelta(draft.delta)
    const reason = draft.reason.trim()
    return reason
      ? t("autoScore.actionScoreWithReason", { delta, reason })
      : t("autoScore.actionScoreSummary", { delta })
  }
  const tag = draft.tag.trim()
  return tag ? t("autoScore.actionTagSummary", { tag }) : t("autoScore.actionTagEmpty")
}

export const summarizeActionStored = (action: StoredAction, t: TranslateFn): string => {
  if (action.event === "add_score") {
    const delta = formatScoreDelta(parseScoreDelta(action.value))
    const reason = (action.reason || "").trim()
    return reason
      ? t("autoScore.actionScoreWithReason", { delta, reason })
      : t("autoScore.actionScoreSummary", { delta })
  }
  if (action.event === "add_tag") {
    const tag = (action.value || "").trim()
    return tag ? t("autoScore.actionTagSummary", { tag }) : t("autoScore.actionTagEmpty")
  }
  return action.event
}

export const formatRuleTime = (value?: string | null): string | null => {
  if (!value) return null
  try {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return null
    return date.toLocaleString()
  } catch {
    return null
  }
}
