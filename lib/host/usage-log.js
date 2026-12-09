// lib/host/usage-log.js — A 阶段 B7-1：会话用量日志解析适配器（会话日志格式的唯一访问点）。
// 定位：本文件是会话日志（sessions/<ws>/<sid>/session.v4.jsonl.zstd）格式知识的唯一真源——
//       zstd 多帧解帧、帧边界切分、v4 JSONL 行的事件识别与字段映射、用量四桶、会话身份事实、
//       错误诊断行三字段（ts/reason/message）构造只在此处发生。其它模块一律经本文件导出的常量与函数取用，
//       不再写 '"assistant/message"'、'"request/header"'、'inputTokens' 之类宿主行字面量，也不再自己解帧。
// 解帧取径（二选一，本文件选「迁入」）：zstdFrameEndAt（原 frameEndAt）与 logLinesOf（原 decodedLinesOf）
//       沿用 lib/usage-ledger.js 迁移前的既有实现逐行迁入——含 skippable frame 跳过、按帧 zstdDecompressSync、
//       TextDecoder 跨帧续接 UTF-8。不调用 pe-test 目录里的解帧实现：生产侧只保留这一份。
// 边界（B7-1）：不 import 宿主官方 SDK 包（只用 node:zlib 与项目自有 role-contract）；不写盘；不 spawn；
//       不做账本聚合（不合并行、不算身份键、不排序、不覆盖时间戳）也不做归档决策（不判白名单、不定增量、
//       不决定跳过与失败、不决定是否归档）。取消（协作停止）不是日志格式知识：适配器只在与原实现相同的
//       检查点调用注入的 options.checkCancel()，抛什么错误由调用方决定（账本传入 checkArchiveCancellation）。
// 降级总表（解析失败一律返回明确降级值，不抛错）：
//   帧级损坏（截断/非法 magic/解压失败）  → logLinesOf 抛错（与迁移前一致，由调用方计 decode-failed）
//   单行 JSON 解析失败                    → parseErrors += 1，该行丢弃（不产出半行 DTO）
//   行不是对象 / 事件类型未知              → 忽略
//   session 事件缺失                      → parseSessionLogText().session = null（账本按既有口径判不支持并跳过）
//   assistant/message 形状不符 / 四桶全 0  → 该事件不产出用量行（usageRowOf 返回 null，与账本折叠口径一致）
//   字段类型不符                          → 该字段取降级值 '' / 0 / null / false（不抛错）
//   DTO 键集固定：同一种 DTO 的键全部存在，缺省值取 null / '' / 0 / false / []，不出现形状漂移。

import { zstdDecompressSync } from 'node:zlib'
import { USAGE_ROLE_BY_PRESET } from '../role-contract.js'

// ── ① 常量区：宿主日志布局与用量口径 ─────────────────────────────────────────
// 会话日志文件名与版本号：只在此登记一次（账本枚举与会话版本判定都经这里取用）。
export const SESSION_LOG_FILE_NAME = 'session.v4.jsonl.zstd'
export const SESSION_LOG_VERSION = 4

// 用量四桶（宿主 usage 字段名，顺序即账本 tokens 数组下标顺序）：只在此登记一次。
export const USAGE_TOKEN_KEYS = Object.freeze([
  'inputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'outputTokens',
])

// 会话日志行的事件类型（v4 JSONL 的 type 取值）：宿主标识只在此登记一次。
export const SESSION_LOG_EVENT_TYPES = Object.freeze({
  session: 'session',
  usage: 'assistant/message',
  presetSelected: 'agent-preset/selected',
  requestHeader: 'request/header',
})

// 整行 JSON.parse 前的 O(n) 子串预筛标记：由事件类型逐字派生（'"' + type + '"'），
// 避免为几乎全部内容型事件（assistant 正文、工具输出）付解析代价。派生值与迁移前 EVENT_MARKERS 逐字相同。
const LOG_LINE_MARKER = Object.freeze(Object.fromEntries(
  Object.entries(SESSION_LOG_EVENT_TYPES).map(([key, type]) => [key, '"' + type + '"']),
))

