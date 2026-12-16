// _shared/session-fixture.mjs — step-06-08-v4取证回归专用夹具
// 本模块是 step-06-08-v4取证回归.mjs 专用的 v4 合成会话夹具构造器（session / request-header /
// tool-call / tool-result 事件、session.v4.jsonl.zstd 落盘、zstd 帧与多帧/可跳过帧构造）。
// 全仓唯一消费者即该脚本（step-06-08:11 import 全 11 项导出）。
// 依赖：node 内置模块（node:fs、node:path、node:zlib）、lib/host/contract.js 与 lib/host/session-events.js
//       的事件常量与映射，以及 ./zstd-frames.mjs；不 import 宿主包，不依赖断言设施。
// 口径（B6-3）：本夹具产出的是「宿主原始事件行」（落盘为 session.v4.jsonl.zstd 的 { type, data } 行），
//       不是 contract 的事件 DTO。契约只定义插件自有 DTO 语义、明令不出现宿主事件标识，故此处不手写宿主标识：
//       行类型经 session-events.js 的 HOST_EVENT_KINDS 反查（DTO kind → 宿主 type），语义取值取契约常量；
//       HOST_EVENT_KINDS 未覆盖的两类纯宿主行（会话头 session、agent/inbox/spliced）集中声明于 HOST_ONLY_TYPE。
// 字节：data 的键序逐字沿用迁移前顺序，落盘 JSONL 与迁移前逐字节一致（取证见 .extra-plan/_eq-b6/）。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { DESCRIPTOR_MODE, EVENT } from '../../lib/host/contract.js'
import { HOST_EVENT_KINDS } from '../../lib/host/session-events.js'
import { decodedJsonlLines, framesOf } from './zstd-frames.mjs'

// 宿主事件标识的唯一清单在 lib/host/session-events.js（宿主标识 ↔ DTO 类型一一对应）；夹具按 DTO kind 反查宿主
// type，故文件内不再出现这几类宿主标识字面量。映射缺失或非唯一即抛错，避免静默写出错形状的行。
const hostTypeOf = (kind) => {
  const hostTypes = Object.keys(HOST_EVENT_KINDS).filter((hostKind) => HOST_EVENT_KINDS[hostKind] === kind)
  if (hostTypes.length !== 1) throw new Error('session-events 未声明唯一的宿主事件标识: ' + kind)
  return hostTypes[0]
}

const HOST_TYPE = Object.freeze({
  TOOL_CALL: hostTypeOf(EVENT.TOOL_CALL),
  TOOL_RESULT: hostTypeOf(EVENT.TOOL_RESULT),
  DESCRIPTOR: hostTypeOf(EVENT.DESCRIPTOR),
})

// 纯宿主行：HOST_EVENT_KINDS 没有对应 DTO（适配器按对照表「其它一切」归一为 UNKNOWN），契约只认自有语义、
// 不含宿主标识，无处取常量，故在此单处声明；其余宿主标识一律经 HOST_EVENT_KINDS 反查。
const HOST_ONLY_TYPE = Object.freeze({
  SESSION: 'session',
  INBOX_SPLICED: 'agent/inbox/spliced',
})

// 宿主事件行信封：{ type, data }，键序与迁移前手写字面量一致（落盘字节依赖该顺序）。
const hostEvent = (type, data) => ({ type, data })

const session = (id, fields) => hostEvent(HOST_ONLY_TYPE.SESSION, { id, ...fields })
const descriptor = () => hostEvent(HOST_TYPE.DESCRIPTOR, { mode: DESCRIPTOR_MODE.CONTINUABLE })
const call = (name, callId, argumentsValue) => hostEvent(HOST_TYPE.TOOL_CALL, { name, callId, arguments: JSON.stringify(argumentsValue) })
// 宿主消息信封（id/role/source/toolCallId/content 是宿主消息字段，不是 contract DTO 字段）：规范 tool 消息形态。
// 不借用 contract 的 SPEAKER 常量当宿主 role/source.kind：两者语义不同源，混用会掩盖「宿主行 vs DTO」口径。
const canonicalResultMessage = (callId, isError, text) => ({
  id: 'result-' + callId,
  role: 'tool',
  source: { kind: 'tool', callId },
  toolCallId: callId,
  ...(isError === undefined ? {} : { isError }),
  content: [{ type: 'text', text }],
})
const result = (callId, isError, text) => hostEvent(HOST_TYPE.TOOL_RESULT, { message: canonicalResultMessage(callId, isError, text) })
const inboxResult = (callId, text) => hostEvent(HOST_ONLY_TYPE.INBOX_SPLICED, { message: canonicalResultMessage(callId, true, text) })
const badIdentityResult = (callId, text) => hostEvent(HOST_TYPE.TOOL_RESULT, { message: { ...canonicalResultMessage(callId, true, text), source: { kind: 'tool', callId: 'other-' + callId } } })

function writeSession(directory, fileName, events) {
  mkdirSync(directory, { recursive: true })
  const jsonl = events.map((event) => JSON.stringify(event)).join('\n') + '\n'
  writeFileSync(join(directory, fileName), zstdCompressSync(Buffer.from(jsonl, 'utf8')))
}

function replayJsonl(file) {
  const compressed = readFileSync(file)
  const frameCount = framesOf(compressed).length
  const rows = []
  try {
    for (const { lineNo, line } of decodedJsonlLines(compressed)) {
      if (line.trim() === '') continue
      rows.push({ lineNo, line })
    }
  } catch (error) {
    throw new Error('session-fixture replayJsonl failed: ' + file + ': ' + (error instanceof Error ? error.message : String(error)), { cause: error })
  }
  const invalidRows = []
  for (const row of rows) {
    try { JSON.parse(row.line) } catch (error) {
      invalidRows.push({ lineNo: row.lineNo, error: error instanceof Error ? error.message : String(error) })
    }
  }
  return { file, frameCount, rowCount: rows.length, invalid: invalidRows.length, invalidRows }
}

function syntheticFrame(blocks, contentSize) {
  const header = Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x20, contentSize])
  const parts = [header]
  for (const block of blocks) {
    const blockHeader = Buffer.alloc(3)
    const value = (block.size << 3) | (block.type << 1) | (block.last ? 1 : 0)
    blockHeader.writeUIntLE(value, 0, 3)
    parts.push(blockHeader, block.payload)
  }
  return Buffer.concat(parts)
}

function g5MultiFrame(raw, cuts) {
  const frames = []
  let start = 0
  for (const end of cuts) {
    if (end > start) frames.push(zstdCompressSync(raw.subarray(start, end)))
    start = end
  }
  if (start !== raw.length) throw new Error('g5MultiFrame cuts 必须以 raw.length 结束')
  return Buffer.concat(frames)
}
function skippable(payload) {
  const frame = Buffer.alloc(8 + payload.length)
  frame.writeUInt32LE(0x184d2a50, 0)
  frame.writeUInt32LE(payload.length, 4)
  payload.copy(frame, 8)
  return frame
}

export { badIdentityResult, call, descriptor, g5MultiFrame, inboxResult, replayJsonl, result, session, skippable, syntheticFrame, writeSession }
