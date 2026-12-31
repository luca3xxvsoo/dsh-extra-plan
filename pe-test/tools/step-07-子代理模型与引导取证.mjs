// step-07-子代理模型与引导取证.mjs — 显式会话的只读实机证据查看
// 用法：传入 --session <顶层主会话ID> 与 --sessions-dir，并显式提供 PLANNER_PROMPT_SUFFIX。
// 本工具只读会话日志；无会话选择时 NOT-RUN，不创建会话、不发起 Provider 请求、不写生产 DSH_HOME。
import fs from 'node:fs'
import path from 'node:path'
import { decodedJsonlLines } from '../_shared/zstd-frames.mjs'
import { authorizedSessionLogPath, findSession } from '../_shared/session-finder.mjs'
import { parseMaintenanceArgs, createMaintenanceContext } from '../_shared/workspace-paths.mjs'
import { toolResultOf } from '../_shared/v4-tool-result.mjs'
import { createBoundedEmitter, createOutput, recordTestAnomaly, sha256Text } from '../_shared/test-output.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { forensic: true })

const failInput = (message) => {
  console.error('输入错误：' + message)
  process.exit(1)
}
let maintenanceArgs
let maintenanceContext
try {
  maintenanceArgs = parseMaintenanceArgs(process.argv.slice(2))
  maintenanceContext = createMaintenanceContext(maintenanceArgs)
} catch (error) {
  failInput(error instanceof Error ? error.message : String(error))
}
const argv = maintenanceArgs.domainArgv
const output = createOutput({ argv })
const reportDetail = createBoundedEmitter({ maxLines: 200, maxLineLength: 999 })
const emitDetail = (line) => reportDetail(String(line).replaceAll('\r', '\\r').replaceAll('\n', '\\n'))
const hasOwn = (name) => Object.prototype.hasOwnProperty.call(process.env, name)
const sessionInput = maintenanceContext.session
if (sessionInput === null || typeof sessionInput !== 'object' || sessionInput.mode === 'none') {
  console.log('NOT-RUN：未显式选择会话；未读取会话日志')
  process.exit(0)
}
if (sessionInput.mode !== 'id' || typeof sessionInput.id !== 'string' || sessionInput.id.trim() === '') failInput('--session 必须显式传入顶层主会话ID，并同时提供 --sessions-dir')
const sessionId = sessionInput.id
if (sessionId.includes('/') || sessionId.includes('\\')) failInput('SESSION_ID 必须是顶层会话 ID，不接受会话路径')
if (!hasOwn('PLANNER_PROMPT_SUFFIX')) failInput('必须显式设置 PLANNER_PROMPT_SUFFIX；空串也必须显式传入')
const plannerPromptSuffix = process.env.PLANNER_PROMPT_SUFFIX
if (typeof plannerPromptSuffix !== 'string') failInput('PLANNER_PROMPT_SUFFIX 必须是字符串')

