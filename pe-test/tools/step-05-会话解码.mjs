// step-05-会话解码.mjs — 解码显式选择的会话日志，汇总事件类型、预设事件、plan/mode 以及 request/header 摘要。
// 用法: node step-05-会话解码.mjs <显式会话目录路径>
//        或 --session-dir <单会话目录>
//        或 --session <ID> --sessions-dir <根> [--discover-children]；裸目录名不是合法选择；无选择=NOT-RUN，不扫描会话目录。
import fs from 'node:fs'
import path from 'node:path'
import { decodedJsonlLines } from '../_shared/zstd-frames.mjs'
import { authorizedSessionLogPath, findSession } from '../_shared/session-finder.mjs'
import { parseMaintenanceArgs, createMaintenanceContext } from '../_shared/workspace-paths.mjs'
import { createOutput, summarizeValue, createBoundedEmitter, recordTestAnomaly } from '../_shared/test-output.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { forensic: true })

const maintenanceArgs = parseMaintenanceArgs(process.argv.slice(2))
const maintenanceContext = createMaintenanceContext(maintenanceArgs)
const argv = maintenanceArgs.domainArgv

export function positionalArgsOf(args = []) {
  const positional = []
  for (let index = 0; index < args.length; index += 1) {
    const arg = String(args[index])
    if (arg === '--compact' || arg === '--verbose' || arg === '--full') continue
    if (arg === '--output-mode') { index += 1; continue }
    if (arg.startsWith('--output-mode=')) continue
    positional.push(arg)
  }
  return positional
}

const MAX_REASON_LENGTH = 300
const MAX_INCOMPLETE_REASONS = 50
function boundedReason(value) {
  const reason = String(value).replace(/[\r\n\u2028\u2029]+/g, ' ')
  return reason.length > MAX_REASON_LENGTH ? reason.slice(0, MAX_REASON_LENGTH) + '…' : reason
}
function boundedIncompleteReasons(reasons) {
  const shown = reasons.slice(0, MAX_INCOMPLETE_REASONS).map(boundedReason)
  const omitted = reasons.length - shown.length
  return shown.join('; ') + (omitted > 0 ? '；…（另有 ' + omitted + ' 条原因未显示）' : '')
}

