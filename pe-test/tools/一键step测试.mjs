// 一键step测试.mjs — 运行工作区回归矩阵，并分类 AUTO/SKIP/HUMAN 结果。
// 用法: node 一键step测试.mjs；报告在 W，子进程 capture/home/temp/cache 均在 W fixture；依赖缺失不伪装为通过。
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, dirname, relative } from 'node:path'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
let findSession
let createIsolatedEnv
let makeFixtureDir
let writeRawEvidence
let maintenanceContext
let runnerSelection

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_PLUGIN = join(HERE, '..', '..', 'index.js')
const FULL_DIR = existsSync(REPO_PLUGIN)
const REPORTS_DIR = join(dirname(HERE), 'reports')
const HOST_PRELOAD = join(HERE, '..', '_shared', 'host-preload.mjs')
let output
let runnerFixture
let runnerEnv

async function loadRuntimeHelpers() {
  const [pathHelpers, outputHelpers] = await Promise.all([
    import('../_shared/workspace-paths.mjs'),
    import('../_shared/test-output.mjs'),
  ])
  const { parseMaintenanceArgs, createMaintenanceContext } = pathHelpers
  const argv = process.argv.slice(2)
  const parsed = parseMaintenanceArgs(argv)
  maintenanceContext = createMaintenanceContext(parsed)
  runnerSelection = runnerSelectionOf(parsed, argv)
  createIsolatedEnv = pathHelpers.createIsolatedEnv
  makeFixtureDir = pathHelpers.makeFixtureDir
  output = outputHelpers.createOutput({ argv: parsed.domainArgv })
  writeRawEvidence = outputHelpers.writeRawEvidence
  if (runnerSelection.value !== undefined) {
    const finderHelpers = await import('../_shared/session-finder.mjs')
    findSession = finderHelpers.findSession
  }
}

// 自动判定项: [文件, 已知预存问题说明, 专用参数]
const AUTO = [
  ['step-00-宿主耦合边界围栏.mjs', '', ['--full']],
  ['step-00-全流程回归.mjs', ''],
  ['step-06-08-v4取证回归.mjs', ''],
  ['step-00-跨平台写拦截.mjs', ''],
  ['step-01-设置迁移.mjs', ''],
  ['step-01-预设完整性.mjs', ''],
  ['step-01-设置页配置.mjs', ''],
  ['step-04-路由与写闸门.mjs', ''],
  ['step-04-context-gate宿主回归.mjs', '受控adapter/工作区JSONL集成；真实provider与HUMAN另列NOT-RUN'],
  ['step-06-线索落盘.mjs', ''],
  ['step-05-角色预设宿主回归.mjs', ''],
  // 宿主工具行对齐（只读；缺 DSH_INSTALL_ROOT 时结构化 SKIP）
  ['step-01-宿主工具挂载对齐.mjs', ''],
  // 代码地图一致性（--check：不写盘；地图过期/漏检/导航失效 → 退出码 1）
  ['代码地图生成.mjs', '', ['--check', '--full']],
]

// 人眼项: [文件, 参数说明] — 本表只保留参数说明与逐项取证摘要，不再承担断言口径：
// step-04/05/06/07 的断言已由 AUTO 项 step-06-08-v4取证回归.mjs 的 S04~S07 断言块机械覆盖。
const HUMAN = [
  ['step-04-工具清单查看.mjs', '完整模式必须显式传入单会话目录，并可附 --messages 与 --request-trace <工作区trace>'],
  ['step-05-会话解码.mjs', '必须显式传入 <会话目录名> 或公共 --session + --sessions-dir；不自动查找最新会话，看事件统计/plan模式（澄清问题问到没）'],
  ['step-06-真实会话查看.mjs', '仅支持 v4 会话日志（session.v4.jsonl.zstd）；会话通过显式单会话目录路径（位置参数，如 ./会话目录）、--session-dir <单会话目录>，或 --session <ID> --sessions-dir <会话根> 选择；宿主数据根另加 --host-root <H>；查看拒绝记录（TOOL-ERROR）'],
  ['step-07-子代理模型与引导取证.mjs', '仅支持 v4 会话日志（session.v4.jsonl.zstd）；必须通过一键参数 --session <顶层主会话ID> + --sessions-dir 精确选择，并继承调用者显式提供的 PLANNER_PROMPT_SUFFIX，查看 pro规划/非pro规划 child 的 route/provenance/suffix 分栏'],
]

const MODE_FORENSIC_FILES = new Set([
  'step-04-工具清单查看.mjs',
  'step-05-会话解码.mjs',
  'step-07-子代理模型与引导取证.mjs',
])
const STEP07_FILE = 'step-07-子代理模型与引导取证.mjs'
const STEP04_FILE = 'step-04-工具清单查看.mjs'
function selectedPositionValueOf(args) {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--output-mode') { index += 1; continue }
    if (!arg.startsWith('-') && arg.trim() !== '') return arg
  }
  return undefined
}