// 用法行 DTO 的固定键集（供下游与验收逐项核对；role/sessionId/agentPreset 是会话级身份事实，
// 其余键与迁移前 usageOf 产出的用量对象同名同类型，账本聚合可直接沿用）。
export const USAGE_ROW_KEYS = Object.freeze([
  'sessionId',
  'agentPreset',
  'role',
  'provider',
  'model',
  'sourceKind',
  'usage',
  'tokens',
  'seq',
  'ts',
  'eventIndex',
])

// 会话身份事实 DTO 的固定键集。
export const SESSION_FACTS_KEYS = Object.freeze([
  'version',
  'sessionId',
  'cwd',
  'createdAt',
  'parentSessionId',
  'delegationDepth',
  'hasExplicitDepth',
  'agentPreset',
  'origin',
  'isChild',
  'role',
])

// 单文件解析结果的固定键集。
export const SESSION_LOG_PARSE_KEYS = Object.freeze([
  'session',
  'selectedPreset',
  'lineage',
  'usageRows',
  'parseErrors',
])

// 错误诊断行（logs/dsh-extra-plan/extra-plan-usage-errors.jsonl）的固定键集与顺序：ts/reason/message。
export const USAGE_ERROR_ROW_KEYS = Object.freeze(['ts', 'reason', 'message'])

// 用量角色的会话级取值：main = 主会话；child = 未映射到角色预设的子会话；'' = 身份未知（降级）。
export const USAGE_ROLE = Object.freeze({
  MAIN: 'main',
  CHILD: 'child',
  UNKNOWN: '',
})

// 首帧身份 DTO 的固定键集（与迁移前 firstFrameSessionOf 的返回键同名）。
export const FIRST_FRAME_IDENTITY_KEYS = Object.freeze(['sessionId', 'preset', 'parentSessionId', 'delegationDepth'])

// ── ② zstd 帧：切分与多帧解压 ────────────────────────────────────────────────
const ZSTD_MAGIC = 0xfd2fb528
const SKIPPABLE_MAGIC_MIN = 0x184d2a50
const SKIPPABLE_MAGIC_MAX = 0x184d2a5f

const noCancelCheck = () => undefined

function cancelCheckOf(options) {
  return isPlainObject(options) && typeof options.checkCancel === 'function' ? options.checkCancel : noCancelCheck
}

// 帧切分的最小实现（不 import 任何测试目录模块）：返回这一帧的结束偏移，缺损/非法块边界返回 null。
export function zstdFrameEndAt(bytes, start) {
  let cursor = start + 4
  const descriptor = bytes[cursor]
  if (descriptor === undefined) return null
  cursor += 1
  const singleSegment = (descriptor >> 5) & 1
  const frameContentSizeFlag = (descriptor >> 6) & 3
  const dictionaryFlag = descriptor & 3
  const checksumFlag = (descriptor >> 2) & 1
  if (!singleSegment) cursor += 1
  cursor += dictionaryFlag === 1 ? 1 : dictionaryFlag === 2 ? 2 : dictionaryFlag === 3 ? 4 : 0
  if (frameContentSizeFlag !== 0) cursor += frameContentSizeFlag === 1 ? 2 : frameContentSizeFlag === 2 ? 4 : 8
  else if (singleSegment) cursor += 1
  let last = false
  while (!last) {
    if (cursor + 3 > bytes.length) return null
    const blockHeader = bytes.readUIntLE(cursor, 3)
    const blockType = (blockHeader >> 1) & 3
    const blockSize = blockHeader >> 3
    if (blockType === 3 || blockSize > 0x20000) return null
    last = (blockHeader & 1) === 1
    // RLE 块的 Block_Size 是解压后长度，压缩载荷仅 1 字节。
    const payloadSize = blockType === 1 ? 1 : blockSize
    if (cursor + 3 + payloadSize > bytes.length) return null
    cursor += 3 + payloadSize
  }
  if (checksumFlag !== 0) cursor += 4
  return cursor <= bytes.length ? cursor : null
}

