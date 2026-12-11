// lib/host/contract.js — A 阶段 B3-1：插件内部事件与会话 DTO 契约（唯一形状真源）。
// 定位：纯数据契约。只有类型常量、形状键清单与纯校验函数；不 import 宿主包、不访问磁盘、不派生外部进程、
//       无副作用，也不做业务判定（闸门判定留在 lib/gate-decisions.js，预算策略留在 lib/planner-budget.js）。
// 语义：DTO 字段不复刻宿主形状，按插件自有语义建模（字段名与宿主同名的三组见下方边界行）；宿主事件形状的读取与归一化只发生在
//       lib/host/session-events.js，两文件的逐项对照表见该文件末尾注释与 .extra-plan/_eq-b3/README.md。
// 约定：适配器产出的 DTO，同一 kind 的键集合固定且全部存在；缺省值取 null / '' / 0 / [] / false，
//       便于下游按固定形状消费、也便于逐项比对（不出现「字段有时在有时不在」的形状漂移）。
// 边界：本文件不出现任何宿主事件标识——EVENT 是插件自有语义名，与宿主事件字符串的对应关系只在 lib/host/session-events.js 维护。
// 边界（字段名）：实际有三组字段名刻意与宿主同名——① 会话头六键（id／parentSession／origin／delegationDepth／agentPreset／cwd，其中 SESSION_ORIGIN 取值 main／subagent 与宿主同值）；② 用量四桶（inputTokens／cacheReadTokens／cacheWriteTokens／outputTokens）；③ 事件字段（name／isError／model／provider／turn／step／mode）；三组与宿主形态的逐项对照表见 lib/host/session-events.js 末尾注释；其余（speaker／label／text／texts／callRef／subCallRef／args／succeeded／refused／errorText／turnEndReason／hostKind 等）为插件自有命名。

export const CONTRACT_VERSION = 'b3-1'

// ── ① 事件类型常量 ────────────────────────────────────────────────────────────
// 事件标识是插件自有语义的短横线名，与宿主事件字符串无关（对应关系只在适配器里维护）。
export const EVENT = Object.freeze({
  USER: 'user',
  TOOL_CALL: 'tool-call',
  TOOL_RESULT: 'tool-result',
  SUB_CALL_START: 'sub-call-start',
  SUB_CALL_RESULT: 'sub-call-result',
  ASSISTANT: 'assistant',
  SYSTEM: 'system',
  DEVELOPER: 'developer',
  DESCRIPTOR: 'descriptor',
  TURN_END: 'turn-end',
  UNKNOWN: 'unknown',
})

export const EVENT_KINDS = Object.freeze(Object.values(EVENT))

// ── ② 说话人语义 ──────────────────────────────────────────────────────────────
// USER/SYSTEM/DEVELOPER/ASSISTANT 事件的来源标签：human = 人类输入，agent = 代理续轮消息，
// tool = 工具结果，system/developer = 宿主注入的系统/开发者指令，other = 其余生产者（插件提醒等）。
export const SPEAKER = Object.freeze({
  HUMAN: 'human',
  AGENT: 'agent',
  TOOL: 'tool',
  SYSTEM: 'system',
  DEVELOPER: 'developer',
  OTHER: 'other',
})

export const SPEAKER_VALUES = Object.freeze(Object.values(SPEAKER))

// ── ③ 会话血缘常量 ────────────────────────────────────────────────────────────
// 会话头的来源取值：主会话与派生子会话（子代理）。派生深度 0 表示主会话。
export const SESSION_ORIGIN = Object.freeze({
  MAIN: 'main',
  SUBAGENT: 'subagent',
})

// 子代理描述符的三种已知形态；识别不到的形态按原样字符串保留（不在此常量表内）。
export const DESCRIPTOR_MODE = Object.freeze({
  CONTINUABLE: 'continuable',
  ONE_SHOT: 'one-shot',
  UNKNOWN: '',
})

// ── ④ 形状键清单 ──────────────────────────────────────────────────────────────
// 会话头 DTO：跨会话读取都必须经这六个字段，下游不再摸宿主会话对象。
export const SESSION_HEADER_KEYS = Object.freeze([
  'id',
  'parentSession',
  'origin',
  'delegationDepth',
  'agentPreset',
  'cwd',
])

// 用量 DTO：四桶恒存在且非负；total 由消费方自行相加（契约不定义合并口径）。
export const USAGE_KEYS = Object.freeze([
  'inputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'outputTokens',
])

// 事件 DTO 的基础键（所有 kind 共有）：kind = 事件标识，index = 原始序列下标（不重排、不去重的锚）。
export const SESSION_EVENT_BASE_KEYS = Object.freeze(['kind', 'index'])