const found = findSession(undefined, { maintenanceContext })
if (found.kind === 'notfound') failInput('SESSION_ID 未找到：' + found.arg + (typeof found.reason === 'string' && found.reason !== '' ? '（' + found.reason + '）' : ''))
if (found.kind === 'ambiguous') failInput('SESSION_ID 歧义：' + found.arg + '；' + found.reason + '；候选：' + found.candidates.join('，'))
if (found.kind === 'incomplete') { console.error('INCOMPLETE ' + found.reason); process.exit(1) }
if (found.kind !== 'explicit' || !Array.isArray(found.dirs) || found.dirs.length === 0 || typeof found.base !== 'string' || found.pathContext === undefined) {
  failInput('SESSION_ID 未定位到显式顶层主会话或可信读取上下文')
}
function v4LogOf(dir) {
  const log = authorizedSessionLogPath(path.join(found.base, dir), found.pathContext, { kind: found.pathKind, names: ['session.v4.jsonl.zstd'] })
  return log === null ? null : log.realPath
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const typeNames = (event) => {
  const raw = event === null || typeof event !== 'object' ? undefined : event.type
  return (Array.isArray(raw) ? raw : [raw]).filter((value) => value !== undefined).map((value) => String(value))
}
const hasType = (event, name) => typeNames(event).includes(name)
const dataOf = (event) => (event !== null && typeof event === 'object' && isObject(event.data) ? event.data : {})
const messageOf = (data) => {
  if (isObject(data.message)) return data.message
  if (isObject(data.data) && isObject(data.data.message)) return data.data.message
  return null
}
const contentOf = (data) => {
  const message = messageOf(data)
  if (message !== null && Array.isArray(message.content)) return message.content
  if (Array.isArray(data.content)) return data.content
  return []
}
const sourceOf = (data) => {
  const message = messageOf(data)
  if (message !== null && isObject(message.source)) return message.source
  if (isObject(data.source)) return data.source
  return {}
}
const valueText = (value) => {
  if (value === undefined) return '<缺失>'
  if (typeof value === 'string') return value
  try { return JSON.stringify(value) } catch { return String(value) }
}
const jsonText = (value) => {
  try { return JSON.stringify(value) } catch { return String(value) }
}
const firstDefined = (...values) => values.find((value) => value !== undefined)
const stripSessionPrefix = (value) => typeof value === 'string' ? value.replace(/^session-/, '') : value

function sessionHeaderOf(event) {
  const data = dataOf(event)
  const nested = isObject(data.header) ? data.header : {}
  const pick = (name) => firstDefined(event[name], data[name], nested[name])
  return {
    id: pick('id'),
    parentSession: pick('parentSession'),
    origin: pick('origin'),
    delegationDepth: pick('delegationDepth'),
    cwd: pick('cwd'),
    version: pick('version'),
  }
}

function parseSession(dir) {
  const directory = path.join(found.base, dir)
  const file = v4LogOf(dir)
  if (file === null) return { dir, directory, file: null, events: [], parseFailures: 0, decodeFailures: 0, lineCount: 0, header: {} }
  const buf = fs.readFileSync(file)
  const events = []
  let lineCount = 0
  let parseFailures = 0
  let decodeFailures = 0
  const consumeLine = ({ lineNo, line: raw }) => {
    lineCount = lineNo
    const line = raw.trim()
    if (line === '') return
    try {
      events.push({ line: lineNo, event: JSON.parse(line) })
    } catch (error) {
      parseFailures += 1
      const reason = error instanceof Error ? error.message : String(error)
      recordTestAnomaly('INCOMPLETE', dir + ':L' + lineNo, 'JSON 解析失败：' + reason)
      console.error('L' + lineNo + ' JSON解析失败（' + dir + '）：' + reason)
    }
  }
  try {
    for (const row of decodedJsonlLines(buf)) consumeLine(row)
  } catch (error) {
    decodeFailures += 1
    const reason = error instanceof Error ? error.message : String(error)
    recordTestAnomaly('INCOMPLETE', dir + ':L' + (lineCount + 1), '解码失败：' + reason)
    console.error('L' + String(lineCount + 1) + ' 解码失败（' + dir + '）：' + reason)
  }
  const first = events.find((item) => hasType(item.event, 'session'))
  return {
    dir,
    directory,
    file,
    fileName: path.basename(file),
    generation: 'v4',
    events,
    parseFailures,
    decodeFailures,
    lineCount,
    headerMissing: first === undefined,
    header: first === undefined ? {} : sessionHeaderOf(first.event),
  }
}



function textBlocksOf(data) {
  return contentOf(data).map((block, index) => ({
    index,
    type: isObject(block) ? block.type : undefined,
    text: isObject(block) && typeof block.text === 'string' ? block.text : undefined,
  })).filter((block) => block.type === 'text' && typeof block.text === 'string')
}

function parseCallArguments(raw) {
  if (isObject(raw)) return raw
  if (typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw)
    return isObject(parsed) ? parsed : null
  } catch {
    return null
  }
}

// 子代理调用判据（结构化，不再维护工具名清单）：工具名命中 subagent 前缀（subagent / subagent_*）即候选；
// 是否真的落在子会话上，另由 buildParentLinks 按「调用/结果文本命中已发现的 child 目录」判定。
function isSubagentToolNameOf(value) {
  return typeof value === 'string' && (value === 'subagent' || value.startsWith('subagent_'))
}
function ptcDispatchCallOf(item) {
  if (!hasType(item.event, 'tool/ptc-dispatch-start')) return null
  const data = dataOf(item.event)
  if (typeof data.name !== 'string' || !isSubagentToolNameOf(data.name)) return null
  return {
    line: item.line,
    name: data.name,
    callId: data.subCallId,
    arguments: parseCallArguments(data.arguments),
    rawArguments: data.arguments,
    event: item.event,
  }
}
function toolCallOf(item) {
  if (!hasType(item.event, 'tool/call')) return null
  const data = dataOf(item.event)
  if (typeof data.name !== 'string' || !isSubagentToolNameOf(data.name)) return null
  const args = parseCallArguments(data.arguments)
  return {
    line: item.line,
    name: data.name,
    callId: data.callId,
    arguments: args,
    rawArguments: data.arguments,
    event: item.event,
  }
}

function resultRecordsOf(session) {
  return session.events.map((item) => {
    const result = toolResultOf(item.event)
    if (result === null) return null
    return { line: item.line, callId: result.callId, isError: result.isError, text: result.text, event: item.event }
  }).filter((record) => record !== null)
}

function aliasMapOf(children) {
  const aliases = new Map()
  const add = (alias, dir) => {
    if (typeof alias !== 'string' || alias.length < 4) return
    const set = aliases.get(alias) || new Set()
    set.add(dir)
    aliases.set(alias, set)
  }
  const addVariants = (value, dir) => {
    if (typeof value !== 'string' || value === '') return
    const bare = stripSessionPrefix(value)
    add(value, dir)
    add(bare, dir)
    if (typeof bare === 'string' && bare !== '') add('session-' + bare, dir)
  }
  for (const child of children) {
    addVariants(child.dir, child.dir)
    addVariants(child.header.id, child.dir)
  }
  return aliases
}
function childDirsMentioned(value, aliases) {
  const haystack = typeof value === 'string' ? value : jsonText(value)
  const dirs = new Set()
  const matches = []
  for (const [alias, candidates] of aliases) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const boundary = new RegExp('(^|[^A-Za-z0-9_-])' + escaped + '(?=$|[^A-Za-z0-9_-])')
    if (!boundary.test(haystack)) continue
    const matchedCandidates = [...candidates].sort()
    matches.push({ alias, candidates: matchedCandidates })
    for (const dir of matchedCandidates) dirs.add(dir)
  }
  return { dirs: [...dirs].sort(), matches }
}