// 多帧输入按帧边界循环解压；帧间可能有 skippable frame，逐帧跳过。UTF-8 跨帧用流式解码器续接。
// 取消检查点与原实现一致（进循环、每帧前后、每 32 行、收尾）；未注入 options.checkCancel 时不检查。
export function* logLinesOf(bytes, options = {}) {
  const checkCancel = cancelCheckOf(options)
  if (!Buffer.isBuffer(bytes)) throw new TypeError('logLinesOf requires a Buffer')
  const decoder = new TextDecoder('utf-8')
  let cursor = 0
  let frames = 0
  let pending = ''
  let linesSinceCheck = 0
  checkCancel()
  while (cursor < bytes.length) {
    checkCancel()
    if (bytes.length - cursor < 4) throw new Error('truncated zstd frame header at byte ' + cursor)
    const magic = bytes.readUInt32LE(cursor)
    if (magic >= SKIPPABLE_MAGIC_MIN && magic <= SKIPPABLE_MAGIC_MAX) {
      if (bytes.length - cursor < 8) throw new Error('truncated skippable frame header at byte ' + cursor)
      const end = cursor + 8 + bytes.readUInt32LE(cursor + 4)
      if (end > bytes.length) throw new Error('truncated skippable frame at byte ' + cursor)
      cursor = end
      checkCancel()
      continue
    }
    if (magic !== ZSTD_MAGIC) throw new Error('unexpected bytes at byte ' + cursor)
    const end = zstdFrameEndAt(bytes, cursor)
    if (end === null) throw new Error('incomplete zstd frame at byte ' + cursor)
    // 取消检查点在 try 之外：注入的 checkCancel 抛什么就原样上抛（调用方错误码分类不在此处改写）。
    checkCancel()
    let chunk
    try {
      chunk = zstdDecompressSync(bytes.subarray(cursor, end))
    } catch (error) {
      throw new Error('zstd frame decode failed at byte ' + cursor + ': ' + (error instanceof Error ? error.message : String(error)))
    }
    checkCancel()
    frames += 1
    cursor = end
    pending += decoder.decode(chunk, { stream: true })
    let newline = pending.indexOf('\n')
    while (newline !== -1) {
      yield pending.slice(0, newline)
      pending = pending.slice(newline + 1)
      newline = pending.indexOf('\n')
      linesSinceCheck += 1
      if (linesSinceCheck >= 32) {
        linesSinceCheck = 0
        checkCancel()
      }
    }
  }
  checkCancel()
  if (frames === 0) throw new Error('no complete zstd frame')
  pending += decoder.decode()
  if (pending !== '') yield pending
  checkCancel()
}

// 首帧窗口判定：short＝窗口不足需扩窗，invalid＝结构非法直接降级，frame＝窗口已含完整首帧。
// 逐字沿用迁移前 firstFrameRangeWithin（512 → 8192 → 65536 → 整份的递进读取由调用方驱动）。
export function firstFrameRangeWithin(bytes, fileSize) {
  if (bytes.length < 4) return { state: bytes.length < fileSize ? 'short' : 'invalid' }
  let start = 0
  const magic = bytes.readUInt32LE(0)
  if (magic >= SKIPPABLE_MAGIC_MIN && magic <= SKIPPABLE_MAGIC_MAX) {
    if (bytes.length < 8) return { state: bytes.length < fileSize ? 'short' : 'invalid' }
    start = 8 + bytes.readUInt32LE(4)
  }
  if (start + 4 > bytes.length) return { state: start + 4 > fileSize ? 'invalid' : 'short' }
  if (bytes.readUInt32LE(start) !== ZSTD_MAGIC) return { state: 'invalid' }
  if (zstdFrameEndAt(bytes, start) === null) return { state: bytes.length < fileSize ? 'short' : 'invalid' }
  return { state: 'frame' }
}