export function runnerSelectionOf(parsed, argv) {
  // 共享 parser 把 -- 后的 token 原样放入 domainArgv；不从这段再解析开关。
  const delimiter = argv.indexOf('--')
  const tailSize = delimiter === -1 ? 0 : argv.length - delimiter - 1
  const domain = parsed.domainArgv.slice(0, parsed.domainArgv.length - tailSize)
  const literal = delimiter === -1 ? undefined : argv[delimiter + 1]
  const position = selectedPositionValueOf(domain)
    ?? (literal && !literal.startsWith('-') && literal.trim() !== '' ? literal : undefined)
  const { session, hostRoot, profile, requestTrace } = parsed
  const value = session.mode === 'id' ? session.id : session.mode === 'dir' ? session.dir : position
  return { session, value, hostRoot, profile, requestTrace }
}

export function forensicArgs(file, selection) {
  const { session, value, hostRoot, profile, requestTrace } = selection
  const args = []
  if (hostRoot !== null) args.push('--host-root', hostRoot)
  if (profile !== null) args.push('--profile', profile)
  if (session.mode === 'id') {
    args.push('--session', session.id, '--sessions-dir', session.sessionsDir)
    if (session.discoverChildren) args.push('--discover-children')
  } else if (file !== STEP07_FILE && session.mode === 'dir') {
    args.push('--session-dir', session.dir)
  }
  if (file === STEP04_FILE && requestTrace !== null) args.push('--request-trace', requestTrace)
  if (MODE_FORENSIC_FILES.has(file)) args.push('--full')
  if (file !== STEP07_FILE && session.mode === 'none' && value !== undefined) args.push(value)
  return args
}

export function forensicNotRunReason(file, selection, env = process.env) {
  const reasons = []
  if (file === STEP07_FILE) {
    const { mode, id, sessionsDir } = selection.session
    if (mode !== 'id' || !id || !sessionsDir) reasons.push('需要明确的 --session ID 和配套 --sessions-dir')
    if (!Object.hasOwn(env, 'PLANNER_PROMPT_SUFFIX')) reasons.push('调用环境未显式提供 PLANNER_PROMPT_SUFFIX')
  } else if (selection.value === undefined) {
    reasons.push('缺少显式会话选择（--session/--session-dir或明确位置参数）')
  }
  return reasons.length === 0 ? null : 'NOT-RUN: ' + file + ' ' + reasons.join('；')
}

