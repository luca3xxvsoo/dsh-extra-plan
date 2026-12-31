// lib/host/session-events.js — 宿主会话事件行 → contract DTO 的唯一适配器。
// 定位：全仓唯一读取宿主事件形状的位置（事件标识、外层数据信封、消息信封、内容块、工具调用身份、
//       子调用身份、会话头的血缘字段）。下游一律消费 lib/host/contract.js 的 DTO，不再判定宿主标识字符串。
// 入参：原始事件数组（可能来自租约快照 lease.events，也可能来自同步快照 snapshotEvents()），
//       适配器只读不改：不修改入参数组、不修改元素对象，输出新数组且长度、顺序与入参一一对应。
// 策略：不丢弃、不去重、不排序；认不出的行一律映射为 UNKNOWN DTO 并保留原始下标 index。
// 边界：不 import 宿主包、不写盘、不派生外部进程、不做闸门/预算判定（判定留在各自模块）。
// 契约：DTO 类型、键集合与校验函数全在 lib/host/contract.js；本文件只负责形状归一化。
// 对照：宿主标识 ↔ DTO 的逐项对照表见文件末尾注释；回放口径见 .extra-plan/_eq-b3/README.md。

import { EVENT, SPEAKER, USAGE_KEYS } from './contract.js'

// ── ① 宿主事件标识 → DTO 类型（本文件内唯一的宿主标识清单） ───────────────────
export const HOST_EVENT_KINDS = Object.freeze({
  'tool/call': EVENT.TOOL_CALL,
  'tool/result': EVENT.TOOL_RESULT,
  'tool/ptc-dispatch-start': EVENT.SUB_CALL_START,
  'tool/ptc-dispatch': EVENT.SUB_CALL_RESULT,
  'user/message': EVENT.USER,
  'assistant/message': EVENT.ASSISTANT,
  'system/message': EVENT.SYSTEM,
  'developer/message': EVENT.DEVELOPER,
  'subagent/descriptor': EVENT.DESCRIPTOR,
  'turn/end': EVENT.TURN_END,
})

// ── ② 形状读取小工具（全部为纯函数，不做写入） ────────────────────────────────
function isPlainRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function textOrNull(value) {
  return typeof value === 'string' ? value : null
}

function intOrNull(value) {
  return Number.isInteger(value) ? value : null
}

