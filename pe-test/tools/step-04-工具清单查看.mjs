// step-04-工具清单查看.mjs — 读取显式选择 session 的逻辑 JSONL，报告模型可见工具。
// 默认摘要模式：node step-04-工具清单查看.mjs <显式会话目录路径> | --session-dir <单会话目录> | --session <ID> --sessions-dir <根>
// 严格模式：node step-04-工具清单查看.mjs <显式会话目录路径> --messages [--request-trace <工作区trace>]（也可用公共 --session-dir 或 --session/--sessions-dir）
// 裸目录名不是路径，需改用公共 --session-dir 或 --session/--sessions-dir 选项；无显式选择时 NOT-RUN，不探测会话目录。
import fs from 'node:fs'
import path from 'node:path'
import { decodedJsonlLines } from '../_shared/zstd-frames.mjs'
import { authorizedSessionLogPath, findSession } from '../_shared/session-finder.mjs'
import { parseMaintenanceArgs, createMaintenanceContext } from '../_shared/workspace-paths.mjs'
import { validateReadTarget } from '../../lib/path-policy.js'
import { CORDIS_PRESENTATION_TOOLS } from '../../lib/assembly-presentation.js'
import { createOutput, createBoundedEmitter } from '../_shared/test-output.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { forensic: true })