function commandText(values) {
  return values.map((value) => /[\s"']/u.test(String(value)) ? JSON.stringify(String(value)) : String(value)).join(' ')
}

export function forensicCommand(file, args = []) {
  return commandText(['node', file, ...args])
}

function processCommand(argv = []) {
  return commandText([process.execPath, ...argv])
}

// 需参数项
const NEED_ARG = [
  ['step-99-用量统计.mjs', '参数: <extra-plan-usage-ledger.jsonl>；普通统计可读 W 路径或带显式 --host-root <H> 授权的 H 内绝对账本；--compare 必须显式 --host-root <H> 加一个精确账本路径（只读对拍）；--archive 不提供；V1 与坏 JSON 仅计数跳过'],
]

function reportIncompleteDirectory() {
  const lines = [
    `# pe-test 体检报告 ${ts()}`,
    '- 完整目录检测（仓库根含 index.js 与 pe-test）: 非完整',
    '- 依赖前置保护: 未加载业务/插件helper；未定位会话、未读取Host、未spawn子进程；不创建报告',
    '',
    '## 一、自动判定项',
    '| 自动项 | 状态 | 退出码 | 统计 | 诊断/备注 |',
    '|:--|:--|--:|:--|:--|',
  ]
  for (const [file, known] of AUTO) {
    lines.push('| ' + escapeCell(file) + ' | 未执行 | — | — | 需完整目录；未加载业务/插件依赖' + (known ? '；' + escapeCell(known) : '') + ' |')
  }
  lines.push('')
  lines.push('## 二、人眼项（无自动判定，请人工运行判读输出）')
  lines.push('- 会话选择: NOT-RUN（不完整目录保护；未读取会话参数）')
  for (const [file] of HUMAN) lines.push('- ' + escapeCell(file) + ' — NOT-RUN：不完整目录保护；未加载业务/插件依赖')
  lines.push('')
  lines.push('## 三、需参数项')
  for (const [file, note] of NEED_ARG) lines.push('- ' + escapeCell(file) + ' — ' + escapeCell(note))
  lines.push('')
  lines.push('## 四、结论')
  lines.push('- AUTO: 全部未执行（' + AUTO.length + '/' + AUTO.length + '）；HUMAN: 全部 NOT-RUN（' + HUMAN.length + '/' + HUMAN.length + '）')
  lines.push('- 未加载任何业务/插件helper；未定位会话、未读取Host、未spawn自动suite；退出码: 0')
  printTerminal(lines)
}

// R解析合同：仅接受完整已知统计行（行首尾锚定），说明句前后缀或内嵌示例不算统计；主统计取末条。
const RUNNER_STAT_PATTERNS = [
  /^RESULT\s*:\s*(\d+)\s*(?:PASS|通过)\s*[,，]\s*(\d+)\s*(?:FAIL|失败)$/i,
  /^通过\s*(\d+)(?:\s*\/\s*\d+)?\s*[,，]\s*失败\s*(\d+)(?:\s*[,，]\s*(?:跳过\s*(\d+)|(\d+)\s*跳过))?(?:\s*[,，]\s*HUMAN\s+(\d+))?(?:\s*[,，]\s*(?:未完成|INCOMPLETE)\s+(\d+))?$/i,
  /^结果：\s*(\d+)\s*通过\s*[,，]\s*(\d+)\s*失败$/,
]
const RUNNER_SUMMARY_PATTERNS = [
  [/^NOT-RUN\s+(\d+)$/i, 'notRun'],
  [/^HUMAN\s+(\d+)$/i, 'human'],
  [/^INCOMPLETE\s+(\d+)$/i, 'incomplete'],
  [/^未完成\s+(\d+)$/, 'incomplete'],
]
const RUNNER_MARKER_PREFIXES = [
  ['SKIP  ', 'skip'],
  ['HUMAN  ', 'human'],
  ['NOT-RUN  ', 'notRun'],
  ['INCOMPLETE  ', 'incomplete'],
]

function runnerStatLineOf(line) {
  for (const pattern of RUNNER_STAT_PATTERNS) {
    const m = line.match(pattern)
    if (m === null) continue
    const skip = m[3] === undefined ? (m[4] === undefined ? 0 : m[4]) : m[3]
    return { pass: Number(m[1]), fail: Number(m[2]), skip: Number(skip), incomplete: m[6] === undefined ? 0 : Number(m[6]), humanSummary: m[5] === undefined ? 0 : Number(m[5]) }
  }
  return null
}

// 纯解析：不读写文件、不 spawn。汇总（合法非负整数）与既有双空格结构化 marker 分开保存，有效计数取 max 不相加。
export function parseAutoOutput(out) {
  const text = String(out)
  let stats = null
  let statHumanSummary = 0
  let summaryNotRun = 0
  let summaryHuman = 0
  let summaryIncomplete = 0
  const skipLines = []
  const humanLines = []
  const notRunLines = []
  const incompleteLines = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === '') continue
    const marker = RUNNER_MARKER_PREFIXES.find(([prefix]) => line.startsWith(prefix))
    if (marker !== undefined) {
      const kind = marker[1]
      const payload = line.slice(marker[0].length)
      if (payload === '') continue
      if (kind === 'skip') {
        try { skipLines.push(JSON.parse(payload)) } catch { /* 非结构化 SKIP 不计入统计 */ }
        continue
      }
      let value
      try { value = JSON.parse(payload) } catch { value = undefined }
      if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
        // 合法非负整数汇总声明：只保存数值；数字 0 不算一条未执行，负数/非数值不作正计数。
        if (kind === 'notRun') summaryNotRun = Math.max(summaryNotRun, value)
        else if (kind === 'human') summaryHuman = Math.max(summaryHuman, value)
        else summaryIncomplete = Math.max(summaryIncomplete, value)
        continue
      }
      // HUMAN 原非空说明 marker 兼容：非 JSON 文本原样保留为一条 marker。
      if (kind === 'human') humanLines.push(value === undefined ? payload : value)
      else if (kind === 'notRun') notRunLines.push(value === undefined ? payload : value)
      else incompleteLines.push(value === undefined ? payload : value)
      continue
    }
    const statLine = runnerStatLineOf(line)
    if (statLine !== null) {
      stats = { pass: statLine.pass, fail: statLine.fail, skip: statLine.skip, incomplete: statLine.incomplete }
      statHumanSummary = statLine.humanSummary
      continue
    }
    const summary = RUNNER_SUMMARY_PATTERNS.find(([pattern]) => pattern.test(line))
    if (summary !== undefined) {
      const value = Number(line.match(summary[0])[1])
      if (summary[1] === 'notRun') summaryNotRun = value
      else if (summary[1] === 'human') summaryHuman = value
      else summaryIncomplete = value
    }
  }
  if (stats !== null && stats.incomplete === 0) stats.incomplete = summaryIncomplete
  return {
    stats,
    skipLines,
    humanLines,
    notRunLines,
    incompleteLines,
    notRunCount: Math.max(summaryNotRun, notRunLines.length),
    humanSummaryCount: Math.max(statHumanSummary, summaryHuman, humanLines.length),
    incompleteCount: Math.max(stats === null ? 0 : stats.incomplete, summaryIncomplete, incompleteLines.length),
  }
}