function mergeChildMentions(mentions) {
  const matches = mentions.flatMap((mention) => mention.matches)
  const dirs = [...new Set(mentions.flatMap((mention) => mention.dirs))].sort()
  const aliasAmbiguous = matches.some((match) => match.candidates.length > 1)
  if (!aliasAmbiguous && dirs.length <= 1) return { dirs, ambiguity: null }
  return {
    dirs,
    ambiguity: {
      reason: aliasAmbiguous ? 'alias-multiple-candidates' : 'multiple-child-targets',
      aliases: [...new Set(matches.map((match) => match.alias))].sort(),
      candidates: dirs,
    },
  }
}

function buildParentLinks(parent, children) {
  const aliases = aliasMapOf(children)
  const calls = parent.events.map(toolCallOf).filter((call) => call !== null)
  const dispatchCalls = parent.events.map(ptcDispatchCallOf).filter((call) => call !== null)
  const results = resultRecordsOf(parent)
  const dispatchResults = parent.events.map((item) => {
    if (!hasType(item.event, 'tool/ptc-dispatch')) return null
    const data = dataOf(item.event)
    if (typeof data.subCallId !== 'string' || data.subCallId === '') return null
    if (typeof data.name !== 'string' || !isSubagentToolNameOf(data.name)) return null
    const text = (Array.isArray(data.content) ? data.content : []).map((block) => isObject(block) && block !== null && typeof block.text === 'string' ? block.text : '').join('')
    return { line: item.line, callId: data.subCallId, isError: data.isError === true, text, event: item.event }
  }).filter((result) => result !== null)
  calls.push(...dispatchCalls)
  results.push(...dispatchResults)
  const recordsByCallId = (records) => {
    const byId = new Map()
    for (const record of records) {
      if (typeof record.callId !== 'string' || record.callId === '') continue
      const list = byId.get(record.callId) || []
      list.push(record)
      byId.set(record.callId, list)
    }
    return byId
  }
  const callsById = recordsByCallId(calls)
  const resultsById = recordsByCallId(results)
  // 宿主 subagent/catalog（version 3：childId/mode/label/name）是 call/result 之外的现成父子桥：
  // call.arguments.description 逐字等于 catalog.label，tool/result 的 data.meta.name 等于 catalog.name；
  // 只做逐字相等且反查唯一的查表，不做近似匹配；仅在 UUID 文本匹配无命中时兜底。
  const catalogs = parent.events.map((item) => {
    if (!hasType(item.event, 'subagent/catalog')) return null
    const data = dataOf(item.event)
    if (typeof data.childId !== 'string' || data.childId === '') return null
    return {
      line: item.line,
      childId: data.childId,
      label: typeof data.label === 'string' ? data.label : '',
      name: typeof data.name === 'string' ? data.name : '',
    }
  }).filter((record) => record !== null)
  const catalogsByLabel = new Map()
  const catalogsByName = new Map()
  for (const record of catalogs) {
    if (record.label !== '') catalogsByLabel.set(record.label, [...(catalogsByLabel.get(record.label) || []), record])
    if (record.name !== '') catalogsByName.set(record.name, [...(catalogsByName.get(record.name) || []), record])
  }
  const uniqueChildIdOf = (records) => {
    const childIds = [...new Set(records.map((record) => record.childId))]
    return childIds.length === 1 ? childIds[0] : null
  }
  // 按 label（对应 call.arguments.description）反查 childId；同名多条或缺失返回 null（不猜）。
  const childIdByLabel = (label) => (label === '' || !catalogsByLabel.has(label) ? null : uniqueChildIdOf(catalogsByLabel.get(label)))
  // 按 name（对应 tool/result.data.meta.name）反查 childId；同名多条或缺失返回 null（不猜）。
  const childIdByName = (name) => (name === '' || !catalogsByName.has(name) ? null : uniqueChildIdOf(catalogsByName.get(name)))
  const catalogChildIdOf = (call, result) => {
    const description = isObject(call.arguments) && typeof call.arguments.description === 'string' ? call.arguments.description : ''
    const meta = result === null ? {} : dataOf(result.event).meta
    const name = isObject(meta) && typeof meta.name === 'string' ? meta.name : ''
    const byLabel = childIdByLabel(description)
    const byName = childIdByName(name)
    if (byLabel !== null && byName !== null) return byLabel === byName ? byLabel : null
    return byLabel !== null ? byLabel : byName
  }
  const childDirsOfChildId = (childId) => {
    if (typeof childId !== 'string' || childId === '') return []
    return [...new Set(children.filter((child) => child.dir === childId || child.header.id === childId).map((child) => child.dir))]
  }
  const links = []
  const ambiguities = []
  const recordAmbiguity = (call, result, match) => {
    if (match.ambiguity === null) return
    ambiguities.push({
      ...match.ambiguity,
      name: call.name,
      callId: call.callId,
      parentLine: call.line,
      callLine: call.line,
      resultLine: result === null ? null : result.line,
    })
  }
  for (const result of results) {
    const matchedCalls = callsById.get(result.callId) || []
    const matchedResults = resultsById.get(result.callId) || []
    if (matchedCalls.length !== 1 || matchedResults.length !== 1) continue
    const call = matchedCalls[0]
    if (!isSubagentToolNameOf(call.name)) continue
    const match = mergeChildMentions([
      childDirsMentioned(call.arguments !== null ? call.arguments : call.rawArguments, aliases),
      childDirsMentioned(dataOf(result.event), aliases),
    ])
    if (match.ambiguity !== null) {
      recordAmbiguity(call, result, match)
      continue
    }
    // catalog 反查到的唯一身份仍须只对应一个已发现目录。
    const catalogId = match.dirs.length === 0 ? catalogChildIdOf(call, result) : null
    const linkedDirs = match.dirs.length === 0 ? childDirsOfChildId(catalogId).sort() : match.dirs
    if (linkedDirs.length > 1) {
      recordAmbiguity(call, result, { ambiguity: { reason: 'catalog-multiple-candidates', aliases: [catalogId], candidates: linkedDirs } })
      continue
    }
    for (const dir of linkedDirs) links.push({
      dir,
      name: call.name,
      call,
      result,
      complete: result.isError !== true,
    })
  }
  for (const call of calls) {
    if (!isSubagentToolNameOf(call.name) || typeof call.callId !== 'string') continue
    const matchedCalls = callsById.get(call.callId) || []
    const matchedResults = resultsById.get(call.callId) || []
    if (matchedCalls.length !== 1 || matchedResults.length !== 0) continue
    const match = mergeChildMentions([
      childDirsMentioned(call.arguments !== null ? call.arguments : call.rawArguments, aliases),
    ])
    if (match.ambiguity !== null) {
      recordAmbiguity(call, null, match)
      continue
    }
    for (const dir of match.dirs) links.push({ dir, name: call.name, call, result: null, complete: false })
  }
  return { calls, results, links, ambiguities }
}

