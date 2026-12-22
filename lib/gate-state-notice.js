// dsh-extra-plan 闸门状态增量通知：把主会话 gate 状态的实际变化转成下一条 user 消息文本。
// 纯函数模块：只消费 contract 事件 DTO（经 lib/host/session-events.js 归一化），
// 状态差量来自 lib/gate-decisions.js 的 deriveFlowStateChanges，不持有宿主事件标识。
// 已通知过滤：以最近一条本插件闸门状态通知事件（user DTO，label=来源 kind，文本以通知前缀开头）
// 的 index 为界，只输出 index 更大的结果变化；不设 cancelled 特例，也不生成「已清空」类文案。
import { userMessageOf } from './host/llm-message.js'
import { EVENT, SPEAKER } from './host/contract.js'
import { deriveFlowStateChanges } from './gate-decisions.js'
import { eventDtosOf } from './session-event-dtos.js'

const GATE_NOTICE_PREFIX = '闸门状态更新：'
const GATE_NOTICE_SOURCE_KIND = 'plugin:dsh-extra-plan'

// 倒查当前窗口；最近本插件通知或真人锚之后没有候选结果时无需回放。
function pendingGateResultBoundary(dtos) {
  let hasResult = false
  for (let i = dtos.length - 1; i >= 0; i -= 1) {
    const dto = dtos[i]
    if (dto === null || typeof dto !== 'object') continue
    if (dto.kind === EVENT.TOOL_RESULT || dto.kind === EVENT.SUB_CALL_RESULT) hasResult = true
    if (dto.kind !== EVENT.USER) continue
    if (dto.speaker === SPEAKER.HUMAN) return hasResult ? -1 : null
    if (dto.label === GATE_NOTICE_SOURCE_KIND && Array.isArray(dto.texts)
      && dto.texts.some((text) => typeof text === 'string' && text.startsWith(GATE_NOTICE_PREFIX))) {
      return hasResult ? dto.index : null
    }
  }
  return null
}

// 未通知且确有状态变化的 gate 结果各一条文本：字段只取 changedFields（route、purpose、clarified 顺序），
// 同一结果的多个变化字段合并在同一条文本内，不同结果各自一条；无变化返回空数组。
export function gateStateNoticeTextsForEvents(events, gateRuntime) {
  const afterResultIndex = pendingGateResultBoundary(eventDtosOf(events))
  if (afterResultIndex === null) return []
  return deriveFlowStateChanges(events, gateRuntime, afterResultIndex)
    .map(({ changedFields, after }) => GATE_NOTICE_PREFIX + changedFields.map((field) => field + '=' + String(after[field])).join('、'))
}

// 通知消息：经宿主消息工厂生成 role=user、source.kind 固定为本插件生产者自有值、单文本块的消息。
export function gateStateNoticeMessage(text) {
  return userMessageOf({ source: { kind: GATE_NOTICE_SOURCE_KIND }, content: [{ type: 'text', text }] })
}