export function parseResult(out) {
  return parseAutoOutput(out).stats
}

function captureDirOf(prefix) {
  if (runnerFixture === undefined || runnerFixture === null) throw new Error('runner fixture 未初始化')
  return mkdtempSync(join(runnerFixture.capture, prefix))
}

function childEnv(extra = {}, clearSession = false) {
  const env = { ...(runnerEnv === undefined || runnerEnv === null ? process.env : runnerEnv), ...extra }
  env.DSH_EXTRA_PLAN_REPORT_DIR = REPORTS_DIR
  delete env.DSH_HOME
  delete env.DSH_PROFILE
  delete env.SESSION_ID
  if (clearSession) delete env.PLANNER_PROMPT_SUFFIX
  return env
}

function nodeArgsForChild(scriptPath, args, env) {
  const codeRoot = env !== null && typeof env === 'object' && typeof env.DSH_INSTALL_ROOT === 'string' ? env.DSH_INSTALL_ROOT.trim() : ''
  const preloadArgs = codeRoot === '' ? [] : ['--import', pathToFileURL(HOST_PRELOAD).href]
  return preloadArgs.concat([scriptPath], Array.isArray(args) ? args : [])
}

// spawnSync 结果的超时判定：AUTO 项与 HUMAN 取证项共用同一表达式，避免两条分类路径再次漂移。
function timedOutOf(result) {
  const error = result === undefined || result === null ? undefined : result.error
  return error !== undefined && error !== null && String(error.code || '') === 'ETIMEDOUT'
}

function captureChild(file, args, auto) {
  // 用 W 文件描述符而非子进程管道；保留原始字节供 raw 证据使用。
  const captureDir = captureDirOf(auto ? 'auto-' : 'human-')
  const stdoutPath = join(captureDir, 'stdout.log')
  const stderrPath = join(captureDir, 'stderr.log')
  const env = childEnv({}, auto)
  const argv = nodeArgsForChild(join(HERE, file), args, env)
  let stdoutFd, stderrFd, r
  try {
    stdoutFd = openSync(stdoutPath, 'w')
    stderrFd = openSync(stderrPath, 'w')
    r = spawnSync(process.execPath, argv, { timeout: 120000, stdio: ['ignore', stdoutFd, stderrFd], env })
    const stdout = readFileSync(stdoutPath)
    const stderr = readFileSync(stderrPath)
    // 解析时分隔两个通道，避免前一通道缺尾 LF 吞掉下一通道行首标记。
    return { status: r.status, signal: r.signal, error: r.error, timedOut: timedOutOf(r),
      started: Boolean(r.pid), argv, stdout, stderr, out: stdout.toString('utf8') + '\n' + stderr.toString('utf8') }
  } finally {
    if (stdoutFd !== undefined) closeSync(stdoutFd)
    if (stderrFd !== undefined) closeSync(stderrFd)
    rmSync(captureDir, { recursive: true, force: true })
  }
}

function runOne(file, args) {
  const result = captureChild(file, args, true)
  const detail = /FAIL|Error:|地图与代码不一致|疑似漏检|导航失效|^\s*- \[规则 |^\s*\[(?:文件新增|文件删除|文件行数|文件总览|新增|删除|行号|未入表|禁止|违规|越界)[^\]]*\]/u
  return { ...result, ...parseAutoOutput(result.out), failLines: result.out.split(/\r?\n/).filter((line) => detail.test(line)) }
}
function escapeCell(value) {
  return String(value === undefined || value === null ? '' : value).replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|')
}

function positiveCount(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : 0
}

function effectiveSkipCount(result) {
  const statsSkip = result.stats === null || result.stats === undefined ? 0 : positiveCount(result.stats.skip)
  const markerSkip = Array.isArray(result.skipLines) ? result.skipLines.length : 0
  return Math.max(statsSkip, markerSkip)
}

function humanCount(result) {
  const declared = positiveCount(result.humanSummaryCount)
  const marker = Array.isArray(result.humanLines) ? result.humanLines.length : 0
  return Math.max(declared, marker)
}

function effectiveNotRunCount(result) {
  const declared = positiveCount(result.notRunCount)
  const marker = Array.isArray(result.notRunLines) ? result.notRunLines.length : 0
  return Math.max(declared, marker)
}

