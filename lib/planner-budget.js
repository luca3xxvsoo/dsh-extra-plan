// dsh-extra-plan planner budget 辅助函数。
// 纯 message、计数与预算策略函数；FREE_TOOLS 定义在 lib/gate-decisions.js（根入口 import 后透传）。
// 计数与锚点消费 lib/host/contract.js 的事件 DTO（归一化只发生在
// lib/host/session-events.js），本文件不持有宿主事件标识与宿主数据信封的形状知识。
// 消息构造统一经 lib/host/llm-message.js（宿主消息工厂的唯一出口），本文件不自持宿主包 import。

import { userMessageOf } from './host/llm-message.js'
import { EVENT, SPEAKER } from './host/contract.js'
import { toSessionEventDtos } from './host/session-events.js'
import { DEFAULT_EXPLORE_BUDGET } from './preset-defaults.generated.js'

export { DEFAULT_EXPLORE_BUDGET }

// 计数内核（消费 DTO 序列）：先收集结果 DTO 里的成功配对引用，再扫调用 DTO。
// 口径：事件级失败（refused）整体跳过、被拒结果（succeeded === false）不配对、
// 按外层容器计（run_code 直呼算 1）、子调用是独立的 sub-call 类 DTO 不进本计数。
function countToolCallsOfDtos(dtos, skipNames) {
  const okCalls = new Set()
  for (const dto of dtos) {
    if (dto === null || typeof dto !== 'object' || dto.kind !== EVENT.TOOL_RESULT) continue
    if (dto.refused === true) continue
    if (!Array.isArray(dto.results)) continue
    for (const item of dto.results) {
      if (item === null || typeof item !== 'object' || item.succeeded !== true) continue
      if (typeof item.callRef === 'string') okCalls.add(item.callRef)
    }
  }
  let count = 0
  for (const dto of dtos) {
    if (dto === null || typeof dto !== 'object' || dto.kind !== EVENT.TOOL_CALL) continue
    // 适配器把缺失/非字符串的调用名归一成空串；非字符串名整体跳过，故空名同样不计数。
    if (dto.name === '') continue
    if (skipNames !== undefined && skipNames.has(dto.name)) continue
    if (typeof dto.callRef === 'string' && okCalls.has(dto.callRef)) count += 1
  }
  return count
}

// 会话内工具调用成功配对计数（排除 skipNames，如 save_plan）——探查硬上限判据。
// 直呼 = 调用 DTO + 成功结果 DTO 按引用配对；run_code 子调用由实例上限单独约束。
export function toolCallCount(events, skipNames) {
  if (!Array.isArray(events)) return 0
  return countToolCallsOfDtos(toSessionEventDtos(events), skipNames)
}

// 反向查找最近一条主会话说话人（人类 / 代理续轮）user DTO 的下标；找不到返回 -1。
// 插件提醒等其它来源的 user 事件不切断锚点。
function lastMainSessionAnchorIndex(dtos) {
  if (!Array.isArray(dtos)) return -1
  for (let i = dtos.length - 1; i >= 0; i -= 1) {
    const dto = dtos[i]
    if (dto === null || typeof dto !== 'object' || dto.kind !== EVENT.USER) continue
    if (dto.speaker === SPEAKER.HUMAN || dto.speaker === SPEAKER.AGENT) return i
  }
  return -1
}

// 自最近一条主会话 user/agent 锚点之后计数；无锚点时与 toolCallCount 同口径。
export function toolCallsSinceUser(events, skipNames) {
  if (!Array.isArray(events)) return 0
  const dtos = toSessionEventDtos(events)
  const anchor = lastMainSessionAnchorIndex(dtos)
  if (anchor === -1) return countToolCallsOfDtos(dtos, skipNames)
  return countToolCallsOfDtos(dtos.slice(anchor + 1), skipNames)
}

function appendSuffixBlock(message, text) {
  if (text === '') return message
  if (message === null || typeof message !== 'object') return message
  const src = message.source
  if (src === null || typeof src !== 'object' || (src.kind !== 'user' && src.kind !== 'agent-message')) return message
  if (!Array.isArray(message.content)) return message
  let target = -1
  for (let i = 0; i < message.content.length; i += 1) {
    const block = message.content[i]
    if (block === null || typeof block !== 'object' || block.type !== 'text' || typeof block.text !== 'string') continue
    if (block.text.indexOf(text) !== -1) return message
    if (target === -1) target = i
  }
  if (target === -1) return message
  const next = [...message.content]
  next[target] = { type: 'text', text: next[target].text + '\n' + text }
  return { ...message, content: next }
}