const output = createOutput({ argv })
const compactEmitter = createBoundedEmitter({ maxLines: 200, maxLineLength: 1000 })
const found = findSession(positionalArgsOf(argv)[0], { maintenanceContext })
switch (found.kind) {
  case 'none':
    console.log('NOT-RUN：未显式选择会话；未读取会话日志')
    process.exitCode = 0
    break
  case 'unavailable':
    if (found.inputError === true) {
      console.error('输入错误：' + found.reason)
      process.exitCode = 1
    } else {
      console.log('NOT-RUN：会话 Host 根不可用；' + found.reason)
      process.exitCode = 0
    }
    break
  case 'incomplete':
    console.error('INCOMPLETE ' + found.reason)
    process.exitCode = 1
    break
  case 'ambiguous':
    console.error('输入错误：会话 ID 歧义：' + found.arg + '；' + found.reason + '；候选：' + found.candidates.join('，'))
    process.exitCode = 1
    break
  case 'conflict':
    console.error('输入错误：' + found.reason + '：' + found.arg)
    process.exitCode = 1
    break
  case 'notfound':
    console.error('未找到日志：' + found.arg + (typeof found.reason === 'string' && found.reason !== '' ? '（' + found.reason + '）' : ''))
    process.exitCode = 1
    break
  case 'explicit':
for (const dir of found.dirs) {
  console.log(`\n===== 会话 ${dir} =====`)
  let lp
  try {
    lp = authorizedSessionLogPath(path.join(found.base, dir), found.pathContext, { kind: found.pathKind })
  } catch (error) {
    process.exitCode = 1
    console.error('INCOMPLETE [' + dir + '] ' + boundedReason('读取会话日志失败：' + (error instanceof Error ? error.message : String(error))))
    continue
  }
  if (lp === null) {
    process.exitCode = 1
    console.error('INCOMPLETE [' + dir + '] ' + boundedReason('会话日志文件不存在（三代候选名均未命中）：' + path.join(found.base, dir)))
    continue
  }
  let buf
  try {
    buf = fs.readFileSync(lp.realPath)
  } catch (error) {
    process.exitCode = 1
    console.error('INCOMPLETE [' + dir + '] ' + boundedReason('读取会话日志失败：' + (error instanceof Error ? error.message : String(error))))
    continue
  }
  let incompleteReasons = []
  let recordCount = 0
  const types = Object.create(null)
  const presetEvents = []
  const planEvents = []
  const headers = []
  try {
    for (const { lineNo, line: raw } of decodedJsonlLines(buf)) {
      const line = raw.trim()
      if (!line) continue
      let ev
      try {
        ev = JSON.parse(line)
      } catch (error) {
        incompleteReasons.push('L' + lineNo + ' invalid JSON: ' + (error instanceof Error ? error.message : String(error)))
        continue
      }
      const validEvent = ev !== null && typeof ev === 'object' && !Array.isArray(ev) && (
        (typeof ev.type === 'string' && ev.type.length > 0) ||
        (Array.isArray(ev.type) && ev.type.length > 0 && ev.type.every((value) => typeof value === 'string' && value.length > 0))
      )
      if (!validEvent) {
        incompleteReasons.push('L' + lineNo + ' invalid event structure')
        continue
      }
      recordCount += 1
      const t = ev.type
      const keys = Array.isArray(t) ? t : [t]
      for (const k of keys) types[k] = (types[k] || 0) + 1
      const joined = keys.join('|')
      if (joined.includes('agent-preset')) {
        presetEvents.push({ line: lineNo, type: joined, data: ev.data })
      }
      const hasType = (type) => keys.includes(type)
      const isCompound = Array.isArray(t)
      if (hasType('plan/mode') && (!isCompound || (ev.data !== undefined && ev.data !== null))) {
        planEvents.push({ line: lineNo, data: ev.data })
      }
      if (hasType('request/header')) {
        if (!isCompound) {
          const scalarHeader = (ev.data && ev.data.header) || ev.data || {}
          headers.push({ line: lineNo, model: scalarHeader.config && scalarHeader.config.model, ntools: Array.isArray(scalarHeader.tools) ? scalarHeader.tools.length : 0 })
        } else {
          const dataObject = ev.data !== null && typeof ev.data === 'object' && !Array.isArray(ev.data) ? ev.data : null
          const nestedHeader = dataObject && dataObject.header !== null && typeof dataObject.header === 'object' && !Array.isArray(dataObject.header) ? dataObject.header : null
          const compoundHeaderInfo = (value) => {
            const objectValue = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
            const config = objectValue && objectValue.config !== null && typeof objectValue.config === 'object' && !Array.isArray(objectValue.config) ? objectValue.config : null
            const model = config && typeof config.model === 'string' && config.model.length > 0 ? config.model : undefined
            const tools = objectValue && Array.isArray(objectValue.tools) ? objectValue.tools.length : null
            return { valid: model !== undefined || tools !== null, model, ntools: tools === null ? 'unknown' : tools }
          }
          const nestedInfo = compoundHeaderInfo(nestedHeader)
          const directInfo = compoundHeaderInfo(dataObject)
          const info = nestedInfo.valid ? nestedInfo : directInfo
          if (info.valid) headers.push({ line: lineNo, model: info.model, ntools: info.ntools })
        }
      }
    }
  } catch (error) {
    incompleteReasons.push(error instanceof Error ? error.message : String(error))
  }
  if (recordCount === 0) incompleteReasons.push('no valid events')
  console.log('事件类型计数：', JSON.stringify(types))
  if (output.mode === 'full') {
    console.log('--- agent-preset 相关事件 ---')
    for (const e of presetEvents) console.log(`L${e.line} ${e.type} ${JSON.stringify(e.data)}`)
    console.log('--- plan/mode 事件 ---')
    for (const e of planEvents) console.log(`L${e.line} ${JSON.stringify(e.data)}`)
  } else {
    console.log('--- agent-preset 相关事件 count=' + presetEvents.length + ' ---')
    for (const e of presetEvents) compactEmitter(`L${e.line} ${e.type}`)
    console.log('--- plan/mode 事件 count=' + planEvents.length + ' ---')
    for (const e of planEvents) compactEmitter('L' + e.line + ' summary=' + JSON.stringify(summarizeValue(e.data)))
  }
  console.log('--- request/header 摘要 ---')
  for (const e of headers) {
    const line = `L${e.line} model=${e.model} tools=${e.ntools}`
    if (output.mode === 'full') console.log(line)
    else compactEmitter(line)
  }
  if (incompleteReasons.length > 0) {
    const legacy = 'INCOMPLETE [' + dir + '] ' + boundedIncompleteReasons(incompleteReasons)
    for (const [index, reason] of incompleteReasons.entries()) {
      recordTestAnomaly('INCOMPLETE', dir, reason, { legacy: index === 0 ? legacy : undefined })
    }
    console.log(legacy)
    process.exitCode = 1
  }
}
    break
  default:
    console.error('输入错误：会话选择结果无效：' + found.kind)
    process.exitCode = 1
    break
}