function effectiveIncompleteCount(result) {
  const statsIncomplete = result.stats === null || result.stats === undefined ? 0 : positiveCount(result.stats.incomplete)
  const declared = positiveCount(result.incompleteCount)
  const marker = Array.isArray(result.incompleteLines) ? result.incompleteLines.length : 0
  return Math.max(statsIncomplete, declared, marker)
}

export function classifyAuto(result) {
  const stats = result.stats
  if (result.timedOut === true) return '失败'
  if (result.error !== undefined) return '未执行'
  if (result.signal || result.status == null) return '失败'
  if (stats !== null && stats !== undefined && positiveCount(stats.fail) > 0) return '失败'
  if (effectiveIncompleteCount(result) > 0) return '部分执行'
  if (result.status !== 0) return '失败'
  if (effectiveSkipCount(result) > 0 || humanCount(result) > 0 || effectiveNotRunCount(result) > 0) {
    return stats !== null && stats !== undefined && positiveCount(stats.pass) > 0 ? '部分执行' : '未执行'
  }
  return '通过'
}

function markerCountSuffix(result) {
  const parts = []
  const skip = effectiveSkipCount(result)
  const human = humanCount(result)
  const notRun = effectiveNotRunCount(result)
  if (skip > 0) parts.push('跳过 ' + skip)
  if (human > 0) parts.push('HUMAN ' + human)
  if (notRun > 0) parts.push('NOT-RUN ' + notRun)
  return parts.length === 0 ? '' : ', ' + parts.join(', ')
}

export function statsSummary(result) {
  const suffix = markerCountSuffix(result)
  if (result.stats !== null && result.stats !== undefined) {
    return '通过 ' + positiveCount(result.stats.pass) + ', 失败 ' + positiveCount(result.stats.fail) + suffix + (positiveCount(result.stats.incomplete) > 0 ? ', 未完成 ' + positiveCount(result.stats.incomplete) : '')
  }
  if (suffix !== '') return (result.status === 0 ? '无统计行' : '失败') + suffix
  return result.status === 0 ? '通过（无统计行）' : '失败'
}

function markerValue(value) {
  if (typeof value === 'string') return value
  const encoded = JSON.stringify(value)
  return encoded === undefined ? String(value) : encoded
}

export function structuredMarkerSummary(result) {
  const parts = []
  if (Array.isArray(result.skipLines) && result.skipLines.length > 0) {
    parts.push('跳过：' + result.skipLines.map(markerValue).join('；'))
  }
  if (Array.isArray(result.humanLines) && result.humanLines.length > 0) {
    parts.push('HUMAN：' + result.humanLines.map(markerValue).join('；'))
  }
  if (Array.isArray(result.notRunLines) && result.notRunLines.length > 0) {
    parts.push('NOT-RUN：' + result.notRunLines.map(markerValue).join('；'))
  }
  if (Array.isArray(result.incompleteLines) && result.incompleteLines.length > 0) {
    parts.push('INCOMPLETE：' + result.incompleteLines.map(markerValue).join('；'))
  }
  return parts.join('；')
}

// 预检未通过不启动子进程；命令仅作为拟执行参数保存在报告。
function runForensic(file, selection) {
  const args = forensicArgs(file, selection)
  const notRunReason = forensicNotRunReason(file, selection)
  if (notRunReason !== null) {
    const argv = nodeArgsForChild(join(HERE, file), args, childEnv({}, false))
    return { status: null, signal: null, started: false, argv, notRunReason, timedOut: false,
      error: undefined, out: notRunReason + '\n', stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) }
  }
  return { ...captureChild(file, args, false), notRunReason: null }
}

function ts() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function modeArg(mode) {
  return mode === 'full' ? '--full' : mode === 'verbose' ? '--verbose' : '--compact'
}

export function forensicKeyLines(text) {
  const lines = String(text).split(/\r?\n/)
  const include = /^(SESSION_ID|PLANNER_PROMPT_SUFFIX|定位结果|A42|A43|child谱系|父工具关联：|suffix判定=|模型证据等级=|事件类型计数：|INCOMPLETE|NOT-RUN|输入错误|未找到|未发现|仅支持 v4|L\d+ (REQUEST|CONTEXT|MODEL|ASSISTANT|first planner|PLANNER-MESSAGE)|REQUEST_EXACT=|HEADER line=|S07-3)/
  return lines.filter((line) => {
    if (!include.test(line)) return false
    if (line.includes('（完整') || line.includes('event（完整）') || line.includes('arguments.prompt') || line.includes('arguments（完整）')) return false
    return line.trim() !== ''
  }).slice(0, 120).map((line) => line.length > 500 ? line.slice(0, 500) + '…' : line)
}