function descriptorRecordsOf(session) {
  return session.events.filter((item) => hasType(item.event, 'subagent/descriptor')).map((item) => ({
    line: item.line,
    data: dataOf(item.event),
    event: item.event,
  }))
}
function descriptorModeOf(session) {
  const item = descriptorRecordsOf(session).find((record) => {
    const nested = isObject(record.data.descriptor) ? record.data.descriptor : {}
    return typeof firstDefined(record.data.mode, nested.mode) === 'string'
  })
  if (item === undefined) return undefined
  const nested = isObject(item.data.descriptor) ? item.data.descriptor : {}
  return firstDefined(item.data.mode, nested.mode)
}
function roleOf(child, parentLinks) {
  const complete = parentLinks.filter((link) => link.complete)
  const plan = complete.filter((link) => link.name === 'subagent_plan')
  const nonPlan = complete.filter((link) => link.name !== 'subagent_plan')
  if (child.mode === 'continuable' && plan.length > 0) return 'pro规划'
  if (nonPlan.length > 0 || (child.mode === 'one-shot' && complete.length > 0)) return '非pro规划'
  return 'role-evidence-insufficient'
}

function headerRecordsOf(session) {
  const headers = []
  const contexts = []
  const selections = []
  const systems = []
  for (const item of session.events) {
    const data = dataOf(item.event)
    if (hasType(item.event, 'request/header')) {
      const header = isObject(data.header) ? data.header : data
      const config = isObject(header.config) ? header.config : {}
      headers.push({ line: item.line, provider: config.provider, model: config.model, event: item.event })
      if (header.system !== undefined) systems.push({ line: item.line, value: header.system })
    }
    if (hasType(item.event, 'request/context')) {
      const context = isObject(data.context) ? data.context : data
      contexts.push({ line: item.line, provider: context.provider, model: context.model, contextWindow: context.contextWindow, event: item.event })
    }
    if (hasType(item.event, 'model/selection')) selections.push({ line: item.line, data, event: item.event })
  }
  return { headers, contexts, selections, systems }
}
function provenanceRecordsOf(session) {
  return session.events.filter((item) => hasType(item.event, 'assistant/message')).map((item) => {
    const data = dataOf(item.event)
    const source = sourceOf(data)
    return { line: item.line, source, event: item.event }
  }).filter((record) => record.source.kind === 'model')
}
function plannerMessagesOf(session) {
  const messages = []
  const budgetMessages = []
  const dispatchNotices = []
  for (const item of session.events) {
    const data = dataOf(item.event)
    const source = sourceOf(data)
    const pluginSource = typeof source.kind === 'string' && source.kind.startsWith('plugin')
    if (!pluginSource && source.kind !== 'user' && source.kind !== 'agent-message') continue
    const blocks = textBlocksOf(data).map((block) => {
      const fragments = budgetFragmentsOf(block.text)
      const textExcludingBudget = fragments.reduce((value, fragment) => value.replaceAll(fragment, ''), block.text)
      return { ...block, fragments, textExcludingBudget, guidance: isHostGuidance(block.text) }
    })
    const budgetBlocks = blocks.filter((block) => block.fragments.length > 0)
    if (budgetBlocks.length > 0) budgetMessages.push({ line: item.line, kind: source.kind, blocks: budgetBlocks })
    if (pluginSource) {
      // 派发通知只由插件自有 source 产生：同块含提供商与推理等级两项标记（只读兼容历史标签）才归入，独立于预算通知且不参与 suffix。
      const noticeBlocks = blocks.filter((block) => /提供[商方]:/u.test(block.text) && block.text.includes('推理等级:'))
      if (noticeBlocks.length > 0) dispatchNotices.push({ line: item.line, kind: source.kind, blocks: noticeBlocks })
      continue
    }
    const eligibleBlocks = blocks.filter((block) => block.textExcludingBudget.trim() !== '')
    if (eligibleBlocks.length === 0) continue
    messages.push({ line: item.line, kind: source.kind, blocks: eligibleBlocks, event: item.event })
  }
  messages.budgetMessages = budgetMessages
  messages.dispatchNotices = dispatchNotices
  return messages
}

