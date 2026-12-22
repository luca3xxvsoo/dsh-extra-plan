// dsh-extra-plan 闸门状态重置提醒：真人新消息开启新状态窗时，把上一窗口末态复位为初始态的实际变化转成一条 user 消息文本。
// 纯函数模块：复位差量来自 lib/gate-decisions.js 的 deriveFlowStateResetChange，不持有宿主事件标识。
import { userMessageOf } from './host/llm-message.js'
import { deriveFlowStateResetChange } from './gate-decisions.js'

const GATE_NOTICE_PREFIX = '闸门状态更新：'
const GATE_NOTICE_SOURCE_KIND = 'plugin:dsh-extra-plan'

// 复位差量有实际变化时给一条文本：字段只取 changedFields（route、purpose、clarified 顺序），
// 变化字段合并在同一条文本内；无变化返回空数组。
export function gateStateNoticeTextsForEvents(events, gateRuntime) {
  const change = deriveFlowStateResetChange(events, gateRuntime)
  if (change === null) return []
  return [GATE_NOTICE_PREFIX + change.changedFields.map((field) => field + '=' + String(change.after[field])).join('、')]
}

// 通知消息：经宿主消息工厂生成 role=user、source.kind 固定为本插件生产者自有值、单文本块的消息。
export function gateStateNoticeMessage(text) {
  return userMessageOf({ source: { kind: GATE_NOTICE_SOURCE_KIND }, content: [{ type: 'text', text }] })
}
