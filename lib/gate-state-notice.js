// dsh-extra-plan 闸门状态增量通知：把主会话 gate 状态的实际变化转成下一条 user 消息文本。
// 纯函数模块：只消费 contract 事件 DTO（经 lib/host/session-events.js 归一化），
// 状态差量来自 lib/gate-decisions.js 的 deriveFlowStateChanges，不持有宿主事件标识。
// 已通知过滤：以最近一条本插件闸门状态通知事件（user DTO，label=来源 kind，文本以通知前缀开头）
// 的 index 为界，只输出 index 更大的结果变化；不设 cancelled 特例，也不生成「已清空」类文案。
import { userMessageOf } from './host/llm-message.js'
import { EVENT } from './host/contract.js'
import { deriveFlowStateChanges } from './gate-decisions.js'
import { eventDtosOf } from './session-event-dtos.js'

const GATE_NOTICE_PREFIX = '闸门状态更新：'
const GATE_NOTICE_SOURCE_KIND = 'plugin:dsh-extra-plan'

// 最近一条本插件闸门状态通知事件的 DTO 原始下标；没有则 -1。
// 判据：user DTO 且 label（= 宿主 source.kind）为本插件来源、texts 任一文本块以通知前缀开头
// （查 texts 而非 text：前缀可能落在后续文本块，文本块口径与适配器一致）。
function lastGateNoticeIndexIn(dtos) {
  let last = -1
  for (const dto of dtos) {
    if (dto === null || typeof dto !== 'object' || dto.kind !== EVENT.USER) continue
    if (dto.label !== GATE_NOTICE_SOURCE_KIND || !Array.isArray(dto.texts)) continue
    for (const blockText of dto.texts) {
      if (typeof blockText === 'string' && blockText.startsWith(GATE_NOTICE_PREFIX)) {
        last = dto.index
        break
      }
    }
  }
  return last
}

// 未通知且确有状态变化的 gate 结果各一条文本：字段只取 changedFields（route、purpose、clarified 顺序），
// 同一结果的多个变化字段合并在同一条文本内，不同结果各自一条；无变化返回空数组。
export function gateStateNoticeTextsForEvents(events, gateRuntime) {
  const changes = deriveFlowStateChanges(events, gateRuntime)
  if (changes.length === 0) return []
  const lastNotified = lastGateNoticeIndexIn(eventDtosOf(events))
  const texts = []
  for (const change of changes) {
    if (typeof change.resultIndex !== 'number' || change.resultIndex <= lastNotified) continue
    const parts = []
    for (const field of change.changedFields) parts.push(field + '=' + String(change.after[field]))
    if (parts.length === 0) continue
    texts.push(GATE_NOTICE_PREFIX + parts.join('、'))
  }
  return texts
}

// 通知消息：经宿主消息工厂生成 role=user、source.kind 固定为本插件生产者自有值、单文本块的消息。
export function gateStateNoticeMessage(text) {
  return userMessageOf({ source: { kind: GATE_NOTICE_SOURCE_KIND }, content: [{ type: 'text', text }] })
}
