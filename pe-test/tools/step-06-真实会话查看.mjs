// step-06-真实会话查看.mjs — 只读显式选择的 extra-plan 会话冒烟取证。
// 用法: node step-06-真实会话查看.mjs <显式会话目录路径> | --session-dir <单会话目录> | --session <ID> --sessions-dir <根>；裸目录名不合法；无选择=NOT-RUN，不扫描会话目录。
// 输出: 每个会话的 request/header（model/effort/tools 数）、PowerShell/Bash 调用命令与拒绝、
//       subagent_plan/ask 调用与结果摘要、error/retry 相关事件。
import fs from 'node:fs'
import path from 'node:path'
import { decodedJsonlLines } from '../_shared/zstd-frames.mjs'
import { authorizedSessionLogPath, findSession } from '../_shared/session-finder.mjs'
import { parseMaintenanceArgs, createMaintenanceContext } from '../_shared/workspace-paths.mjs'
import { toolResultOf } from '../_shared/v4-tool-result.mjs'
import { createBoundedEmitter, recordTestAnomaly } from '../_shared/test-output.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { forensic: true, fixedCompact: true })

const maintenanceArgs = parseMaintenanceArgs(process.argv.slice(2))
const maintenanceContext = createMaintenanceContext(maintenanceArgs)
const CALL_TOOL_NAMES = new Set(['subagent_plan', 'ask_user_question', 'send_message', 'subagent', 'subagent_review', 'subagent_probe'])
const bounded = createBoundedEmitter({ maxLines: 200, maxLineLength: 1000 })
const explicit = maintenanceArgs.domainArgv.find((value) => !String(value).startsWith('--'))
const found = findSession(explicit, { maintenanceContext })
if (found.kind === 'none') { console.log('NOT-RUN：未显式选择会话；未读取会话日志'); process.exit(0) }
if (found.kind === 'unavailable') {
  if (found.inputError === true) { console.error('输入错误：' + found.reason); process.exit(1) }
  console.log('NOT-RUN：会话 Host 根不可用；' + found.reason); process.exit(0)
}
if (found.kind === 'incomplete') { console.error('INCOMPLETE ' + found.reason); process.exit(1) }
if (found.kind === 'ambiguous') { console.error('输入错误：会话 ID 歧义：' + found.arg + '；' + found.reason + '；候选：' + found.candidates.join('，')); process.exit(1) }
if (found.kind === 'conflict') { console.error('输入错误：' + found.reason + '：' + found.arg); process.exit(1) }
if (found.kind === 'notfound') { console.error('未找到目录：' + found.arg + (typeof found.reason === 'string' && found.reason !== '' ? '（' + found.reason + '）' : '')); process.exit(1) }