export function classifyForensic(result) {
  if (result.notRunReason !== null && result.notRunReason !== undefined) return 'NOT-RUN'
  // 超时与 AUTO 项同口径：spawnSync 因 timeout 杀掉子进程时 error.code 为 ETIMEDOUT，必须判失败；
  // 留在下面的 error 分支会把它误记为 NOT-RUN（环境受限），掩盖真实失败。
  if (result.timedOut === true) return '失败'
  if (result.error !== undefined) return 'NOT-RUN'
  // 人眼项的脚本自身失败必须可见：取证子进程以非零退出码收场（例如 step-07 打出 S07-3 FAIL）时判为失败。
  // 该状态只影响人眼项摘要的状态栏与第五节索引行，不改变人眼项不计 AUTO PASS 的既有口径。
  // signal kill（status 为 null、无 error、未超时）落 HUMAN 是既有行为：被外部信号终止的取证子进程没有
  // 可判定的失败证据（fail 统计行为空），保留人工判读，不在此处改判失败；超时则由上面的 timedOut 分支拦下。
  if (result.status !== 0 && result.status !== null) return '失败'
  if (result.status === 0 && /^NOT-RUN(?:[:：]|[ \t]+(?!0(?:[ \t]|$))\S)/mu.test(result.out ?? '')) return 'NOT-RUN'
  return 'HUMAN'
}

function evidenceRelative(filePath) {
  return relative(HERE, filePath).replaceAll('\\', '/')
}

function printTerminal(lines) {
  const physical = lines.join('\n').split(/\r?\n/)
  const clipped = physical.slice(0, 60).map((line) => line.length > 500 ? line.slice(0, 499) + '…' : line)
  if (physical.length > 60 || physical.some((line) => line.length > 500)) clipped.push('[OUTPUT-LIMIT] 终端摘要已省略；完整证据见报告（如有）。')
  console.log(clipped.join('\n'))
}

function byteEvidence(buffer) {
  const text = buffer.toString('utf8')
  return { bytes: buffer.length, lines: text === '' ? 0 : text.split(/\r?\n/).length - (text.endsWith('\n') ? 1 : 0),
    sha256: createHash('sha256').update(buffer).digest('hex') }
}

function persistCapture(baseName, result) {
  const { stdout, stderr } = result
  const raw = writeRawEvidence({ directory: REPORTS_DIR, baseName, stdout: stdout.toString('utf8'), stderr: stderr.toString('utf8') })
  // 共享 writer 面向文本。遇非 UTF-8 时，在已校验的同一路径恢复确切字节。
  const combined = Buffer.concat([stdout, stderr])
  for (const item of raw.files) {
    const bytes = result[item.channel]
    const exact = byteEvidence(bytes)
    if (exact.sha256 !== item.sha256) writeFileSync(item.path, bytes)
    Object.assign(item, exact)
  }
  Object.assign(raw, byteEvidence(combined))
  const metadataPath = join(REPORTS_DIR, baseName + '.meta.json')
  const { argv, started, status, signal, timedOut, error, notRunReason } = result
  writeFileSync(metadataPath, JSON.stringify({ command: process.execPath, argv, started, status, signal, timedOut,
    error: error ? { name: error.name, code: error.code, message: error.message } : null, notRunReason: notRunReason ?? null, raw }, null, 2) + '\n')
  return { ...raw, metadataPath }
}

function childStateNote(result) {
  if (result.timedOut) return '执行超时（ETIMEDOUT）' + (result.signal ? '；signal=' + result.signal : '')
  if (result.error) return '运行环境受限（spawn 失败: ' + (result.error.code || result.error.message) + ')'
  if (result.signal) return '被信号中断：signal=' + result.signal
  return ''
}

export function autoExitCode(failures) {
  return failures === 0 ? 0 : 1
}