const maintenanceArgs = parseMaintenanceArgs(process.argv.slice(2))
const maintenanceContext = createMaintenanceContext(maintenanceArgs)
const argv = maintenanceArgs.domainArgv
const output = createOutput({ argv })
const compactEmitter = createBoundedEmitter({ maxLines: 200, maxLineLength: 1000 })
const NL = String.fromCharCode(10)
// 创造类技能集合：只认 dsh-doc；旧三名（0.2.2 rc.1 兼容技能）已随版本面收窄移除，不得再加回。
const CREATIVE_SKILLS = new Set(['dsh-doc'])
function jsonText(value) {
  try { return JSON.stringify(value) } catch { return 'null' }
}
function textOf(value, depth = 0) {
  if (depth > 8 || value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map((item) => textOf(item, depth + 1)).filter(Boolean).join(NL)
  if (typeof value !== 'object') return ''
  const parts = []
  for (const key of ['text', 'content', 'parts', 'messages', 'system']) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      const part = textOf(value[key], depth + 1)
      if (part !== '') parts.push(part)
    }
  }
  return parts.join(NL)
}
function skillCatalogSources(value, out = [], seen = new Set(), depth = 0) {
  if (depth > 8 || value === null || typeof value !== 'object' || seen.has(value)) return out
  seen.add(value)
  if (value.kind === 'skill-catalog' && Array.isArray(value.entries)) out.push(value)
  if (Array.isArray(value)) for (const item of value) skillCatalogSources(item, out, seen, depth + 1)
  else for (const item of Object.values(value)) skillCatalogSources(item, out, seen, depth + 1)
  return out
}
function systemTextHits(systemText) {
  const c7 = CORDIS_PRESENTATION_TOOLS.filter((name) => systemText.includes(name))
  return {
    ptcInstruction: systemText.includes('Writing code for run_code') || systemText.includes('Only the run_code transport is directly callable') || systemText.includes('tools:ptc-only') || systemText.includes('PTC'),
    readHostText: systemText.includes('Use the read tool') && systemText.includes('not shell commands like cat'),
    readHint: systemText.includes('run_code 调用 read 示例') && systemText.includes('tools.read') && systemText.includes('file_path'),
    minimalRead: (systemText.includes('read:') || systemText.includes('tools.read')) && systemText.includes('file_path') && systemText.includes('offset') && systemText.includes('limit'),
    sdkRenderer: /^(?:tools\.[A-Za-z_$][A-Za-z0-9_$]*|tools\[("(?:[^"\\]|\\.)*")\]): \(args: /m.test(systemText),
    c7,
    toolCordis: systemText.includes('tool:cordis'),
  }
}
function headerOf(event) {
  const data = event !== null && typeof event === 'object' && event.data !== null && typeof event.data === 'object' ? event.data : {}
  return data.header !== null && typeof data.header === 'object' ? data.header : data
}
function eventTypes(event) {
  return Array.isArray(event?.type) ? event.type.map((type) => String(type)) : [String(event?.type)]
}
function parseRecordsStrict(bytes) {
  const records = []
  for (const { lineNo: line, line: raw } of decodedJsonlLines(bytes)) {
    if (raw.trim() === '') continue
    let event
    try { event = JSON.parse(raw) } catch (error) { throw new Error('坏JSON行 line=' + line + ': ' + (error instanceof Error ? error.message : String(error))) }
    records.push({ line, event, types: eventTypes(event) })
  }
  if (records.length === 0) throw new Error('逻辑JSONL为空')
  const seqs = records.map((record) => record.event?.seq).filter((seq) => Number.isInteger(seq))
  for (let index = 1; index < seqs.length; index += 1) if (seqs[index] !== seqs[index - 1] + 1) throw new Error('seq不连续: ' + seqs[index - 1] + ' -> ' + seqs[index])
  return records
}
function physicalMeta(records, dir) {
  let id = ''
  let version
  let cwd = ''
  for (const record of records) {
    const event = record.event
    const data = event?.data && typeof event.data === 'object' ? event.data : {}
    const header = data.header && typeof data.header === 'object' ? data.header : event?.header && typeof event.header === 'object' ? event.header : {}
    if (record.types.includes('session')) {
      if (typeof event?.version === 'number') version = event.version
      if (typeof data.version === 'number') version = data.version
      if (typeof event?.id === 'string') id = event.id
      if (typeof data.id === 'string') id = data.id
      if (typeof header.id === 'string') id = header.id
    }
    if (typeof event?.cwd === 'string') cwd = event.cwd
    if (typeof data.cwd === 'string') cwd = data.cwd
    if (typeof header.cwd === 'string') cwd = header.cwd
  }
  if (id === '') throw new Error('物理header缺Session id: ' + dir)
  if (!Number.isInteger(version)) throw new Error('物理header缺version: ' + dir)
  if (cwd === '') throw new Error('物理header缺cwd: ' + dir)
  return { id, version, cwd }
}
function sourceOfMessage(message) {
  return message !== null && typeof message === 'object' && message.source !== undefined ? message.source : undefined
}
function messageFromEvent(record) {
  const type = record.types
  const event = record.event
  const data = event?.data
  if (type.includes('user/message')) return data?.message ?? data
  if (type.includes('system/message') || type.includes('developer/message') || type.includes('assistant/message') || type.includes('tool/result')) return data?.message
  return undefined
}
function systemMessagesOf(records) {
  let firstText = null
  let latestText = null
  for (const record of records) {
    if (!record.types.includes('system/message')) continue
    const message = messageFromEvent(record)
    if (message === undefined) continue
    const source = sourceOfMessage(message)
    if (source === null || typeof source !== 'object' || source.kind !== 'system-prompt') continue
    const entry = { line: record.line, text: textOf(message) }
    if (firstText === null) firstText = entry
    latestText = entry
  }
  return { firstText, latestText }
}
function strictMessages(records, meta) {
  const messageRows = []
  const inboxOnly = []
  const systemMessages = systemMessagesOf(records)
  const headerSeqEntries = []
  for (const record of records) if (record.types.includes('request/header') && Number.isInteger(record.event?.seq)) headerSeqEntries.push({ line: record.line, seq: record.event.seq })
  const adjacentHeaderSeqAt = (line) => {
    let previous = null
    for (const entry of headerSeqEntries) {
      if (entry.line > line) return entry.seq
      if (entry.line < line) previous = entry.seq
    }
    return previous
  }
  let precedingToolCalls = 0
  let headerSeq = null
  for (const record of records) {
    const event = record.event
    if (record.types.includes('request/header')) {
      const header = headerOf(event)
      headerSeq = Number.isInteger(event.seq) ? event.seq : headerSeq
      const headerTools = Array.isArray(header.tools) ? header.tools : []
      const phaseSystemMessage = precedingToolCalls === 0 ? systemMessages.firstText : systemMessages.latestText
      const phaseText = phaseSystemMessage === null ? '' : phaseSystemMessage.text
      if (output.mode === 'full') console.log('HEADER line=' + record.line + ' seq=' + String(headerSeq) + ' sessionId=' + meta.id + ' version=' + meta.version + ' cwd=' + meta.cwd + ' tools=' + jsonText(headerTools) + ' systemMessageEvidenceOnly=' + jsonText(systemTextHits(phaseText)))
      else compactEmitter('HEADER line=' + record.line + ' seq=' + String(headerSeq) + ' sessionId=' + meta.id + ' version=' + meta.version + ' cwd=' + meta.cwd + ' toolNames=' + jsonText(toolNamesOf(headerTools)) + ' toolCount=' + headerTools.length + ' systemMessageEvidenceOnly=' + jsonText(systemTextHits(phaseText)))
    }
    const inbox = record.types.some((type) => type.startsWith('agent/inbox/'))
    const message = messageFromEvent(record)
    if (inbox && message !== undefined) {
      inboxOnly.push({ line: record.line, seq: event.seq ?? null, type: record.types, id: message.id ?? null, role: message.role ?? null, source: sourceOfMessage(message), inboxOnly: true })
    }
    if (message !== undefined) {
      messageRows.push({
        line: record.line,
        seq: event.seq ?? null,
        type: record.types,
        sessionId: meta.id,
        parentSession: event?.data?.parentSession ?? null,
        id: message.id ?? null,
        role: message.role ?? (record.types.includes('user/message') ? 'user' : null),
        source: sourceOfMessage(message),
        content: message.content ?? null,
        surfaceOp: event.surfaceOp ?? event.data?.surfaceOp ?? null,
        sourceEventSeqs: event.sourceEventSeqs ?? event.data?.sourceEventSeqs ?? null,
        precedingDurableToolCalls: precedingToolCalls,
        activeHeaderSeq: adjacentHeaderSeqAt(record.line),
        inboxOnly: false,
      })
    }
    if (record.types.includes('tool/call')) precedingToolCalls += 1
  }
  return { output: messageRows, inboxOnly }
}
function compactMessage(message) {
  const blocks = Array.isArray(message.content) ? message.content : []
  return {
    line: message.line,
    seq: message.seq,
    type: message.type,
    sessionId: message.sessionId,
    parentSession: message.parentSession,
    id: message.id,
    role: message.role,
    source: message.source,
    surfaceOp: message.surfaceOp,
    sourceEventSeqs: message.sourceEventSeqs,
    precedingDurableToolCalls: message.precedingDurableToolCalls,
    activeHeaderSeq: message.activeHeaderSeq,
    contentBlocks: blocks.length,
    contentTextLengths: blocks.map((block) => block !== null && typeof block === 'object' && typeof block.text === 'string' ? block.text.length : 0),
    inboxOnly: false,
  }
}
function compactInboxMessage(message) {
  return { line: message.line, seq: message.seq, type: message.type, id: message.id, role: message.role, source: message.source, messageLine: message.line, messageId: message.id, inboxOnly: true }
}
function toolNamesOf(tools) {
  return (Array.isArray(tools) ? tools : []).map((tool) => typeof tool === 'string' ? tool : tool !== null && typeof tool === 'object' ? tool.name : tool)
}
function strictSessionDir(value, context) {
  const selected = findSession(value, { maintenanceContext: context })
  if (selected.kind === 'none') return null
  if (selected.kind === 'unavailable') {
    if (selected.inputError === true) throw new Error(selected.reason)
    throw new Error('单会话目录不可用：' + selected.reason)
  }
  if (selected.kind === 'incomplete') throw new Error('INCOMPLETE ' + selected.reason)
  if (selected.kind === 'ambiguous') throw new Error('单会话目录定位歧义：' + selected.arg + '；' + selected.reason + '；候选：' + selected.candidates.join('，'))
  if (selected.kind === 'conflict') throw new Error(selected.reason + '：' + selected.arg)
  if (selected.kind === 'notfound') throw new Error('单会话目录未找到：' + selected.arg + (typeof selected.reason === 'string' && selected.reason !== '' ? '（' + selected.reason + '）' : ''))
  if (selected.kind !== 'explicit' || selected.dirs.length !== 1) throw new Error('--messages必须显式传入单会话目录')
  const dir = path.join(selected.base, selected.dirs[0])
  const log = authorizedSessionLogPath(dir, selected.pathContext, { kind: selected.pathKind })
  if (log === null) throw new Error('会话日志文件不存在: ' + dir)
  return { dir: log.kind === 'host' || log.kind === 'workspace' ? path.dirname(log.realPath) : dir, log: log.realPath, pathContext: selected.pathContext, pathKind: selected.pathKind }
}
function readStrictSession(value, context) {
  const found = strictSessionDir(value, context)
  if (found === null) return null
  const records = parseRecordsStrict(fs.readFileSync(found.log))
  const meta = physicalMeta(records, found.dir)
  return { ...found, records, meta }
}
function traceRequests(target, pathContext) {
  if (target === null || target.kind !== 'workspace' || target.policyTarget === undefined) throw new Error('request trace必须是W内显式目标')
  const realPath = validateReadTarget(pathContext, target.policyTarget, { expectedType: 'file', purpose: 'request-trace' }).realPath
  const raw = JSON.parse(fs.readFileSync(realPath, 'utf8'))
  if (Array.isArray(raw)) return { meta: {}, requests: raw }
  if (raw === null || typeof raw !== 'object' || !Array.isArray(raw.requests)) throw new Error('request trace必须是数组或{requests:[]}')
  return { meta: raw, requests: raw.requests }
}
function printTrace(traceTarget, sessionId, pathContext) {
  const trace = traceRequests(traceTarget, pathContext)
  if (trace.meta.sessionId !== undefined && trace.meta.sessionId !== sessionId) throw new Error('trace sessionId不匹配: ' + trace.meta.sessionId + ' != ' + sessionId)
  const badSessionIndex = trace.requests.findIndex((request) => request?.sessionId !== undefined && request.sessionId !== sessionId)
  if (badSessionIndex !== -1) throw new Error('trace存在错SessionId request: index=' + badSessionIndex + ' sessionId=' + String(trace.requests[badSessionIndex].sessionId))
  let inexactReason = ''
  if (trace.requests.length === 0) inexactReason = 'empty-trace'
  else {
    const missingIndex = trace.requests.findIndex((request) => request?.sessionId === undefined)
    if (missingIndex !== -1) inexactReason = 'missing-sessionId@' + missingIndex
    else {
      const badRequestIndex = trace.requests.findIndex((request) => !Number.isInteger(request?.requestIndex))
      if (badRequestIndex !== -1) inexactReason = 'bad-requestIndex@' + badRequestIndex
    }
  }
  const exact = inexactReason === ''
  console.log('REQUEST_EXACT=' + (exact ? 'true' : 'false reason=' + inexactReason))
  for (const request of trace.requests) {
    if (output.mode === 'full') console.log('REQUEST ' + JSON.stringify(request))
    else compactEmitter('REQUEST ' + JSON.stringify({ sessionId: request.sessionId, requestIndex: request.requestIndex, tool: request.tool || request.name, status: request.status, keys: Object.keys(request).sort() }))
  }
}
function defaultSummary(args, context) {
  if (context.requestTrace !== null) console.error('提示：默认摘要模式不消费 --request-trace；仅 --messages 模式读取并校验 trace')
  const found = findSession(args[0], { maintenanceContext: context })
  if (found.kind === 'none') { console.log('NOT-RUN：未显式选择会话；未读取会话日志'); return }
  if (found.kind === 'unavailable') {
    if (found.inputError === true) { console.error('输入错误：' + found.reason); process.exitCode = 1; return }
    console.log('NOT-RUN：会话 Host 根不可用；' + found.reason)
    return
  }
  if (found.kind === 'incomplete') { console.error('INCOMPLETE ' + found.reason); process.exitCode = 1; return }
  if (found.kind === 'ambiguous') { console.error('输入错误：会话 ID 歧义：' + found.arg + '；' + found.reason + '；候选：' + found.candidates.join('，')); process.exitCode = 1; return }
  if (found.kind === 'conflict') { console.error('输入错误：' + found.reason + '：' + found.arg); process.exitCode = 1; return }
  if (found.kind === 'notfound') { console.error('未找到日志：' + found.arg + (typeof found.reason === 'string' && found.reason !== '' ? '（' + found.reason + '）' : '')); process.exitCode = 1; return }
  const writeSummaryLine = output.mode === 'full' ? (line) => console.log(line) : compactEmitter
  for (const dir of found.dirs) {
    console.log(NL + '===== 会话 ' + dir + ' =====')
    const lp = authorizedSessionLogPath(path.join(found.base, dir), found.pathContext, { kind: found.pathKind })
    if (lp === null) { console.error('会话日志文件不存在（三代候选名均未命中）：', path.join(found.base, dir)); process.exitCode = 1; continue }
    let records
    try { records = parseRecordsStrict(fs.readFileSync(lp.realPath)) } catch (error) {
      console.error('INCOMPLETE ' + (error instanceof Error ? error.message : String(error)))
      process.exitCode = 1
      continue
    }
    const systemMessages = systemMessagesOf(records)
    const headerSnapshots = []
    {
      let headerToolCalls = 0
      for (const record of records) {
        if (record.types.includes('request/header')) {
          const header = headerOf(record.event)
          headerSnapshots.push({ line: record.line, phase: headerToolCalls === 0 ? 'first' : 'later', precedingToolCalls: headerToolCalls, tools: Array.isArray(header.tools) ? header.tools : [] })
        }
        if (record.types.includes('tool/call')) headerToolCalls += 1
      }
    }
    const adjacentHeaderAt = (line) => {
      let previous = null
      for (const snapshot of headerSnapshots) {
        if (snapshot.line > line) return snapshot
        if (snapshot.line < line) previous = snapshot
      }
      return previous
    }
    let precedingToolCalls = 0
    for (const record of records) {
      if (record.types.includes('request/header')) {
        const header = headerOf(record.event)
        const rawTools = Array.isArray(header.tools) ? header.tools : []
        const toolNames = toolNamesOf(rawTools)
        const systemText = precedingToolCalls === 0 ? (systemMessages.firstText === null ? '' : systemMessages.firstText.text) : (systemMessages.latestText === null ? '' : systemMessages.latestText.text)
        const phase = precedingToolCalls === 0 ? 'first' : 'later'
        const headerLine = output.mode === 'full'
          ? 'L' + record.line + ' session=' + dir + ' precedingToolCalls=' + precedingToolCalls + ' phase=' + phase + ' header.tools=' + jsonText(rawTools) + ' tools.names=' + jsonText(toolNames)
          : 'L' + record.line + ' session=' + dir + ' precedingToolCalls=' + precedingToolCalls + ' phase=' + phase + ' tools.names=' + jsonText(toolNames) + ' toolCount=' + rawTools.length
        const systemMessageLine = 'L' + record.line + ' systemMessage.textLength=' + systemText.length + ' textHits=' + jsonText(systemTextHits(systemText)) + ' textEvidenceOnly=true sectionNames=not-inferred-from-text systemPhase=' + phase
        writeSummaryLine(headerLine)
        writeSummaryLine(systemMessageLine)
      }
      for (const source of skillCatalogSources(record.event)) {
        const names = source.entries.filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.name === 'string').map((entry) => entry.name)
        const creative = names.filter((name) => CREATIVE_SKILLS.has(name))
        const ordinary = names.filter((name) => !CREATIVE_SKILLS.has(name))
        const adjacentHeader = adjacentHeaderAt(record.line)
        const catalogLine = output.mode === 'full'
          ? 'L' + record.line + ' source.kind=skill-catalog entries=' + jsonText(names) + ' ordinary=' + jsonText(ordinary) + ' creativeSkills=' + jsonText(creative) + ' creativeCount=' + creative.length + ' adjacentHeader=' + jsonText(adjacentHeader)
          : 'L' + record.line + ' source.kind=skill-catalog entries=' + jsonText(names) + ' ordinary=' + jsonText(ordinary) + ' creativeSkills=' + jsonText(creative) + ' creativeCount=' + creative.length + ' adjacentHeaderLine=' + (adjacentHeader === null ? '?' : adjacentHeader.line)
        writeSummaryLine(catalogLine)
      }
      if (record.types.includes('tool/call')) precedingToolCalls += 1
    }
  }
}
function positionalArgsOf(args = []) {
  const positional = []
  for (let index = 0; index < args.length; index += 1) {
    const arg = String(args[index])
    if (arg === '--compact' || arg === '--verbose' || arg === '--full' || arg === '--messages') continue
    if (arg === '--output-mode') { index += 1; continue }
    if (arg.startsWith('--output-mode=')) continue
    if (arg.startsWith('--')) continue
    positional.push(arg)
  }
  return positional
}
const messagesMode = argv.includes('--messages')
if (!messagesMode) {
  defaultSummary(positionalArgsOf(argv), maintenanceContext)
} else {
  try {
    const positional = positionalArgsOf(argv)
    if (positional.length > 1) throw new Error('--messages要求恰好一个显式单会话目录')
    const session = readStrictSession(positional[0], maintenanceContext)
    if (session === null) {
      console.log('NOT-RUN：未显式选择会话；未读取会话日志')
    } else {
      console.log('SESSION_META ' + JSON.stringify(session.meta))
      const messages = strictMessages(session.records, session.meta)
      for (const message of messages.output) {
        if (output.mode === 'full') console.log('MESSAGE ' + JSON.stringify(message))
        else compactEmitter('MESSAGE ' + JSON.stringify(compactMessage(message)))
      }
      for (const message of messages.inboxOnly) {
        if (output.mode === 'full') console.log('INBOX_ONLY ' + JSON.stringify(compactInboxMessage(message)))
        else compactEmitter('INBOX_ONLY ' + JSON.stringify(compactInboxMessage(message)))
      }
      if (maintenanceContext.requestTrace !== null) printTrace(maintenanceContext.requestTrace, session.meta.id, maintenanceContext.pathContext)
      else console.log('REQUEST_EXACT=false reason=no-trace')
    }
  } catch (error) {
    console.error('INCOMPLETE ' + (error instanceof Error ? error.message : String(error)))
    process.exitCode = 1
  }
}