const budgetPatterns = [
  /^本轮探查预算上限为 \d+ 次(?:工具调用(?:。探查时[^\r\n]*?（系统会自动检测未探查项）)?)?$/gm,
  /本轮探查预算还剩[\s\S]*?未查项记入待确认假设清单/g,
  /探查预算已耗尽（本轮已用 \d+\/\d+）(?:：[^\r\n]*?save_plan 落盘。|。[^\r\n]*?主会话将转交用户审批)/g,
]
function budgetFragmentsOf(text) {
  const out = []
  for (const pattern of budgetPatterns) {
    pattern.lastIndex = 0
    for (const match of text.matchAll(pattern)) if (!out.includes(match[0])) out.push(match[0])
  }
  return out
}
function isHostGuidance(text) {
  return text.includes('Your parent agent id is ')
}
function firstTextForSuffix(messages) {
  for (const message of messages) {
    for (const block of message.blocks) {
      if (block.guidance) continue
      return { ...block, message }
    }
  }
  return null
}
function linkedPlanLinks(parentLinks) {
  return parentLinks.filter((link) => link.name === 'subagent_plan' && link.complete)
}
function promptEvidence(planLinks, raw = false) {
  return planLinks.flatMap(({ call }) => {
    const args = raw ? parseCallArguments(call?.rawArguments) : call?.arguments
    return typeof args?.prompt === 'string' ? [args.prompt] : []
  })
}
function suffixLevel(child, hasAttempt, messages, first, exact, planLinks, prompts) {
  if (child.role !== 'pro规划' && child.role !== 'role-evidence-insufficient') return 'role-evidence-insufficient'
  if (child.mode !== 'continuable') return 'role-evidence-insufficient'
  if (first === null) return hasAttempt || messages.length > 0 ? 'attempted-only' : 'no-log'
  if (!exact) return 'absent'
  if (child.role !== 'pro规划') return 'content-only'
  const parentHasSuffix = prompts.some((prompt) => prompt.includes(plannerPromptSuffix))
  const associationComplete = planLinks.length > 0 && prompts.length === planLinks.length
  if (parentHasSuffix || !associationComplete) return 'content-only'
  return 'verified-injection'
}

function printFullText(label, text) {
  console.log(label)
  console.log(text)
}
function printParentEvidence(parentBundle, parent) {
  const planCalls = parentBundle.calls.filter((call) => call.name === 'subagent_plan')
  const planCallIds = new Set(planCalls.map((call) => call.callId).filter((id) => id !== undefined))
  const planResults = parentBundle.results.filter((result) => planCallIds.has(result.callId))
  if (output.mode !== 'full') {
    emitDetail('A42 parent subagent_plan index session=' + parent.dir + ' calls=' + planCalls.length + ' results=' + planResults.length)
    for (const call of planCalls) {
      const childIds = parentBundle.links.filter((link) => link.call === call).map((link) => link.dir)
      emitDetail('L' + call.line + ' PARENT CALL subagent_plan callId=' + valueText(call.callId) + ' childIds=' + jsonText(childIds))
    }
    for (const result of planResults) emitDetail('L' + result.line + ' PARENT RESULT subagent_plan callId=' + valueText(result.callId) + ' isError=' + (result.isError ? 'true' : 'false'))
    emitDetail('父会话=' + parent.dir + '；subagent_plan association indexed=true')
    return
  }
  console.log('--- 父会话 subagent_plan 原始材料（逐条、完整） ---')
  if (planCalls.length === 0 && planResults.length === 0) console.log('(无 subagent_plan call/result)')
  for (const call of planCalls) {
    const prompt = call.arguments !== null && typeof call.arguments.prompt === 'string' ? call.arguments.prompt : undefined
    console.log('L' + call.line + ' PARENT CALL subagent_plan callId=' + valueText(call.callId))
    console.log('arguments.prompt（完整' + (prompt === undefined ? '·缺失' : '') + '）')
    if (prompt === undefined) console.log('<缺失>')
    else console.log(prompt)
    console.log('arguments（完整）=' + (typeof call.rawArguments === 'string' ? call.rawArguments : jsonText(call.rawArguments)))
    console.log('parent prompt suffix exact match=' + (plannerPromptSuffix !== '' && prompt !== undefined && prompt.includes(plannerPromptSuffix) ? 'yes' : 'no'))
  }
  for (const result of planResults) {
    console.log('L' + result.line + ' PARENT RESULT subagent_plan callId=' + valueText(result.callId) + ' isError=' + (result.isError ? 'true' : 'false'))
    printFullText('result text（完整）', result.text === '' ? '<无 text block>' : result.text)
    console.log('result event（完整）=' + jsonText(result.event))
  }
  console.log('父会话=' + parent.dir + '；父会话首行 header=' + jsonText(parent.header))
}