// 首帧身份 DTO 的空值（结构非法或取不到时的明确降级值：preset 为空即非白名单，最终整体跳过）。
export function emptySessionIdentityOf(directoryName) {
  return { sessionId: stringOrEmpty(directoryName), preset: '', parentSessionId: '', delegationDepth: 0 }
}

// 只解首帧（窗口可能只含首帧）：会话 id / 预设 / 血缘。任何异常一律折叠为空身份，不抛错。
export function firstFrameSessionOf(bytes, directoryName) {
  const empty = emptySessionIdentityOf(directoryName)
  try {
    let start = 0
    if (bytes.length < 4) return empty
    const magic = bytes.readUInt32LE(0)
    if (magic >= SKIPPABLE_MAGIC_MIN && magic <= SKIPPABLE_MAGIC_MAX) {
      if (bytes.length < 8) return empty
      start = 8 + bytes.readUInt32LE(4)
    }
    if (start + 4 > bytes.length || bytes.readUInt32LE(start) !== ZSTD_MAGIC) return empty
    const end = zstdFrameEndAt(bytes, start)
    if (end === null) return empty
    const lines = zstdDecompressSync(bytes.subarray(start, end)).toString('utf8').split(/\r?\n/)
    let sessionId = stringOrEmpty(directoryName)
    let preset = ''
    let parentSessionId = ''
    let delegationDepth = 0
    let hasExplicitDepth = false
    let requestHeader = null
    for (const line of lines) {
      if (!line.includes(LOG_LINE_MARKER.session) && !line.includes(LOG_LINE_MARKER.presetSelected) && !line.includes(LOG_LINE_MARKER.requestHeader)) continue
      try {
        const event = JSON.parse(line)
        if (event.type === SESSION_LOG_EVENT_TYPES.session) {
          sessionId = stringOrEmpty(event.id) || stringOrEmpty(directoryName)
          preset = stringOrEmpty(event.agentPreset)
          parentSessionId = stringOrEmpty(event.parentSession)
          hasExplicitDepth = intOrNull(event.delegationDepth) !== null
          delegationDepth = hasExplicitDepth ? intOrNull(event.delegationDepth) : 0
        } else if (event.type === SESSION_LOG_EVENT_TYPES.presetSelected) {
          const selected = presetOfSelectedEvent(event)
          if (selected !== '') preset = selected
        } else if (event.type === SESSION_LOG_EVENT_TYPES.requestHeader) requestHeader = lineageOfRequestHeader(event)
      } catch (error) { /* 首帧里的坏行按既有口径忽略 */ }
    }
    if (parentSessionId === '' && requestHeader !== null) parentSessionId = requestHeader.parentSessionId
    if (!hasExplicitDepth && requestHeader !== null && requestHeader.delegationDepth !== null) delegationDepth = requestHeader.delegationDepth
    return { sessionId, preset, parentSessionId, delegationDepth }
  } catch (error) { return empty }
}

// ── ③ 事件提取：会话身份 / 用量行 / 预设 / 血缘 ──────────────────────────────
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key)
}