function finiteCountOrZero(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

// 内容块数组里的全部文本块文本：只收 type=text 且 text 为字符串的块，按原始块顺序；
// 非文本块（工具结果等）不进入；无文本块时返回 []（不是 undefined）。
function textsOf(blocks) {
  if (!Array.isArray(blocks)) return []
  const texts = []
  for (const block of blocks) {
    if (isPlainRecord(block) && block.type === 'text' && typeof block.text === 'string') texts.push(block.text)
  }
  return texts
}

// 首个文本块文本；没有文本块返回 ''（= texts 的首项或空串，既有消费方口径不变）。
function firstTextOf(blocks) {
  const texts = textsOf(blocks)
  return texts.length > 0 ? texts[0] : ''
}

// 事件级错误文本：宿主可能给字符串，也可能给 Error 形状对象（取其 message）。
function errorTextOf(error) {
  if (typeof error === 'string') return error
  if (isPlainRecord(error)) return textOf(error.message)
  return ''
}

// 消息信封的来源标签 → 契约说话人语义。
function speakerOf(hostSourceKind) {
  if (hostSourceKind === 'user') return SPEAKER.HUMAN
  if (hostSourceKind === 'agent-message') return SPEAKER.AGENT
  if (hostSourceKind === 'tool') return SPEAKER.TOOL
  if (hostSourceKind === 'system-prompt' || hostSourceKind === 'system') return SPEAKER.SYSTEM
  if (hostSourceKind === 'developer') return SPEAKER.DEVELOPER
  return SPEAKER.OTHER
}

// 已获准进入该步的消息批次先于会话事件落盘；沿用事件适配器的真人来源口径。
export function hasAdmittedHumanMessage(messages) {
  return Array.isArray(messages) && messages.some((message) => isPlainRecord(message) && message.role === 'user'
    && isPlainRecord(message.source) && speakerOf(message.source.kind) === SPEAKER.HUMAN)
}

function hostKindOf(rawEvent) {
  if (!isPlainRecord(rawEvent)) return ''
  return textOf(rawEvent.type)
}

// ── ③ 各 DTO 类型的构造器（统一签名：(外层数据信封, 原始下标)） ────────────────
// user/message：快照通道给的是数据级消息对象（source/content 就在外层），
// 落盘行把消息信封嵌在外层 message 里，这里只用 nested 标出形态差异、不据此改写说话人。
function userEventOf(data, index) {
  const envelope = isPlainRecord(data) ? data : {}
  const source = isPlainRecord(envelope.source) ? envelope.source : {}
  return {
    kind: EVENT.USER,
    index,
    speaker: speakerOf(source.kind),
    label: textOf(source.kind),
    text: firstTextOf(envelope.content),
    texts: textsOf(envelope.content),
    nested: isPlainRecord(envelope.message),
  }
}

function toolCallEventOf(data, index) {
  const envelope = isPlainRecord(data) ? data : {}
  return {
    kind: EVENT.TOOL_CALL,
    index,
    name: textOf(envelope.name),
    callRef: textOrNull(envelope.callId),
    args: envelope.arguments,
  }
}

// tool/result 的两种既有形态都归一成 results 列表：
//   ① 信封自带 toolCallId（当前形态）→ 单条；
//   ② 信封 content 里嵌 tool-result 块（宿主兼容形态）→ 逐块一条（与既有计数的兜底分支同口径）。
// refused = 事件级错误（外层 error 存在）：此时既有消费点整体跳过，故 results 为空。
function toolResultPairsOf(subject, refused) {
  const results = []
  let callRef = null
  let succeeded = false
  if (!refused && subject !== null && Array.isArray(subject.content)) {
    if (typeof subject.toolCallId === 'string') {
      callRef = subject.toolCallId
      succeeded = subject.isError !== true
      results.push({ callRef, succeeded })
    } else {
      for (const block of subject.content) {
        if (!isPlainRecord(block) || block.type !== 'tool-result') continue
        if (typeof block.toolCallId !== 'string') continue
        const blockSucceeded = block.isError !== true
        if (callRef === null) {
          callRef = block.toolCallId
          succeeded = blockSucceeded
        }
        results.push({ callRef: block.toolCallId, succeeded: blockSucceeded })
      }
    }
  }
  return { callRef, succeeded, results }
}

function toolResultEventOf(data, index) {
  const envelope = isPlainRecord(data) ? data : {}
  const subject = isPlainRecord(envelope.message) ? envelope.message : null
  const refused = envelope.error !== undefined && envelope.error !== null
  const { callRef, succeeded, results } = toolResultPairsOf(subject, refused)
  return {
    kind: EVENT.TOOL_RESULT,
    index,
    callRef,
    succeeded,
    isError: subject !== null && subject.isError === true,
    refused,
    results,
    text: firstTextOf(subject !== null ? subject.content : null),
    errorText: errorTextOf(envelope.error),
  }
}

function subCallStartEventOf(data, index) {
  const envelope = isPlainRecord(data) ? data : {}
  return {
    kind: EVENT.SUB_CALL_START,
    index,
    name: textOf(envelope.name),
    subCallRef: textOrNull(envelope.subCallId),
    rootCallRef: textOrNull(envelope.rootCallId),
    parentCallRef: textOrNull(envelope.parentCallId),
    args: envelope.arguments,
  }
}

function subCallResultEventOf(data, index) {
  const envelope = isPlainRecord(data) ? data : {}
  return {
    kind: EVENT.SUB_CALL_RESULT,
    index,
    subCallRef: textOrNull(envelope.subCallId),
    name: textOf(envelope.name),
    rootCallRef: textOrNull(envelope.rootCallId),
    parentCallRef: textOrNull(envelope.parentCallId),
    isError: envelope.isError === true,
    succeeded: envelope.isError !== true,
    text: firstTextOf(envelope.content),
  }
}

// 消息类（assistant/system/developer）：消息信封嵌在外层 message 里，外层还有兄弟字段
// （assistant 的 usage、developer 的 turn/step）。信封缺失时退回外层本身，读不到就给缺省值。
function messageSubjectOf(envelope) {
  return isPlainRecord(envelope.message) ? envelope.message : envelope
}

function usageOf(value) {
  if (!isPlainRecord(value)) return null
  const usage = {}
  for (const key of USAGE_KEYS) usage[key] = finiteCountOrZero(value[key])
  return usage
}

function assistantEventOf(data, index) {
  const envelope = isPlainRecord(data) ? data : {}
  const subject = messageSubjectOf(envelope)
  const source = isPlainRecord(subject.source) ? subject.source : {}
  return {
    kind: EVENT.ASSISTANT,
    index,
    speaker: SPEAKER.AGENT,
    label: textOf(source.kind),
    text: firstTextOf(subject.content),
    texts: textsOf(subject.content),
    usage: usageOf(envelope.usage),
    model: textOf(source.model),
    provider: textOf(source.provider),
  }
}

function systemEventOf(data, index) {
  const envelope = isPlainRecord(data) ? data : {}
  const subject = messageSubjectOf(envelope)
  const source = isPlainRecord(subject.source) ? subject.source : {}
  return {
    kind: EVENT.SYSTEM,
    index,
    speaker: SPEAKER.SYSTEM,
    label: textOf(source.kind),
    text: firstTextOf(subject.content),
    texts: textsOf(subject.content),
  }
}

function developerEventOf(data, index) {
  const envelope = isPlainRecord(data) ? data : {}
  const subject = messageSubjectOf(envelope)
  const source = isPlainRecord(subject.source) ? subject.source : {}
  return {
    kind: EVENT.DEVELOPER,
    index,
    speaker: SPEAKER.DEVELOPER,
    label: textOf(source.kind),
    text: firstTextOf(subject.content),
    texts: textsOf(subject.content),
    turn: intOrNull(envelope.turn),
    step: intOrNull(envelope.step),
  }
}

function descriptorEventOf(data, index) {
  const envelope = isPlainRecord(data) ? data : {}
  return {
    kind: EVENT.DESCRIPTOR,
    index,
    mode: textOf(envelope.mode),
  }
}

function turnEndEventOf(data, index) {
  const envelope = isPlainRecord(data) ? data : {}
  const reason = isPlainRecord(envelope.reason) ? envelope.reason : {}
  return {
    kind: EVENT.TURN_END,
    index,
    turnEndReason: textOf(reason.kind),
    errorText: errorTextOf(reason.error),
  }
}

function unknownEventOf(rawEvent, index) {
  return {
    kind: EVENT.UNKNOWN,
    index,
    hostKind: hostKindOf(rawEvent),
  }
}

// ── ④ 对外入口 ───────────────────────────────────────────────────────────────
// 单行归一化：认不出的行（含非对象行、事件的标识不是字符串、以及数组形态的标识）落 UNKNOWN。
export function toSessionEventDto(rawEvent, index) {
  const at = Number.isInteger(index) && index >= 0 ? index : 0
  const hostKind = hostKindOf(rawEvent)
  const kind = Object.prototype.hasOwnProperty.call(HOST_EVENT_KINDS, hostKind) ? HOST_EVENT_KINDS[hostKind] : null
  const envelope = isPlainRecord(rawEvent) ? rawEvent.data : undefined
  switch (kind) {
    case EVENT.TOOL_CALL: return toolCallEventOf(envelope, at)
    case EVENT.TOOL_RESULT: return toolResultEventOf(envelope, at)
    case EVENT.SUB_CALL_START: return subCallStartEventOf(envelope, at)
    case EVENT.SUB_CALL_RESULT: return subCallResultEventOf(envelope, at)
    case EVENT.USER: return userEventOf(envelope, at)
    case EVENT.ASSISTANT: return assistantEventOf(envelope, at)
    case EVENT.SYSTEM: return systemEventOf(envelope, at)
    case EVENT.DEVELOPER: return developerEventOf(envelope, at)
    case EVENT.DESCRIPTOR: return descriptorEventOf(envelope, at)
    case EVENT.TURN_END: return turnEndEventOf(envelope, at)
    default: return unknownEventOf(rawEvent, at)
  }
}

// 核心入口：数组进、DTO 序列出；长度、顺序与入参一一对应，不去重、不排序、不丢弃。
export function toSessionEventDtos(rawEvents) {
  if (!Array.isArray(rawEvents)) return []
  const dtos = []
  for (let index = 0; index < rawEvents.length; index += 1) {
    dtos.push(toSessionEventDto(rawEvents[index], index))
  }
  return dtos
}

// 来源一：租约快照（observeSession 返回的不可变观察对象，事件数组在 events 上）。
export function sessionEventDtosOfLease(lease) {
  if (lease === null || typeof lease !== 'object') return []
  return toSessionEventDtos(lease.events)
}

// 来源二：同步快照（session.snapshotEvents() 的返回值）。与租约来源共用同一条归一化路径。
export function sessionEventDtosOfSnapshot(snapshot) {
  return toSessionEventDtos(snapshot)
}

// ── ⑤ 按类型筛选与计数（下游不必再判宿主标识字符串） ─────────────────────────
export function filterSessionEventDtos(dtos, kinds) {
  if (!Array.isArray(dtos)) return []
  const wanted = kinds instanceof Set ? kinds : new Set(Array.isArray(kinds) ? kinds : [kinds])
  return dtos.filter((dto) => isPlainRecord(dto) && wanted.has(dto.kind))
}

export function countSessionEventDtos(dtos) {
  const tally = {}
  for (const kind of Object.values(EVENT)) tally[kind] = 0
  if (!Array.isArray(dtos)) return tally
  for (const dto of dtos) {
    if (!isPlainRecord(dto)) continue
    if (Object.prototype.hasOwnProperty.call(tally, dto.kind)) tally[dto.kind] += 1
  }
  return tally
}

// ── ⑥ 宿主形态 ↔ DTO 对照表（唯一形状知识，新增消费方一律查此表） ───────
// | DTO 类型        | 宿主事件标识              | 读取的宿主字段                                                                 |
// | user            | user/message              | data.source.kind、data.content（快照通道为数据级消息对象）                     |
// | tool-call       | tool/call                 | data.name、data.callId、data.arguments                                         |
// | tool-result     | tool/result               | data.error（事件级）、data.message.toolCallId、data.message.isError、          |
// |                 |                           | data.message.content（含旧形态嵌在 content 里的 tool-result 块）               |
// | sub-call-start  | tool/ptc-dispatch-start   | data.name、data.subCallId、data.rootCallId、data.parentCallId、data.arguments  |
// | sub-call-result | tool/ptc-dispatch         | data.subCallId、data.name、data.isError、data.content、root/parentCallId       |
// | assistant       | assistant/message         | data.usage 四桶、data.message.source.model/provider、data.message.content      |
// | system          | system/message            | data.message.source.kind、data.message.content                                 |
// | developer       | developer/message         | data.turn、data.step、data.message.source.kind、data.message.content           |
// | descriptor      | subagent/descriptor       | data.mode                                                                      |
// | turn-end        | turn/end                  | data.reason.kind、data.reason.error.message                                    |
// | unknown         | 其它一切                  | 仅记录原始下标与原标识字符串（非对象行标识记 ''）                              |
// 说明：run_code 内嵌套调用的两个形态（ptc-dispatch-start / ptc-dispatch）拆成 sub-call-start 与
// sub-call-result 两类 DTO，身份字段统一叫 subCallRef，与普通直呼的 callRef 互不混用。
// 说明：宿主事件标识若给成字符串数组（历史防务形态），本适配器不猜语义，一律落 unknown 并保留下标。
// 说明：消息类 DTO（user/assistant/system/developer）同时给 text 与 texts：
//   text  = 首个文本块（既有消费方口径），texts = 全部文本块按原始顺序（非文本块不进入，无文本块为 []）。
//   只读 text 是形状收窄：标记落在第二块及以后时会漏判，需要全量包含判断时必须读 texts。