let invalidLog = false
for (const dir of found.dirs) {
  const incomplete = (reason, at = '') => {
    const line = 'INCOMPLETE ' + (at ? at + ' ' : '') + reason
    recordTestAnomaly('INCOMPLETE', at ? dir + ':' + at : dir, reason, { legacy: line.length > 1000 ? line.slice(0, 1000) + '…' : line })
    bounded(line, console.error)
  }
  bounded(`\n===== 会话 ${dir} =====`)
  const targetDir = path.join(found.base, dir)
  let lp
  try {
    lp = authorizedSessionLogPath(targetDir, found.pathContext, { kind: found.pathKind, names: ['session.v4.jsonl.zstd'] })
  } catch (error) {
    invalidLog = true
    incomplete('授权会话日志失败：' + (error instanceof Error ? error.message : String(error)))
    continue
  }
  if (lp === null) {
    invalidLog = true
    incomplete('仅支持 v4 会话日志：目标日志必须是 session.v4.jsonl.zstd：' + targetDir)
    continue
  }
  let buf
  try {
    buf = fs.readFileSync(lp.realPath)
  } catch (error) {
    invalidLog = true
    incomplete('读取会话日志失败：' + (error instanceof Error ? error.message : String(error)) + '：' + lp.realPath)
    continue
  }
  let recordCount = 0
  try {
    for (const { lineNo, line: raw } of decodedJsonlLines(buf)) {
      const line = raw.trim()
      if (!line) continue
      let ev
      try {
        ev = JSON.parse(line)
      } catch (error) {
        invalidLog = true
        incomplete('invalid JSON: ' + (error instanceof Error ? error.message : String(error)), 'L' + lineNo)
        continue
      }
      const validEvent = ev !== null && typeof ev === 'object' && !Array.isArray(ev) && (
        (typeof ev.type === 'string' && ev.type.length > 0) ||
        (Array.isArray(ev.type) && ev.type.length > 0 && ev.type.every((value) => typeof value === 'string' && value.length > 0))
      )
      if (!validEvent) {
        invalidLog = true
        incomplete('invalid event structure', 'L' + lineNo)
        continue
      }
      recordCount += 1
      const t = ev.type
      const data = ev.data ?? {}
      const trunc = (s, n) => (typeof s !== 'string' ? s : s.length > n ? s.slice(0, n) + '…' : s)
      const isCompound = Array.isArray(t)
      const hasType = (type) => isCompound ? t.includes(type) : t === type
      const dataObject = typeof data === 'object' && !Array.isArray(data) ? data : null
      const nestedHeader = dataObject && dataObject.header !== null && typeof dataObject.header === 'object' && !Array.isArray(dataObject.header) ? dataObject.header : null
      if (hasType('request/header')) {
        if (!isCompound) {
          const h = data.header || {}
          bounded('L' + lineNo + ' HEADER model=' + h.config?.model + ' effort=' + (h.config?.reasoningEffort ?? '-') + ' tools=' + (h.tools || []).length)
        } else if (nestedHeader !== null) {
          const config = nestedHeader.config !== null && typeof nestedHeader.config === 'object' && !Array.isArray(nestedHeader.config) ? nestedHeader.config : null
          const model = config && typeof config.model === 'string' && config.model.length > 0 ? config.model : undefined
          const effort = config && typeof config.reasoningEffort === 'string' && config.reasoningEffort.length > 0 ? config.reasoningEffort : undefined
          const tools = Array.isArray(nestedHeader.tools) ? nestedHeader.tools.length : null
          if (model !== undefined || effort !== undefined || tools !== null) bounded('L' + lineNo + ' HEADER model=' + model + ' effort=' + (effort ?? '-') + ' tools=' + (tools === null ? 'unknown' : tools))
        }
      }
      if (hasType('tool/call')) {
        const callIdSuffix = typeof data.callId === 'string' && data.callId.length > 0 ? ' callId=' + trunc(data.callId, 120) : ''
        const shellLabel = data.name === 'pwsh' ? 'PWSH-CALL' : data.name === 'bash' ? 'BASH-CALL' : null
        if (!isCompound) {
          if (shellLabel !== null) {
            let cmd = ''
            try { cmd = JSON.parse(data.arguments || '{}').command ?? '' } catch { cmd = String(data.arguments) }
            bounded('L' + lineNo + ' ' + shellLabel + ' ' + trunc(cmd, 220) + callIdSuffix)
          } else if (CALL_TOOL_NAMES.has(data.name)) {
            bounded('L' + lineNo + ' CALL ' + data.name + ' ' + trunc(data.arguments, 220) + callIdSuffix)
          }
        } else {
          const argumentsText = typeof data.arguments === 'string' ? data.arguments : null
          if (shellLabel !== null) {
            let cmd = ''
            if (argumentsText !== null) {
              try {
                const parsed = JSON.parse(argumentsText)
                if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) && typeof parsed.command === 'string' && parsed.command.length > 0) cmd = parsed.command
              } catch {}
            }
            if (cmd.length > 0) bounded('L' + lineNo + ' ' + shellLabel + ' ' + trunc(cmd, 220) + callIdSuffix)
          } else if (CALL_TOOL_NAMES.has(data.name) && argumentsText !== null && argumentsText.length > 0) {
            bounded('L' + lineNo + ' CALL ' + data.name + ' ' + trunc(argumentsText, 220) + callIdSuffix)
          }
        }
      }
      if (hasType('tool/result')) {
        const result = toolResultOf(ev)
        if (result !== null && result.isError === true) {
          recordTestAnomaly('TOOL-ERROR', dir + ':L' + lineNo + (result.callId ? ' callId=' + result.callId : ''), result.text || 'tool result isError=true')
          bounded('L' + lineNo + ' TOOL-ERROR ' + trunc(result.text || 'tool result isError=true', 260))
          if (typeof result.callId === 'string' && result.callId.length > 0) bounded('L' + lineNo + ' RESULT-ID ' + trunc(result.callId, 120))
        }
      }
      if (!isCompound && /retry|error|failed/i.test(t)) {
        const reason = JSON.stringify(data)
        recordTestAnomaly('EVENT[' + t + ']', dir + ':L' + lineNo, reason)
        bounded('L' + lineNo + ' EVENT[' + t + '] ' + trunc(reason, 300))
      }
    }
  } catch (error) {
    invalidLog = true
    incomplete(error instanceof Error ? error.message : String(error))
  }
  if (recordCount === 0) {
    invalidLog = true
    incomplete('no valid events')
  }
}
process.exitCode = invalidLog ? 1 : 0