function finiteNumberOrZero(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

function stringOrEmpty(value) {
  return typeof value === 'string' ? value : ''
}

function intOrNull(value) {
  return Number.isInteger(value) && value >= 0 ? value : null
}

function isoTimestampOf(epochMs) {
  const value = typeof epochMs === 'number' && Number.isFinite(epochMs) ? epochMs : Date.now()
  return new Date(value).toISOString()
}

// 单条 session 事件的会话身份事实（未合并血缘兜底；isChild/role 待 resolvedSessionFactsOf 判定）。
export function sessionFactsOf(event, directoryName) {
  const source = isPlainObject(event) ? event : {}
  const id = stringOrEmpty(source.id) !== '' ? stringOrEmpty(source.id) : stringOrEmpty(directoryName)
  const delegationDepth = intOrNull(source.delegationDepth)
  return {
    version: Number.isInteger(source.version) ? source.version : null,
    sessionId: id,
    cwd: stringOrEmpty(source.cwd),
    createdAt: typeof source.createdAt === 'number' && Number.isFinite(source.createdAt) ? source.createdAt : null,
    parentSessionId: stringOrEmpty(source.parentSession),
    delegationDepth: delegationDepth === null ? 0 : delegationDepth,
    hasExplicitDepth: delegationDepth !== null,
    agentPreset: stringOrEmpty(source.agentPreset),
    origin: stringOrEmpty(source.origin),
    isChild: false,
    role: USAGE_ROLE.MAIN,
  }
}

// 会话身份合并：预设取最后一次 agent-preset/selected，血缘缺项由 request/header 兜底（口径逐字同迁移前），
// 然后派生会话级事实 isChild 与 role。role 是「会话是谁」的映射（preset → 角色），不是账本聚合。
export function resolvedSessionFactsOf(facts, selectedPreset, lineage) {
  if (!isPlainObject(facts)) return null
  const preset = stringOrEmpty(selectedPreset)
  const header = isPlainObject(lineage) ? lineage : null
  const parentSessionId = facts.parentSessionId !== '' ? facts.parentSessionId : header === null ? '' : stringOrEmpty(header.parentSessionId)
  const lineageDepth = header === null ? null : intOrNull(header.delegationDepth)
  const delegationDepth = facts.hasExplicitDepth ? facts.delegationDepth : lineageDepth === null ? 0 : lineageDepth
  const agentPreset = preset !== '' ? preset : facts.agentPreset
  const isChild = delegationDepth > 0 || parentSessionId !== '' || facts.origin === 'subagent'
  const role = isChild ? (hasOwn(USAGE_ROLE_BY_PRESET, agentPreset) ? USAGE_ROLE_BY_PRESET[agentPreset] : USAGE_ROLE.CHILD) : USAGE_ROLE.MAIN
  return { ...facts, parentSessionId, delegationDepth, agentPreset, isChild, role }
}

// assistant/message 事件 → 用量行 DTO；形状不符或四桶全 0 返回 null（与账本折叠口径一致）。
// context: { session: 会话身份事实 | null, eventIndex: 行号, directoryName: 目录名兜底 }
export function usageRowOf(event, context = {}) {
  if (!isPlainObject(event)) return null
  const data = event.data
  if (!isPlainObject(data)) return null
  const usage = data.usage
  if (!isPlainObject(usage)) return null
  const tokens = USAGE_TOKEN_KEYS.map((key) => finiteNumberOrZero(usage[key]))
  let total = 0
  for (const token of tokens) total += token
  if (total === 0) return null
  const message = data.message
  const source = isPlainObject(message) ? message.source : undefined
  const buckets = {}
  for (let index = 0; index < USAGE_TOKEN_KEYS.length; index += 1) buckets[USAGE_TOKEN_KEYS[index]] = tokens[index]
  const session = isPlainObject(context.session) ? context.session : null
  const eventIndex = Number.isInteger(context.eventIndex) && context.eventIndex >= 0 ? context.eventIndex : 0
  return {
    sessionId: session === null ? stringOrEmpty(context.directoryName) : stringOrEmpty(session.sessionId),
    agentPreset: session === null ? '' : stringOrEmpty(session.agentPreset),
    role: session === null ? USAGE_ROLE.UNKNOWN : stringOrEmpty(session.role),
    provider: isPlainObject(source) ? stringOrEmpty(source.provider) : '',
    model: isPlainObject(source) ? stringOrEmpty(source.model) : '',
    sourceKind: isPlainObject(source) ? stringOrEmpty(source.kind) : '',
    usage: buckets,
    tokens,
    seq: intOrNull(event.seq),
    ts: isoTimestampOf(event.time),
    eventIndex,
  }
}

// agent-preset/selected 事件：会话中途切换预设时以最后一次为准（多种载荷形状都认，取不到就忽略）。
function presetOfSelectedEvent(event) {
  const candidates = [event.agentPreset, event.preset]
  if (isPlainObject(event.data)) candidates.push(event.data.agentPreset, event.data.preset, event.data.id)
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate !== '') return candidate
  }
  return ''
}