// 事件 DTO 的 kind 专属键（与基础键合起来即该 kind 的完整键集合）。
// 消息类 DTO（user / assistant / system / developer）的文本有两条通道，口径不许混用：
//   text  = 首个文本块的文本（既有消费方的口径，保持不变；无文本块时为 ''）；
//   texts = 全部文本块的文本，按原始块顺序（只收文本块，工具结果等非文本块不进入；
//           无文本块时为 []，绝不为 undefined）。
// 只读 text 会收窄语义：当判定标记落在第二个及以后的文本块时，首块口径会漏判，
// 需要「全部文本块」语义时一律读 texts（例如预算提醒标记的存在性判断）。
export const EVENT_FIELDS = Object.freeze({
  [EVENT.USER]: Object.freeze(['speaker', 'label', 'text', 'texts', 'nested']),
  [EVENT.TOOL_CALL]: Object.freeze(['name', 'callRef', 'args']),
  [EVENT.TOOL_RESULT]: Object.freeze(['callRef', 'succeeded', 'isError', 'refused', 'results', 'text', 'errorText']),
  [EVENT.SUB_CALL_START]: Object.freeze(['name', 'subCallRef', 'rootCallRef', 'parentCallRef', 'args']),
  [EVENT.SUB_CALL_RESULT]: Object.freeze(['subCallRef', 'name', 'rootCallRef', 'parentCallRef', 'isError', 'succeeded', 'text']),
  [EVENT.ASSISTANT]: Object.freeze(['speaker', 'label', 'text', 'texts', 'usage', 'model', 'provider']),
  [EVENT.SYSTEM]: Object.freeze(['speaker', 'label', 'text', 'texts']),
  [EVENT.DEVELOPER]: Object.freeze(['speaker', 'label', 'text', 'texts', 'turn', 'step']),
  [EVENT.DESCRIPTOR]: Object.freeze(['mode']),
  [EVENT.TURN_END]: Object.freeze(['turnEndReason', 'errorText']),
  [EVENT.UNKNOWN]: Object.freeze(['hostKind']),
})

// ── ⑤ 纯校验函数（只判形状，不判业务） ───────────────────────────────────────
function isPlainRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isFiniteCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isDepth(value) {
  return Number.isInteger(value) && value >= 0
}

function isText(value) {
  return typeof value === 'string'
}

function isTextOrNull(value) {
  return value === null || typeof value === 'string'
}

function isIntOrNull(value) {
  return value === null || Number.isInteger(value)
}

// 工具入参槽位：原样保留适配器拿到的值（字符串或已解析对象等），只排除函数。
function isArgumentCarrier(value) {
  return value === undefined || value === null || typeof value !== 'function'
}

// 会话头 DTO 形状校验：id 非空字符串；parentSession 为 null 或字符串；origin/agentPreset/cwd 为字符串；
// delegationDepth 为非负整数（缺失按 0）。
export function isSessionHeader(value) {
  if (!isPlainRecord(value)) return false
  if (typeof value.id !== 'string' || value.id === '') return false
  if (!isTextOrNull(value.parentSession)) return false
  if (!isText(value.origin)) return false
  if (!isDepth(value.delegationDepth)) return false
  if (!isText(value.agentPreset)) return false
  if (!isText(value.cwd)) return false
  return true
}

// 用量 DTO 形状校验：四桶齐备且都是非负有限数。
export function isUsage(value) {
  if (!isPlainRecord(value)) return false
  for (const key of USAGE_KEYS) {
    if (!isFiniteCount(value[key])) return false
  }
  return true
}

function checkEventField(key, value, problems) {
  const requireText = () => {
    if (!isText(value)) problems.push(key + ' 必须是字符串')
  }
  switch (key) {
    case 'index':
      if (!isDepth(value)) problems.push('index 必须是非负整数')
      return
    case 'results':
      if (!Array.isArray(value)) {
        problems.push('results 必须是数组')
        return
      }
      for (let i = 0; i < value.length; i += 1) {
        const item = value[i]
        if (!isPlainRecord(item)) {
          problems.push('results[' + i + '] 必须是普通对象')
          continue
        }
        if (!isText(item.callRef)) problems.push('results[' + i + '].callRef 必须是字符串')
        if (typeof item.succeeded !== 'boolean') problems.push('results[' + i + '].succeeded 必须是布尔')
      }
      return
    case 'succeeded':
    case 'isError':
    case 'refused':
    case 'nested':
      if (typeof value !== 'boolean') problems.push(key + ' 必须是布尔')
      return
    case 'callRef':
    case 'subCallRef':
    case 'rootCallRef':
    case 'parentCallRef':
      if (!isTextOrNull(value)) problems.push(key + ' 必须是 null 或字符串')
      return
    case 'args':
      if (!isArgumentCarrier(value)) problems.push('args 不能是函数')
      return
    case 'texts':
      if (!Array.isArray(value)) {
        problems.push('texts 必须是字符串数组')
        return
      }
      for (let i = 0; i < value.length; i += 1) {
        if (!isText(value[i])) problems.push('texts[' + i + '] 必须是字符串')
      }
      return
    case 'usage':
      if (value !== null && !isUsage(value)) problems.push('usage 必须是 null 或用量 DTO')
      return
    case 'turn':
    case 'step':
      if (!isIntOrNull(value)) problems.push(key + ' 必须是 null 或整数')
      return
    case 'speaker':
      if (!SPEAKER_VALUES.includes(value)) problems.push('speaker 必须是说话人常量之一')
      return
    default:
      requireText()
  }
}

// 单个事件 DTO 的形状问题清单（空数组 = 合规）。纯函数，供自检与回归取证直接打印。
export function sessionEventProblems(value) {
  const problems = []
  if (!isPlainRecord(value)) {
    problems.push('事件 DTO 必须是普通对象')
    return problems
  }
  if (!EVENT_KINDS.includes(value.kind)) problems.push('kind 不在事件类型常量表内')
  if (!isDepth(value.index)) problems.push('index 必须是非负整数')
  const fields = EVENT_FIELDS[value.kind]
  if (fields === undefined) return problems
  for (const key of fields) {
    if (!(key in value)) {
      problems.push('缺字段 ' + key)
      continue
    }
    checkEventField(key, value[key], problems)
  }
  return problems
}

// 单个事件 DTO 是否合规。
export function isSessionEvent(value) {
  return sessionEventProblems(value).length === 0
}

// 事件 DTO 序列是否合规（逐项校验，顺序无关）。
export function isSessionEventSequence(value) {
  if (!Array.isArray(value)) return false
  for (const item of value) {
    if (!isSessionEvent(item)) return false
  }
  return true
}