function printRouteEvidence(route) {
  if (output.mode !== 'full') {
    emitDetail('A42 attempted route index headers=' + route.headers.length + ' contexts=' + route.contexts.length + ' selections=' + route.selections.length)
    for (const record of route.headers) emitDetail('L' + record.line + ' REQUEST/HEADER attempted route provider=' + valueText(record.provider) + ' model=' + valueText(record.model))
    for (const record of route.contexts) emitDetail('L' + record.line + ' REQUEST/CONTEXT attempted route provider=' + valueText(record.provider) + ' model=' + valueText(record.model) + ' contextWindow=' + valueText(record.contextWindow))
    for (const record of route.selections) emitDetail('L' + record.line + ' MODEL/SELECTION attempted route fields=' + jsonText(Object.keys(record.data).sort()))
    return
  }
  console.log('--- 请求/路由证据（attempted route；逐条保留） ---')
  if (route.headers.length === 0 && route.contexts.length === 0 && route.selections.length === 0) console.log('(无 request/header、request/context、model/selection)')
  for (const record of route.headers) {
    console.log('L' + record.line + ' REQUEST/HEADER attempted route request/header.data.header.config.provider=' + valueText(record.provider) + ' request/header.data.header.config.model=' + valueText(record.model))
    console.log('request/header event（完整）=' + jsonText(record.event))
  }
  for (const record of route.contexts) {
    console.log('L' + record.line + ' REQUEST/CONTEXT attempted route request/context.data.provider=' + valueText(record.provider) + ' request/context.data.model=' + valueText(record.model) + ' contextWindow=' + valueText(record.contextWindow))
    console.log('request/context event（完整）=' + jsonText(record.event))
  }
  for (const record of route.selections) console.log('L' + record.line + ' MODEL/SELECTION auxiliary fields（完整）=' + jsonText(record.data))
  console.log('--- header.system（单列，绝不计作 suffix） ---')
  if (route.systems.length === 0) console.log('(无 header.system)')
  for (const system of route.systems) printFullText('L' + system.line + ' header.system（完整；not suffix）', valueText(system.value))
}
function printProvenanceEvidence(provenance) {
  if (output.mode !== 'full') {
    emitDetail('A42 actual provenance index count=' + provenance.length)
    for (const record of provenance) emitDetail('L' + record.line + ' ASSISTANT/MESSAGE actual provenance source.kind=model provider=' + valueText(record.source.provider) + ' model=' + valueText(record.source.model))
    return
  }
  console.log('--- 实际产出 provenance（assistant/message；逐条保留） ---')
  if (provenance.length === 0) console.log('(无 assistant/message.data.message.source.kind=model)')
  for (const record of provenance) {
    console.log('L' + record.line + ' ASSISTANT/MESSAGE actual provenance source.kind=model provider=' + valueText(record.source.provider) + ' model=' + valueText(record.source.model))
    console.log('assistant/message event（完整）=' + jsonText(record.event))
  }
}
function printPlannerMessages(messages, first, exact) {
  const budgetMessages = Array.isArray(messages.budgetMessages) ? messages.budgetMessages : []
  const dispatchNotices = Array.isArray(messages.dispatchNotices) ? messages.dispatchNotices : []
  if (output.mode !== 'full') {
    emitDetail('A43 planner message index count=' + messages.length)
    emitDetail('A43 budgetNotice index count=' + budgetMessages.length)
    emitDetail('A45 dispatchNotice index count=' + dispatchNotices.length)
    for (const budgetMessage of budgetMessages) emitDetail('L' + budgetMessage.line + ' BUDGET-NOTICE kind=' + budgetMessage.kind + ' blocks=' + budgetMessage.blocks.map((block) => '[' + block.index + ']').join(','))
    if (first !== null) {
      const firstMessage = first.message
      emitDetail('L' + firstMessage.line + ' first planner text block kind=' + firstMessage.kind + ' block[' + first.index + '] length=' + first.text.length + ' sha256=' + sha256Text(first.text))
      emitDetail('suffix exact match=' + (exact ? 'yes' : 'no'))
    }
    return
  }
  console.log('--- budgetNotice（索引与完整文本；not suffix） ---')
  if (budgetMessages.length === 0) console.log('(无 budgetNotice)')
  for (const budgetMessage of budgetMessages) {
    for (const block of budgetMessage.blocks) {
      console.log('L' + budgetMessage.line + ' BUDGET-NOTICE kind=' + budgetMessage.kind + ' block[' + block.index + ']')
      for (const fragment of block.fragments) printFullText('budgetNotice fragment（完整；not suffix）', fragment)
    }
  }
  console.log('--- dispatchNotice（索引与完整文本；not suffix） ---')
  if (dispatchNotices.length === 0) console.log('(无 dispatchNotice)')
  for (const dispatchNotice of dispatchNotices) {
    for (const block of dispatchNotice.blocks) {
      console.log('L' + dispatchNotice.line + ' DISPATCH-NOTICE kind=' + dispatchNotice.kind + ' block[' + block.index + ']')
      printFullText('dispatchNotice（完整；not suffix）', block.text)
    }
  }
  console.log('--- planner user/agent-message（逐块完整；仅首个合格 text block参与 suffix 判定） ---')
  if (messages.length === 0) console.log('(无 source.kind=user/agent-message 的可读 text block)')
  for (const message of messages) {
    for (const block of message.blocks) {
      const category = []
      if (block.fragments.length > 0) category.push('budgetNotice')
      if (block.guidance) category.push('host guidance')
      const suffixCandidate = first !== null && first.message === message && first.index === block.index
      console.log('L' + message.line + ' PLANNER-MESSAGE kind=' + message.kind + ' block[' + block.index + '] ' + (suffixCandidate ? 'suffix-candidate=initial-first-text' : 'suffix-candidate=no') + ' category=' + (category.length === 0 ? 'content' : category.join('+')))
      printFullText('text（完整）', block.text)
      if (suffixCandidate) console.log('suffix exact match=' + (exact ? 'yes' : 'no'))
    }
  }
}