// request/header 事件：parentSession/delegationDepth 的兜底来源（session 事件缺失这两项时才用）。
function lineageOfRequestHeader(event) {
  const data = event.data
  const header = isPlainObject(data) ? data.header : undefined
  if (!isPlainObject(header)) return null
  const parentSessionId = stringOrEmpty(header.parentSession)
  const delegationDepth = intOrNull(header.delegationDepth)
  if (parentSessionId === '' && delegationDepth === null) return null
  return { parentSessionId, delegationDepth }
}

// ── ④ 单文件解析：唯一产出用量行 DTO 的入口 ──────────────────────────────────
// lines 可以是数组，也可以是 logLinesOf 的生成器（逐行消费，解码错误在消费时抛出，与迁移前同点）。
export function parseSessionLogText(lines, directoryName, options = {}) {
  const checkCancel = cancelCheckOf(options)
  const state = {
    session: null,
    selectedPreset: '',
    lineage: null,
    usageRows: [],
    parseErrors: 0,
  }
  const rawUsage = []
  let lineIndex = 0
  for (const line of lines) {
    checkCancel()
    const eventIndex = lineIndex
    lineIndex += 1
    if (typeof line !== 'string') continue
    if (line.trim() === '') continue
    const maybeSession = line.includes(LOG_LINE_MARKER.session)
    const maybeUsage = line.includes(LOG_LINE_MARKER.usage)
    const maybePreset = line.includes(LOG_LINE_MARKER.presetSelected)
    const maybeHeader = line.includes(LOG_LINE_MARKER.requestHeader)
    if (!maybeSession && !maybeUsage && !maybePreset && !maybeHeader) continue
    let event
    try {
      event = JSON.parse(line)
    } catch (error) {
      state.parseErrors += 1
      continue
    }
    if (!isPlainObject(event)) continue
    if (event.type === SESSION_LOG_EVENT_TYPES.session) {
      if (state.session === null) state.session = sessionFactsOf(event, directoryName)
      continue
    }
    if (event.type === SESSION_LOG_EVENT_TYPES.usage) {
      rawUsage.push({ event, eventIndex })
      continue
    }
    if (event.type === SESSION_LOG_EVENT_TYPES.presetSelected) {
      const preset = presetOfSelectedEvent(event)
      if (preset !== '') state.selectedPreset = preset
      continue
    }
    if (event.type === SESSION_LOG_EVENT_TYPES.requestHeader) {
      const lineage = lineageOfRequestHeader(event)
      if (lineage !== null) state.lineage = lineage
    }
  }
  checkCancel()
  const session = resolvedSessionFactsOf(state.session, state.selectedPreset, state.lineage)
  for (const item of rawUsage) {
    const row = usageRowOf(item.event, { session, eventIndex: item.eventIndex, directoryName })
    if (row !== null) state.usageRows.push(row)
  }
  return {
    session,
    selectedPreset: state.selectedPreset,
    lineage: state.lineage,
    usageRows: state.usageRows,
    parseErrors: state.parseErrors,
  }
}

// ── ⑤ 错误诊断行：ts/reason/message 三字段的唯一构造点 ───────────────────────
// 键顺序 ts → reason → message 与迁移前逐字一致（JSON.stringify 保持插入顺序）。
export function usageErrorRowOf(reason, message) {
  return { ts: new Date().toISOString(), reason: String(reason), message: String(message) }
}

// 诊断文件的一次 append 载荷（含行尾 \n）；写盘动作本身留在调用方（账本 recordDiagnostic）。
export function usageErrorLineOf(reason, message) {
  return JSON.stringify(usageErrorRowOf(reason, message)) + '\n'
}