function runMain() {
  const stamp = ts()
  const sessionSelection = runnerSelection.value
  // 未选 session 时不调用定位器、不探测 Host sessions，也不启动任何 HUMAN 子进程。
  const sessionLoc = sessionSelection === undefined
    ? { kind: 'none', selected: false, reason: '未显式选择会话；未执行会话磁盘探测' }
    : findSession(maintenanceContext.session.mode === 'none' ? sessionSelection : undefined, { maintenanceContext })
  const lines = []
  lines.push(`# pe-test 体检报告 ${stamp}`)
  lines.push(`- 输出模式: ${output.mode}（--full 优先于 --verbose；失败与raw证据不压缩）`)
  lines.push('')
  lines.push(`- 运行目录: ${HERE}`)
  lines.push('- 完整目录检测（仓库根含 index.js 与 pe-test）: 完整')
  lines.push('')
  const sessionLocLines = []
  if (sessionLoc.kind === 'notfound') {
    sessionLocLines.push(`- 指定会话未找到: ${sessionLoc.arg}${typeof sessionLoc.reason === 'string' && sessionLoc.reason !== '' ? '（' + sessionLoc.reason + '）' : ''}（检查公共会话参数或明确位置参数）`)
  } else if (sessionLoc.kind === 'ambiguous') {
    sessionLocLines.push(`- 会话定位: 输入错误 — 会话 ID 歧义: ${sessionLoc.arg}（${sessionLoc.reason}；候选：${Array.isArray(sessionLoc.candidates) ? sessionLoc.candidates.join('，') : ''}）`)
  } else if (sessionLoc.kind === 'conflict') {
    sessionLocLines.push(`- 会话定位: 输入错误 — ${sessionLoc.reason}（${sessionLoc.arg}）`)
  } else if (sessionLoc.kind === 'incomplete') {
    sessionLocLines.push(`- 会话定位: INCOMPLETE — ${sessionLoc.reason}`)
  } else if (sessionLoc.kind === 'unavailable') {
    sessionLocLines.push(`- 会话定位: NOT-RUN — ${sessionLoc.reason}`)
  } else if (sessionLoc.kind === 'none') {
    sessionLocLines.push('- 会话定位: NOT-RUN — 未显式选择会话；未定位、未读取会话')
  } else {
    const byId = `按指定会话定位（${sessionSelection}）`
    const mainNote = sessionLoc.dirs.length > 1 ? '（第 1 个为主会话）' : ''
    sessionLocLines.push(`- 会话定位: ${byId} — 共 ${sessionLoc.dirs.length} 个会话${mainNote}`)
    for (const d of sessionLoc.dirs) sessionLocLines.push(`  - ${d}`)
  }
  lines.push('## 会话定位')
  lines.push(...sessionLocLines)
  lines.push('')

  let autoPass = 0
  let autoPartial = 0
  let autoSkip = 0
  let autoFail = 0
  mkdirSync(REPORTS_DIR, { recursive: true })
  const reportFile = join(REPORTS_DIR, '测试报告-' + stamp + '.md')
  const autoRecords = []
  lines.push('## 一、自动判定项')
  lines.push('| 自动项 | 状态 | 退出码 | 统计 | 诊断/备注 |')
  lines.push('|:--|:--|--:|:--|:--|')
  for (const [file, known, extraArgs] of AUTO) {
    const r = runOne(file, extraArgs ?? [modeArg(output.mode)])
    const state = classifyAuto(r)
    if (state === '通过') autoPass += 1
    else if (state === '部分执行') autoPartial += 1
    else if (state === '未执行') autoSkip += 1
    else autoFail += 1
    const issue = state === '失败' || r.error !== undefined
    const raw = issue ? persistCapture('测试报告-AUTO-' + file.replace(/\.mjs$/, '') + '-' + stamp, r) : null
    const diagnostic = [childStateNote(r), structuredMarkerSummary(r), issue ? r.failLines[0]?.trim() : '', known]
      .filter(Boolean).join('；')
    const index = raw ? '证据=' + evidenceRelative(raw.metadataPath) : ''
    autoRecords.push({ file, state, raw, index, diagnostic })
    lines.push('| ' + escapeCell(file) + ' | ' + state + ' | ' + (r.status ?? 'null') + ' | '
      + escapeCell(statsSummary(r)) + ' | ' + escapeCell([index, diagnostic].filter(Boolean).join('；') || '—') + ' |')
  }
  lines.push('')
  lines.push('## 二、人眼项（无自动判定，请人工运行判读）')
  lines.push('提示：未显式选择会话时所有人眼项均 NOT-RUN 且不定位；step-07 还必须用 --session <顶层主会话ID> + --sessions-dir，并显式提供 PLANNER_PROMPT_SUFFIX；已选会话才运行取证工具。')
  for (const [file, note] of HUMAN) {
    const tool = file.replace(/\.mjs$/, '')
    lines.push(`- ${file} — ${note}（详见 测试报告-${tool}-${stamp}.md）`)
  }
  lines.push('')
  lines.push('## 三、需参数项')
  for (const [file, note] of NEED_ARG) lines.push(`- ${file} — ${note}`)
  lines.push('')
  lines.push('## 四、结论')
  lines.push('- 自动判定项结论：通过 ' + autoPass + ' / 部分执行 ' + autoPartial + ' / 未执行 ' + autoSkip + ' / 失败 ' + autoFail + '，共 ' + AUTO.length + ' 项')
  lines.push('- 说明：部分执行/未执行不计失败；INCOMPLETE 单列为部分执行，不计 AUTO PASS；结构化 SKIP/HUMAN 会分别保留在统计与诊断，真实宿主重启与人工交互仍属 HUMAN')
  if (autoFail > 0) lines.push('- 说明：失败项含「已知预存问题」（见自动判定项表格备注列），其余失败需排查')

  const humanRecords = []
  // 人眼项独立摘要 + 双通道raw；主报告只建立索引，不嵌入r.out。
  for (const [file, note] of HUMAN) {
    const tool = file.replace(/\.mjs$/, '')
    const r = runForensic(file, runnerSelection)
    const raw = persistCapture('测试报告-' + tool + '-' + stamp, r)
    const state = classifyForensic(r)
    const keyLines = forensicKeyLines(r.out)
    const body = []
    body.push(`# pe-test 人眼项取证摘要 · ${tool} · ${stamp}`)
    body.push('')
    body.push(`- 工具用途: ${note}`)
    body.push(...sessionLocLines)
    body.push('- 运行命令: ' + processCommand(r.argv))
    if (file === STEP07_FILE) {
      body.push(`- 调用环境: 会话选择=${sessionSelection === undefined ? '缺失' : '显式'}；PLANNER_PROMPT_SUFFIX=${Object.prototype.hasOwnProperty.call(process.env, 'PLANNER_PROMPT_SUFFIX') ? '显式' : '缺失'}`)
    }
    body.push(`- 状态: ${state}`)
    body.push(`- 退出码: ${r.status === null ? 'null' : r.status}`)
    body.push('- 子进程已启动: ' + (r.started ? '是' : '否'))
    const stateNote = childStateNote(r)
    if (stateNote) body.push('- 进程诊断: ' + stateNote)
    if (r.notRunReason !== null) body.push('- 原因: ' + r.notRunReason)
    if (r.out === '') body.push('- 备注: （无输出）')
    body.push('')
    body.push('## 关键结构化行（有限摘要）')
    if (keyLines.length === 0) body.push('- （无可摘要结构化行；完整内容见raw）')
    else for (const line of keyLines) body.push('- ' + line.replaceAll('\n', ' '))
    body.push('')
    body.push('## raw证据')
    body.push('- 进程元数据: ' + evidenceRelative(raw.metadataPath))
    for (const item of raw.files) body.push(`- ${item.channel}: ${evidenceRelative(item.path)}；bytes=${item.bytes}；lines=${item.lines}；sha256=${item.sha256}`)
    body.push(`- combined: bytes=${raw.bytes}；lines=${raw.lines}；sha256=${raw.sha256}`)
    body.push('')
    const summaryPath = join(REPORTS_DIR, `测试报告-${tool}-${stamp}.md`)
    writeFileSync(summaryPath, body.join('\n') + '\n')
    humanRecords.push({ file, state, summaryPath, raw, stateNote })
  }
  lines.push('', '## 五、人眼取证raw索引（不计AUTO PASS）')
  const humanIndex = humanRecords.map(({ file, state, summaryPath, raw, stateNote }) =>
    '- ' + file + ': ' + state + '；摘要=' + evidenceRelative(summaryPath) + '；元数据=' + evidenceRelative(raw.metadataPath)
    + '；raw=' + raw.files.map((item) => evidenceRelative(item.path)).join(', ') + (stateNote ? '；' + stateNote : ''))
  lines.push(...humanIndex, '', '## 六、AUTO 异常原始证据')
  for (const { file, state, raw, index } of autoRecords) {
    if (!raw) continue
    lines.push('- ' + file + ': ' + state + '；' + index)
    for (const item of raw.files) lines.push('  - ' + item.channel + ': ' + evidenceRelative(item.path)
      + '；bytes=' + item.bytes + '；lines=' + item.lines + '；sha256=' + item.sha256)
  }
  writeFileSync(reportFile, lines.join('\n') + '\n')
  printTerminal([lines[0], '报告已保存: ' + evidenceRelative(reportFile),
    '- 自动判定项结论：通过 ' + autoPass + ' / 部分执行 ' + autoPartial + ' / 未执行 ' + autoSkip + ' / 失败 ' + autoFail + '，共 ' + AUTO.length + ' 项',
    ...autoRecords.map(({ file, state, index, diagnostic }) => '- ' + file + ': ' + state + (index ? '；' + index : '') + (diagnostic ? '；' + diagnostic : '')),
    ...humanIndex])
  process.exitCode = autoExitCode(autoFail)
}

async function main() {
  if (!process.env.DSH_INSTALL_ROOT?.trim()) {
    console.error('缺少 DSH_INSTALL_ROOT：请指定包含 node_modules 的 DSH 安装前缀。')
    process.exitCode = 1
    return
  }
  if (!FULL_DIR) {
    reportIncompleteDirectory()
    process.exitCode = 0
    return
  }
  await loadRuntimeHelpers()
  const fixture = makeFixtureDir({ label: 'one-key-step' })
  runnerFixture = fixture
  runnerEnv = createIsolatedEnv({ fixture })
  try {
    runMain()
  } finally {
    try { fixture.cleanup() } finally { runnerFixture = undefined; runnerEnv = undefined }
  }
}

if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