const mainDir = found.dirs[0]
if (v4LogOf(mainDir) === null) failInput('仅支持 v4 会话日志：目标日志必须是 session.v4.jsonl.zstd')
const parent = parseSession(mainDir)
if (parent.headerMissing) {
  console.error('INCOMPLETE 主会话缺少 session 头：' + parent.dir)
  process.exitCode = 1
} else {
  if (Object.prototype.hasOwnProperty.call(parent.header, 'parentSession') && parent.header.parentSession !== undefined && parent.header.parentSession !== null && parent.header.parentSession !== '') {
    failInput('SESSION_ID 不是顶层主会话（parentSession=' + parent.header.parentSession + '）')
  }
  reportSessions(parent)
}

function reportSessions(parent) {
  // 子会话集合由共享定位器在显式 --discover-children 下有界选出；此处只解析已选目录。
  const children = found.dirs.slice(1).map(parseSession)
  const sessions = [parent, ...children]
  const parentBundle = buildParentLinks(parent, children)
  const linksByDir = new Map(children.map((child) => [child.dir, parentBundle.links.filter((link) => link.dir === child.dir)]))
  const records = children.filter((session) => session.file !== null).map((session) => {
    const links = linksByDir.get(session.dir) || []
    const mode = descriptorModeOf(session)
    const role = roleOf({ mode }, links)
    const route = headerRecordsOf(session)
    const provenance = provenanceRecordsOf(session)
    const takeSuffix = role === 'pro规划' || role === 'role-evidence-insufficient'
    const messages = takeSuffix && mode === 'continuable' ? plannerMessagesOf(session) : []
    const first = firstTextForSuffix(messages)
    const exact = plannerPromptSuffix !== '' && first !== null && first.textExcludingBudget.includes(plannerPromptSuffix)
    const hasRoute = route.headers.length + route.contexts.length + route.selections.length > 0
    const routeStatus = hasRoute
      ? (provenance.length > 0 ? 'actual-provenance' : 'attempted-only')
      : (provenance.length > 0 ? 'actual-provenance-without-request-header' : 'no-log')
    const planLinks = linkedPlanLinks(links)
    const level = takeSuffix
      ? suffixLevel({ role, mode }, links.length > 0 || hasRoute, messages, first, exact, planLinks, promptEvidence(planLinks))
      : 'not-applicable'
    const rawPrompts = promptEvidence(planLinks, true)
    const rawParentHasSuffix = plannerPromptSuffix !== '' && rawPrompts.some((prompt) => prompt.includes(plannerPromptSuffix))
    const decisive = mode === 'continuable' && exact && planLinks.length > 0 && planLinks.length === rawPrompts.length
    const rawMessagesHaveSuffix = plannerPromptSuffix !== '' && messages.some((message) => message.blocks.some((block) => block.text.includes(plannerPromptSuffix)))
    return { session, links, mode, role, route, provenance, messages, first, exact, level, routeStatus, rawParentHasSuffix, decisive, rawMessagesHaveSuffix }
  })
  const injected = records.filter((record) => record.level === 'verified-injection')
  const decisive = records.filter((record) => record.decisive)
  const violations = injected.filter((record) => !record.rawMessagesHaveSuffix || record.rawParentHasSuffix || !record.decisive)
  const mismatches = decisive.filter((record) => record.level !== (record.rawParentHasSuffix ? 'content-only' : 'verified-injection'))
  const incompleteLog = sessions.some((session) => session.file === null || session.parseFailures > 0 || session.decodeFailures > 0)
  const levels = Object.create(null)
  for (const { level } of records) levels[level] = (levels[level] || 0) + 1

  console.log('SESSION_ID（显式顶层主会话）=' + sessionId)
  console.log('PLANNER_PROMPT_SUFFIX（显式存在=' + (hasOwn('PLANNER_PROMPT_SUFFIX') ? '是' : '否') + '；' + (plannerPromptSuffix === '' ? '空串' : '逐字基线') + '）')
  console.log('定位结果：' + found.kind + '；主会话=' + parent.dir + '；直接 child=' + children.length + '；discovery=' + (sessionInput.discoverChildren ? 'executed' : 'not-run'))
  console.log('A43 suffix summary: ' + jsonText(levels) + '；候选 child=' + records.length + '；关联歧义=' + parentBundle.ambiguities.length)
  console.log('A42 模型证据摘要：attempted route=' + records.filter((r) => r.route.headers.length + r.route.contexts.length + r.route.selections.length > 0).length + '；actual provenance=' + records.filter((r) => r.provenance.length > 0).length)
  if (injected.length === 0) {
    console.log('S07-3 suffix 注入互斥（父原始 prompt 不含）NOT-RUN（原因=无 verified-injection 样本；受检样本=0；verified-injection=0；互斥违例=0）')
  } else {
    console.log('S07-3 suffix 注入互斥（父原始 prompt 不含）成立=' + (violations.length === 0 ? 'PASS' : 'FAIL') + '（受检 child=' + injected.length + '；verified-injection=' + injected.length + '；互斥违例=' + violations.length + '）')
  }
  if (decisive.length === 0) {
    console.log('S07-3 content-only 与父含 suffix 判定一致 NOT-RUN（原因=无完整证据的可定档样本；可定档样本=0；不一致=0）')
  } else {
    console.log('S07-3 content-only 与父含 suffix 判定一致=' + (mismatches.length === 0 ? 'PASS' : 'FAIL') + '（可定档 child=' + decisive.length + '；content-only=' + decisive.filter((record) => record.level === 'content-only').length + '；父含 suffix=' + decisive.filter((record) => record.rawParentHasSuffix).length + '；不一致=' + mismatches.length + '）')
  }
  if (incompleteLog) console.error('INCOMPLETE 会话日志存在缺失或解析/解码失败')
  for (const record of violations) console.error('S07-3 FAIL suffix 注入互斥证据违例 child=' + record.session.dir + ' rawMessagesHaveSuffix=' + record.rawMessagesHaveSuffix + ' rawParentPromptHasSuffix=' + record.rawParentHasSuffix + ' decisive=' + record.decisive)
  for (const record of mismatches) console.error('S07-3 FAIL content-only 与父含 suffix 判定不一致 child=' + record.session.dir + ' level=' + record.level + ' rawParentPromptHasSuffix=' + record.rawParentHasSuffix)
  process.exitCode = incompleteLog || violations.length > 0 || mismatches.length > 0 ? 1 : 0

  if (output.mode === 'full') printFullText('suffix baseline（完整）', plannerPromptSuffix === '' ? '<empty string>' : plannerPromptSuffix)
  else console.log('suffix baseline index length=' + plannerPromptSuffix.length + ' sha256=' + sha256Text(plannerPromptSuffix))
  printParentEvidence(parentBundle, parent)
  console.log('A44 parent association ambiguity count=' + parentBundle.ambiguities.length)
  for (const ambiguity of parentBundle.ambiguities) {
    recordTestAnomaly('证据歧义', 'A44 parentLine=L' + ambiguity.parentLine, ambiguity.reason, { detail: ambiguity })
    console.log('A44 parent association ambiguity reason=' + ambiguity.reason + ' callId=' + valueText(ambiguity.callId) + ' parentLine=L' + valueText(ambiguity.parentLine) + ' resultLine=' + (ambiguity.resultLine === null ? '?' : 'L' + ambiguity.resultLine) + ' aliases=' + jsonText(ambiguity.aliases) + ' candidates=' + jsonText(ambiguity.candidates))
    if (output.mode === 'full') console.log('A44 parent association ambiguity full=' + jsonText(ambiguity))
  }

  const recordsBySession = new Map(records.map((record) => [record.session, record]))
  const emit = output.mode === 'full' ? console.log : emitDetail
  for (const session of sessions) {
    emit('===== 会话 ' + session.dir + ' =====')
    if (session.file === null) {
      console.error('仅支持 v4 会话日志：目标日志必须是 session.v4.jsonl.zstd：' + session.directory)
      continue
    }
    emit('日志文件名=' + session.fileName)
    emit('会话目录=' + session.directory)
    emit('日志代际=' + session.generation + '；header.version=' + valueText(session.header.version))
    emit('JSONL行数=' + session.lineCount + '；解析失败计数=' + session.parseFailures + '；帧解码失败计数=' + session.decodeFailures)
    if (output.mode === 'full') emit('session header（完整叶字段）=' + jsonText(session.header))
    else emit('session header index keys=' + jsonText(Object.keys(session.header).sort()))
    const descriptors = descriptorRecordsOf(session)
    for (const descriptor of descriptors) {
      if (output.mode === 'full') emit('L' + descriptor.line + ' DESCRIPTOR（完整）=' + jsonText(descriptor.event))
      else emit('L' + descriptor.line + ' DESCRIPTOR index mode=' + valueText(descriptor.data.mode || descriptor.data.descriptor?.mode))
    }
    if (session === parent) continue
    const { links, mode, role, route, provenance, messages, first, exact, level, routeStatus } = recordsBySession.get(session)
    emit('child谱系：parentSession=' + valueText(session.header.parentSession) + ' origin=' + valueText(session.header.origin) + ' delegationDepth=' + valueText(session.header.delegationDepth) + ' descriptor.mode=' + valueText(mode) + ' role=' + role)
    if (links.length === 0) {
      recordTestAnomaly('证据不足', session.dir, '无可关联的父工具调用或结果 child ID')
      emit('父工具关联：role-evidence-insufficient（无可关联 parent call/result child ID）')
    }
    for (const link of links) emit('父工具关联：' + link.name + ' call=L' + (link.call === undefined ? '?' : link.call.line) + ' result=L' + (link.result === null ? '?' : link.result.line) + ' child ID=' + session.dir + ' complete=' + (link.complete ? 'yes' : 'no'))
    printRouteEvidence(route)
    printProvenanceEvidence(provenance)
    if (level !== 'not-applicable') printPlannerMessages(messages, first, exact)
    emit('suffix判定=' + level)
    emit('模型证据等级=' + routeStatus + '（前栏=request/header/context/selection attempted route；后栏=assistant/message actual provenance）')
  }
}