export function withPlannerPromptSuffix(message, suffix) {
  const r = appendSuffixBlock(message, suffix)
  if (!Array.isArray(r.content) || r.content.length <= 1) return r
  const first = r.content[0]
  if (first === null || typeof first !== 'object' || first.type !== 'text' || typeof first.text !== 'string') return r
  if (first.text.endsWith('\n')) return r
  return { ...r, content: [{ ...first, text: first.text + '\n' }, ...r.content.slice(1)] }
}

// 阈值固定 3（不进配置文件）。
export const BUDGET_REMINDER_THRESHOLD = 3

export function budgetNoticeText(budget) {
  return `本轮探查预算上限为 ${budget} 次`
}

export function withBudgetNotice(message, notice) { return appendSuffixBlock(message, notice) }

export function budgetReminderText(remaining, budget, threshold) {
  if (budget <= threshold) return ''
  if (remaining <= 0 || remaining > threshold) return ''
  return `本轮探查预算还剩 ${remaining} 次`
}

// source 形状（v4 生产者自有 kind 要求）：宿主行准入（dsh-session-format-v3-to-v4 包内
// lib/index.js 的 source 校验）要求 source 为非空字符串 kind，并明确排除旧兜底值 plugin ——
// 旧包裹形状（kind 取旧兜底值 plugin + plugin 包名字段）必被拒收（SessionFormatError: format v4
// message requires a producer-owned source kind）——即“消息必须提供生产者自有的 source kind”，并使会话当场终止；本插件按 V3 迁移惯例
// 自造 kind `plugin:<包名>`，无需任何 producer 注册（官方 dsh-tool-jobs 同法自造 tool-jobs）。
export function budgetReminderMessage(reminder) {
  return userMessageOf({ source: { kind: 'plugin:dsh-extra-plan' }, content: [{ type: 'text', text: reminder }] })
}

// 子代理派发通知：仅复用既有消息工厂，source.kind 固定为本插件的生产者自有值。
export function dispatchNoticeMarker(sessionId) {
  return `(${sessionId})`
}

export function dispatchNoticeText(entry) {
  const role = typeof entry.role === 'string' && entry.role !== '' ? entry.role : '子代理'
  const effort = entry.effort === '' || entry.effort == null ? '默认' : entry.effort
  return `${role}(${entry.sessionId}) 提供方:${entry.provider} 模型:${entry.model} 推理等级:${effort}`
}

export function dispatchNoticeMessage(text) {
  return userMessageOf({ source: { kind: 'plugin:dsh-extra-plan' }, content: [{ type: 'text', text }] })
}

// 派发通知去重：不设锚点，扫描全部 user DTO 的 texts；历史上任一通知 marker 命中即已注入。
export function dispatchNoticeSent(events, marker) {
  if (!Array.isArray(events)) return false
  const dtos = toSessionEventDtos(events)
  for (const dto of dtos) {
    if (dto === null || typeof dto !== 'object' || dto.kind !== EVENT.USER) continue
    if (!Array.isArray(dto.texts)) continue
    for (const blockText of dto.texts) {
      if (typeof blockText === 'string' && blockText.indexOf(marker) !== -1) return true
    }
  }
  return false
}

// 标记判定（对 user DTO 的全部文本块做存在性判断）。
// 判据：取锚点之后的每条 user 事件 DTO，遍历其 content 数组的每个块，
// 判 (块是对象 && 块 type 为 'text' && 块文本是字符串 && 块文本含标记)，命中即 true；
// 适配器的 texts 恰好是同一批块按原顺序抽出的字符串数组（非文本块不进入，无文本块为 []），
// 故此处对 texts 逐项做同样的包含判断——块过滤、顺序、字符串类型一一对应，不是近似。
// 只读 text（首个文本块）会在标记落在第二块及以后时漏判，属静默收窄，不得回退（C22/C23 钉住）。
// 标记文案、锚点口径与返回值语义不变。
export function budgetReminderSent(events, marker) {
  if (!Array.isArray(events)) return false
  const dtos = toSessionEventDtos(events)
  const anchor = lastMainSessionAnchorIndex(dtos)
  for (let i = anchor + 1; i < dtos.length; i += 1) {
    const dto = dtos[i]
    if (dto === null || typeof dto !== 'object' || dto.kind !== EVENT.USER) continue
    if (!Array.isArray(dto.texts)) continue
    for (const blockText of dto.texts) {
      if (typeof blockText === 'string' && blockText.indexOf(marker) !== -1) return true
    }
  }
  return false
}

export function budgetExhaustedReason(used, budget) {
  return `探查预算已耗尽（本轮已用 ${used}/${budget}）。如探查完成则直接调用 save_plan 落盘；如需继续探查，输出「申请继续探查：<待查项> — <原因>」，主会话将转交用户审批`
}

export function budgetExceeded(used, budget) {
  return used > budget
}
