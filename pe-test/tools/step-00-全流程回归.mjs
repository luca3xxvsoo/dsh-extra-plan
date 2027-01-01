// 场景测试:extra-plan 判定逻辑（decisions 命名空间纯函数）
// 直接 import 插件导出的 decisions（与 index.js 共用同一实现，不复制逻辑）——
// 插件模块顶层无副作用，可在纯 Node 环境加载。
import { pathToFileURL, fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { registerHostDeps } from '../_shared/host-deps.mjs'
import { createServer } from 'node:http'
import { Worker } from 'node:worker_threads'
import { assertionLine, createOutput, parseOutputMode, stableStringify, sha256Text, writeRawEvidence } from '../_shared/test-output.mjs'
import { renderPlanFile as g2PlanFile, renderChecklistFile as g2ChecklistFile } from '../_shared/plan-text.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { host: true })
// host-deps 只按命令显式 DSH_INSTALL_ROOT 解析宿主真包；运行时由 node --import ../_shared/host-preload.mjs 预加载。
const step00Fixture = makeFixtureDir({ label: 'step00' })
const isolatedDshHome = step00Fixture.home
const STEP00_PATH_CONTEXT = createPathContext({ workspaceRoot: isolatedDshHome, hostDataRoot: isolatedDshHome })
const makeWTemp = (label) => { const safe = String(label).replace(/[^A-Za-z0-9_-]+/g, '-'); const dir = join(isolatedDshHome, 'tmp', safe); mkdirSync(dir, { recursive: true }); return dir }
const previousDshHome = process.env.DSH_HOME
const previousConfigPath = process.env.DSH_EXTRA_PLAN_CONFIG_PATH
const previousTemp = process.env.TEMP
const previousTmp = process.env.TMP
const previousTmpDir = process.env.TMPDIR
function restoreIsolatedEnv() {
  if (previousDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousDshHome
  if (previousConfigPath === undefined) delete process.env.DSH_EXTRA_PLAN_CONFIG_PATH
  else process.env.DSH_EXTRA_PLAN_CONFIG_PATH = previousConfigPath
  if (previousTemp === undefined) delete process.env.TEMP
  else process.env.TEMP = previousTemp
  if (previousTmp === undefined) delete process.env.TMP
  else process.env.TMP = previousTmp
  if (previousTmpDir === undefined) delete process.env.TMPDIR
  else process.env.TMPDIR = previousTmpDir
  try {
    step00Fixture.cleanup()
  } catch (error) {
    console.error('FAIL  step-00 清理夹具 ' + step00Fixture.root + ':', error)
    if (!process.exitCode) process.exitCode = 1
  }
}
process.on('exit', restoreIsolatedEnv)

// 清理监听先于环境变更与宿主依赖初始化；构造期不读取现场配置。
delete process.env.DSH_HOME
delete process.env.DSH_EXTRA_PLAN_CONFIG_PATH
process.env.TEMP = step00Fixture.temp
process.env.TMP = step00Fixture.temp
process.env.TMPDIR = step00Fixture.temp
await registerHostDeps()
const { interpolate } = await import('@deepseek-ai/cordis-plugin-loader')

const plannerBudget = await import('../../lib/planner-budget.js')
const PLUGIN_PATH = fileURLToPath(new URL('../../index.js', import.meta.url))
const plugin = await import(pathToFileURL(PLUGIN_PATH).href)
const { FREE_TOOLS, deriveFlowStateChanges, eventDtosOf } = await import('../../lib/gate-decisions.js')
const { gateStateNoticeTextsForEvents, gateStateNoticeMessage } = await import('../../lib/gate-state-notice.js')
const { Config: SETTINGS_CONFIG } = await import('../../lib/settings.js')
import { createRunCodeStatic, parseStaticLiteral } from '../../lib/run-code-static.js'
import * as runCodeScanner from '../../lib/run-code-scanner.js'
import * as shellMutation from '../../lib/shell-mutation.js'
import * as runtimeStatic from '../../lib/runtime-static.js'
import * as agentRuntime from '../../lib/agent-runtime.js'
const roleGenerator = await import('../../scripts/generate-runtime-defaults.mjs')
const usageStats = await import('./step-99-用量统计.mjs')
// usageArchiveModule 统一提供账本读写接口。
import * as usageArchiveModule from '../../lib/usage-ledger.js'
import { startUsageLedgerBackground } from '../../lib/usage-ledger-background.js'
// 测试按现行单账本文件名拼接相应夹具目录。
const STEP00_ARCHIVE_FILE_NAME = 'extra-plan-usage-ledger.jsonl'
import { DEFAULT_EXPLORE_BUDGET as GENERATED_DEFAULT_EXPLORE_BUDGET, DEFAULT_PLANNER_PROMPT_SUFFIX as GENERATED_DEFAULT_PLANNER_PROMPT_SUFFIX } from '../../lib/preset-defaults.generated.js'
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync, mkdirSync, mkdtempSync, writeFileSync, renameSync, unlinkSync, statSync, utimesSync } from 'node:fs'
import { zstdCompressSync } from 'node:zlib'
import { makeFixtureDir, resolveEvidencePath } from '../_shared/workspace-paths.mjs'
import { createPathContext, prepareWriteTarget as prepareDraftPolicyWrite, resolveWorkspacePath, validateReadTarget } from '../../lib/path-policy.js'
import { atomicCommit as commitDraftPair } from '../../lib/save-persistence.js'
import { dirname, join, parse, relative, sep } from 'node:path'
const { parsePresetYaml, createDefaultSettings, DEFAULT_SETTINGS } = await import('../../lib/preset-settings.js')
import { ROLE_IDS, ROLE_ORDERS, PLANNER_PRESET_ID, PROBER_PRESET_ID } from '../../lib/role-contract.js'
const { ROLE_IDS: PRESET_SYNC_ROLE_IDS, ROLE_DEFINITION_FILES } = await import('../../lib/preset-sync.js')
import { GATE_WORD_FIELDS, createGateRuntime, validateGateWords } from '../../lib/gate-words.js'
import { probePathOf } from '../../lib/save-probe-validation.js'
import { validateSavePlanContract as validateRealSavePlanContract } from '../../lib/save-plan-validation.js'
import { SAVE_PLAN_LIMITS as REAL_SAVE_PLAN_LIMITS, formatSavePlanSummary as formatRealSavePlanSummary, renderSavePlan as renderRealSavePlan } from '../../lib/save-contract.js'
import { createSaveToolFactories, specDiagnosticsMessage } from '../../lib/save-tool-factories.js'
// save_plan 新契约：spec 规范化/渲染/解析/锚点反查是公开纯函数，测试按真实执行口径复用而不复制实现。
import { normalizeSpec as normalizeSavePlanSpec } from '../../lib/save-plan-spec.js'
import { renderPlanMarkdown as renderSavePlanPlanMarkdown, renderChecklistMarkdown as renderSavePlanChecklistMarkdown } from '../../lib/save-plan-render.js'
import { parseTaskDocument as parseSavePlanTaskDocument } from '../../lib/save-plan-markdown-parser.js'
import { anchorLookupPoint as lookupSavePlanAnchor, createSourceEntryResolver as createSavePlanSourceResolver } from '../../lib/save-source-verification.js'
const {
  routeDenyReason,
  planDenyReason,
  executorDenyReason,
  applyGateOutcome,
  isSubagentChild,
  isLiveDelegation,
  isBootstrapPhase,
  pwshCommandOf,
  pwshMutationMatches,
  catalogIsCollapsed,
  schemasHasWriteTools,
  schemasHasTool,
  RUNCODE_MUTATION_HINTS,
  codeMutationHints,
  decomposeRunCode,
  runCodeCatchGateReason,
  runCodeGroupDenyReason,
  childControlGateReason,
  mainGateReason,
  deriveFlowState,
  toolCallCount,
  toolCallsSinceUser,
  isRunCodeSubCall,
  runCodeSiteCount,
  withPlannerPromptSuffix,
  BUDGET_REMINDER_THRESHOLD,
  budgetNoticeText,
  withBudgetNotice,
  budgetReminderText,
  budgetReminderMessage,
  budgetReminderSent,
  dispatchNoticeMarker,
  dispatchNoticeText,
  dispatchNoticeMessage,
  budgetExhaustedReason,
  budgetExceeded,
  sanitizeTaskName,
  timestamp,
  renderSavePlan,
  PROBE_LIMITS,
  validateProbe,
  renderSaveProbe,
  renderProbeMarkdown,
  extractProbeEvidenceRefs,
  resolveAgentRouteSources,
  decidePlannerModelUse,
  PLANNER_PROBE_TIMEOUT_MS,
  PLANNER_BLOCKED_REASON,
  NON_PLANNER_BLOCKED_REASON,
  sortPlannerCandidates,
} = plugin.decisions
const HERE = fileURLToPath(new URL('.', import.meta.url))

// ── 闸门词唯一真源 = 资产 YAML（config.gateWords） ───────────────────────────
// 默认正例与期望文案一律由 parsePresetYaml 取到的配置经 createGateRuntime 派生；
// decisions 不再导出任何词值常量，测试也不手写第二份词值。
const ASSET_AGENT_FILE = fileURLToPath(new URL('../../assets/presets/extra-plan/agent.cordis.yml', import.meta.url))
const assetDocument = parsePresetYaml(readFileSync(ASSET_AGENT_FILE, 'utf8'))
function flattenAssetRows(list) {
  const out = []
  for (const row of list) {
    if (row === null || typeof row !== "object") continue
    out.push(row)
    if (row.group === true && Array.isArray(row.config)) out.push(...flattenAssetRows(row.config))
  }
  return out
}
const assetRowsAll = flattenAssetRows(assetDocument)
const assetExtraPlanConfig = assetRowsAll.find((row) => row.id === 'extra-plan').config
const assetGateWords = assetExtraPlanConfig.gateWords
const gateRuntime = createGateRuntime(assetGateWords)
// 四种路线词 + 两种目的词（词表六键，字段名与 YAML config.gateWords 一一对应）。
const ROUTE_WORD_MAIN = gateRuntime.words.routeMain
const ROUTE_WORD_EXECUTOR = gateRuntime.words.routeExecutor
const ROUTE_WORD_PLAN = gateRuntime.words.routePlan
const ROUTE_WORD_DISAGREE = gateRuntime.words.routeDisagree
const PURPOSE_WORD_REFINE = gateRuntime.words.purposeRefine
const PURPOSE_WORD_REDO = gateRuntime.words.purposeRedo

// ── apply 统一入口（4 处 plugin.apply 站点同源） ────────────────────────────
// 合并资产 YAML 的 gateWords（调用方显式传 gateWords 时以调用方为准），并补齐
// systemPrompt/effect mock；不自动注入 profileContext/dshHomePath，需Host业务的正例由调用点传入 W 内可信事实；坏配置入口不经本 helper（直接调 plugin.apply）。
function applyPlugin(ctx, config, registry) {
  const variables = registry !== undefined ? registry : []
  ctx.systemPrompt = { variable: (name, provider) => { variables.push({ name, provider }); return () => {} } }
  if (typeof ctx.effect !== "function") ctx.effect = (fn) => fn()
  if (typeof ctx.get === "function") {
    const inner = ctx.get
    ctx.get = (name) => (name === "systemPrompt" ? ctx.systemPrompt : inner(name))
  }
  plugin.apply(ctx, Object.assign({ gateWords: assetGateWords }, config))
  return variables
}
const staticRunCode = createRunCodeStatic()
const { maskCodeLiteralsAndComments, sliceBalancedArgs } = staticRunCode

// ── 事件构造（真实形状，同 step-06-线索落盘.mjs / step-04-路由与写闸门.mjs 的事件构造函数，三处同构见 R6） ───
const um = () => ({ type: 'user/message', data: { source: { kind: 'user' } } })
const call = (name, cid, argumentsStr = '{}') => ({ type: 'tool/call', data: { name, callId: cid, arguments: argumentsStr } })
const ok = (cid, text) => ({ type: 'tool/result', data: { message: { toolCallId: cid, isError: false, content: [{ type: 'text', text }] } } })
const err = (cid, code) => ({ type: 'tool/result', data: { error: { name: 'Error', ...(code === undefined ? {} : { code }) }, message: { toolCallId: cid, isError: true, content: [] } } })
// 真实 deny 形状（pre-execute 拒绝结果：message 顶层 isError:true、无 data.error）
const deny = (cid, reason) => ({ type: 'tool/result', data: { message: { toolCallId: cid, isError: true, content: [{ type: 'text', text: 'Error: ' + reason }] } } })
// 闸门事件（1b 新接口）：调用事件的 arguments 只含 gate；结果事件文本是 extra_plan_gate 返回值的结构化 JSON。
// 状态机只读 outcome 与 route/purpose 枚举，中文 label 只作为真实形状的一部分随事件携带。
const ROUTE_WORD_OF = (route) => route === 'main' ? ROUTE_WORD_MAIN : route === 'executor' ? ROUTE_WORD_EXECUTOR : route === 'plan' ? ROUTE_WORD_PLAN : ROUTE_WORD_DISAGREE
const routePayload = (route, note = '') => ({ gate: 'route', route, routeLabel: ROUTE_WORD_OF(route), purpose: null, note, noteLabel: '其他说明', outcome: 'answered' })
// 跳过（用户未作答）：route 恒为 none、routeLabel 空串，outcome=skipped（不推进状态）。
const routeSkippedPayload = () => ({ gate: 'route', route: 'none', routeLabel: '', purpose: null, note: '', noteLabel: '其他说明', outcome: 'skipped' })
// 取消 / 通道故障：字段保持初始形状，只有 outcome 变化；语义由 applyGateOutcome 分流——
// cancelled 清空闸门状态（route/purpose/clarified 全复位），channel-error 不改动既有字段。
const routeFailedPayload = (outcome, code) => ({ gate: 'route', route: null, routeLabel: null, purpose: null, note: '', noteLabel: '其他说明', outcome, ...(code === undefined ? {} : { error: { code } }) })
const purposePayload = (purpose) => ({ gate: 'purpose', purpose, purposeLabel: purpose === 'refine' ? PURPOSE_WORD_REFINE : PURPOSE_WORD_REDO, outcome: 'answered' })
const purposeSkippedPayload = () => ({ gate: 'purpose', purpose: null, purposeLabel: '', outcome: 'skipped' })
const clarifyPayload = (labels = ['方案A']) => ({ gate: 'clarify', answers: [{ id: 'q1', selected: labels }], outcome: 'answered' })
const gateOutcomePayload = (gate, outcome, code) => (code === undefined ? { gate, outcome } : { gate, outcome, error: { code } })
// 直呼事件对：tool/call（arguments 含 gate）+ tool/result（结构化 JSON）。
const gateEvents = (cid, payload) => [call('extra_plan_gate', cid, JSON.stringify({ gate: payload.gate })), ok(cid, JSON.stringify(payload))]
// 嵌套事件 fixture（run_code 程序内嵌套调用，混合模式桥接 F1-F4）：
// dispatch-start 的 data={rootCallId,parentCallId,subCallId,name,arguments}（arguments 为对象形态，
// 与直呼 call 的 arguments JSON 字符串形态区别）；dispatch 的 data 另含 isError+content
// content 直接是 ContentBlock 数组；当前只保留 tool/ptc-dispatch-start / tool/ptc-dispatch。
const nestedGateArgs = (gate) => ({ gate })
const ptcStart = (sid, name, argsObj) => ({ type: 'tool/ptc-dispatch-start', data: { rootCallId: 'matrix-root', parentCallId: 'matrix-parent', subCallId: sid, name, arguments: argsObj } })
const ptcEnd = (sid, text, isError = false) => ({ type: 'tool/ptc-dispatch', data: { rootCallId: 'matrix-root', parentCallId: 'matrix-parent', subCallId: sid, name: 'extra_plan_gate', arguments: {}, isError, content: [{ type: 'text', text }] } })
const ptcGateEvents = (sid, payload) => [ptcStart(sid, 'extra_plan_gate', nestedGateArgs(payload.gate)), ptcEnd(sid, JSON.stringify(payload))]

let pass = 0
let fail = 0
let skip = 0
const output = createOutput({ argv: process.argv.slice(2) })
function check(name, got, expected) {
  const okResult = JSON.stringify(got) === JSON.stringify(expected)
  if (okResult) { pass += 1 } else { fail += 1 }
  output.assertion(okResult, name, expected, got)
}
function checkTrue(name, got) {
  check(name, got, true)
}

// 共享输出合同纯函数回归：模式优先级、成功显示边界、失败完整性与稳定序列化。
check('OUTPUT0 默认模式为compact', parseOutputMode([]), 'compact')
check('OUTPUT1 --verbose仅显示成功名称', assertionLine('verbose', true, '成功项', { expected: 'large' }, { actual: 'large' }), 'PASS  成功项')
check('OUTPUT2 --full优先于--verbose', parseOutputMode(['--verbose', '--full']), 'full')
check('OUTPUT3 compact成功断言不逐条打印', assertionLine('compact', true, '成功项', { expected: 'large' }, { actual: 'large' }), '')
checkTrue('OUTPUT4 compact失败保留完整expected/actual', assertionLine('compact', false, '失败项', 'expected', 'actual').includes('expected') && assertionLine('compact', false, '失败项', 'expected', 'actual').includes('actual'))
checkTrue('OUTPUT5 stable JSON按键排序', stableStringify({ z: 1, a: { y: 2, x: 3 } }) === JSON.stringify({ a: { x: 3, y: 2 }, z: 1 }))
const sharedOutputValue = { x: 1 }
const circularOutputValue = {}
circularOutputValue.self = circularOutputValue
check('OUTPUT7 重复引用不是循环', stableStringify({ a: sharedOutputValue, b: sharedOutputValue }), '{"a":{"x":1},"b":{"x":1}}')
check('OUTPUT8 真循环仍可诊断', stableStringify(circularOutputValue), '{"self":"[Circular]"}')
let outputInvalid = false
try { parseOutputMode(['--output-mode=invalid']) } catch { outputInvalid = true }
checkTrue('OUTPUT6 非法模式按合同报错', outputInvalid)

// 收尾共享 runner 纯入口矩阵：导入不执行 main、不写 reports；失败统计依赖结构化结果，不扫描普通文本。
const runnerReportsDir = join(dirname(HERE), 'reports')
const runnerReportSnapshot = () => {
  try { return readdirSync(runnerReportsDir).sort() } catch (error) {
    if (error?.code === 'ENOENT') return null
    if (error?.code === 'ENOTDIR') return 'not-directory'
    throw error
  }
}
const runnerReportsBefore = runnerReportSnapshot()
const runnerModule = await import('./一键step测试.mjs')
const runnerReportsAfter = runnerReportSnapshot()
checkTrue('RUNNER0 导入不自动执行main或写reports', JSON.stringify(runnerReportsAfter) === JSON.stringify(runnerReportsBefore) && typeof runnerModule.parseResult === 'function' && typeof runnerModule.classifyAuto === 'function')

// standard 对齐走同一生产入口和一键输出解析；夹具只有 Web 包的 standard 文件。
{
  const { runHostToolAlignment } = await import('./step-01-宿主工具挂载对齐.mjs')
  const { definitionWithProjection } = await import('../../lib/preset-sync.js')
  const root = makeWTemp('host-tool-align')
  const packagePath = ['node_modules', '@deepseek-ai', 'dsh-web-app']
  const wrapper = '@deepseek-ai/dsh-agent-preset'
  const search = '@deepseek-ai/dsh-tool-fs-search'
  const scopedLeaf = '@vendor/tool-agent-local'
  const condition = { __jsExpr: 'Boolean(process.env.MODE)' }
  const inner = join(root, 'node_modules', '@deepseek-ai', 'dsh', ...packagePath)
  const outer = join(root, ...packagePath)
  const standardAt = (dir) => join(dir, 'presets', 'standard.patch.yml')
  function setPackage(dir, patch) {
    mkdirSync(dirname(standardAt(dir)), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-web-app' }), 'utf8')
    writeFileSync(standardAt(dir), JSON.stringify(patch), 'utf8')
  }
  const plugins = [
    { name: search, config: [{ name: '@decoy/ordinary-config' }] },
    { name: '@vendor/structure-group', group: true, disabled: true, config: [{ name: scopedLeaf }] },
    { name: '@vendor/conditional', disabled: condition },
  ]
  const config = (plugins, id = 'standard') => ({ id, plugins })
  const patch = [
    { insert: [
      { id: 'target', name: wrapper, config: config([{ name: '@decoy/old-list' }]) },
      { name: wrapper, config: config([{ name: '@decoy/other-wrapper' }], 'other') },
      { name: '@decoy/other-config', config: config([{ name: '@decoy/arbitrary-config' }]) },
    ] },
    { id: 'target', name: wrapper, config: config(plugins) },
    { id: 'target', name: '@decoy/wrong-assertion', config: config([{ name: '@decoy/not-applied' }]) },
  ]
  setPackage(inner, patch)
  setPackage(outer, [{ insert: [{ name: wrapper, config: config([{ name: '@decoy/outer-package' }]) }] }])
  const definitionFile = join(root, 'main.yml')
  // 独立验收名单：禁止由实现读取期望，确保任一必挂改动会显式失败。
  const requiredPackages = [
    'dsh-extra-plan',
    '@deepseek-ai/dsh-tool-cordis',
    '@deepseek-ai/dsh-tool-subagent-control',
    '@deepseek-ai/dsh-tool-subagent',
    '@deepseek-ai/dsh-tool-ask-user',
    '@deepseek-ai/dsh-tool-todo',
    '@deepseek-ai/dsh-progress-updates',
    '@deepseek-ai/dsh-tool-fs',
    '@deepseek-ai/dsh-tool-web',
  ]
  const native = { id: 'tool-executor-native', name: '@deepseek-ai/dsh-tool-registry-native' }
  const ptc = { id: 'tool-executor-ptc', name: '@deepseek-ai/dsh-tool-registry-ptc' }
  const main = [
    { name: search, disabled: false },
    { name: scopedLeaf, disabled: true },
    { name: '@vendor/conditional', disabled: condition },
    ...requiredPackages.map((name) => ({ name })),
    native,
  ]
  const setMain = (plugins) => writeFileSync(definitionFile, JSON.stringify({ id: 'extra-plan', plugins }), 'utf8')
  async function runAlignment(mode, installRoot = root, expectedMode) {
    const lines = []
    const output = createOutput({ mode, write: (line) => lines.push(line), errorWrite: (line) => lines.push(line) })
    const status = await runHostToolAlignment({ installRoot, definitionFile, expectedMode, output })
    const text = lines.join('\n')
    const parsed = runnerModule.parseAutoOutput(text)
    return { status, text, stats: parsed.stats, classification: runnerModule.classifyAuto({ ...parsed, status }) }
  }
  setMain(main)
  const compact = await runAlignment('compact')
  const verbose = await runAlignment('verbose')
  const full = await runAlignment('full')
  checkTrue('ALIGN1 内层优先、按序取最终 standard，仅真结构组展开，启用规则等价', compact.status === 0 && compact.classification === '通过' && compact.stats?.pass === 7)
  checkTrue('ALIGN2 档位只改变成功明细', !compact.text.includes('PASS  ') && verbose.text.includes('PASS  STANDARD-DISABLED ' + search) && !verbose.text.includes('(期望 ') && full.text.includes('(期望 ') && isDeepStrictEqual(compact.stats, verbose.stats) && isDeepStrictEqual(verbose.stats, full.stats) && verbose.status === full.status && full.classification === '通过')
  const noRoot = await runAlignment('compact', '')
  checkTrue('ALIGN3 未设宿主根 SKIP、退出 0 且一键未执行', noRoot.status === 0 && noRoot.text.startsWith('SKIP  ') && noRoot.classification === '未执行')
  setMain(main.map((row) => row.name === search ? { ...row, disabled: true } : row))
  const disabled = await runAlignment('compact')
  checkTrue('ALIGN4 文件搜索开关不一致为真实失败', disabled.status === 1 && disabled.classification === '失败' && disabled.text.includes('FAIL  STANDARD-DISABLED ' + search))
  setMain(main.map((row) => row.name === scopedLeaf ? { ...row, name: 'tool-agent-local' } : row))
  const scoped = await runAlignment('compact')
  checkTrue('ALIGN5 不同作用域同后缀不掩盖标准缺包与额外挂载', scoped.status === 1 && scoped.text.includes('FAIL  STANDARD-PRESENT') && scoped.text.includes('FAIL  EXTRA'))
  setMain(main.map((row) => row.name === '@vendor/conditional' ? { ...row, disabled: { __jsExpr: 'false' } } : row))
  const differingRule = await runAlignment('full')
  checkTrue('ALIGN6 条件停用规则按原文比较而不执行', differingRule.status === 1 && differingRule.text.includes('FAIL  STANDARD-DISABLED @vendor/conditional'))
  setMain(main)
  for (const [name, text] of [['多文档', JSON.stringify(patch) + '\n---\n[]'], ['无标准行', '[]'], ['损坏操作', '[0]']]) {
    writeFileSync(standardAt(inner), text, 'utf8')
    const incomplete = await runAlignment('compact')
    checkTrue('ALIGN7 ' + name + ' 有根无有效 standard；不回退外层', incomplete.status === 1 && incomplete.text.startsWith('INCOMPLETE  ') && incomplete.classification === '部分执行' && incomplete.stats?.fail === 0)
  }
  const fallbackRoot = makeWTemp('host-tool-align-outer')
  setPackage(join(fallbackRoot, ...packagePath), patch)
  check('ALIGN8 内层缺席时使用显式根中的外层包', (await runAlignment('compact', fallbackRoot)).classification, '通过')

  for (const name of requiredPackages) {
    setMain(main.filter((row) => row.name !== name))
    const missing = await runAlignment('compact', fallbackRoot)
    checkTrue('ALIGN9 非 standard 的固定必挂包缺失：' + name, missing.status === 1 && missing.classification === '失败' && missing.stats?.fail === 1 && missing.text.includes('FAIL  REQUIRED') && missing.text.includes(JSON.stringify(name)))
  }
  const overlap = '@deepseek-ai/dsh-tool-cordis'
  const overlapRoot = makeWTemp('host-tool-align-overlap')
  setPackage(join(overlapRoot, ...packagePath), [{ insert: [{ name: wrapper, config: config([...plugins, { name: overlap, disabled: true }]) }] }])
  setMain(main)
  const overlapMismatch = await runAlignment('compact', overlapRoot)
  checkTrue('ALIGN10 固定必挂与 standard 重叠仍核对启用规则', overlapMismatch.status === 1 && overlapMismatch.stats?.fail === 1 && overlapMismatch.text.includes('FAIL  STANDARD-DISABLED ' + overlap))
  setMain([...main, { name: '@decoy/unapproved-extra' }])
  const unexpected = await runAlignment('compact', fallbackRoot)
  checkTrue('ALIGN11 不把正式名单之外的额外包视为必挂或允许项', unexpected.status === 1 && unexpected.stats?.fail === 1 && unexpected.text.includes('FAIL  EXTRA'))

  const withoutExecutor = main.slice(0, -1)
  for (const [mode, expected] of [['native', native], ['ptc', ptc]]) {
    const projected = definitionWithProjection({ toolPresentationMode: mode }).plugins
      .filter((row) => row.id === native.id || row.id === ptc.id || row.name === native.name || row.name === ptc.name)
    setMain([...withoutExecutor, ...projected])
    const result = await runAlignment('compact', fallbackRoot, mode)
    checkTrue('ALIGN12 实际生产投影通过所选模式 ' + mode, projected.length === 1 && projected[0].id === expected.id && projected[0].name === expected.name && result.status === 0 && result.classification === '通过')
  }
  for (const [name, rows, expectedMode] of [
    ['零行', [], 'native'],
    ['同时两种', [native, ptc], 'native'],
    ['同模式重复叶行', [native, { name: 'cordis:group', group: true, config: [native] }], 'native'],
    ['错模式', [ptc], 'native'],
    ['行 id 与包名不对应', [{ id: native.id, name: ptc.name }], 'native'],
    ['非法期望模式', [native], 'invalid'],
  ]) {
    setMain([...withoutExecutor, ...rows])
    const result = await runAlignment('compact', fallbackRoot, expectedMode)
    checkTrue('ALIGN13 所选执行器硬断言拒绝：' + name, result.status === 1 && result.classification === '失败' && result.stats?.fail === 1 && result.text.includes('FAIL  SWITCH-SELECTED'))
  }
}

const { parseMaintenanceArgs: parseRunnerMaintenanceArgs } = await import('../_shared/workspace-paths.mjs')
const runnerSelectionFixture = (...argv) => runnerModule.runnerSelectionOf(parseRunnerMaintenanceArgs(argv), argv)
const runnerStep07 = 'step-07-子代理模型与引导取证.mjs'
const runnerStep04 = 'step-04-工具清单查看.mjs'
const runnerPosition = runnerSelectionFixture('--full', './fixture-session')
const runnerDir = runnerSelectionFixture('--session-dir', './fixture-session')
const runnerId = runnerSelectionFixture('--session', 'fixture-session', '--sessions-dir', './sessions', '--discover-children', '--request-trace', './fixture.jsonl', '--', '--session-dir', './decoy')
const runnerIdArgs = ['--session', 'fixture-session', '--sessions-dir', './sessions', '--discover-children']
const forensicArgCases = [
  [runnerStep04, runnerPosition, ['--full', './fixture-session']],
  ['step-05-会话解码.mjs', runnerPosition, ['--full', './fixture-session']],
  ['step-06-真实会话查看.mjs', runnerPosition, ['./fixture-session']],
  [runnerStep07, runnerPosition, ['--full']],
  [runnerStep04, runnerDir, ['--session-dir', './fixture-session', '--full']],
  [runnerStep04, runnerId, [...runnerIdArgs, '--request-trace', './fixture.jsonl', '--full']],
  [runnerStep07, runnerId, [...runnerIdArgs, '--full']],
]
for (const [file, selection, expected] of forensicArgCases) check('RUNNER15 ' + file + '真实argv合同', runnerModule.forensicArgs(file, selection), expected)
check('RUNNER16 --后伪维护开关与值不会构成会话选择', runnerSelectionFixture('--', '--session', 'decoy', '--sessions-dir', './decoy').value, undefined)
for (const selection of [runnerPosition, runnerDir, runnerSelectionFixture()]) checkTrue('RUNNER16 step-07 禁止非 ID 模式', runnerModule.forensicNotRunReason(runnerStep07, selection, { PLANNER_PROMPT_SUFFIX: '' }).startsWith('NOT-RUN:'))
checkTrue('RUNNER17 step-07 缺少显式 suffix 禁止启动', runnerModule.forensicNotRunReason(runnerStep07, runnerId, {}).startsWith('NOT-RUN:'))
check('RUNNER17 step-07 已配对 ID 和空 suffix 合法', runnerModule.forensicNotRunReason(runnerStep07, runnerId, { PLANNER_PROMPT_SUFFIX: '' }), null)
checkTrue('RUNNER17 公共 parser 拒绝未配对 ID', (() => { try { runnerSelectionFixture('--session', 'fixture-session'); return false } catch (error) { return error.code === 'SESSION_ROOT_REQUIRED' } })())
check('RUNNER18 取证项实际非零判为失败', runnerModule.classifyForensic({ status: 1, error: undefined, notRunReason: null }), '失败')
checkTrue('RUNNER19 INCOMPLETE/NOT-RUN进入有限摘要', runnerModule.forensicKeyLines('INCOMPLETE reason\nNOT-RUN reason\n').join('\n').includes('INCOMPLETE reason') && runnerModule.forensicKeyLines('INCOMPLETE reason\nNOT-RUN reason\n').join('\n').includes('NOT-RUN reason'))
const rawFixtureDir = makeWTemp('dsh-runner-raw-fixture')
const rawFixture = writeRawEvidence({ directory: rawFixtureDir, baseName: 'fixture', stdout: 'PASS compact\n', stderr: 'INCOMPLETE raw reason\n' })
const rawCombined = 'PASS compact\nINCOMPLETE raw reason\n'
checkTrue('RUNNER20 raw bytes/lines/hash可回看', rawFixture.files[0].bytes === Buffer.byteLength('PASS compact\n', 'utf8') && rawFixture.files[1].lines === 1 && rawFixture.bytes === Buffer.byteLength(rawCombined, 'utf8') && rawFixture.lines === 2 && rawFixture.sha256 === sha256Text(rawCombined))
rmSync(rawFixtureDir, { recursive: true, force: true })
const runnerSkipMarker = { scope: 'fixture', reason: 'unavailable' }
const runnerHumanMarker = '人工核验'
const runnerMatrix = [
  ['RUNNER1 明确失败+exit0仍失败', runnerModule.classifyAuto({ timedOut: false, error: undefined, stats: { pass: 4, fail: 1, skip: 0, incomplete: 0 }, status: 0 }), '失败'],
  ['RUNNER2 普通说明含FAIL/Error/导航失效不误报', runnerModule.classifyAuto({ timedOut: false, error: undefined, stats: null, status: 0, out: 'FAIL is a word; Error: note; 导航失效说明' }), '通过'],
  ['RUNNER3 ETIMEDOUT明确失败', runnerModule.classifyAuto({ timedOut: true, error: { code: 'ETIMEDOUT' }, stats: null, status: null }), '失败'],
  ['RUNNER4 环境错误保持未执行', runnerModule.classifyAuto({ timedOut: false, error: { code: 'ENOENT' }, stats: null, status: null }), '未执行'],
  ['RUNNER5 v4 RESULT统计可解析', runnerModule.parseResult('RESULT: 5 PASS, 1 FAIL'), { pass: 5, fail: 1, skip: 0, incomplete: 0 }],
  ['RUNNER6 既有中文统计可解析', runnerModule.parseResult('通过 3，失败 0，跳过 2'), { pass: 3, fail: 0, skip: 2, incomplete: 0 }],
  ['RUNNER7 SKIP无通过保持未执行', runnerModule.classifyAuto({ timedOut: false, error: undefined, stats: { pass: 0, fail: 0, skip: 2, incomplete: 0 }, status: 0 }), '未执行'],
  ['RUNNER8 INCOMPLETE单列部分执行', runnerModule.classifyAuto({ timedOut: false, error: undefined, stats: { pass: 3, fail: 0, skip: 0, incomplete: 1 }, status: 0 }), '部分执行'],
  ['RUNNER9 stats未声明skip但skipLines存在且有PASS', runnerModule.classifyAuto({ timedOut: false, error: undefined, stats: { pass: 2, fail: 0, incomplete: 0 }, status: 0, skipLines: [runnerSkipMarker] }), '部分执行'],
  ['RUNNER10 HUMAN存在且有PASS', runnerModule.classifyAuto({ timedOut: false, error: undefined, stats: { pass: 2, fail: 0, skip: 0, incomplete: 0 }, status: 0, humanLines: [runnerHumanMarker] }), '部分执行'],
  ['RUNNER11 无PASS仅SKIP/HUMAN', runnerModule.classifyAuto({ timedOut: false, error: undefined, stats: { pass: 0, fail: 0, incomplete: 0 }, status: 0, skipLines: [runnerSkipMarker], humanLines: [runnerHumanMarker] }), '未执行'],
  ['RUNNER12 已有stats.skip与同一skipLines不重复', runnerModule.statsSummary({ stats: { pass: 2, fail: 0, skip: 1, incomplete: 0 }, status: 0, skipLines: [runnerSkipMarker] }) === '通过 2, 失败 0, 跳过 1', true],
  ['RUNNER13 未声明stats.skip时保留SKIP/HUMAN统计', runnerModule.statsSummary({ stats: { pass: 2, fail: 0, incomplete: 0 }, status: 0, skipLines: [runnerSkipMarker], humanLines: [runnerHumanMarker] }) === '通过 2, 失败 0, 跳过 1, HUMAN 1', true],
  ['RUNNER14 诊断明确列出SKIP与HUMAN', runnerModule.structuredMarkerSummary({ skipLines: [runnerSkipMarker], humanLines: [runnerHumanMarker] }) === '跳过：{"scope":"fixture","reason":"unavailable"}；HUMAN：人工核验', true],
]
for (const [name, got, expected] of runnerMatrix) check(name, got, expected)

// RUNNER21+ 生产链回归：共享 createOutput 实际产出 compact/verbose/full 原始输出，
// 直接串联生产 parseAutoOutput/classifyAuto/statsSummary；不复制 parser、不仅手填 stats。
const runnerProducerModes = ['compact', 'verbose', 'full']
const runnerProduceText = (mode, produce) => {
  const lines = []
  const producer = createOutput({ mode, argv: [], write: (line) => lines.push(line), errorWrite: (line) => lines.push(line) })
  produce(producer)
  return lines.join('\n') + '\n'
}
const runnerChainScenarios = [
  {
    name: 'RUNNER21 统计+marker混合串联失败优先',
    produce: (producer) => {
      producer.marker('SKIP', { scope: 'fixture', reason: 'unavailable' })
      producer.marker('HUMAN', '人工核验')
      producer.marker('NOT-RUN', '环境不可用')
      producer.marker('NOT-RUN', '真实消息未覆盖')
      producer.assertion(true, 'fixture-pass', 1, 1)
      producer.assertion(false, 'fixture-fail', 1, 2)
      producer.emit('NOT-RUN 2')
      producer.summary(5, 2, { skip: 1, human: 2, incomplete: 3 })
    },
    verify: (parsed, classification, summaryText) =>
      JSON.stringify(parsed.stats) === JSON.stringify({ pass: 5, fail: 2, skip: 1, incomplete: 3 })
      && parsed.skipLines.length === 1 && parsed.humanLines.length === 1
      && parsed.notRunLines.length === 2 && parsed.incompleteLines.length === 0
      && parsed.notRunCount === 2 && parsed.humanSummaryCount === 2 && parsed.incompleteCount === 3
      && classification === '失败',
  },
  {
    name: 'RUNNER22 PASS5+NOT-RUN2及两条marker只计2→部分执行',
    produce: (producer) => {
      producer.emit('NOT-RUN 2')
      producer.marker('NOT-RUN', '环境不可用')
      producer.marker('NOT-RUN', '真实消息未覆盖')
      producer.summary(5, 0, {})
    },
    verify: (parsed, classification, summaryText) =>
      JSON.stringify(parsed.stats) === JSON.stringify({ pass: 5, fail: 0, skip: 0, incomplete: 0 })
      && parsed.notRunCount === 2 && parsed.notRunLines.length === 2
      && classification === '部分执行' && summaryText === '通过 5, 失败 0, NOT-RUN 2',
  },
  {
    name: 'RUNNER23 HUMAN0/NOT-RUN0/INCOMPLETE0零值不计→通过且摘要无后缀',
    produce: (producer) => {
      producer.summary(2, 0, { skip: 0, human: 0, incomplete: 0 })
    },
    verify: (parsed, classification, summaryText) =>
      JSON.stringify(parsed.stats) === JSON.stringify({ pass: 2, fail: 0, skip: 0, incomplete: 0 })
      && parsed.notRunCount === 0 && parsed.humanSummaryCount === 0 && parsed.incompleteCount === 0
      && classification === '通过' && summaryText === '通过 2, 失败 0',
  },
  {
    name: 'RUNNER24 正HUMAN/NOT-RUN无PASS→未执行',
    produce: (producer) => {
      producer.marker('HUMAN', '人工核验')
      producer.marker('NOT-RUN', '环境不可用')
      producer.summary(0, 0, { human: 1 })
    },
    verify: (parsed, classification, summaryText) =>
      parsed.humanSummaryCount === 1 && parsed.notRunCount === 1
      && classification === '未执行',
  },
  {
    name: 'RUNNER25 INCOMPLETE独立行正数先于非零退出→部分执行',
    status: 1,
    produce: (producer) => {
      producer.emit('INCOMPLETE 2')
      producer.summary(1, 0, {})
    },
    verify: (parsed, classification, summaryText) =>
      parsed.stats !== null && parsed.stats.incomplete === 2 && parsed.incompleteCount === 2
      && classification === '部分执行',
  },
  {
    name: 'RUNNER25-CONTROL 非零且无INCOMPLETE→失败',
    status: 1,
    produce: (producer) => producer.summary(1, 0),
    verify: (parsed, classification) =>
      parsed.stats?.pass === 1 && parsed.stats.fail === 0 && parsed.incompleteCount === 0
      && classification === '失败',
  },
]
for (const mode of runnerProducerModes) {
  for (const scenario of runnerChainScenarios) {
    const text = runnerProduceText(mode, scenario.produce)
    const parsed = runnerModule.parseAutoOutput(text)
    const result = { timedOut: false, error: undefined, status: scenario.status ?? 0, ...parsed }
    const classification = runnerModule.classifyAuto(result)
    checkTrue(scenario.name + '（' + mode + '）', scenario.verify(parsed, classification, runnerModule.statsSummary(result)))
  }
}
checkTrue('RUNNER26 生产parseAutoOutput/parseResult导出可用', typeof runnerModule.parseAutoOutput === 'function' && typeof runnerModule.parseResult === 'function')
const runnerParseCases = [
  ['RUNNER27 末条主统计生效', runnerModule.parseAutoOutput('通过 1，失败 0\n通过 3，失败 1').stats, { pass: 3, fail: 1, skip: 0, incomplete: 0 }],
  ['RUNNER28 结果三类旧格式完整行', runnerModule.parseAutoOutput('结果：3 通过，0 失败').stats, { pass: 3, fail: 0, skip: 0, incomplete: 0 }],
  ['RUNNER29 中文说明句不误判统计', runnerModule.parseAutoOutput('本轮回归通过 3，失败 1，详见日志').stats, null],
  ['RUNNER30 英文note嵌RESULT不误判', runnerModule.parseAutoOutput('note: RESULT: 3 PASS, 0 FAIL').stats, null],
  ['RUNNER31 英文INCOMPLETE独立行计入', runnerModule.parseAutoOutput('RESULT: 4 PASS, 0 FAIL\nINCOMPLETE 2').stats, { pass: 4, fail: 0, skip: 0, incomplete: 2 }],
  ['RUNNER32 中文未完成2计入', runnerModule.parseAutoOutput('通过 3, 失败 0, 未完成 2').stats, { pass: 3, fail: 0, skip: 0, incomplete: 2 }],
]
for (const [name, got, expected] of runnerParseCases) check(name, got, expected)
checkTrue('RUNNER33 负数/非数值汇总不计、0不算一条未执行', (() => {
  const parsed = runnerModule.parseAutoOutput('NOT-RUN -1\nHUMAN abc\nNOT-RUN 0\nHUMAN  0')
  return parsed.stats === null && parsed.notRunCount === 0 && parsed.humanSummaryCount === 0 && parsed.incompleteCount === 0
})())
checkTrue('RUNNER34 INCOMPLETE+exit1先于非零退出、正HUMAN/NOT-RUN有PASS部分执行', runnerModule.classifyAuto({ timedOut: false, error: undefined, stats: { pass: 1, fail: 0, skip: 0, incomplete: 2 }, status: 1 }) === '部分执行' && runnerModule.classifyAuto({ timedOut: false, error: undefined, stats: { pass: 2, fail: 0, skip: 0, incomplete: 0 }, status: 0, humanLines: ['人工核验'], notRunLines: ['环境不可用'] }) === '部分执行')
const runnerInterrupted = { status: null, signal: 'SIGTERM', incompleteCount: 1, out: 'NOT-RUN：未完成' }
check('RUNNER35 AUTO信号优先于部分标记', runnerModule.classifyAuto(runnerInterrupted), '失败')
check('RUNNER36 HUMAN信号保留人工判读', runnerModule.classifyForensic(runnerInterrupted), 'HUMAN')
check('RUNNER37 HUMAN超时与启动错误分流', [runnerModule.classifyForensic({ ...runnerInterrupted, timedOut: true, error: { code: 'ETIMEDOUT' } }), runnerModule.classifyForensic({ ...runnerInterrupted, error: { code: 'ENOENT' } })], ['失败', 'NOT-RUN'])
check('RUNNER38 顶层普通/结构化NOT-RUN不混为S07-3局部', ['NOT-RUN：根不可用', 'NOT-RUN  取证未启动', 'S07-3 样本 NOT-RUN（原因=无样本）'].map(out => runnerModule.classifyForensic({ status: 0, out })), ['NOT-RUN', 'NOT-RUN', 'HUMAN'])
check('RUNNER39 主退出只由AUTO失败数决定', [runnerModule.autoExitCode(0), runnerModule.autoExitCode(1)], [0, 1])
{
  const { captureTestInvocation, collectTestAnomalies } = await import('../_shared/test-cli-report.mjs')
  const { spawnSync } = await import('node:child_process')
  const { openSync, closeSync } = await import('node:fs')
  const mirror = makeWTemp('runner-sidecar')
  try {
    const copy = (rel) => {
      const dest = join(mirror, rel)
      mkdirSync(dirname(dest), { recursive: true })
      copyFileSync(join(HERE, '..', '..', rel), dest)
    }
    for (const rel of ['lib/path-policy.js', 'pe-test/_shared/test-cli-report.mjs', 'pe-test/_shared/test-output.mjs', 'pe-test/_shared/workspace-paths.mjs', 'pe-test/tools/一键step测试.mjs']) copy(rel)
    writeFileSync(join(mirror, 'package.json'), JSON.stringify({ name: 'dsh-extra-plan', type: 'module' }))
    writeFileSync(join(mirror, 'index.js'), '')
    writeFileSync(join(mirror, 'cordis.patch.yml'), '')
    const env = { ...process.env, DSH_HOME: join(mirror, 'home'), HOME: join(mirror, 'home'), USERPROFILE: join(mirror, 'home') }
    for (const key of ['DSH_TEST_RAW_ENTRY', 'DSH_TEST_DIAGNOSTICS', 'DSH_PROFILE', 'DSH_SESSION_ID', 'SESSION_ID', 'DSH_EXTRA_PLAN_CONFIG_PATH']) delete env[key]
    const label = 'sidecar-fixture-negative'
    const entry = join(mirror, 'pe-test', 'tools', 'fixture-autofail.mjs')
    const source = [
      "import { enterTestCli } from '../_shared/test-cli-report.mjs'",
      "import { createOutput, recordTestAnomaly } from '../_shared/test-output.mjs'",
      "const mode = process.argv[2]",
      "enterTestCli(import.meta.url, { forensic: mode === 'forensic' })",
      "if (mode === 'legacy') console.error('FAIL  sidecar-fixture-negative')",
      "else if (mode === 'sidecar-only') recordTestAnomaly('FAIL', 'sidecar-fixture-negative', 'injected assertion')",
      "else if (mode !== 'exit7') createOutput().assertion(false, 'sidecar-fixture-negative', 1, 2)",
      "createOutput().summary(0, 0)",
      "if (mode === 'exit7') process.exitCode = 7",
    ].join('\n')
    writeFileSync(entry, source)
    for (const mode of ['assertion', 'sidecar-only', 'legacy']) {
      const captureDir = join(mirror, 'capture-' + mode)
      mkdirSync(captureDir)
      const raw = captureTestInvocation({ argv: [entry, mode], captureDir, env, cwd: mirror })
      const result = { ...raw, ...runnerModule.parseAutoOutput(raw.out) }
      const state = runnerModule.classifyAuto(result)
      const expected = mode === 'legacy' ? '通过' : '失败'
      const anomalies = collectTestAnomalies('fixture-autofail.mjs', result, state)
      checkTrue('RUNNER40 真实旁路捕获、分类、合并退出与去重 ' + mode, raw.started && raw.status === 0 && result.stats.fail === 0 && raw.diagnostics.length === (mode === 'legacy' ? 0 : 1) && anomalies.length === 1 && anomalies[0].state === 'FAIL' && anomalies[0].location.concat(anomalies[0].reason).includes(label) && state === expected && runnerModule.autoExitCode(Number(state === '失败')) === (mode === 'legacy' ? 0 : 1))
      if (mode === 'sidecar-only') check('RUNNER41 真实结构失败优先于部分执行且无 stdout/stderr 失败字样', [raw.out.includes(label), runnerModule.classifyAuto({ ...result, incompleteCount: 1 })], [false, '失败'])
    }
    for (const [mode, expectedCode, expectedState] of [['assertion', 1, '失败'], ['legacy', 0, '通过'], ['forensic', 0, 'HUMAN'], ['exit7', 7, '失败']]) {
      const fd = openSync(join(mirror, mode + '.stdout'), 'wx')
      let result
      try { result = spawnSync(process.execPath, [entry, mode], { env, cwd: mirror, stdio: ['ignore', fd, fd] }) } finally { closeSync(fd) }
      const output = readFileSync(join(mirror, mode + '.stdout'), 'utf8')
      const report = /^完整报告：(.+)$/m.exec(output)?.[1]?.trim()
      const meta = report ? JSON.parse(readFileSync(join(dirname(report), '运行详情.json'), 'utf8')) : null
      const rawOut = report ? readFileSync(join(dirname(report), '分项.stdout.raw.log'), 'utf8') : ''
      checkTrue('RUNNER42 独立包装真实退出、分类及原进程码 ' + mode, result.status === expectedCode && output.startsWith('fixture-autofail.mjs：' + expectedState) && meta?.status === (mode === 'exit7' ? 7 : 0) && meta.raw.files.find(file => file.channel === 'stdout')?.sha256 === sha256Text(rawOut) && (mode !== 'assertion' || meta.anomalies.length === 1))
    }
  } finally { rmSync(mirror, { recursive: true, force: true }) }
}

const scannerKeys = ['collectRunCodeSites', 'hasDynamicRunCodeAccess', 'maskCodeLiteralsAndComments', 'readRunCodeBracketLiteral', 'skipRunCodeTrivia', 'sliceBalancedArgs']
checkTrue('SC1 run-code-scanner 保留四项并仅增加两项共享助手，facade 复用三项', JSON.stringify(Object.keys(runCodeScanner).sort()) === JSON.stringify(scannerKeys) && scannerKeys.every((name) => typeof runCodeScanner[name] === 'function') && maskCodeLiteralsAndComments === runCodeScanner.maskCodeLiteralsAndComments && sliceBalancedArgs === runCodeScanner.sliceBalancedArgs && staticRunCode.collectRunCodeSites === runCodeScanner.collectRunCodeSites && !Object.hasOwn(staticRunCode, 'readRunCodeBracketLiteral') && !Object.hasOwn(staticRunCode, 'skipRunCodeTrivia'))
const scannerDynamicAccessMatrix = [
  ['顶层 tools[name]({...}) 动态下标调用', 'tools[name]({})', true],
  ['顶层 tools["read"]({...}) 静态字符串下标调用', 'tools["read"]({})', false],
  ['MCP单引号连字符静态下标调用', "tools['mcp__chrome-devtools-mcp__list_pages']({})", false],
  ['MCP双引号且右括号后注释静态下标调用', 'tools["mcp__chrome-devtools-mcp__list_pages"] /* MCP comment */ ({})', false],
  ['字符串字面量和行注释内伪调用', "'tools[name]({})'\n// tools[name]({})", false],
  ['已识别静态外层调用的参数区间内嵌 tools[name](...)', 'tools.read({ nested: tools[name]({}) })', true],
]
for (const [label, text, expected] of scannerDynamicAccessMatrix) {
  const masked = runCodeScanner.maskCodeLiteralsAndComments(text)
  check('SC1 动态访问矩阵 ' + label, runCodeScanner.hasDynamicRunCodeAccess(text, masked), expected)
}
// G5 共享回归：直接调用修复后的扫描器，锁定嵌套/动态下标/正则以及对象字面量后的除法。
const scannerG5Cases = [
  ['嵌套 tools 调用保留内外站点', 'tools.read({ nested: tools.write({}) })', ['read', 'write'], false],
  ['MCP静态单引号保留真实name', "tools['mcp__chrome-devtools-mcp__list_pages']({})", ['mcp__chrome-devtools-mcp__list_pages'], false],
  ['MCP静态双引号带注释与动态参数保留真实name', 'tools["mcp__chrome-devtools-mcp__take_snapshot"] /* comment */ ({ query: args })', ['mcp__chrome-devtools-mcp__take_snapshot'], false],
  ['动态方括号调用判动态', 'tools[fn]({})', [undefined], true],
  ['正则正文 tools 字样不算调用', 'const re = /tools\.edit\(/gi; tools.read({})', ['read'], false],
  ['对象字面量结束后的除法调用可见', 'const value = {} / tools.edit({})', ['edit'], false],
  ['嵌套对象结束后的除法调用可见', 'const value = { outer: { inner: 1 } } / tools.write({})', ['write'], false],
  ['括号对象结束后的除法调用可见', 'const value = ({ outer: {} }) / tools.read({})', ['read'], false],
  ["属性关键词后的除法", "const value = data.return / tools.edit({}) / 2", ["edit"], false],
  ["属性控制词调用后的除法", "const value = data.if() / tools.edit({}) / 2", ["edit"], false],
  ["行注释后保留除法上下文", "const value = 12 // expression continues\n / tools.edit({}) / 2", ["edit"], false],
  ["匿名函数表达式后的除法", "const value = function() {} / tools.edit({}) / 2", ["edit"], false],
  ["具名函数表达式后的除法", "const value = function named() {} / tools.edit({}) / 2", ["edit"], false],
  ["async函数表达式后的除法", "const value = async function() {} / tools.edit({}) / 2", ["edit"], false],
  ["生成器表达式后的除法", "const value = function*() {} / tools.edit({}) / 2", ["edit"], false],
  ["函数声明后正则仍遮蔽", "function declared() {} /tools.edit({})/; tools.read({})", ["read"], false],
  ["async函数声明后正则仍遮蔽", "async function declared() {} /tools.edit({})/; tools.read({})", ["read"], false],
]
for (const [label, text, expectedNames, expectedDynamic] of scannerG5Cases) {
  const masked = runCodeScanner.maskCodeLiteralsAndComments(text)
  const sites = runCodeScanner.collectRunCodeSites(text, masked)
  check('SC1-G5 ' + label + '（站点）', sites.map((site) => site.name), expectedNames)
  check('SC1-G5 ' + label + '（动态判定）', runCodeScanner.hasDynamicRunCodeAccess(text, masked), expectedDynamic)
}

for (const [index, code] of ["const value = data.return / tools.edit({}) / 2","const value = 12 // expression continues\n / tools.edit({}) / 2","const value = function() {} / tools.edit({}) / 2"].entries()) {
  const reason = runCodeCatchGateReason('tools.read({}); ' + code)
  checkTrue('SC1-G5 除法真实第二调用仍须独立catch ' + index, typeof reason === 'string' && reason.includes('2 个工具调用'))
}
check('SC1-G5 除法调用分别独立catch可通过', runCodeCatchGateReason('try { tools.read({}) } catch (e) {} try { const value = data.return / tools.edit({}) / 2 } catch (e) {}'), null)
check('SC1-G5 MCP静态调用与普通调用独立catch可通过', runCodeCatchGateReason("try { await tools['mcp__chrome-devtools-mcp__list_pages']({}) } catch (e) {}\ntry { await tools.read({}) } catch (e) {}"), null)

// ── 根入口公开 named export 兼容断言：与 decisions 保持同一绑定/行为 ──
check('公开导出 PROBE_LIMITS 与 decisions 同一绑定', plugin.PROBE_LIMITS === plugin.decisions.PROBE_LIMITS, true)
check('公开导出 extractProbeEvidenceRefs 与 decisions 同一绑定', plugin.extractProbeEvidenceRefs === plugin.decisions.extractProbeEvidenceRefs, true)
const PUBLIC_E1_E5_INPUTS = [
  '',
  '普通方案文本，无证据标记',
  '步骤1：【探查者已核实】·证据：.extra-plan/证据-a.md',
  '【探查者已核实】·证据：证据-a.md 与【探查者已核实】·证据：证据-a.md',
  '【探查者已核实】步骤已完成',
]
check('公开导出 extractProbeEvidenceRefs 对 E1-E5 输入给出相同结果',
  PUBLIC_E1_E5_INPUTS.map((input) => plugin.extractProbeEvidenceRefs(input)),
  PUBLIC_E1_E5_INPUTS.map((input) => plugin.decisions.extractProbeEvidenceRefs(input)))
check('shell PWSH_MUTATION 与 decisions 严格同一绑定', plugin.decisions.PWSH_MUTATION === shellMutation.PWSH_MUTATION, true)
check('shell BASH_MUTATION 与 decisions 严格同一绑定', plugin.decisions.BASH_MUTATION === shellMutation.BASH_MUTATION, true)
check('shell pwshMutationMatches 与 decisions 严格同一绑定', plugin.decisions.pwshMutationMatches === shellMutation.pwshMutationMatches, true)
check('shell bashMutationMatches 与 decisions 严格同一绑定', plugin.decisions.bashMutationMatches === shellMutation.bashMutationMatches, true)
check('planner toolCallCount 与 decisions 严格同一绑定', plugin.decisions.toolCallCount === plannerBudget.toolCallCount, true)
check('planner budgetNoticeText 与 decisions 严格同一绑定', plugin.decisions.budgetNoticeText === plannerBudget.budgetNoticeText, true)
check('planner DEFAULT_EXPLORE_BUDGET 来自生成模块且为 18', plannerBudget.DEFAULT_EXPLORE_BUDGET === GENERATED_DEFAULT_EXPLORE_BUDGET, true)
check('生成默认值当前为 18', GENERATED_DEFAULT_EXPLORE_BUDGET, 18)
check('agent runtime isLiveDelegation 与 decisions 严格同一绑定', plugin.decisions.isLiveDelegation === agentRuntime.isLiveDelegation, true)
check('runtime-static causeChainOf 按显式 depth 截断', runtimeStatic.causeChainOf({ name: 'A', message: 'a', cause: { name: 'B', message: 'b' } }, 1).length, 1)
check('runtime-static 顶层字符串保留为消息', runtimeStatic.causeChainOf('文字根因', 8), [{ name: '', message: '文字根因' }])
check('runtime-static 对象 cause 字符串截断且 code 0 保持', runtimeStatic.causeChainOf({ name: 'Error', message: '外层', code: 0, cause: '字'.repeat(401) }, 8), [{ name: 'Error', message: '外层', code: '0' }, { name: '', message: '字'.repeat(400) }])
check('runtime-static 字符串 cause 仍受 depth 限制', runtimeStatic.causeChainOf({ name: 'Error', message: '外层', cause: '内层' }, 1), [{ name: 'Error', message: '外层' }])
check('runtime-static 空值与其他原始错误形状不改', [runtimeStatic.causeChainOf(null, 8), runtimeStatic.causeChainOf(undefined, 8), runtimeStatic.causeChainOf(42, 8)], [[], [], [{ name: '', message: '' }]])

// ── CFG 系列：主插件 loader Config 真实导入、默认值与边界 ────────────────
const CONFIG_KEYS = [
  'gateWords', 'planTool', 'savePlanDir', 'plannerModel', 'otherAgentModel', 'exploreBudget', 'modelProbeTimeoutSeconds',
  'plannerPromptSuffix', 'anchoredBootstrap', 'creativeMode', 'runcodeCatchGate',
  'crossProviderPlannerModel', 'bootstrapPersona', 'bootstrapReadHint', 'bootstrapShellTools',
  'bootstrapCommonTools', 'usageLedger', 'diagFile', 'plannerReasoningEffort', 'otherAgentReasoningEffort', 'reviewerUsesPlannerModel',
]
const configWithAssetGateWords = plugin.Config({ gateWords: assetGateWords })
check('CFG1 主插件 name 保持 extra-plan', plugin.name, 'extra-plan')
check('CFG2 主插件 inject 恰为 systemPrompt', plugin.inject, ['systemPrompt'])
checkTrue('CFG3 主插件 apply 与 Config 均为函数', typeof plugin.apply === 'function' && typeof plugin.Config === 'function')
check('CFG4 Config 顶层键与预期清单严格一致', Object.keys(configWithAssetGateWords).sort(), CONFIG_KEYS.slice().sort())
check('CFG5 资产 gateWords 经 Config 保持原值', configWithAssetGateWords.gateWords, assetGateWords)
check('CFG6 Config 标量默认值与 apply fallback 相同', [
  configWithAssetGateWords.planTool,
  configWithAssetGateWords.savePlanDir,
  configWithAssetGateWords.plannerModel,
  configWithAssetGateWords.otherAgentModel,
  configWithAssetGateWords.exploreBudget,
  configWithAssetGateWords.modelProbeTimeoutSeconds,
  configWithAssetGateWords.anchoredBootstrap,
  configWithAssetGateWords.creativeMode,
  configWithAssetGateWords.runcodeCatchGate,
  configWithAssetGateWords.crossProviderPlannerModel,
  configWithAssetGateWords.bootstrapPersona,
], [
  'subagent_plan', '.extra-plan', '', '', 18, 3,
  true, false, false, false, 'You are a helpful software engineer assistant.',
])
check('CFG7 plannerPromptSuffix 使用生成默认值', configWithAssetGateWords.plannerPromptSuffix, GENERATED_DEFAULT_PLANNER_PROMPT_SUFFIX)
// CFG8：只断字段形状（非空字符串），不锁引导词正文措辞。
checkTrue('CFG8 bootstrapReadHint 使用内置 fallback 形状（非空字符串）', typeof configWithAssetGateWords.bootstrapReadHint === 'string' && configWithAssetGateWords.bootstrapReadHint.trim().length > 0)
check('CFG9 工具数组默认值', [configWithAssetGateWords.bootstrapShellTools, configWithAssetGateWords.bootstrapCommonTools], [['bash', 'pwsh'], ['read']])
check('CFG10 usageLedger 默认值', configWithAssetGateWords.usageLedger, { enabled: false, path: '' })
check('CFG11 diagFile 默认裸日志名（实际落点由授权H/W根解析）', configWithAssetGateWords.diagFile, 'extra-plan-request-errors.jsonl')

// ── DIAG 04-05：日志准备归因与宿主事件非阻断 ─────────────────────────────────
{
  const { createRuntimeDiagnostics } = await import('../../lib/runtime-diagnostics.js')
  const { default: fs } = await import('node:fs')
  const { syncBuiltinESMExports } = await import('node:module')
  const w = makeWTemp('diag-w')
  const h = makeWTemp('diag-h')
  const agent = { session: { header: { id: 'diag-fixture', cwd: w } } }
  const missing = { hostState: 'missing', hostDataRoot: null }
  const valid = { hostState: 'valid', hostDataRoot: h }
  const diag = createRuntimeDiagnostics({
    sessionCwdOf: (agent) => agent?.session?.header?.cwd ?? '',
    pathContextFor: (facts, cwd) => cwd || facts.hostDataRoot
      ? createPathContext({ workspaceRoot: cwd || null, hostDataRoot: facts.hostDataRoot }) : null,
    profileFactsOf: (facts) => facts,
    absoluteRoot: (cwd) => cwd || null,
    defaultDiagnosticFile: 'fixture.jsonl',
  })
  const report = { reportPreparationError: true }
  const row = { message: '诊断文本' }
  const warnings = []
  const warn = console.warn
  const cause = Object.assign(new Error('绝不输出的原因正文：' + w), { code: 'EACCES' })
  function inspectFailure(facts, name, subject = agent) {
    try { diag.prepareDiagnosticPath(facts, subject, name, report) } catch (error) { return error }
    return null
  }
  function checkFailure(label, facts, name, stage, codes, permission) {
    const error = inspectFailure(facts, name)
    checkTrue(label + ' 保留阶段、原因码和 cause', error?.stage === stage && codes.includes(error?.code)
      && error?.cause?.code === error?.code && error.message.includes(stage) && error.message.includes(error.code)
      && (permission === undefined || error.message.includes(permission)))
    check(label + ' 默认返回空串／假值', [diag.prepareDiagnosticPath(facts, agent, name), diag.appendDiagnostic(facts, agent, name, row)], ['', false])
    return error
  }
  function listen(facts, diagFile) {
    const listeners = new Map()
    const ctx = { get: (key) => facts[key], on: (event, fn) => listeners.set(event, fn) }
    applyPlugin(ctx, { anchoredBootstrap: false, diagFile })
    return listeners
  }
  console.warn = (...args) => warnings.push(args.join(' '))
  try {
    check('DIAG 缺根保留空串／假值', [diag.prepareDiagnosticPath(missing, undefined, '', report), diag.appendDiagnostic(missing, undefined, '', row, report)], ['', false])
    for (const [state, code] of [['invalid', 'HOST_ROOT_INVALID'], ['conflict', 'HOST_ROOT_CONFLICT']]) {
      const facts = { hostState: state, hostDataRoot: null }
      const name = state + '.jsonl'
      checkFailure('DIAG 裸名 Host ' + state, facts, name, 'resolve-target', [code])
      check('DIAG 裸名无 W 的 Host ' + state + ' 仍可辨别', inspectFailure(facts, name, {})?.code, code)
    }
    check('DIAG 非法／冲突的裸名不创建 W 日志目录', existsSync(join(w, '.extra-plan')), false)
    check('DIAG 合法裸名 H 优先', diag.prepareDiagnosticPath(valid, agent, '', report), join(h, 'logs', 'dsh-extra-plan', 'fixture.jsonl'))
    check('DIAG Host 缺失的裸名回退到 W', diag.prepareDiagnosticPath(missing, agent, '', report), join(w, '.extra-plan', 'logs', 'fixture.jsonl'))
    const missingOnDisk = { hostState: 'valid', hostDataRoot: join(h, 'missing-root') }
    checkFailure('DIAG 已授权但不存在的 Host 根', missingOnDisk, 'no-fallback.jsonl', 'preflight-parent', ['ROOT_UNAVAILABLE'])
    check('DIAG 不创建不存在的授权根也不回退 W', [existsSync(missingOnDisk.hostDataRoot), existsSync(join(w, '.extra-plan', 'logs', 'no-fallback.jsonl'))], [false, false])
    const unauthorized = join(h, 'outside-w.jsonl')
    checkFailure('DIAG 绝对路径未获授权', missing, unauthorized, 'resolve-target', ['ROOT_ESCAPE'])
    const blockedParent = join(w, 'occupied')
    writeFileSync(blockedParent, '我是文件')
    checkFailure('DIAG 普通文件占据父目录', missing, join('occupied', 'fixture.jsonl'), 'mkdir', ['EEXIST', 'ENOTDIR'])
    mkdirSync(join(w, 'directory.jsonl'))
    checkFailure('DIAG 日志目标是目录', missing, join(w, 'directory.jsonl'), 'preflight-file', ['TARGET_TYPE'])

    const forceDenied = join(w, 'denied-parent')
    const lstat = fs.lstatSync
    const mkdir = fs.mkdirSync
    const mkdirDenied = Object.assign(new Error('绝不输出的原因正文：' + w), { code: 'EPERM' })
    try {
      fs.lstatSync = (path, ...args) => { if (path === forceDenied) throw cause; return lstat(path, ...args) }
      fs.mkdirSync = (path, ...args) => { if (path === join(w, 'denied-mkdir')) throw mkdirDenied; return mkdir(path, ...args) }
      syncBuiltinESMExports()
      const parentError = checkFailure('DIAG 父路径预检模拟 EACCES', missing, join('denied-parent', 'fixture.jsonl'), 'preflight-parent', ['PATH_PROBE_FAILED'], 'EACCES')
      check('DIAG 路径策略包装的 EACCES 保留在 cause.details', parentError?.cause?.details?.cause, 'EACCES')
      const mkdirError = checkFailure('DIAG 创建目录模拟 EPERM', missing, join('denied-mkdir', 'fixture.jsonl'), 'mkdir', ['EPERM'], 'EPERM')
      checkTrue('DIAG 保留 mkdir 原始 cause，不拼接路径和正文', mkdirError?.cause === mkdirDenied
        && [parentError, mkdirError].every((error) => !error.message.includes(w) && !error.message.includes('绝不输出')))
    } finally {
      fs.lstatSync = lstat
      fs.mkdirSync = mkdir
      syncBuiltinESMExports()
    }
    const log = join(w, 'ok', 'utf8.jsonl')
    check('DIAG 默认及取因模式都成功追加', [diag.appendDiagnostic(missing, agent, join('ok', 'utf8.jsonl'), row), diag.appendDiagnostic(missing, agent, log, row, report)], [true, true])
    check('DIAG 正常追加保持两行 UTF-8 JSONL', existsSync(log) ? readFileSync(log, 'utf8') : null, (JSON.stringify(row) + '\n').repeat(2))
    const cycle = {}
    cycle.self = cycle
    let serializationError
    try { diag.appendDiagnostic(missing, agent, log, cycle, report) } catch (error) { serializationError = error }
    checkTrue('DIAG 序列化异常仍原样传播而非准备失败', serializationError instanceof TypeError && serializationError.stage === undefined)
    check('DIAG 两种准备调用不自行告警', warnings.length, 0)

    const failure = { message: '不应出现在新告警中的宿主原始正文', code: 'TRANSPORT' }
    const agentPayload = { agent, turn: 1, step: 2, error: failure }
    // 0.4 agent/request-finish：失败信息在 reason.failure，provider 在 config.provider。
    const config = { provider: 'fixture' }
    const reason = { kind: 'error', failure }
    const requestPayload = { agent, turn: 1, step: 2, attemptId: 'attempt-diag', config, reason }
    diag.recordAgentError({ ...agentPayload, agent: undefined }, { ctx: missing })
    const rootless = listen({}, undefined)
    check('DIAG 请求缺根不改变 terminal', await rootless.get('agent/request-finish')({ ...requestPayload, agent: undefined }, async () => undefined), undefined)
    check('DIAG 真实缺根继续使用原有两条文案', warnings.filter((text) => /extra-plan: (agent|request)-error diagnostics write failed:/.test(text)), [
      'extra-plan: agent-error diagnostics write failed: agent diagnostics root unavailable',
      'extra-plan: request-error diagnostics write failed: request diagnostics root unavailable',
    ])
    warnings.length = 0

    const listeners = listen({}, unauthorized)
    mkdirSync(join(w, '.extra-plan', 'logs', 'extra-plan-agent-errors.jsonl'))
    listeners.get('agent/error')(agentPayload)
    listeners.get('agent/error')(agentPayload)
    const retry = { kind: 'retry' }
    const requestListener = listeners.get('agent/request-finish')
    checkTrue('DIAG 请求错误故障时 next 的 retry 原样返回', await requestListener(requestPayload, async () => retry) === retry)
    check('DIAG 请求错误再次故障可正常返回 terminal', await requestListener(requestPayload, async () => undefined), undefined)
    checkTrue('DIAG 回合告警取文件目标原因且只报一次', warnings.filter((text) => text.includes('agent-error diagnostics')).length === 1
      && warnings.some((text) => text.includes('agent-error diagnostics') && text.includes('preflight-file') && text.includes('TARGET_TYPE')))
    checkTrue('DIAG 请求告警取授权原因且只报一次', warnings.filter((text) => text.includes('request-error diagnostics')).length === 1
      && warnings.some((text) => text.includes('request-error diagnostics') && text.includes('resolve-target') && text.includes('ROOT_ESCAPE')))
    checkTrue('DIAG 新告警不带路径／原始宿主错误，原 payload 不改', warnings.every((text) => !text.includes(w) && !text.includes(h)
      && !text.includes(failure.message)) && agentPayload.error === failure && requestPayload.reason.failure === failure && requestPayload.reason.kind === 'error'
      && requestPayload.config === config && requestPayload.reason === reason && requestPayload.config.provider === 'fixture'
      && !Object.hasOwn(requestPayload, 'provider') && requestPayload.failure === undefined && requestPayload.error === undefined && failure.code === 'TRANSPORT')
    check('DIAG 未授权目标不落盘', existsSync(unauthorized), false)
  } finally {
    console.warn = warn
  }
}

const assetLoaderContext = { dshHomePath: (...segments) => join(isolatedDshHome, ...segments) }
const assetExtraPlanLoaderConfig = interpolate(assetLoaderContext, assetExtraPlanConfig)
let assetConfigResolved = null
let assetConfigFailure = null
try {
  assetConfigResolved = plugin.Config(assetExtraPlanLoaderConfig)
} catch (error) {
  assetConfigFailure = error instanceof Error ? error.message : String(error)
}
checkTrue('CFG12 完整资产 extra-plan config 通过 schema', assetConfigFailure === null && assetConfigResolved !== null)
const customConfigGateWords = Object.fromEntries(Object.keys(assetGateWords).map((field, index) => [field, 'CFG自定义词' + String(index + 1)]))
let customConfigResolved = null
let customConfigFailure = null
try {
  customConfigResolved = plugin.Config({ ...assetExtraPlanLoaderConfig, gateWords: customConfigGateWords })
} catch (error) {
  customConfigFailure = error instanceof Error ? error.message : String(error)
}
checkTrue('CFG13 合法自定义 gateWords 不被 schema 替换', customConfigFailure === null && customConfigResolved !== null && JSON.stringify(customConfigResolved.gateWords) === JSON.stringify(customConfigGateWords))
function expectConfigFailure(label, input) {
  let message = null
  try {
    plugin.Config(input)
  } catch (error) {
    message = error instanceof Error ? error.message : String(error)
  }
  checkTrue(label, message !== null)
}
expectConfigFailure('CFG14 缺失 gateWords 在 schema 边界失败', {})
for (const value of [0, 31, 1.5, '3']) expectConfigFailure('CFG 超时时长非法：' + JSON.stringify(value), { gateWords: assetGateWords, modelProbeTimeoutSeconds: value })
check('CFG 超时时长接受边界', [1, 30].map(modelProbeTimeoutSeconds => plugin.Config({ gateWords: assetGateWords, modelProbeTimeoutSeconds }).modelProbeTimeoutSeconds), [1, 30])
expectConfigFailure('CFG15 exploreBudget=0 失败', { gateWords: assetGateWords, exploreBudget: 0 })
expectConfigFailure('CFG16 exploreBudget 负数失败', { gateWords: assetGateWords, exploreBudget: -1 })
expectConfigFailure('CFG17 exploreBudget 非整数失败', { gateWords: assetGateWords, exploreBudget: 1.5 })
expectConfigFailure('CFG18 exploreBudget 字符串失败', { gateWords: assetGateWords, exploreBudget: '18' })
for (const field of ['anchoredBootstrap', 'creativeMode', 'runcodeCatchGate', 'crossProviderPlannerModel']) {
  expectConfigFailure('CFG19 ' + field + ' 字符串失败', { gateWords: assetGateWords, [field]: 'false' })
}
expectConfigFailure('CFG20 bootstrapShellTools 含非字符串失败', { gateWords: assetGateWords, bootstrapShellTools: ['bash', 7] })
expectConfigFailure('CFG21 bootstrapCommonTools 含非字符串失败', { gateWords: assetGateWords, bootstrapCommonTools: ['read', 7] })
expectConfigFailure('CFG22 usageLedger 字段类型错误失败', { gateWords: assetGateWords, usageLedger: { enabled: 'false', path: '' } })
expectConfigFailure('CFG23 gateWords 值类型错误失败', { gateWords: Object.assign({}, assetGateWords, { routeMain: 42 }) })
function expectGateRuntimeFailure(label, raw) {
  let message = null
  try {
    createGateRuntime(plugin.Config({ gateWords: raw }).gateWords)
  } catch (error) {
    message = error instanceof Error ? error.message : String(error)
  }
  checkTrue(label, message !== null && message.startsWith('extra-plan: config.gateWords'))
}
const missingRuntimeGateWords = Object.assign({}, assetGateWords)
delete missingRuntimeGateWords.routePlan
const extraRuntimeGateWords = Object.assign({}, assetGateWords, { extraKey: 'x' })
expectGateRuntimeFailure('CFG24 gateWords 缺键不被部分接受', missingRuntimeGateWords)
expectGateRuntimeFailure('CFG25 gateWords 多键不被裁剪放行', extraRuntimeGateWords)

// ── AO 系列:applyGateOutcome（1b 改名；outcome 按下列四值分流，语义不可混用） ──
// answered 按 gate 推进（route 覆盖并清阶段态 / purpose 写入并复位 clarified / clarify 仅当 route=plan 且 purpose∈{refine,redo} 时置 clarified=true，其余不置位）；
// cancelled 清空 route、purpose、clarified（resetRouteState 全复位）；
// skipped（未作答）与 channel-error（通道故障）不改动既有字段。
const aoApply = (state, gate, result) => { const next = Object.assign({}, state); applyGateOutcome(next, gate, result); return next }
const AO = [
  ['AO1 gate=route 答「主会话执行」→ route=main 且阶段态清空', aoApply({ route: 'plan', clarified: true, purpose: 'refine' }, 'route', routePayload('main')), { route: 'main', clarified: false, purpose: 'none' }],
  ['AO2 gate=route 答「执行者执行」→ route=executor', aoApply({ route: 'none', clarified: false, purpose: 'none' }, 'route', routePayload('executor')), { route: 'executor', clarified: false, purpose: 'none' }],
  ['AO3 gate=route 答「不同意」→ route=none', aoApply({ route: 'main', clarified: false, purpose: 'none' }, 'route', routePayload('none')), { route: 'none', clarified: false, purpose: 'none' }],
  ['AO4 gate=route outcome=skipped（未作答）→ 不改动字段', aoApply({ route: 'executor', clarified: false, purpose: 'none' }, 'route', routeSkippedPayload()), { route: 'executor', clarified: false, purpose: 'none' }],
  ['AO5 gate=route outcome=cancelled → 清空闸门状态（route/purpose/clarified 全复位）', aoApply({ route: 'plan', clarified: true, purpose: 'refine' }, 'route', routeFailedPayload('cancelled')), { route: 'none', clarified: false, purpose: 'none' }],
  ['AO6 gate=route outcome=channel-error（通道故障）→ 不改动字段', aoApply({ route: 'plan', clarified: true, purpose: 'refine' }, 'route', routeFailedPayload('channel-error', 'NO_PROVIDER')), { route: 'plan', clarified: true, purpose: 'refine' }],
  ['AO7 gate=route 非法 route 值（旧 direct）→ 忽略', aoApply({ route: 'none', clarified: false, purpose: 'none' }, 'route', { gate: 'route', route: 'direct', outcome: 'answered' }), { route: 'none', clarified: false, purpose: 'none' }],
  ['AO8 gate=purpose 答「完善方案」（route=plan）→ purpose=refine 且 clarified 复位', aoApply({ route: 'plan', clarified: true, purpose: 'none' }, 'purpose', purposePayload('refine')), { route: 'plan', clarified: false, purpose: 'refine' }],
  ['AO9 gate=purpose 在 route=main 下答「重新规划」→ 忽略（目的只在规划路线成立）', aoApply({ route: 'main', clarified: false, purpose: 'none' }, 'purpose', purposePayload('redo')), { route: 'main', clarified: false, purpose: 'none' }],
  ['AO10 gate=purpose outcome=skipped → purpose 不变', aoApply({ route: 'plan', clarified: false, purpose: 'redo' }, 'purpose', purposeSkippedPayload()), { route: 'plan', clarified: false, purpose: 'redo' }],
  ['AO11 gate=clarify 答 → clarified=true 且 route/purpose 不动', aoApply({ route: 'plan', clarified: false, purpose: 'refine' }, 'clarify', clarifyPayload()), { route: 'plan', clarified: true, purpose: 'refine' }],
  ['AO12 gate=clarify route=main（前置不满足）→ clarified 不置位', aoApply({ route: 'main', clarified: false, purpose: 'none' }, 'clarify', clarifyPayload()), { route: 'main', clarified: false, purpose: 'none' }],
  ['AO13 gate=clarify purpose=none（前置不满足）→ clarified 不置位', aoApply({ route: 'plan', clarified: false, purpose: 'none' }, 'clarify', clarifyPayload()), { route: 'plan', clarified: false, purpose: 'none' }],
  ['AO14 gate=clarify outcome=channel-error → clarified 不变', aoApply({ route: 'plan', clarified: false, purpose: 'none' }, 'clarify', gateOutcomePayload('clarify', 'channel-error', 'NO_PROVIDER')), { route: 'plan', clarified: false, purpose: 'none' }],
]
for (const [name, got, expected] of AO) check(name, got, expected)

// ── F 系列:deriveFlowState(自最近人类消息起；唯一推进源=extra_plan_gate 的调用与结构化返回) ──
// 期望只有三字段 route / clarified / purpose：旧的批准标志与通道故障标志已随新接口删除；
// outcome 三值语义不同，不能共用一条断言：cancelled 清空闸门状态（route=none、purpose=none、
// clarified=false），skipped 与 channel-error 不改动既有字段。
const FLOW_NONE = { route: 'none', clarified: false, purpose: 'none' }
const FLOW_MAIN = { route: 'main', clarified: false, purpose: 'none' }
const FLOW_EXECUTOR = { route: 'executor', clarified: false, purpose: 'none' }
const FLOW_PLAN = { route: 'plan', clarified: false, purpose: 'none' }
const fullPlanEvents = [
  um(),
  ...gateEvents('fa1', routePayload('plan')),
  ...gateEvents('fa2', purposePayload('refine')),
  ...gateEvents('fa3', clarifyPayload()),
]
const F = [
  ['F1 无事件 → 全空', [], FLOW_NONE],
  ['F2 路由答「主会话执行」→ main', [um(), ...gateEvents('a1', routePayload('main'))], FLOW_MAIN],
  ['F3 路由答「执行者执行」→ executor', [um(), ...gateEvents('a1', routePayload('executor'))], FLOW_EXECUTOR],
  ['F4 路由答「规划者分析」+ 澄清答（目的未定）→ plan 且未澄清', [um(), ...gateEvents('a1', routePayload('plan')), ...gateEvents('a2', clarifyPayload())], { route: 'plan', clarified: false, purpose: 'none' }],
  ['F5 路由答「不同意」→ none', [um(), ...gateEvents('a1', routePayload('none'))], FLOW_NONE],
  ['F6 路由 outcome=skipped（未作答）→ 保持 none', [um(), ...gateEvents('a1', routeSkippedPayload())], FLOW_NONE],
  ['F7 路由 outcome=cancelled（用户取消）→ 清空闸门状态（none）', [um(), ...gateEvents('a1', routeFailedPayload('cancelled'))], FLOW_NONE],
  ['F8 路由 outcome=channel-error → 不改动字段，保持 none', [um(), ...gateEvents('a1', routeFailedPayload('channel-error', 'NO_PROVIDER'))], FLOW_NONE],
  ['F9 结果非 JSON（闸门拒绝形状）→ 不推进', [um(), call('extra_plan_gate', 'a1', JSON.stringify({ gate: 'route' })), deny('a1', '闸门拒绝')], FLOW_NONE],
  ['F10 新人类消息 → 重置', [um(), ...gateEvents('a1', routePayload('main')), um()], FLOW_NONE],
  ['F11 两次路由答:先主会话执行后规划者分析 → 后答生效', [um(), ...gateEvents('a1', routePayload('main')), ...gateEvents('a2', routePayload('plan'))], FLOW_PLAN],
  ['F12 路由已确认后再 skipped → 保留 main（跳过不改字段）', [um(), ...gateEvents('a1', routePayload('main')), ...gateEvents('a2', routeSkippedPayload())], FLOW_MAIN],
  ['F13 路由已确认后再 cancelled → 清空为 none（取消复位 route/purpose/clarified）', [um(), ...gateEvents('a1', routePayload('main')), ...gateEvents('a2', routeFailedPayload('cancelled'))], FLOW_NONE],
  ['F14 无关工具结果不影响状态', [um(), ...gateEvents('a1', routePayload('main')), call('read', 'r1'), ok('r1', '这里写着 "answers" 字样')], FLOW_MAIN],
  ['F15 未配对的闸门结果（无对应 gate 调用）不推进', [um(), call('read', 'r1'), ok('r1', JSON.stringify(routePayload('main')))], FLOW_NONE],
  ['F16 目的答「完善方案」→ purpose=refine 且 clarified 复位', [um(), ...gateEvents('a1', routePayload('plan')), ...gateEvents('a2', clarifyPayload()), ...gateEvents('a3', purposePayload('refine'))], { route: 'plan', clarified: false, purpose: 'refine' }],
  ['F17 目的答「重新规划」→ purpose=redo', [um(), ...gateEvents('a1', routePayload('plan')), ...gateEvents('a2', purposePayload('redo'))], { route: 'plan', clarified: false, purpose: 'redo' }],
  ['F18 目的 outcome=skipped → purpose 保持 none', [um(), ...gateEvents('a1', routePayload('plan')), ...gateEvents('a2', purposeSkippedPayload())], FLOW_PLAN],
  ['F19 目的在 route=main 下作答 → 忽略（目的只在规划路线成立）', [um(), ...gateEvents('a1', routePayload('main')), ...gateEvents('a2', purposePayload('refine'))], FLOW_MAIN],
  ['F20 目的答复后接澄清答复 → purpose 保留且 clarified=true', [um(), ...gateEvents('a1', routePayload('plan')), ...gateEvents('a2', purposePayload('refine')), ...gateEvents('a3', clarifyPayload())], { route: 'plan', clarified: true, purpose: 'refine' }],
  ['F21 完整阶段后重选「主会话执行」→ 清理阶段状态', fullPlanEvents.concat(gateEvents('fa5', routePayload('main'))), FLOW_MAIN],
  ['F22 完整阶段后重选「规划者分析」→ 清理阶段状态', fullPlanEvents.concat(gateEvents('fa5', routePayload('plan'))), FLOW_PLAN],
  ['F23 完整阶段后重选「不同意」→ 清理阶段状态', fullPlanEvents.concat(gateEvents('fa5', routePayload('none'))), FLOW_NONE],
  ['F24 完整阶段后重选「执行者执行」→ executor 且阶段态清空', fullPlanEvents.concat(gateEvents('fa5', routePayload('executor'))), FLOW_EXECUTOR],
  ['F25 完整阶段后路由 skipped → 阶段状态全保留', fullPlanEvents.concat(gateEvents('fa5', routeSkippedPayload())), { route: 'plan', clarified: true, purpose: 'refine' }],
  ['F26 完整阶段后路由 channel-error → 阶段状态全保留', fullPlanEvents.concat(gateEvents('fa5', routeFailedPayload('channel-error', 'NO_PROVIDER'))), { route: 'plan', clarified: true, purpose: 'refine' }],
  ['F27 完整阶段后新用户消息 → 默认态', fullPlanEvents.concat([um()]), FLOW_NONE],
]
for (const [name, events, expected] of F) {
  check(name, deriveFlowState(events, gateRuntime), expected)
}

// ── SW 系列:真实工具集判定纯函数（schemasHasWriteTools / schemasHasTool，方案B） ──
const SW = [
  ['SW1 schemasHasWriteTools 对象元素含 write → true', schemasHasWriteTools([{ name: 'read' }, { name: 'write' }]), true],
  ['SW2 schemasHasWriteTools 无写（pwsh）→ false', schemasHasWriteTools([{ name: 'read' }, { name: 'pwsh' }]), false],
  ['SW3 schemasHasWriteTools 字符串元素 write → true', schemasHasWriteTools(['write']), true],
  ['SW4 schemasHasWriteTools([]) → false', schemasHasWriteTools([]), false],
  ['SW5 schemasHasWriteTools(undefined) → false', schemasHasWriteTools(undefined), false],
  ['SW6 schemasHasTool 含 save_probe → true', schemasHasTool([{ name: 'save_probe' }], 'save_probe'), true],
  ['SW7 schemasHasTool 无 save_probe → false', schemasHasTool([{ name: 'read' }], 'save_probe'), false],
  ['SW8 schemasHasTool(undefined, save_probe) → false', schemasHasTool(undefined, 'save_probe'), false],
]
for (const [name, got, expected] of SW) check(name, got, expected)

// ── C 系列:toolCallCount(探查硬上限) ───────────────────────────────────
const C = [
  ['C1 成功配对计数（skip 空）', [call('read', 'c1'), ok('c1', 'r'), call('glob', 'c2'), ok('c2', 'r'), call('pwsh', 'c3'), ok('c3', 'r'), call('save_plan', 'c4'), ok('c4', 'r')], new Set([]), 4],
  ['C2 skip save_plan', [call('read', 'c1'), ok('c1', 'r'), call('glob', 'c2'), ok('c2', 'r'), call('pwsh', 'c3'), ok('c3', 'r'), call('save_plan', 'c4'), ok('c4', 'r')], new Set(['save_plan']), 3],
  ['C3 无事件 → 0', [], new Set([]), 0],
  ['C4 call 无 ok 配对不计', [call('read', 'c1'), call('glob', 'c2')], new Set([]), 0],
  ['C5 err 结果不计', [call('read', 'c1'), err('c1', 'GATED'), call('glob', 'c2'), ok('c2', 'r')], new Set([]), 1],
  ['C6 skip 命中且成功配对也不计', [call('save_plan', 'c1'), ok('c1', 'r')], new Set(['save_plan']), 0],
  ['C7 真实 deny 形状（块级 isError、无 data.error）不计', [call('read', 'c1'), deny('c1', 'gated'), call('glob', 'c2'), ok('c2', 'r')], new Set([]), 1],
]
for (const [name, events, skip, expected] of C) {
  check(name, toolCallCount(events, skip), expected)
}

// ── CU 系列:toolCallsSinceUser(主会话转达锚点计数,v0.1.4) ─────────────
const umk = (kind) => ({ type: 'user/message', data: { source: { kind } } })
const CU = [
  ['CU1 无用户消息 → 与全量计数同口径', [call('read', 'c1'), ok('c1', 'r'), call('glob', 'c2'), ok('c2', 'r')], new Set([]), 2],
  ['CU2 kind=user 锚点(初始任务) → 只计其后', [call('read', 'a1'), ok('a1', 'r'), umk('user'), call('glob', 'b1'), ok('b1', 'r'), call('pwsh', 'b2'), ok('b2', 'r')], new Set([]), 2],
  ['CU3 kind=agent-message 锚点(续轮转达) → 重置只计其后', [umk('user'), call('read', 'a1'), ok('a1', 'r'), umk('agent-message'), call('glob', 'b1'), ok('b1', 'r')], new Set([]), 1],
  ['CU4 kind=plugin(运行时快照) → 不构成锚点', [umk('user'), call('read', 'a1'), ok('a1', 'r'), umk('plugin'), call('glob', 'b1'), ok('b1', 'r')], new Set([]), 2],
  ['CU5 多个 agent-message → 最后一个为锚', [umk('user'), call('read', 'a1'), ok('a1', 'r'), umk('agent-message'), call('glob', 'b1'), ok('b1', 'r'), umk('agent-message'), call('pwsh', 'c1'), ok('c1', 'r')], new Set([]), 1],
  ['CU6 锚点后 save_plan 跳过仍生效', [umk('user'), call('read', 'a1'), ok('a1', 'r'), call('save_plan', 's1'), ok('s1', 'r'), call('glob', 'b1'), ok('b1', 'r')], new Set(['save_plan']), 2],
  ['CU7 锚点后无调用 → 0(授权即重置)', [umk('user'), call('read', 'a1'), ok('a1', 'r'), umk('agent-message')], new Set([]), 0],
  ['CU8 kind=agent-instructions(系统指令) → 不构成锚点', [umk('user'), call('read', 'a1'), ok('a1', 'r'), umk('agent-instructions'), call('glob', 'b1'), ok('b1', 'r')], new Set([]), 2],
  ['CU9 被拒不烧预算（真实 deny 形状）', [umk('user'), call('read', 'a1'), deny('a1', 'gated'), call('write', 'w1'), deny('w1', 'gated')], new Set([]), 0],
]
for (const [name, events, skip, expected] of CU) {
  check(name, toolCallsSinceUser(events, skip), expected)
}

// ── AP 系列:withPlannerPromptSuffix(规划任务附加指令拼接,v0.1.5) ───────
const msgOf = (kind, text) => ({ source: { kind }, content: [{ type: 'text', text }] })
const AP = [
  ['AP1 空后缀 → 原样', msgOf('user', '任务A'), '', '任务A'],
  ['AP2 kind=user 单文本 → 拼接', msgOf('user', '任务A'), '后缀X', '任务A\n后缀X'],
  ['AP3 kind=agent-message(续轮转达) → 拼接', msgOf('agent-message', '意见'), '后缀X', '意见\n后缀X'],
  ['AP4 kind=plugin(运行时快照) → 不拼', msgOf('plugin', '快照'), '后缀X', '快照'],
  ['AP5 多块内容 → 拼入第一块（末尾补换行）', { source: { kind: 'user' }, content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }, '后缀X', 'a\n后缀X\n'],
  ['AP6 已含后缀 → 不重复拼', msgOf('user', '任务A\n\n后缀X'), '后缀X', '任务A\n\n后缀X'],
  ['AP7 缺 source → 原样', { content: [{ type: 'text', text: '任务A' }] }, '后缀X', '任务A'],
  ['AP8 kind=agent-message 已含后缀 → 不重复拼', msgOf('agent-message', '意见\n\n后缀X'), '后缀X', '意见\n\n后缀X'],
  ['AP9 kind=agent-message 多块 → 拼入第一块（末尾补换行）', { source: { kind: 'agent-message' }, content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }, '后缀X', 'a\n后缀X\n'],
  ['AP10 kind=agent-instructions → 不拼', msgOf('agent-instructions', '指令'), '后缀X', '指令'],
]
for (const [name, message, suffix, expected] of AP) {
  const got = withPlannerPromptSuffix(message, suffix)
  const text = got !== undefined && got.content !== undefined && got.content[0] !== undefined ? got.content[0].text : undefined
  check(name, text, expected)
}
check('AP11 双块任务+DSH英文块 → 拼入第一块、第二块原样', JSON.stringify(withPlannerPromptSuffix({ source: { kind: 'agent-message' }, content: [{ type: 'text', text: '任务' }, { type: 'text', text: 'Your parent agent id is session-xxx.' }] }, '后缀X')), JSON.stringify({ source: { kind: 'agent-message' }, content: [{ type: 'text', text: '任务\n后缀X\n' }, { type: 'text', text: 'Your parent agent id is session-xxx.' }] }))

// ── BN 系列:withBudgetNotice / budgetNoticeText（预算告知拼接,v0.1.6） ──
const NOTICE18 = budgetNoticeText(18)
const NOTICE12 = budgetNoticeText(12)
const BN = [
  ['BN1 user 单文本 → 拼接告知', withBudgetNotice(msgOf('user', '任务A'), NOTICE18), '任务A\n' + NOTICE18],
  ['BN2 agent-message 单文本 → 拼接告知', withBudgetNotice(msgOf('agent-message', '意见'), NOTICE18), '意见\n' + NOTICE18],
  ['BN3 kind=plugin → 原样', withBudgetNotice(msgOf('plugin', '快照'), NOTICE18), '快照'],
  ['BN4 多块内容 → 拼入第一块', withBudgetNotice({ source: { kind: 'user' }, content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }, NOTICE18), 'a\n' + NOTICE18],
  ['BN5 已含告知 → 不重复拼', withBudgetNotice(msgOf('user', '任务A\n\n' + NOTICE18), NOTICE18), '任务A\n\n' + NOTICE18],
  ['BN6 缺 source → 原样', withBudgetNotice({ content: [{ type: 'text', text: '任务A' }] }, NOTICE18), '任务A'],
]
for (const [name, got, expected] of BN) {
  const text = got !== undefined && got.content !== undefined && got.content[0] !== undefined ? got.content[0].text : undefined
  check(name, text, expected)
}
check('BN9 双块第一块已含告知 → 不重复拼', JSON.stringify(withBudgetNotice({ source: { kind: 'user' }, content: [{ type: 'text', text: 'a\n\n' + NOTICE18 }, { type: 'text', text: 'b' }] }, NOTICE18)), JSON.stringify({ source: { kind: 'user' }, content: [{ type: 'text', text: 'a\n\n' + NOTICE18 }, { type: 'text', text: 'b' }] }))
check('BN10 content 无 text 块 → 原样', JSON.stringify(withBudgetNotice({ source: { kind: 'user' }, content: [{ type: 'image' }] }, NOTICE18)), JSON.stringify({ source: { kind: 'user' }, content: [{ type: 'image' }] }))
// BN7/BN8：预算告知只断结构化事实（非空且含上限数字，数字由入参/生成默认值派生），不锁全文措辞。
const noticeHasBudget = (text, budget) => typeof text === 'string' && text.trim().length > 0 && text.includes(String(budget))
check('BN7 budgetNoticeText(18) 非空且含上限数字（DEFAULT_EXPLORE_BUDGET 派生）', noticeHasBudget(NOTICE18, GENERATED_DEFAULT_EXPLORE_BUDGET), true)
check('BN8 budgetNoticeText(12) 非空且含上限数字', noticeHasBudget(NOTICE12, 12), true)

// ── BR 系列:budgetReminderText / budgetReminderMessage / budgetReminderSent ──
const REMIND3 = budgetReminderText(3, 18, BUDGET_REMINDER_THRESHOLD)
// BR1-BR3/BR13：提示语只断结构化事实（非空且含剩余次数），「>阈值/预算<=阈值 → 空串」的关系判据仍保留在下方条目。
const reminderHasCount = (text, remaining) => typeof text === 'string' && text.trim().length > 0 && text.includes(String(remaining))
const MARKER = '本轮探查预算还剩 '
const remEvent = (text) => ({ type: 'user/message', data: { source: { kind: 'plugin' }, content: [{ type: 'text', text }] } })
const BR = [
  ['BR1 remaining=3 → 提示且含剩余次数3', reminderHasCount(budgetReminderText(3, 18, 3), 3), true],
  ['BR2 remaining=2 → 提示且含剩余次数2', reminderHasCount(budgetReminderText(2, 18, 3), 2), true],
  ['BR3 remaining=1 → 提示且含剩余次数1', reminderHasCount(budgetReminderText(1, 18, 3), 1), true],
  ['BR4 remaining=4 → 空串', budgetReminderText(4, 18, 3), ''],
  ['BR5 remaining=0 → 空串', budgetReminderText(0, 18, 3), ''],
  ['BR6 remaining=15 → 空串', budgetReminderText(15, 18, 3), ''],
  ['BR8 无事件 → false', budgetReminderSent([], MARKER), false],
  ['BR9 锚点后含 marker → true', budgetReminderSent([umk('user'), remEvent('本轮探查预算还剩 3 次，请收紧探查、规划收尾，未查项记入待确认假设清单')], MARKER), true],
  ['BR10 marker 在锚点前 → false(新一轮重置)', budgetReminderSent([remEvent('本轮探查预算还剩 3 次，请收紧探查、规划收尾，未查项记入待确认假设清单'), umk('agent-message')], MARKER), false],
  ['BR11 锚点后无 marker → false', budgetReminderSent([umk('user'), umk('plugin')], MARKER), false],
  ['BR12 budget=3 → 空串(不提示)', budgetReminderText(3, 3, 3), ''],
  ['BR13 budget=4 remaining=3 → 提示且含剩余次数3', reminderHasCount(budgetReminderText(3, 4, 3), 3), true],
  ['BR14 budget=3 remaining=2 → 空串(全程不提示)', budgetReminderText(2, 3, 3), ''],
]
for (const [name, got, expected] of BR) check(name, got, expected)

// BR7（修正，不降级）：budgetReminderMessage 现经宿主 createUserMessage 构造，字段集 = {source, content, role:'user', id}。
// 原条目只断言 {source, content}，在构造器注入 role/id 后必然失败；此处拆为 4 条断言，覆盖全部字段。
// 当前 source 合同：source.kind 必须是生产者自有的非空字符串；宿主准入拒绝旧版 plugin 包装形状。
// 本插件使用 plugin:dsh-extra-plan。
const msg = budgetReminderMessage(REMIND3)
check('BR7a budgetReminderMessage source/content 深等值', JSON.stringify({ source: msg.source, content: msg.content }), JSON.stringify({ source: { kind: 'plugin:dsh-extra-plan' }, content: [{ type: 'text', text: REMIND3 }] }))
check('BR7b role 恒为 user', msg.role, 'user')
check('BR7c id 为非空字符串', typeof msg.id === 'string' && msg.id.length > 0, true)
check('BR7d 两次调用 id 唯一', budgetReminderMessage(REMIND3).id !== msg.id, true)

// ── DN 系列:子代理派发通知 helper（dispatchNoticeMarker/Text/Message）与导出绑定 ──
const DN_SESSION = 'child-session-002'
const DN_MARKER = '(child-session-002)'
check('DN1 dispatchNoticeMarker 精确文案', dispatchNoticeMarker(DN_SESSION), DN_MARKER)
const DN_TEXT_DEFAULT = '规划者(child-session-002) 提供商:provider-x 模型:model-y 推理等级:默认'
check('DN2 dispatchNoticeText role=规划者 effort 空串 → 新格式文案且推理等级显示默认', dispatchNoticeText({ role: '规划者', sessionId: DN_SESSION, provider: 'provider-x', model: 'model-y', effort: '' }), DN_TEXT_DEFAULT)
const DN_TEXT_EXPLICIT = '规划者(child-session-002) 提供商:provider-x 模型:model-y 推理等级:high'
check('DN3 dispatchNoticeText role=规划者 显式 effort → 新格式文案保留指定值', dispatchNoticeText({ role: '规划者', sessionId: DN_SESSION, provider: 'provider-x', model: 'model-y', effort: 'high' }), DN_TEXT_EXPLICIT)
const DN_TEXT_FOR_MESSAGE = '子代理派发通知回归文本'
const dnMessageA = dispatchNoticeMessage(DN_TEXT_FOR_MESSAGE)
const dnMessageB = dispatchNoticeMessage(DN_TEXT_FOR_MESSAGE)
check('DN4 dispatchNoticeMessage source 精确为插件自有 kind', JSON.stringify(dnMessageA.source), JSON.stringify({ kind: 'plugin:dsh-extra-plan' }))
check('DN5 dispatchNoticeMessage content 为原文单文本块', dnMessageA.content, [{ type: 'text', text: DN_TEXT_FOR_MESSAGE }])
check('DN6 dispatchNoticeMessage role 恒为 user', dnMessageA.role, 'user')
check('DN7 dispatchNoticeMessage id 为非空字符串', typeof dnMessageA.id === 'string' && dnMessageA.id.length > 0, true)
check('DN8 dispatchNoticeMessage 两次调用 id 不同', dnMessageA.id !== dnMessageB.id, true)
check('DN9 decisions.dispatchNoticeMarker 与 planner-budget 严格同一绑定', typeof dispatchNoticeMarker === 'function' && plugin.decisions.dispatchNoticeMarker === plannerBudget.dispatchNoticeMarker, true)
check('DN10 decisions.dispatchNoticeText 与 planner-budget 严格同一绑定', typeof dispatchNoticeText === 'function' && plugin.decisions.dispatchNoticeText === plannerBudget.dispatchNoticeText, true)
check('DN11 decisions.dispatchNoticeMessage 与 planner-budget 严格同一绑定', typeof dispatchNoticeMessage === 'function' && plugin.decisions.dispatchNoticeMessage === plannerBudget.dispatchNoticeMessage, true)
// DN12/DN13（新增）：entry.role 缺失或为空串时，角色前缀回落「子代理」；其余字段与显式 role 时同格式。
const DN_TEXT_FALLBACK = '子代理(child-session-002) 提供商:provider-x 模型:model-y 推理等级:默认'
check('DN12 dispatchNoticeText entry.role 缺失 → 前缀回落子代理', dispatchNoticeText({ sessionId: DN_SESSION, provider: 'provider-x', model: 'model-y', effort: '' }), DN_TEXT_FALLBACK)
check('DN13 dispatchNoticeText entry.role 空串 → 前缀回落子代理', dispatchNoticeText({ role: '', sessionId: DN_SESSION, provider: 'provider-x', model: 'model-y', effort: 'high' }), '子代理(child-session-002) 提供商:provider-x 模型:model-y 推理等级:high')
// DN14/DN15（新增）：dispatchNotices 可由 options 注入进程级共享 Map；未注入时仍各实例独立。
const { createRuntimeLifecycle: createLifecycleForNoticeBus } = await import('../../lib/runtime-lifecycle.js')
const dnSharedNotices = new Map()
const dnLifecycleA = createLifecycleForNoticeBus({ dispatchNotices: dnSharedNotices })
const dnLifecycleB = createLifecycleForNoticeBus({ dispatchNotices: dnSharedNotices })
check('DN14 createRuntimeLifecycle 传入同一 Map → 两实例 dispatchNotices 与传入 Map 严格同一对象', dnLifecycleA.dispatchNotices === dnSharedNotices && dnLifecycleB.dispatchNotices === dnSharedNotices && dnLifecycleA.dispatchNotices === dnLifecycleB.dispatchNotices, true)
const dnOwnA = createLifecycleForNoticeBus({})
const dnOwnB = createLifecycleForNoticeBus({})
check('DN15 不传 dispatchNotices → 两实例各自新建 Map 且互不相同', dnOwnA.dispatchNotices instanceof Map && dnOwnB.dispatchNotices instanceof Map && dnOwnA.dispatchNotices !== dnOwnB.dispatchNotices && dnOwnA.dispatchNotices !== dnSharedNotices && dnOwnB.dispatchNotices !== dnSharedNotices, true)
// DN16/DN17（新增）：派发通知按全量历史去重，不复用预算提醒的锚点重置；同一稳定宿主 agents 原对象共享总线 Map。
{
  const { dispatchNoticeSent } = plannerBudget
  const dnNoticeBeforeAnchor = [remEvent('派发通知 ' + DN_MARKER), umk('user')]
  const dnNoticeWithoutAnchor = [remEvent('派发通知 ' + DN_MARKER)]
  const dnNoticeWithoutMarker = [umk('user'), remEvent('普通用户消息')]
  check('DN16 dispatchNoticeSent 全量去重：marker 位于锚点前或无锚点均命中，无 marker 返回 false', [
    dispatchNoticeSent(dnNoticeBeforeAnchor, DN_MARKER),
    dispatchNoticeSent(dnNoticeWithoutAnchor, DN_MARKER),
    dispatchNoticeSent(dnNoticeWithoutMarker, DN_MARKER),
    budgetReminderSent(dnNoticeBeforeAnchor, DN_MARKER),
  ], [true, true, false, false])
  const { createHostPort } = await import('../../lib/host/port.js')
  const { dispatchNoticeBusOf } = await import('../../lib/host/dispatch-notice-bus.js')
  const dnCordisOriginal = Symbol.for('cordis.original')
  const dnAgentsTarget = { service: 'agents' }
  const dnTraceableHostScope = {
    get(name) {
      if (name !== 'agents') return undefined
      return new Proxy(dnAgentsTarget, {
        get(target, key, receiver) {
          if (key === dnCordisOriginal) return target
          return Reflect.get(target, key, receiver)
        },
      })
    },
  }
  const realPort = createHostPort(dnTraceableHostScope)
  const dnBusFirst = dispatchNoticeBusOf(realPort)
  const dnBusSecond = dispatchNoticeBusOf(realPort)
  check('DN17 dispatchNoticeBusOf 共享：同一 port 连续两次返回同一 Map（traceable Proxy 解包稳定原对象）', dnBusFirst instanceof Map && dnBusSecond instanceof Map && dnBusFirst === dnBusSecond, true)
}

// ── MR 系列:malformedRecovery direct-call cases ──
// 全组用桩对象：桩 session.append 只记账、桩 agent.session.header.id 固定为 stub- 前缀且各例互不相同，
// 既不写入任何真实会话，也不与共享重试账本（malformedRetried，按 sessionId 分桶）互相串味。
const MR_SOURCE = 'plugin:dsh-extra-plan'
// 0.3.0 真实失败形态（dsh-llm-deepseek src/translate.ts checkToolArguments）：工具参数 JSON.parse 失败
// 抛 INVALID_TOOL_ARGUMENTS，message = 'Tool call "<工具名>": <解析原因>\n\nReceived arguments:\n<参数原文>'。
// 旧夹具写死的是 0.2.2 时代的错误码与文案（现宿主源码零命中），继续沿用会让改完的自愈链变成假绿，
// 故夹具必须与实机报错逐字一致。
const MR_ARGS_RAW = '{"file_path": "notes.md", "content": "line1'
const MR_TOOL_ARGUMENTS_FAILURE = Object.freeze({
  code: 'INVALID_TOOL_ARGUMENTS',
  message: 'Tool call "write": Unexpected end of JSON input\n\nReceived arguments:\n' + MR_ARGS_RAW,
})
function mrStub(tag, patch) {
  const appends = []
  const session = {
    header: { id: 'stub-malformed-' + tag },
    append(type, payload, options) {
      appends.push({ type, payload, options })
      output.detail('[MR-stub:' + tag + '] append ' + type + ' turn=' + payload.turn + ' step=' + payload.step)
    },
  }
  return { appends, payload: Object.assign({ agent: { session }, failure: MR_TOOL_ARGUMENTS_FAILURE }, patch) }
}
// MR1：合法坐标 → 注入一次且携带 ≥1 的 turn/step、source 为生产者自有 kind
const mrLegal = mrStub('legal', { turn: 3, step: 2 })
const mrLegalResult = plugin.malformedRecovery(mrLegal.payload)
const mrLegalCall = mrLegal.appends[0]
check('MR1a 合法坐标 → 仍返回 retry', mrLegalResult, { kind: 'retry' })
check('MR1b 注入恰一次 developer/message', Array.isArray(mrLegal.appends) && mrLegal.appends.length === 1 && mrLegalCall.type === 'developer/message', true)
check('MR1c payload 坐标源自 payload.turn/step', mrLegalCall.payload.turn === 3 && mrLegalCall.payload.step === 2, true)
check('MR1d 注入 message.source 为 plugin:dsh-extra-plan', JSON.stringify(mrLegalCall.payload.message.source), JSON.stringify({ kind: MR_SOURCE }))
check('MR1e 注入 message 为 developer 且 id 非空', mrLegalCall.payload.message.role === 'developer' && typeof mrLegalCall.payload.message.id === 'string' && mrLegalCall.payload.message.id.length > 0, true)
check('MR1f 注入带 surfaceOp:append', mrLegalCall.options.surfaceOp, 'append')
// MR2：坐标缺失 → 不注入，但自愈主路径仍返回 retry
const mrNoCoord = mrStub('no-coord', {})
check('MR2a 无 turn/step → 不注入', mrNoCoord.appends.length, 0)
check('MR2b 无 turn/step → 仍返回 retry', plugin.malformedRecovery(mrNoCoord.payload), { kind: 'retry' })
// MR3：坐标非法矩阵（0/负/非整数/非数字类型/仅一侧缺失）→ 逐例不注入且仍返回 retry
const MR_BAD_COORDS = [
  ['turn=0', { turn: 0, step: 1 }],
  ['turn=-1', { turn: -1, step: 1 }],
  ['turn=1.5', { turn: 1.5, step: 1 }],
  ['turn 非数字', { turn: '3', step: 1 }],
  ['step=0', { turn: 2, step: 0 }],
  ['step=-2', { turn: 2, step: -2 }],
  ['step 缺失', { turn: 2 }],
  ['turn 为 null', { turn: null, step: 1 }],
]
const mrBadResults = []
for (let i = 0; i < MR_BAD_COORDS.length; i += 1) {
  const [label, coords] = MR_BAD_COORDS[i]
  const stub = mrStub('bad-' + i, coords)
  const result = plugin.malformedRecovery(stub.payload)
  output.detail('[MR3] ' + label + ' → ' + (stub.appends.length === 0 ? 'no-append' : 'APPENDED'))
  mrBadResults.push(label + ':' + (stub.appends.length === 0 ? 'no-append' : 'APPENDED') + '/' + JSON.stringify(result))
}
check('MR3 非法坐标 8 例全部不注入且仍返回 retry', mrBadResults, MR_BAD_COORDS.map(([label]) => label + ':no-append/{"kind":"retry"}'))
// MR4：同一 (turn:step) 二次调用 → null（同回合只兜底 1 次，防重试死循环）
const mrRepeat = mrStub('repeat', { turn: 5, step: 4 })
const mrRepeatFirst = plugin.malformedRecovery(mrRepeat.payload)
const mrRepeatSecond = plugin.malformedRecovery(mrRepeat.payload)
check('MR4a 首次返回 retry', mrRepeatFirst, { kind: 'retry' })
check('MR4b 同 (turn:step) 二次调用返回 null', mrRepeatSecond, null)
check('MR4c 二次调用不再注入', mrRepeat.appends.length, 1)
// MR5/MR6：非目标失败码与用户取消一律不干预（透传 null、不注入）
const mrOtherCode = mrStub('other-code', { turn: 1, step: 1, failure: { code: 'CHANNEL_BROKEN' } })
check('MR5 非 INVALID_TOOL_ARGUMENTS → null 不干预', plugin.malformedRecovery(mrOtherCode.payload), null)
const mrAborted = mrStub('aborted', { turn: 1, step: 1, signal: { aborted: true } })
check('MR6 signal.aborted → null 不干预', plugin.malformedRecovery(mrAborted.payload), null)
const mrGeneric = mrStub('ordinary-malformed', { failure: { code: 'MALFORMED_RESPONSE', message: 'DeepSeek Messages SSE contains invalid JSON' } })
const mrGenericResult = plugin.malformedRecovery(mrGeneric.payload)
check('MR7 普通响应畸形 → 不重试且无工具提示', [mrGenericResult, mrGeneric.appends.length], [null, 0])
// MR8/MR9：错误码对但文案不是宿主工具参数形态（如 schema 校验失败、协议文案）与 message 非字符串 → 一律不干预
const mrNotArgsShape = mrStub('invalid-args-other', { turn: 1, step: 1, failure: { code: 'INVALID_TOOL_ARGUMENTS', message: 'Validation failed for tool "write":\n  - content: expected string' } })
check('MR8 INVALID_TOOL_ARGUMENTS 但非工具参数形态 → 不重试且无工具提示', [plugin.malformedRecovery(mrNotArgsShape.payload), mrNotArgsShape.appends.length], [null, 0])
const mrNonStringMessage = mrStub('invalid-args-nonstring', { turn: 1, step: 1, failure: { code: 'INVALID_TOOL_ARGUMENTS', message: { text: 'Tool call "write": broken' } } })
check('MR9 INVALID_TOOL_ARGUMENTS 但 message 非字符串 → null 不抛错', plugin.malformedRecovery(mrNonStringMessage.payload), null)

// ── DR 系列:deny 提示模板与闸门词表同源（词值一律从 gateRuntime 派生，不抄文案） ─────
const DR = [
  ['DR1 routeDenyReason 含三个路由词', routeDenyReason('write/edit', undefined, gateRuntime).includes(ROUTE_WORD_MAIN) && routeDenyReason('write/edit', undefined, gateRuntime).includes(ROUTE_WORD_PLAN) && routeDenyReason('write/edit', undefined, gateRuntime).includes(ROUTE_WORD_DISAGREE), true],
  ['DR2 planDenyReason 含三个路由词', planDenyReason('subagent_plan', undefined, gateRuntime).includes(ROUTE_WORD_MAIN) && planDenyReason('subagent_plan', undefined, gateRuntime).includes(ROUTE_WORD_PLAN) && planDenyReason('subagent_plan', undefined, gateRuntime).includes(ROUTE_WORD_DISAGREE), true],
  ['DR3 executorDenyReason 指向执行者词并说明先走 route 闸门', executorDenyReason('subagent', undefined, gateRuntime).includes(ROUTE_WORD_EXECUTOR) && executorDenyReason('subagent', undefined, gateRuntime).includes('extra_plan_gate'), true],
  ['DR4 executorDenyReason 不误用主会话词', !executorDenyReason('subagent', undefined, gateRuntime).includes(ROUTE_WORD_MAIN), true],
]
for (const [name, got, expected] of DR) check(name, got, expected)

// ── BD 系列:budgetExhaustedReason（deny 文案,v0.1.6）：从返回值结构化取 used/total，不锁整句文案 ──
const budgetUsedTotal = (text) => { const matched = /(\d+)\s*\/\s*(\d+)/u.exec(String(text)); return matched === null ? null : [Number(matched[1]), Number(matched[2])] }
const BD = [
  ['BD1 (18,18) 结构化 used/total=18/18', budgetUsedTotal(budgetExhaustedReason(18, 18)), [18, 18]],
  ['BD2 (12,12) 结构化 used/total=12/12', budgetUsedTotal(budgetExhaustedReason(12, 12)), [12, 12]],
  ['BD3 (17,18) 结构化 used/total=17/18', budgetUsedTotal(budgetExhaustedReason(17, 18)), [17, 18]],
]
for (const [name, got, expected] of BD) check(name, got, expected)

// ── BE 系列:budgetExceeded（判定比较,v0.1.6） ───────────────────────────
const BE = [
  ['BE1 (18,18) false(第18次放行)', budgetExceeded(18, 18), false],
  ['BE2 (19,18) true(第19次拒绝)', budgetExceeded(19, 18), true],
  ['BE3 (17,18) false', budgetExceeded(17, 18), false],
  ['BE4 (3,3) false(budget=3 第3次放行)', budgetExceeded(3, 3), false],
  ['BE5 (4,3) true(budget=3 第4次拒绝)', budgetExceeded(4, 3), true],
]
for (const [name, got, expected] of BE) check(name, got, expected)

// ── S 系列:sanitizeTaskName ────────────────────────────────────────────
const S = [
  ['S1 路径穿越被净化', sanitizeTaskName('../x'), 'x'],
  ['S2 空格冒号折为连字符', sanitizeTaskName('A B:测试'), 'A-B-测试'],
  ['S3 超长截断 32', sanitizeTaskName('a'.repeat(PROBE_LIMITS.maxTaskNameLen + 8)), 'a'.repeat(PROBE_LIMITS.maxTaskNameLen)],
  ['S4 非法字符全连字符 → 空', sanitizeTaskName('///'), ''],
  ['S5 非字符串 → 空', sanitizeTaskName(undefined), ''],
  ['S6 空串 → 空', sanitizeTaskName(''), ''],
]
for (const [name, got, expected] of S) check(name, got, expected)

// ── T 系列:timestamp 格式 ──────────────────────────────────────────────
check('T1 时间戳格式 yyyyMMddHHmmss', /^\d{14}$/.test(timestamp()), true)

// ── PW 系列:pwsh 写命令闸门(对象/字符串双形状) ────────────────────────
const PW = [
  ['PW1 对象参数 Set-Content → 拒', { arguments: { command: 'Set-Content -Path foo -Value x' } }, true],
  ['PW2 对象参数只读命令 → 放', { arguments: { command: 'Get-ChildItem | Select-Object Name' } }, false],
  ['PW3 字符串 JSON Set-Content → 拒', { arguments: JSON.stringify({ command: 'Set-Content -Path foo -Value x' }) }, true],
  ['PW4 字符串 JSON 只读 → 放', { arguments: JSON.stringify({ command: 'Test-Path C:\\tmp' }) }, false],
  ['PW5 缺 command → 放(防御)', { arguments: {} }, false],
  ['PW6 只读命令含 README.md 文件名 → 放(v0.1.1 回归)', { arguments: { command: "Get-Content -LiteralPath 'README.md' -Raw; Get-FileHash 'CHANGELOG.md'" } }, false],
  ['PW7 真写命令 mkdir → 仍拒', { arguments: { command: 'mkdir newdir' } }, true],
]
for (const [name, exec, expected] of PW) check(name, pwshMutationMatches(exec), expected)

// ── B 系列:isBootstrapPhase ────────────────────────────────────────────
const agentWithEvents = (events) => ({ session: { header: {}, snapshotEvents: () => events } })
check('B1 无 tool/call → 引导期', isBootstrapPhase(agentWithEvents([])), true)
check('B2 有 tool/call → 已晋升', isBootstrapPhase(agentWithEvents([call('read', 'b1')])), false)

// ── D 系列:子代理判定成分 ──────────────────────────────────────────────
const childAgent = (parentSession, origin = 'subagent') => ({ session: { header: { origin, delegationDepth: 1, parentSession }, snapshotEvents: () => [] } })
const plannerAgent = () => ({ session: { header: {}, snapshotEvents: () => [] } })
const registry = (liveIds) => ({ get: (id) => (liveIds.has(id) ? {} : undefined) })
const D = [
  ['D1 规划者(无标记) → 非执行者', plannerAgent(), registry(new Set(['p1'])), false],
  ['D2 子代理+父存活 → 执行者', childAgent('p1'), registry(new Set(['p1'])), true],
  ['D3 子代理+父不在 → 恢复为根', childAgent('p1'), registry(new Set([])), false],
  ['D4 缺 parentSession → 偏安全豁免', { session: { header: { origin: 'subagent', delegationDepth: 1 }, snapshotEvents: () => [] } }, registry(new Set([])), true],
]
for (const [name, agent, agents, expected] of D) {
  check(name, isSubagentChild(agent) && isLiveDelegation(agent, agents), expected)
}

// ── E 系列:用量会话角色判定 resolvedSessionFactsOf（0.3.0 判据：isChild = delegationDepth>0 或 origin=subagent）──
// 该函数（lib/host/usage-log.js）此前零测试覆盖；D 系列测的是 isSubagentChild/isLiveDelegation，两者无关，D 系列原样不动。
// facts 形状 = sessionFactsOf 的输出（hasExplicitDepth 表示 header 是否显式给了 delegationDepth）；lineage 缺省即「无深度」。
const { resolvedSessionFactsOf, USAGE_ROLE } = await import('../../lib/host/usage-log.js')
const eFacts = (overrides) => Object.assign({
  sessionId: 'e-session',
  cwd: '',
  createdAt: null,
  parentSessionId: '',
  delegationDepth: 0,
  hasExplicitDepth: false,
  agentPreset: '',
  origin: '',
  isChild: false,
  role: USAGE_ROLE.MAIN,
}, overrides)
const eSubagent = resolvedSessionFactsOf(eFacts({ origin: 'subagent', delegationDepth: 1, hasExplicitDepth: true, parentSessionId: 'p1' }), '', undefined)
checkTrue('E1 origin=subagent + delegationDepth=1 → isChild=true', eSubagent.isChild === true)
const eSide = resolvedSessionFactsOf(eFacts({ origin: 'side', parentSessionId: 'p1' }), '', undefined)
checkTrue('E2 origin=side + 有 parentSessionId + 无 delegationDepth → isChild=false 且 role 为主会话', eSide.isChild === false && eSide.role === USAGE_ROLE.MAIN && eSide.parentSessionId === 'p1')
const eRewind = resolvedSessionFactsOf(eFacts({ origin: 'rewind' }), '', undefined)
checkTrue('E3 origin=rewind + 无 delegationDepth → isChild=false', eRewind.isChild === false && eRewind.role === USAGE_ROLE.MAIN)
const eDepthOnly = resolvedSessionFactsOf(eFacts({ delegationDepth: 2, hasExplicitDepth: true }), '', undefined)
checkTrue('E4 无 origin 但 delegationDepth=2 → isChild=true', eDepthOnly.isChild === true)


// ── AR 系列:createAgentRuntime 角色判定、快照和工具 schema ─────────────────
const runtimeDescriptor = { type: 'subagent/descriptor', data: { mode: 'continuable' } }
const arAgent = ({ id, child = false, parentSession = '', preset = '', depth = 0, events = [] }) => {
  const header = { id }
  if (child) Object.assign(header, { origin: 'subagent', delegationDepth: depth, parentSession })
  if (typeof preset === 'string') header.agentPreset = preset
  return { session: { header, snapshotEvents: () => events, append: (...args) => args }, ctx: undefined }
}
const arMain = arAgent({ id: 'ar-main', preset: '' })
const arRoleCases = [
  { label: 'main', agent: arMain },
  { label: 'planner', agent: arAgent({ id: 'ar-planner', child: true, parentSession: 'ar-main', preset: 'extra-plan-planner', depth: 1 }) },
  { label: 'prober', agent: arAgent({ id: 'ar-prober', child: true, parentSession: 'ar-main', preset: 'extra-plan-prober', depth: 1 }) },
  { label: 'executor', agent: arAgent({ id: 'ar-executor', child: true, parentSession: 'ar-main', preset: 'extra-plan-executor', depth: 1 }) },
  { label: 'reviewer', agent: arAgent({ id: 'ar-reviewer', child: true, parentSession: 'ar-main', preset: 'extra-plan-reviewer', depth: 1 }) },
  { label: 'unknown-child', agent: arAgent({ id: 'ar-unknown', child: true, parentSession: 'ar-main', preset: 'extra-plan-unknown', depth: 1 }) },
]
const arRegistry = new Map([['ar-main', arMain]])
const arRuntime = agentRuntime.createAgentRuntime({ getAgents: () => ({ get: (id) => arRegistry.get(id) }), warn: () => {} })
for (const item of arRoleCases) {
  check('AR-' + item.label + ' planner 身份只由精确 preset 判定', arRuntime.isPlannerChild(item.agent, []), item.label === 'planner')
}
let explicitSnapshotCalls = 0
const explicitSnapshotAgent = arAgent({ id: 'ar-explicit', child: true, parentSession: 'ar-main', preset: 'extra-plan-planner', depth: 1, events: [runtimeDescriptor] })
explicitSnapshotAgent.session.snapshotEvents = () => { explicitSnapshotCalls += 1; return [runtimeDescriptor] }
arRuntime.isPlannerChild(explicitSnapshotAgent, [runtimeDescriptor])
arRuntime.isChild(explicitSnapshotAgent, [runtimeDescriptor])
check('AR-snapshot 显式 events 复用且不读取 session.snapshotEvents', explicitSnapshotCalls, 0)
check('AR-tools 缺失 agent/ctx/tools/schema 降级为 undefined', arRuntime.toolSchemasOf(undefined) === undefined && arRuntime.toolSchemasOf({}) === undefined && arRuntime.toolSchemasOf({ ctx: { get: () => ({}) } }) === undefined, true)
let schemaCalls = 0
const runtimeSchemaAgent = { ctx: { get: (name) => name === 'tools' ? { registrations: { getAll: () => { schemaCalls += 1; return [{ name: 'read' }] } } } : undefined } }
check('AR-tools 成功返回数组且不缓存', JSON.stringify(arRuntime.toolSchemasOf(runtimeSchemaAgent)), JSON.stringify([{ name: 'read' }]))
arRuntime.toolSchemasOf(runtimeSchemaAgent)
check('AR-tools 每次重新读取 schemas', schemaCalls, 2)

// ── 宿主 mode：独立四角色 oracle 与本 Session 五种代表场景（mock） ─────────
const CHILD_MODE_ORACLE = Object.freeze([
  Object.freeze({ role: 'planner', preset: 'extra-plan-planner', mode: 'read-only' }),
  Object.freeze({ role: 'prober', preset: 'extra-plan-prober', mode: 'read-only' }),
  Object.freeze({ role: 'executor', preset: 'extra-plan-executor', mode: 'workspace-write' }),
  Object.freeze({ role: 'reviewer', preset: 'extra-plan-reviewer', mode: 'workspace-write' }),
])
const MODE_SCENARIOS = [
  { parentMode: 'read-only', defaultMode: 'read-only', overrideSpec: { label: 'missing', value: undefined } },
  { parentMode: 'workspace-write', defaultMode: 'read-only', overrideSpec: { label: 'missing', value: undefined } },
  { parentMode: 'read-only', defaultMode: 'workspace-write', overrideSpec: { label: 'missing', value: undefined } },
  { parentMode: 'read-only', defaultMode: 'read-only', overrideSpec: { label: 'read-only', value: 'read-only' } },
  { parentMode: 'read-only', defaultMode: 'read-only', overrideSpec: { label: 'workspace-write', value: 'workspace-write' } },
]
const setModeSpy = (session, snapshot) => {
  session.append = (channel, payload) => {
    snapshot.push([channel, payload])
    session.currentMode = payload !== null && typeof payload === 'object' ? payload.mode : undefined
  }
}
const modeMatrixEvidence = []
for (const role of CHILD_MODE_ORACLE) {
  for (const { parentMode, defaultMode, overrideSpec } of MODE_SCENARIOS) {
    const index = modeMatrixEvidence.length + 1
    const parent = arAgent({ id: 'mode-parent-' + String(index), preset: '' })
    parent.session.currentMode = parentMode
    const child = arAgent({
      id: 'mode-child-' + String(index),
      child: true,
      parentSession: parent.session.header.id,
      preset: role.preset,
      depth: 1,
    })
    const childSession = child.session
    childSession.currentMode = overrideSpec.value
    const snapshot = []
    setModeSpy(childSession, snapshot)
    let overrideCalls = 0
    const modeAgents = new Map([
      [parent.session.header.id, parent],
      [childSession.header.id, child],
    ])
    const runtime = agentRuntime.createAgentRuntime({
      getAgents: () => ({ get: (id) => modeAgents.get(id) }),
      sandboxPolicy: {
        parentMode,
        defaultMode,
        overrideOf: (session) => {
          overrideCalls += 1
          return session.currentMode
        },
      },
      warn: () => {},
    })
    const runBaseline = () => runtime.childBaseline(child, [])
    const firstBefore = snapshot.length
    const firstChild = runBaseline()
    const firstCount = snapshot.length - firstBefore
    const repeatBefore = snapshot.length
    const repeatChild = runBaseline()
    const repeatCount = snapshot.length - repeatBefore
    const driftMode = role.mode === 'read-only' ? 'workspace-write' : 'read-only'
    childSession.currentMode = driftMode
    const driftBefore = snapshot.length
    const driftChild = runBaseline()
    const driftRepairCount = snapshot.length - driftBefore
    const afterRepairBefore = snapshot.length
    const afterRepairChild = runBaseline()
    const afterRepairCount = snapshot.length - afterRepairBefore
    const expectedFirstCount = overrideSpec.value === role.mode ? 0 : 1
    const expectedSnapshot = Array.from({ length: expectedFirstCount + 1 }, () => ['sandbox/mode', { mode: role.mode, source: 'delegation' }])
    const evidence = {
      input: {
        role: role.role,
        preset: role.preset,
        parentMode,
        defaultMode,
        childOverride: overrideSpec.label,
        initialSessionMode: overrideSpec.value === undefined ? null : overrideSpec.value,
      },
      target: role.mode,
      counts: {
        first: firstCount,
        repeat: repeatCount,
        driftRepair: driftRepairCount,
        afterRepair: afterRepairCount,
        overrideCalls,
      },
      snapshot,
    }
    modeMatrixEvidence.push(evidence)
    if (output.mode === 'full') console.log('MOCK AR-mode grid ' + JSON.stringify(evidence))
    checkTrue(
      'AR-mode 代表场景 #' + String(index) + ' 本Session目标/幂等/漂移/source正确',
      firstChild === true &&
        repeatChild === true &&
        driftChild === true &&
        afterRepairChild === true &&
        firstCount === expectedFirstCount &&
        repeatCount === 0 &&
        driftRepairCount === 1 &&
        afterRepairCount === 0 &&
        overrideCalls === 4 &&
        childSession.currentMode === role.mode &&
        isDeepStrictEqual(snapshot, expectedSnapshot),
    )
  }
}
checkTrue(
  'AR-mode 目标只随独立四角色oracle变化，不随父/default变化',
  modeMatrixEvidence.every((evidence) => {
    const role = CHILD_MODE_ORACLE.find((item) => item.role === evidence.input.role)
    return role !== undefined && evidence.target === role.mode
  }),
)

const noServiceEvidence = []
for (const role of CHILD_MODE_ORACLE) {
  const parent = arAgent({ id: 'mode-noservice-parent-' + role.role, preset: '' })
  const child = arAgent({ id: 'mode-noservice-' + role.role, child: true, parentSession: parent.session.header.id, preset: role.preset, depth: 1 })
  const snapshot = []
  setModeSpy(child.session, snapshot)
  const registry = new Map([[parent.session.header.id, parent], [child.session.header.id, child]])
  const runtime = agentRuntime.createAgentRuntime({
    getAgents: () => ({ get: (id) => registry.get(id) }),
    warn: () => {},
  })
  const childResult = runtime.childBaseline(child, [])
  const evidence = {
    input: { role: role.role, service: 'missing' },
    target: role.mode,
    counts: { append: snapshot.length },
    snapshot,
  }
  noServiceEvidence.push(evidence)
  const failuresBefore = fail
  checkTrue(
    'AR-mode 无service仍绑定 ' + role.role,
    childResult === true &&
      isDeepStrictEqual(snapshot, [['sandbox/mode', { mode: role.mode, source: 'delegation' }]]),
  )
  if (output.mode === 'full' || fail > failuresBefore) console.log('MOCK AR-mode no-service ' + JSON.stringify(evidence))
}

const runModeRejectCase = (label, agent, registry, expectedChild, expectedRole, expectedWarnings) => {
  const snapshot = []
  setModeSpy(agent.session, snapshot)
  const warnings = []
  let overrideCalls = 0
  const runtime = agentRuntime.createAgentRuntime({
    getAgents: () => ({ get: (id) => registry.get(id) }),
    sandboxPolicy: {
      defaultMode: 'workspace-write',
      overrideOf: (session) => {
        overrideCalls += 1
        return session.currentMode
      },
    },
    warn: (message) => warnings.push(message),
  })
  const first = runtime.childBaseline(agent, [])
  const second = runtime.childBaseline(agent, [])
  const headerPreset = agent.session.header.agentPreset
  const evidence = {
    input: { case: label, preset: headerPreset === undefined ? null : headerPreset },
    target: null,
    counts: { firstChild: first, secondChild: second, overrideCalls, warnings: warnings.length },
    snapshot,
  }
  const failuresBefore = fail
  checkTrue(
    'AR-mode ' + label + ' 不写入且次数/child/warn保持',
    first === expectedChild &&
      second === expectedChild &&
      overrideCalls === 0 &&
      snapshot.length === 0 &&
      warnings.length === expectedWarnings,
  )
  if (output.mode === 'full' || fail > failuresBefore) console.log('MOCK AR-mode reject ' + JSON.stringify(evidence))
}

const modeMain = arAgent({ id: 'mode-reject-main', preset: 'extra-plan-executor' })
runModeRejectCase('main', modeMain, new Map([[modeMain.session.header.id, modeMain]]), false, 'main', 0)
const modeBroken = arAgent({ id: 'mode-reject-broken', child: true, parentSession: 'mode-reject-missing-parent', preset: 'extra-plan-executor', depth: 1 })
runModeRejectCase('broken-chain', modeBroken, new Map(), false, 'executor', 1)
const modeUnknownParent = arAgent({ id: 'mode-reject-unknown-parent', preset: '' })
const modeUnknown = arAgent({ id: 'mode-reject-unknown', child: true, parentSession: modeUnknownParent.session.header.id, preset: 'extra-plan-unknown', depth: 1 })
runModeRejectCase('unknown', modeUnknown, new Map([[modeUnknownParent.session.header.id, modeUnknownParent], [modeUnknown.session.header.id, modeUnknown]]), true, 'child', 0)
const modeMissingParent = arAgent({ id: 'mode-reject-missing-preset-parent', preset: '' })
const modeMissing = arAgent({ id: 'mode-reject-missing-preset', child: true, parentSession: modeMissingParent.session.header.id, preset: '', depth: 1 })
delete modeMissing.session.header.agentPreset
runModeRejectCase('missing-preset', modeMissing, new Map([[modeMissingParent.session.header.id, modeMissingParent], [modeMissing.session.header.id, modeMissing]]), true, 'child', 0)
const modeNonStringParent = arAgent({ id: 'mode-reject-non-string-parent', preset: '' })
const modeNonString = arAgent({ id: 'mode-reject-non-string', child: true, parentSession: modeNonStringParent.session.header.id, preset: '', depth: 1 })
modeNonString.session.header.agentPreset = 42
runModeRejectCase('non-string-preset', modeNonString, new Map([[modeNonStringParent.session.header.id, modeNonStringParent], [modeNonString.session.header.id, modeNonString]]), true, 'child', 0)
const modePrototypeParent = arAgent({ id: 'mode-reject-prototype-parent', preset: '' })
const modePrototype = arAgent({ id: 'mode-reject-prototype', child: true, parentSession: modePrototypeParent.session.header.id, preset: '', depth: 1 })
modePrototype.session.header.agentPreset = 'toString'
runModeRejectCase('prototype-preset', modePrototype, new Map([[modePrototypeParent.session.header.id, modePrototypeParent], [modePrototype.session.header.id, modePrototype]]), true, 'child', 0)

const modeIsolationMain = arAgent({ id: 'mode-isolation-main', preset: '' })
const modeIsolationExecutor = arAgent({ id: 'mode-isolation-executor', child: true, parentSession: modeIsolationMain.session.header.id, preset: 'extra-plan-executor', depth: 1 })
const modeIsolationPlanner = arAgent({ id: 'mode-isolation-planner', child: true, parentSession: modeIsolationMain.session.header.id, preset: 'extra-plan-planner', depth: 1 })
modeIsolationMain.session.currentMode = 'read-only'
modeIsolationExecutor.session.currentMode = 'read-only'
modeIsolationPlanner.session.currentMode = 'workspace-write'
const modeIsolationMainSnapshot = []
const modeIsolationExecutorSnapshot = []
const modeIsolationPlannerSnapshot = []
setModeSpy(modeIsolationMain.session, modeIsolationMainSnapshot)
setModeSpy(modeIsolationExecutor.session, modeIsolationExecutorSnapshot)
setModeSpy(modeIsolationPlanner.session, modeIsolationPlannerSnapshot)
const modeIsolationRegistry = new Map([
  [modeIsolationMain.session.header.id, modeIsolationMain],
  [modeIsolationExecutor.session.header.id, modeIsolationExecutor],
  [modeIsolationPlanner.session.header.id, modeIsolationPlanner],
])
const modeIsolationWarningsA = []
const modeIsolationWarningsB = []
let modeIsolationOverrideCallsA = 0
let modeIsolationOverrideCallsB = 0
const modeRuntimeA = agentRuntime.createAgentRuntime({
  getAgents: () => ({ get: (id) => modeIsolationRegistry.get(id) }),
  sandboxPolicy: {
    defaultMode: 'read-only',
    overrideOf: (session) => {
      modeIsolationOverrideCallsA += 1
      return session.currentMode
    },
  },
  warn: (message) => modeIsolationWarningsA.push(message),
})
const modeRuntimeB = agentRuntime.createAgentRuntime({
  getAgents: () => ({ get: (id) => modeIsolationRegistry.get(id) }),
  sandboxPolicy: {
    defaultMode: 'workspace-write',
    overrideOf: (session) => {
      modeIsolationOverrideCallsB += 1
      return session.currentMode
    },
  },
  warn: (message) => modeIsolationWarningsB.push(message),
})
const isolationExecutorFirst = modeRuntimeA.childBaseline(modeIsolationExecutor, [])
modeIsolationMain.session.currentMode = 'workspace-write'
const isolationPlannerFirst = modeRuntimeB.childBaseline(modeIsolationPlanner, [])
modeIsolationMain.session.currentMode = 'read-only'
const isolationExecutorRepeat = modeRuntimeA.childBaseline(modeIsolationExecutor, [])
const isolationPlannerRepeat = modeRuntimeB.childBaseline(modeIsolationPlanner, [])
const isolationMainA = modeRuntimeA.childBaseline(modeIsolationMain, [])
const isolationMainB = modeRuntimeB.childBaseline(modeIsolationMain, [])
const modeIsolationEvidence = {
  input: {
    firstParentMode: 'read-only',
    changedParentMode: 'workspace-write',
    finalParentMode: modeIsolationMain.session.currentMode,
    siblings: ['executor', 'planner'],
  },
  target: { executor: 'workspace-write', planner: 'read-only' },
  counts: {
    executorFirst: isolationExecutorFirst,
    plannerFirst: isolationPlannerFirst,
    executorRepeat: isolationExecutorRepeat,
    plannerRepeat: isolationPlannerRepeat,
    runtimeAOverrideCalls: modeIsolationOverrideCallsA,
    runtimeBOverrideCalls: modeIsolationOverrideCallsB,
  },
  snapshot: {
    main: modeIsolationMainSnapshot,
    executor: modeIsolationExecutorSnapshot,
    planner: modeIsolationPlannerSnapshot,
  },
}
console.log('MOCK AR-mode isolation ' + JSON.stringify(modeIsolationEvidence))
checkTrue(
  'AR-mode 主/兄弟完整状态事件且父mode变化不选目标',
  isolationExecutorFirst === true &&
    isolationPlannerFirst === true &&
    isolationExecutorRepeat === true &&
    isolationPlannerRepeat === true &&
    isolationMainA === false &&
    isolationMainB === false &&
    modeIsolationOverrideCallsA === 2 &&
    modeIsolationOverrideCallsB === 2 &&
    modeIsolationMain.session.currentMode === 'read-only' &&
    modeIsolationExecutor.session.currentMode === 'workspace-write' &&
    modeIsolationPlanner.session.currentMode === 'read-only' &&
    isDeepStrictEqual(modeIsolationMainSnapshot, []) &&
    isDeepStrictEqual(modeIsolationExecutorSnapshot, [['sandbox/mode', { mode: 'workspace-write', source: 'delegation' }]]) &&
    isDeepStrictEqual(modeIsolationPlannerSnapshot, [['sandbox/mode', { mode: 'read-only', source: 'delegation' }]]) &&
    modeIsolationWarningsA.length === 0 &&
    modeIsolationWarningsB.length === 0,
)

{
  const g4LogRetention = await import('../../lib/log-retention.js')
  const g4AnchoredName = 'extra-plan-anchored.jsonl'
  const g4LedgerName = 'extra-plan-usage-ledger.jsonl'
  const g4RowsText = (...rows) => rows.join('\n') + '\n'
  const g4LinesOf = (text) => {
    if (String(text) === '') return []
    const lines = String(text).split(/\r?\n/)
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    return lines
  }
  const g4ParsedTs = (line) => {
    const text = typeof line === 'string' ? line.trim() : ''
    if (text === '') return null
    let row
    try { row = JSON.parse(text) } catch { return null }
    if (row === null || typeof row !== 'object') return null
    if (typeof row.ts !== 'string') return null
    const value = Date.parse(row.ts)
    return Number.isNaN(value) ? null : value
  }
  const g4CutoffFor = (now) => (Math.floor((now + 28800000) / 86400000) - 1) * 86400000 - 28800000
  const g4ExpectedFor = (name, text, now) => {
    if (!name.endsWith('.jsonl') || name === g4LedgerName) return { text, removedRows: 0, scanned: false }
    const cutoff = g4CutoffFor(now)
    const lines = g4LinesOf(text)
    if (lines.length === 0) return { text, removedRows: 0, scanned: true }
    let boundary = null
    for (let index = 0; index < lines.length; index += 1) {
      const ts = g4ParsedTs(lines[index])
      if (ts !== null && ts >= cutoff && ts <= now) {
        boundary = index
        break
      }
    }
    const skipCount = boundary === null ? lines.length : boundary
    const kept = lines.slice(skipCount)
    return { text: kept.length === 0 ? '' : kept.join('\n') + '\n', removedRows: skipCount, scanned: true }
  }
  const g4CaptureFile = (target) => {
    if (!existsSync(target)) return { exists: false, bytes: null, text: null, mtimeMs: null }
    const bytes = readFileSync(target)
    return { exists: true, bytes, text: bytes.toString('utf8'), mtimeMs: statSync(target).mtimeMs }
  }
  const g4ObserveFixtureWrites = async (directory) => {
    const fsModule = await import('node:fs')
    const { syncBuiltinESMExports } = await import('node:module')
    const pathModule = await import('node:path')
    const fsDefault = fsModule.default
    const pathApi = pathModule.default || pathModule
    const root = pathApi.resolve(directory)
    const records = {
      createWriteStream: [],
      renameSync: [],
      unlinkSync: [],
      writeFileSync: [],
      appendFileSync: [],
      mkdirSync: [],
      openSync: []
    }
    const watched = Object.keys(records)
    const originals = new Map()
    const isInside = (value) => {
      if (typeof value !== 'string') return false
      const relative = pathApi.relative(root, pathApi.resolve(value))
      return relative === '' || (relative !== '..' && !relative.startsWith('..' + pathApi.sep) && !pathApi.isAbsolute(relative))
    }
    const restore = () => {
      for (const [name, original] of originals) fsDefault[name] = original
      syncBuiltinESMExports()
    }
    try {
      for (const name of watched) {
        const original = fsDefault[name]
        originals.set(name, original)
        fsDefault[name] = function (...args) {
          const inside = name === 'renameSync'
            ? isInside(args[0]) || isInside(args[1])
            : isInside(args[0])
          if (inside) records[name].push(args)
          return original.apply(this, args)
        }
      }
      syncBuiltinESMExports()
      return { records, restore }
    } catch (error) {
      restore()
      throw error
    }
  }
  const g4RunCase = async ({ label, now, files, observeWrites = false }) => {
    const fixture = makeFixtureDir({ label })
    try {
      const directory = join(fixture.home, 'logs', 'dsh-extra-plan')
      mkdirSync(directory, { recursive: true })
      const pathContext = createPathContext({ workspaceRoot: fixture.root, hostDataRoot: fixture.home })
      const before = new Map()
      const expected = new Map()
      for (const [name, text] of Object.entries(files)) {
        const target = join(directory, name)
        writeFileSync(target, text, 'utf8')
        before.set(name, g4CaptureFile(target))
        expected.set(name, g4ExpectedFor(name, text, now))
      }
      const options = { now }
      const writeObserver = observeWrites ? await g4ObserveFixtureWrites(directory) : null
      let result
      try {
        result = await g4LogRetention.pruneDiagnosticLogs(pathContext, options)
      } finally {
        if (writeObserver !== null) writeObserver.restore()
      }
      const after = new Map()
      for (const name of Object.keys(files)) after.set(name, g4CaptureFile(join(directory, name)))
      const residuals = readdirSync(directory).filter((name) => name.includes('.prune-tmp-')).sort()
      return { result, before, expected, after, residuals, writeObservation: writeObserver === null ? null : writeObserver.records }
    } finally {
      fixture.cleanup()
    }
  }
  const g4StableNames = (outcome, names) => names.every((name) => {
    const before = outcome.before.get(name)
    const after = outcome.after.get(name)
    return before !== undefined && after !== undefined && before.exists && after.exists && before.bytes.equals(after.bytes) && before.mtimeMs === after.mtimeMs
  })
  const g4CheckCase = (label, outcome) => {
    const expectedEntries = [...outcome.expected.entries()]
    const scannedEntries = expectedEntries.filter(([, item]) => item.scanned)
    const expectedPruned = scannedEntries.filter(([, item]) => item.removedRows > 0).length
    const expectedRemovedRows = scannedEntries.reduce((total, [, item]) => total + item.removedRows, 0)
    checkTrue(label + ' 返回状态/扫描/清理计数符合独立expected', outcome.result.status === (expectedPruned > 0 ? 'pruned' : 'up-to-date') && outcome.result.scanned === scannedEntries.length && outcome.result.pruned === expectedPruned && outcome.result.removedRows === expectedRemovedRows)
    checkTrue(label + ' 每个文件内容符合独立expected', expectedEntries.every(([name, item]) => {
      const actual = outcome.after.get(name)
      return actual !== undefined && actual.exists && actual.text === item.text
    }))
    checkTrue(label + ' 无prune临时残留', outcome.residuals.length === 0)
  }

  const g4MatrixNow = Date.parse('2026-11-16T01:00:00.000Z')
  const g4Matrix = await g4RunCase({
    label: 'g4-diagnostic-matrix',
    now: g4MatrixNow,
    files: {
      [g4AnchoredName]: g4RowsText(
        JSON.stringify({ id: 'future', ts: '2026-11-16T01:00:00.001Z' }),
        '',
        '{bad-json',
        JSON.stringify({ id: 'missing-ts' }),
        JSON.stringify({ id: 'invalid-ts', ts: 'not-a-date' }),
        JSON.stringify({ id: 'keep-yesterday-midnight', ts: '2026-11-15T00:00:00+08:00' }),
        JSON.stringify({ id: 'delete-before-1ms', ts: '2026-11-14T15:59:59.999Z' }),
        JSON.stringify({ id: 'keep-cutoff', ts: '2026-11-14T16:00:00.000Z' }),
        JSON.stringify({ id: 'keep-today', ts: '2026-11-16T00:00:00.000Z' })
      ),
      'extra-plan-agent-errors.jsonl': g4RowsText(
        JSON.stringify({ id: 'agent-delete', ts: '2026-11-14T15:59:59.999Z' }),
        JSON.stringify({ id: 'agent-keep-boundary', ts: '2026-11-14T16:00:00.000Z' }),
        JSON.stringify({ id: 'agent-future', ts: '2026-11-17T00:00:00.000Z' }),
        '',
        '{bad-agent-json',
        JSON.stringify({ id: 'agent-no-ts' })
      ),
      'extra-plan-request-errors.jsonl': g4RowsText(
        JSON.stringify({ id: 'request-delete', ts: '2026-11-14T15:59:59.999Z' }),
        JSON.stringify({ id: 'request-keep-boundary', ts: '2026-11-14T16:00:00.000Z' })
      ),
      'extra-plan-usage-errors.jsonl': g4RowsText(
        JSON.stringify({ id: 'usage-delete', ts: '2026-11-14T15:59:59.999Z' }),
        JSON.stringify({ id: 'usage-keep-boundary', ts: '2026-11-14T16:00:00.000Z' })
      ),
      'extra-plan-anchored-copy.jsonl': g4RowsText(
        JSON.stringify({ id: 'similar-delete', ts: '2026-11-14T15:59:59.998Z' }),
        JSON.stringify({ id: 'similar-keep', ts: '2026-11-14T16:00:00.000Z' })
      ),
      'extra-plan-no-expiry.jsonl': g4RowsText(
        JSON.stringify({ id: 'no-expiry-future', ts: '2026-11-17T00:00:00.000Z' }),
        '',
        '{bad-no-expiry-json',
        JSON.stringify({ id: 'no-expiry-no-ts' })
      ),
      [g4LedgerName]: g4RowsText(JSON.stringify({ id: 'ledger-old', ts: '2000-01-01T00:00:00.000Z' })),
      'extra-plan-anchored.jsonl.bak': 'non-jsonl old bytes\n'
    }
  })
  g4CheckCase('G4 精确anchored/北京时间跨日/坏行与统一诊断矩阵', g4Matrix)
  checkTrue('G4 ledger原bytes/mtime不变', g4StableNames(g4Matrix, [g4LedgerName]))
  checkTrue('G4 无过期诊断全前缀候选随前缀清空', g4Matrix.after.get('extra-plan-no-expiry.jsonl').text === '')
  checkTrue('G4 相似非精确文件名同规则', g4Matrix.after.get('extra-plan-anchored-copy.jsonl').text.includes('similar-keep') && !g4Matrix.after.get('extra-plan-anchored-copy.jsonl').text.includes('similar-delete'))

  const g4BeforeBeijingMidnight = await g4RunCase({
    label: 'g4-before-beijing-midnight',
    now: Date.parse('2026-11-15T15:59:59.999Z'),
    files: {
      [g4AnchoredName]: g4RowsText(
        JSON.stringify({ id: 'midnight-before-delete', ts: '2026-11-13T15:59:59.999Z' }),
        JSON.stringify({ id: 'midnight-before-keep', ts: '2026-11-13T16:00:00.000Z' }),
        JSON.stringify({ id: 'midnight-before-cross-date', ts: '2026-11-14T15:59:59.999Z' }),
        JSON.stringify({ id: 'midnight-before-now', ts: '2026-11-15T15:59:59.999Z' })
      )
    }
  })
  g4CheckCase('G4 北京午夜前now昨日零点边界（UTC/北京同日）', g4BeforeBeijingMidnight)
  checkTrue('G4 北京午夜前真实边界行集合', g4BeforeBeijingMidnight.after.get(g4AnchoredName).text.includes('midnight-before-keep') && g4BeforeBeijingMidnight.after.get(g4AnchoredName).text.includes('midnight-before-cross-date') && g4BeforeBeijingMidnight.after.get(g4AnchoredName).text.includes('midnight-before-now') && !g4BeforeBeijingMidnight.after.get(g4AnchoredName).text.includes('midnight-before-delete'))

  const g4AfterBeijingMidnight = await g4RunCase({
    label: 'g4-after-beijing-midnight',
    now: Date.parse('2026-11-15T16:00:00.000Z'),
    files: {
      [g4AnchoredName]: g4RowsText(
        JSON.stringify({ id: 'midnight-after-delete', ts: '2026-11-14T15:59:59.999Z' }),
        JSON.stringify({ id: 'midnight-after-keep', ts: '2026-11-14T16:00:00.000Z' }),
        JSON.stringify({ id: 'midnight-after-future', ts: '2026-11-16T00:00:00.000Z' })
      )
    }
  })
  g4CheckCase('G4 北京午夜后now自然日边界并击穿UTC日期算法', g4AfterBeijingMidnight)
  checkTrue('G4 北京午夜后真实边界行集合击穿UTC日期算法', g4AfterBeijingMidnight.after.get(g4AnchoredName).text.includes('midnight-after-keep') && g4AfterBeijingMidnight.after.get(g4AnchoredName).text.includes('midnight-after-future') && !g4AfterBeijingMidnight.after.get(g4AnchoredName).text.includes('midnight-after-delete'))

  const g4MonthUtcPrevious = await g4RunCase({
    label: 'g4-month-utc-previous-day',
    now: Date.parse('2026-11-30T16:00:00.000Z'),
    files: {
      [g4AnchoredName]: g4RowsText(
        JSON.stringify({ id: 'month-utc-previous-delete', ts: '2026-11-29T15:59:59.999Z' }),
        JSON.stringify({ id: 'month-utc-previous-keep', ts: '2026-11-29T16:00:00.000Z' }),
        JSON.stringify({ id: 'month-beijing-december', ts: '2026-11-30T16:00:00.000Z' })
      )
    }
  })
  g4CheckCase('G4 北京月界且UTC仍前一天', g4MonthUtcPrevious)
  checkTrue('G4 北京月界真实行集合击穿UTC日期算法', g4MonthUtcPrevious.after.get(g4AnchoredName).text.includes('month-utc-previous-keep') && g4MonthUtcPrevious.after.get(g4AnchoredName).text.includes('month-beijing-december') && !g4MonthUtcPrevious.after.get(g4AnchoredName).text.includes('month-utc-previous-delete'))

  const g4YearUtcPrevious = await g4RunCase({
    label: 'g4-year-utc-previous-day',
    now: Date.parse('2026-12-31T16:00:00.000Z'),
    files: {
      [g4AnchoredName]: g4RowsText(
        JSON.stringify({ id: 'year-utc-previous-delete', ts: '2026-12-30T15:59:59.999Z' }),
        JSON.stringify({ id: 'year-utc-previous-keep', ts: '2026-12-30T16:00:00.000Z' }),
        JSON.stringify({ id: 'year-beijing-new-year', ts: '2026-12-31T16:00:00.000Z' })
      )
    }
  })
  g4CheckCase('G4 北京年界且UTC仍前一天', g4YearUtcPrevious)
  checkTrue('G4 北京年界真实行集合击穿UTC日期算法', g4YearUtcPrevious.after.get(g4AnchoredName).text.includes('year-utc-previous-keep') && g4YearUtcPrevious.after.get(g4AnchoredName).text.includes('year-beijing-new-year') && !g4YearUtcPrevious.after.get(g4AnchoredName).text.includes('year-utc-previous-delete'))

  const g4YearBoundary = await g4RunCase({
    label: 'g4-year-boundary',
    now: Date.parse('2027-01-01T00:30:00.000Z'),
    files: {
      [g4AnchoredName]: g4RowsText(
        JSON.stringify({ id: 'year-delete-before-1ms', ts: '2026-12-30T15:59:59.999Z' }),
        JSON.stringify({ id: 'year-keep-midnight', ts: '2026-12-30T16:00:00.000Z' }),
        JSON.stringify({ id: 'year-future', ts: '2027-01-01T00:30:00.000Z' })
      )
    }
  })
  g4CheckCase('G4 年界北京昨日零点与边界1ms', g4YearBoundary)

  const g4MonthBoundary = await g4RunCase({
    label: 'g4-month-boundary',
    now: Date.parse('2028-03-01T00:30:00.000Z'),
    files: {
      [g4AnchoredName]: g4RowsText(
        JSON.stringify({ id: 'month-delete-before-1ms', ts: '2028-02-28T15:59:59.999Z' }),
        JSON.stringify({ id: 'month-keep-midnight', ts: '2028-02-28T16:00:00.000Z' }),
        JSON.stringify({ id: 'month-future', ts: '2028-03-01T00:30:00.000Z' })
      )
    }
  })
  g4CheckCase('G4 月界/闰年北京昨日零点与边界1ms', g4MonthBoundary)

  const g4LargeLog = 'extra-plan-agent-errors.jsonl'
  const g4ReadFs = (await import('node:fs')).default
  const { syncBuiltinESMExports: syncG4ReadExports } = await import('node:module')
  const g4OpenRead = g4ReadFs.createReadStream
  const g4Reads = []
  let g4PrefixFirstValid
  try {
    g4ReadFs.createReadStream = function (file, ...args) {
      const stream = g4OpenRead.call(this, file, ...args)
      if (typeof file === 'string' && file.endsWith(g4LargeLog)) g4Reads.push(stream)
      return stream
    }
    syncG4ReadExports()
    g4PrefixFirstValid = await g4RunCase({
      label: 'g4-prefix-first-valid',
      now: g4MatrixNow,
      observeWrites: true,
      files: {
        [g4LargeLog]: g4RowsText(
          JSON.stringify({ id: 'prefix-first-valid-head', ts: '2026-11-16T01:00:00.000Z' }),
          JSON.stringify({ id: 'prefix-first-valid-expired', ts: '2026-11-14T00:59:59.999Z' }),
          JSON.stringify({ id: 'prefix-first-valid-tail', ts: '2026-11-15T00:00:00.000Z' }),
          ...Array(4096).fill(JSON.stringify({ id: 'repeat-tail', ts: '2026-11-14T00:00:00.000Z' }))
        ),
        [g4AnchoredName]: g4RowsText(
          JSON.stringify({ id: 'prefix-first-valid-anchored-head', ts: '2026-11-15T23:00:00.000Z' }),
          JSON.stringify({ id: 'prefix-first-valid-anchored-expired', ts: '2026-11-14T15:59:59.999Z' })
        )
      }
    })
  } finally {
    g4ReadFs.createReadStream = g4OpenRead
    syncG4ReadExports()
  }
  const g4ReadSize = g4PrefixFirstValid.before.get(g4LargeLog).bytes.length
  const g4FirstScan = g4Reads[0]
  checkTrue('G4 首行有效的大日志只读前段并关闭读流', g4Reads.length === 1 && g4FirstScan.closed && g4FirstScan.bytesRead > 0 && g4FirstScan.bytesRead < g4ReadSize)
  console.log('MARKER G4 prefix early stop ' + JSON.stringify({ bytesRead: g4FirstScan?.bytesRead, fileBytes: g4ReadSize, closed: g4FirstScan?.closed }))
  g4CheckCase('G4 前缀首行有效未过期零写整文件保留', g4PrefixFirstValid)
  checkTrue('G4 前缀首行有效写观测全0', g4PrefixFirstValid.writeObservation !== null && Object.values(g4PrefixFirstValid.writeObservation).every((calls) => calls.length === 0))
  checkTrue('G4 前缀首行有效后续过期行原样保留', g4PrefixFirstValid.after.get('extra-plan-agent-errors.jsonl').text.includes('prefix-first-valid-expired') && g4PrefixFirstValid.after.get(g4AnchoredName).text.includes('prefix-first-valid-anchored-expired'))
  checkTrue('G4 前缀首行有效status零写零清理', g4PrefixFirstValid.result.status === 'up-to-date' && g4PrefixFirstValid.result.pruned === 0 && g4PrefixFirstValid.result.removedRows === 0)

  const g4PrefixBadRows = await g4RunCase({
    label: 'g4-prefix-bad-rows',
    now: g4MatrixNow,
    files: {
      'extra-plan-agent-errors.jsonl': g4RowsText(
        '{bad-prefix-json',
        '',
        JSON.stringify({ id: 'prefix-bad-boundary', ts: '2026-11-15T00:00:00.000Z' }),
        '{bad-suffix-json',
        JSON.stringify({ id: 'prefix-bad-keep', ts: '2026-11-15T12:00:00.000Z' })
      )
    }
  })
  g4CheckCase('G4 前缀坏行随前缀删除分界后坏行保留', g4PrefixBadRows)
  checkTrue('G4 前缀坏行删除且分界后坏行保留', g4PrefixBadRows.after.get('extra-plan-agent-errors.jsonl').text.includes('prefix-bad-boundary') && g4PrefixBadRows.after.get('extra-plan-agent-errors.jsonl').text.includes('bad-suffix-json') && !g4PrefixBadRows.after.get('extra-plan-agent-errors.jsonl').text.includes('bad-prefix-json'))
  checkTrue('G4 前缀坏行计数恰为前缀两行', g4PrefixBadRows.result.removedRows === 2 && g4PrefixBadRows.result.pruned === 1)

  const g4PrefixAllBad = await g4RunCase({
    label: 'g4-prefix-all-bad',
    now: g4MatrixNow,
    files: {
      'extra-plan-agent-errors.jsonl': g4RowsText('{bad-all-agent-1', '{bad-all-agent-2', ''),
      [g4AnchoredName]: g4RowsText('{bad-all-anchored', JSON.stringify({ id: 'prefix-all-bad-anchored-no-ts' }))
    }
  })
  g4CheckCase('G4 全坏行文件清空为空文件', g4PrefixAllBad)
  checkTrue('G4 全坏行两文件均清空', g4PrefixAllBad.after.get('extra-plan-agent-errors.jsonl').text === '' && g4PrefixAllBad.after.get(g4AnchoredName).text === '')
  checkTrue('G4 全坏行计数等于全部行数', g4PrefixAllBad.result.removedRows === 5 && g4PrefixAllBad.result.pruned === 2)

  const g4PrefixFutureRows = await g4RunCase({
    label: 'g4-prefix-future-rows',
    now: g4MatrixNow,
    files: {
      'extra-plan-agent-errors.jsonl': g4RowsText(
        JSON.stringify({ id: 'future-mid-valid', ts: '2026-11-15T00:00:00.000Z' }),
        JSON.stringify({ id: 'future-mid-row', ts: '2026-11-17T00:00:00.000Z' }),
        JSON.stringify({ id: 'future-mid-keep', ts: '2026-11-15T12:00:00.000Z' })
      ),
      [g4AnchoredName]: g4RowsText(
        JSON.stringify({ id: 'future-head-row', ts: '2026-11-17T00:00:00.000Z' }),
        JSON.stringify({ id: 'future-head-boundary', ts: '2026-11-15T00:00:00.000Z' })
      )
    }
  })
  g4CheckCase('G4 未来行居中保留居首删除', g4PrefixFutureRows)
  checkTrue('G4 未来行居中随分界保留', g4PrefixFutureRows.after.get('extra-plan-agent-errors.jsonl').text.includes('future-mid-row') && g4PrefixFutureRows.after.get('extra-plan-agent-errors.jsonl').text.includes('future-mid-keep'))
  checkTrue('G4 未来行居首作前缀候选删除', !g4PrefixFutureRows.after.get(g4AnchoredName).text.includes('future-head-row') && g4PrefixFutureRows.after.get(g4AnchoredName).text.includes('future-head-boundary'))
  checkTrue('G4 未来行两路径计数符合前缀语义', g4PrefixFutureRows.result.removedRows === 1 && g4PrefixFutureRows.result.pruned === 1)

  const g4PrefixEmptyFile = await g4RunCase({
    label: 'g4-prefix-empty-file',
    now: g4MatrixNow,
    observeWrites: true,
    files: {
      'extra-plan-agent-errors.jsonl': '',
      [g4AnchoredName]: ''
    }
  })
  g4CheckCase('G4 空文件零写保持up-to-date', g4PrefixEmptyFile)
  checkTrue('G4 空文件写观测全0', g4PrefixEmptyFile.writeObservation !== null && Object.values(g4PrefixEmptyFile.writeObservation).every((calls) => calls.length === 0))
  checkTrue('G4 空文件status零写零清理', g4PrefixEmptyFile.result.status === 'up-to-date' && g4PrefixEmptyFile.result.pruned === 0 && g4PrefixEmptyFile.result.removedRows === 0)
  checkTrue('G4 空文件内容保持为空', g4PrefixEmptyFile.after.get('extra-plan-agent-errors.jsonl').text === '' && g4PrefixEmptyFile.after.get(g4AnchoredName).text === '')

  const g4AllExpired = await g4RunCase({
    label: 'g4-all-expired',
    now: g4MatrixNow,
    files: {
      [g4AnchoredName]: g4RowsText(
        JSON.stringify({ id: 'all-expired-anchored-a', ts: '2026-11-14T15:59:59.998Z' }),
        JSON.stringify({ id: 'all-expired-anchored-b', ts: '2026-11-14T15:59:59.999Z' })
      ),
      'extra-plan-agent-errors.jsonl': g4RowsText(JSON.stringify({ id: 'all-expired-other', ts: '2026-11-14T00:59:59.999Z' })),
      [g4LedgerName]: g4RowsText(JSON.stringify({ id: 'all-expired-ledger', ts: '2000-01-01T00:00:00.000Z' }))
    }
  })
  g4CheckCase('G4 全过期清空文件与临时残留', g4AllExpired)
  checkTrue('G4 全过期仅清理诊断且ledger不动', g4AllExpired.after.get(g4AnchoredName).text === '' && g4AllExpired.after.get('extra-plan-agent-errors.jsonl').text === '' && g4StableNames(g4AllExpired, [g4LedgerName]))

  const g4NoExpiry = await g4RunCase({
    label: 'g4-no-expiry',
    now: g4MatrixNow,
    observeWrites: true,
    files: {
      [g4AnchoredName]: g4RowsText(
        JSON.stringify({ id: 'no-expiry-anchored-boundary', ts: '2026-11-14T16:00:00.000Z' }),
        JSON.stringify({ id: 'no-expiry-anchored-future', ts: '2026-11-17T00:00:00.000Z' }),
        '',
        '{bad-no-expiry-anchored',
        JSON.stringify({ id: 'no-expiry-anchored-no-ts' })
      ),
      'extra-plan-agent-errors.jsonl': g4RowsText(
        JSON.stringify({ id: 'no-expiry-other-boundary', ts: '2026-11-14T16:00:00.000Z' }),
        JSON.stringify({ id: 'no-expiry-other-future', ts: '2026-11-17T00:00:00.000Z' }),
        '{bad-no-expiry-other'
      ),
      [g4LedgerName]: g4RowsText(JSON.stringify({ id: 'no-expiry-ledger', ts: '2000-01-01T00:00:00.000Z' }))
    }
  })
  g4CheckCase('G4 无过期零写/零临时文件', g4NoExpiry)
  checkTrue('G4 无过期真实prune调用期间写入/建临时调用为0', g4NoExpiry.writeObservation !== null && Object.values(g4NoExpiry.writeObservation).every((calls) => calls.length === 0))
  checkTrue('G4 无过期status与计数为up-to-date零清理', g4NoExpiry.result.status === 'up-to-date' && g4NoExpiry.result.pruned === 0 && g4NoExpiry.result.removedRows === 0)
  checkTrue('G4 无过期全部原文件bytes/mtime不变', g4StableNames(g4NoExpiry, [g4AnchoredName, 'extra-plan-agent-errors.jsonl', g4LedgerName]))

  const g4NoRootFixture = makeFixtureDir({ label: 'g4-no-host-root' })
  try {
    const beforeEntries = readdirSync(g4NoRootFixture.root).sort().join('\n')
    const result = await g4LogRetention.pruneDiagnosticLogs(createPathContext({ workspaceRoot: g4NoRootFixture.root }), { now: g4MatrixNow })
    const afterEntries = readdirSync(g4NoRootFixture.root).sort().join('\n')
    checkTrue('G4 无host根保持旧skipped返回且零改动', result.status === 'skipped' && result.reason === 'no-host-root' && beforeEntries === afterEntries)
  } finally {
    g4NoRootFixture.cleanup()
  }

  const g4MissingDirFixture = makeFixtureDir({ label: 'g4-missing-log-directory' })
  try {
    const beforeEntries = readdirSync(g4MissingDirFixture.home).sort().join('\n')
    const result = await g4LogRetention.pruneDiagnosticLogs(createPathContext({ workspaceRoot: g4MissingDirFixture.root, hostDataRoot: g4MissingDirFixture.home }), { now: g4MatrixNow })
    const afterEntries = readdirSync(g4MissingDirFixture.home).sort().join('\n')
    checkTrue('G4 缺诊断目录保持旧skipped返回且零改动', result.status === 'skipped' && result.reason === 'no-log-directory' && beforeEntries === afterEntries)
  } finally {
    g4MissingDirFixture.cleanup()
  }

  const g4TypeFixture = makeFixtureDir({ label: 'g4-log-directory-type-error' })
  try {
    const logsRoot = join(g4TypeFixture.home, 'logs')
    const directoryTarget = join(logsRoot, 'dsh-extra-plan')
    mkdirSync(logsRoot, { recursive: true })
    writeFileSync(directoryTarget, 'directory-type-sentinel\n', 'utf8')
    const beforeBytes = readFileSync(directoryTarget)
    const beforeMtimeMs = statSync(directoryTarget).mtimeMs
    let failure
    try {
      await g4LogRetention.pruneDiagnosticLogs(createPathContext({ workspaceRoot: g4TypeFixture.root, hostDataRoot: g4TypeFixture.home }), { now: g4MatrixNow })
    } catch (error) {
      failure = error
    }
    checkTrue('G4 诊断目录类型错误按旧合同抛TARGET_TYPE', failure !== undefined && failure.code === 'TARGET_TYPE')
    checkTrue('G4 目录类型错误原文件bytes/mtime与temp均不变', readFileSync(directoryTarget).equals(beforeBytes) && statSync(directoryTarget).mtimeMs === beforeMtimeMs && readdirSync(logsRoot).filter((name) => name.includes('.prune-tmp-')).length === 0)
  } finally {
    g4TypeFixture.cleanup()
  }

  const g4AuthFixture = makeFixtureDir({ label: 'g4-readonly-authorization' })
  try {
    const authDirectory = join(g4AuthFixture.home, 'logs', 'dsh-extra-plan')
    const authLog = join(authDirectory, 'extra-plan-agent-errors.jsonl')
    mkdirSync(authDirectory, { recursive: true })
    writeFileSync(authLog, g4RowsText(JSON.stringify({ id: 'auth-old', ts: '2000-01-01T00:00:00.000Z' })), 'utf8')
    const beforeBytes = readFileSync(authLog)
    const beforeMtimeMs = statSync(authLog).mtimeMs
    const beforeEntries = readdirSync(authDirectory).sort().join('\n')
    let failure
    try {
      await g4LogRetention.pruneDiagnosticLogs(createPathContext({
        workspaceRoot: g4AuthFixture.root,
        hostDataRoot: g4AuthFixture.home,
        hostCapabilities: {
          g4DiagnosticLogs: { path: authDirectory, type: 'directory', access: 'read', purpose: 'diagnostics' }
        }
      }), { now: g4MatrixNow })
    } catch (error) {
      failure = error
    }
    const afterEntries = readdirSync(authDirectory).sort().join('\n')
    checkTrue('G4 诊断Host只读授权错误按旧合同抛HOST_RESOURCE_READONLY', failure !== undefined && failure.code === 'HOST_RESOURCE_READONLY')
    checkTrue('G4 授权错误原文件bytes/mtime/目录与temp均不变', readFileSync(authLog).equals(beforeBytes) && statSync(authLog).mtimeMs === beforeMtimeMs && beforeEntries === afterEntries && !afterEntries.includes('.prune-tmp-'))
    const originalLstat = g4ReadFs.lstatSync
    let opened = 0
    let refused
    const context = createPathContext({ workspaceRoot: g4AuthFixture.root, hostDataRoot: g4AuthFixture.home })
    try {
      g4ReadFs.lstatSync = (target, ...args) => {
        if (target === authLog) throw Object.assign(new Error('fixture path probe denied'), { code: 'EACCES' })
        return originalLstat(target, ...args)
      }
      g4ReadFs.createReadStream = (target, ...args) => {
        if (target === authLog) opened += 1
        return g4OpenRead(target, ...args)
      }
      syncG4ReadExports()
      await g4LogRetention.pruneDiagnosticLogs(context, { now: g4MatrixNow })
    } catch (error) {
      refused = error
    } finally {
      g4ReadFs.lstatSync = originalLstat
      g4ReadFs.createReadStream = g4OpenRead
      syncG4ReadExports()
    }
    checkTrue('G4 单个诊断候选真实读路径探查失败：禁止开流和覆盖', refused?.code === 'PATH_PROBE_FAILED' && opened === 0 && readFileSync(authLog).equals(beforeBytes) && readdirSync(authDirectory).sort().join('\n') === beforeEntries)
  } finally {
    g4AuthFixture.cleanup()
  }

  const g4Prefix = Buffer.from('{"ts":"2026-11-14T00:00:00.000Z"}\n')
  const g4Kept = Buffer.from('{"ts":"2026-11-16T01:00:00.000Z","event":"保留"}\n')
  const g4PruneFixture = async (label, bytes, run) => {
    const fixture = makeFixtureDir({ label })
    const directory = join(fixture.home, 'logs', 'dsh-extra-plan')
    const log = join(directory, g4LargeLog)
    const execute = () => g4LogRetention.pruneDiagnosticLogs(
      createPathContext({ workspaceRoot: fixture.root, hostDataRoot: fixture.home }), { now: g4MatrixNow },
    )
    try {
      mkdirSync(directory, { recursive: true })
      writeFileSync(log, bytes)
      await run({ fixture, directory, log, execute })
    } finally {
      fixture.cleanup()
    }
  }
  const g4NoPruneTemp = (directory) => !readdirSync(directory).some((name) => name.includes('.prune-tmp-'))
  const g4OpenWrite = g4ReadFs.createWriteStream
  const g4ObservePruneStreams = async ({ log, execute }, onRead, onWrite) => {
    try {
      if (onRead) g4ReadFs.createReadStream = (file, opts) => file === log ? onRead(file, opts) : g4OpenRead(file, opts)
      if (onWrite) g4ReadFs.createWriteStream = (file, opts) => typeof file === 'string' && file.startsWith(log + '.prune-tmp-')
        ? onWrite(file, opts) : g4OpenWrite(file, opts)
      syncG4ReadExports()
      return await execute()
    } finally {
      g4ReadFs.createReadStream = g4OpenRead
      g4ReadFs.createWriteStream = g4OpenWrite
      syncG4ReadExports()
    }
  }
  const g4MixedHead = Buffer.from('x\r\n先删\r')
  const g4MixedTail = Buffer.concat([g4Kept.subarray(0, -1), Buffer.from('\r\n'), Buffer.from([255, 13, 10]), Buffer.from('末行无换行')])
  await g4PruneFixture('g4-byte-tail', Buffer.concat([g4MixedHead, g4MixedTail]), async (f) => {
    const opened = []
    const result = await g4ObservePruneStreams(f, (file, opts) => {
      const stream = g4OpenRead(file, { ...opts, highWaterMark: 2 })
      opened.push({ start: opts?.start, stream })
      return stream
    })
    const actual = readFileSync(f.log)
    console.log('MARKER G4 byte tail ' + JSON.stringify({ actual: actual.toString('hex'), expected: g4MixedTail.toString('hex'), starts: opened.map(r => r.start ?? null) }))
    checkTrue('G4 09-06 跨块换行、多字节、非法 UTF-8 与无末尾换行的尾部逐字节一致', actual.equals(g4MixedTail) && result.removedRows === 2 && g4NoPruneTemp(f.directory))
    checkTrue('G4 09-06 第二次读流从保留行字节位置开始且句柄已关闭', opened.length === 2 && opened[1].start === g4MixedHead.length && opened.every(r => r.stream.closed))
  })
  await g4PruneFixture('g4-byte-empty', Buffer.from('老\r\n\r坏'), async (f) => {
    const result = await f.execute()
    checkTrue('G4 混合换行的全坏行文件清空且正确计数', result.pruned === 1 && result.removedRows === 3 && readFileSync(f.log).length === 0 && g4NoPruneTemp(f.directory))
  })
  const g4OldLog = Buffer.concat([g4Prefix, g4Kept])
  const g4Appended = Buffer.from('{"ts":"2026-11-16T01:00:00.000Z","event":"just-appended"}\n')
  await g4PruneFixture('g4-after-eof-append', g4OldLog, async (f) => {
    let reads = 0
    let appended = false
    const result = await g4ObservePruneStreams(f, (file, opts) => {
      const stream = g4OpenRead(file, opts)
      if (++reads === 2) stream.once('end', () => {
        g4ReadFs.appendFileSync(f.log, g4Appended)
        appended = true
      })
      return stream
    })
    const unchangedPlusAppend = readFileSync(f.log).equals(Buffer.concat([g4OldLog, g4Appended]))
    console.log('MARKER G4 copy EOF append ' + JSON.stringify({ reads, appended, unchangedPlusAppend, result }))
    checkTrue('G4 09-04 源尾部到 EOF 后追加不丢，放弃替换且不计清理', appended && unchangedPlusAppend && result.pruned === 0 && result.removedRows === 0 && g4NoPruneTemp(f.directory))
  })
  const g4SlowTail = Buffer.from(g4Kept.toString('utf8').repeat(2048))
  await g4PruneFixture('g4-slow-tail-writer', Buffer.concat([g4Prefix, g4SlowTail]), async (f) => {
    const highWaterMark = 128
    let maxQueued = 0
    let maxChunk = 0
    let backpressured = 0
    let delayed = 0
    const defer = (write) => (...args) => {
      delayed += 1
      setImmediate(() => write(...args))
    }
    await g4ObservePruneStreams(f, (file, opts) => g4OpenRead(file, { ...opts, highWaterMark: 4096 }), (file, opts) => {
      const stream = g4OpenWrite(file, { ...opts, highWaterMark, fs: { ...g4ReadFs, write: defer(g4ReadFs.write), writev: defer(g4ReadFs.writev) } })
      const originalWrite = stream.write
      stream.write = function (data, ...args) {
        const accepted = originalWrite.call(this, data, ...args)
        if (!accepted) backpressured += 1
        maxChunk = Math.max(maxChunk, Buffer.byteLength(data))
        maxQueued = Math.max(maxQueued, this.writableLength)
        return accepted
      }
      return stream
    })
    console.log('MARKER G4 slow writer ' + JSON.stringify({ highWaterMark, maxQueued, maxChunk, backpressured, delayed }))
    checkTrue('G4 09-05 慢写施加背压，待写数据不超过阈值加一个输入块', backpressured > 0 && delayed > 0 && maxQueued <= highWaterMark + maxChunk && readFileSync(f.log).equals(g4SlowTail) && g4NoPruneTemp(f.directory))
  })
  await g4PruneFixture('g4-early-write-error', g4OldLog, async (f) => {
    const { spawnSync } = await import('node:child_process')
    const script = join(f.fixture.root, 'early-write-error.mjs')
    const markerPath = join(f.fixture.root, 'caught.txt')
    const errorPath = join(f.fixture.root, 'stderr.txt')
    writeFileSync(script, [
      "import fs from 'node:fs'",
      "import { syncBuiltinESMExports } from 'node:module'",
      'import { createPathContext } from ' + JSON.stringify(new URL('../../lib/path-policy.js', import.meta.url).href),
      'import { pruneDiagnosticLogs } from ' + JSON.stringify(new URL('../../lib/log-retention.js', import.meta.url).href),
      'const [root, home, now, marker, log] = process.argv.slice(2)',
      'const openWriter = fs.createWriteStream',
      'fs.createWriteStream = (file, opts) => file.startsWith(log + ".prune-tmp-")',
      '  ? openWriter(file, { ...opts, fs: { ...fs, open(...args) {',
      '    args.at(-1)(Object.assign(new Error("fixture early open error"), { code: "EACCES" }))',
      '  } } }) : openWriter(file, opts)',
      'syncBuiltinESMExports()',
      'try {',
      '  await pruneDiagnosticLogs(createPathContext({ workspaceRoot: root, hostDataRoot: home }), { now: Number(now) })',
      '} catch (error) {',
      '  fs.writeFileSync(marker, error.code + ":" + error.message)',
      '} finally {',
      '  fs.createWriteStream = openWriter',
      '  syncBuiltinESMExports()',
      '}',
    ].join('\n'), 'utf8')
    const errorFd = g4ReadFs.openSync(errorPath, 'w')
    let child
    try {
      child = spawnSync(process.execPath, [script, f.fixture.root, f.fixture.home, String(g4MatrixNow), markerPath, f.log], { stdio: ['ignore', 'ignore', errorFd], timeout: 15000 })
    } finally {
      g4ReadFs.closeSync(errorFd)
    }
    const caught = existsSync(markerPath) ? readFileSync(markerPath, 'utf8') : null
    const stderr = readFileSync(errorPath, 'utf8')
    console.log('MARKER G4 early writer error ' + JSON.stringify({ exit: child.status, signal: child.signal, launchError: child.error?.code, caught, stderr }))
    checkTrue('G4 09-05 早期写流打开失败由裁剪拒绝处理，原文件未被替换', child.status === 0 && caught === 'EACCES:fixture early open error' && stderr === '' && readFileSync(f.log).equals(g4OldLog) && g4NoPruneTemp(f.directory))
  })
}

// ── M6 系列：step-99 导入、临时双文件统计/真实归档拒绝与事务回滚 ───────
checkTrue('M6 step-99 导入保留当前统计/归档函数且不触发 CLI 副作用', typeof usageStats.main === 'function' && typeof usageStats.statLedger === 'function' && typeof usageArchiveModule.archiveLedger === 'function' && process.exitCode === undefined)
const archiveRow = (patch = {}) => ({
  schemaVersion: 2,
  ts: '2026-10-22T00:00:00.000Z',
  sessionId: 'm6-session',
  parentSessionId: 'm6-parent',
  rootSessionId: 'm6-root',
  agentPreset: 'extra-plan-executor',
  delegationDepth: 1,
  role: 'executor',
  model: 'm6-model',
  provider: 'm6-provider-a',
  inputTokens: 1,
  cacheReadTokens: 2,
  cacheWriteTokens: 3,
  outputTokens: 4,
  seq: 1,
  ...patch,
})
const archiveBytesOf = (path) => existsSync(path) ? readFileSync(path, 'utf8') : ''
const ARCHIVE_TERMINAL_NAMES = new Set(['extra-plan-usage-ledger.jsonl', 'extra-plan-usage-errors.jsonl'])
const archiveResiduals = (directory, existingNames = []) => {
  const existing = new Set(existingNames)
  return readdirSync(directory).filter((name) => !existing.has(name) && (!ARCHIVE_TERMINAL_NAMES.has(name) || name.includes('.tmp-') || name.includes('.bak-') || name.includes('.lock')))
}
const SHARED_LOG_NAMES = Object.freeze(['extra-plan-agent-errors.jsonl', 'extra-plan-anchored.jsonl', 'extra-plan-request-errors.jsonl'])
const snapshotNamedFiles = (directory, names) => names.map((name) => {
  const target = join(directory, name)
  const stat = statSync(target)
  return { name, bytes: readFileSync(target), mtimeMs: stat.mtimeMs }
})
const namedFilesUnchanged = (directory, snapshots) => snapshots.every(({ name, bytes, mtimeMs }) => {
  const target = join(directory, name)
  return existsSync(target) && statSync(target).mtimeMs === mtimeMs && readFileSync(target).equals(bytes)
})
const diagnosticRowsOf = (path) => existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/).filter((line) => line.trim() !== '').map((line) => JSON.parse(line)) : []
const diagnosticRowIsExact = (row, reason, message) => row !== null && typeof row === 'object' && !Array.isArray(row)
  && Object.keys(row).sort().join(',') === 'message,reason,ts'
  && typeof row.ts === 'string' && !Number.isNaN(Date.parse(row.ts)) && new Date(row.ts).toISOString() === row.ts
  && typeof row.reason === 'string' && row.reason === reason
  && typeof row.message === 'string' && row.message === message
const archiveWriteRows = (path, rows) => writeFileSync(path, rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length > 0 ? '\n' : ''), 'utf8')
const decodeArchiveProduct = (text) => {
  const objects = String(text === undefined || text === null ? '' : text).split(/\r?\n/).filter((line) => line.trim() !== '').map((line) => JSON.parse(line))
  const rows = objects.filter((row) => !usageArchiveModule.isSchemaDocRow(row))
  const noticeLines = objects.filter((row) => usageArchiveModule.isSchemaDocRow(row)).length
  return { objects, rows, noticeLines }
}

const decodedCompleteDoc = decodeArchiveProduct(usageArchiveModule.SCHEMA_DOC_LINE + '\n')
checkTrue('M6-G2-1 解码完整SCHEMA_DOC_ROW单行只计说明行', decodedCompleteDoc.objects.length === 1 && decodedCompleteDoc.rows.length === 0 && decodedCompleteDoc.noticeLines === 1)
const decodedKindOnly = decodeArchiveProduct(JSON.stringify({ kind: usageArchiveModule.SCHEMA_DOC_KIND }) + '\n')
checkTrue('M6-G2-1 解码仅kind对象保留数据行', decodedKindOnly.objects.length === 1 && decodedKindOnly.rows.length === 1 && decodedKindOnly.noticeLines === 0)
const decodedIncompleteDoc = decodeArchiveProduct(JSON.stringify({ kind: usageArchiveModule.SCHEMA_DOC_KIND, 说明: usageArchiveModule.SCHEMA_DOC_ROW.说明 }) + '\n')
checkTrue('M6-G2-1 解码kind加说明但缺键对象保留数据行', decodedIncompleteDoc.objects.length === 1 && decodedIncompleteDoc.rows.length === 1 && decodedIncompleteDoc.noticeLines === 0)
const decodeArchiveProbeRow = archiveRow({ sessionId: 'm6-decode-probe', provider: 'm6-decode-provider', seq: 42 })
const decodedDocWithData = decodeArchiveProduct(usageArchiveModule.SCHEMA_DOC_LINE + '\n' + JSON.stringify(decodeArchiveProbeRow) + '\n')
const decodedDataRow = decodedDocWithData.rows[0]
checkTrue('M6-G2-1 解码完整说明加archiveRow数据逐值保留', decodedDocWithData.objects.length === 2 && decodedDocWithData.rows.length === 1 && decodedDocWithData.noticeLines === 1 && Object.keys(decodedDataRow || {}).length === Object.keys(decodeArchiveProbeRow).length && Object.entries(decodeArchiveProbeRow).every(([key, value]) => decodedDataRow[key] === value))
const archiveReject = (text, label = 'dsh-archive-reject') => {
  const fixture = makeFixtureDir({ label })
  try {
    const pathContext = createPathContext({ workspaceRoot: fixture.root, hostDataRoot: fixture.home })
    const archive = join(fixture.home, 'logs', 'dsh-extra-plan', STEP00_ARCHIVE_FILE_NAME)
    const directory = dirname(archive)
    mkdirSync(directory, { recursive: true })
    writeFileSync(archive, text, 'utf8')
    const lockPath = archive + '.lock'
    const residualsBefore = archiveResiduals(directory)
    const lockBefore = existsSync(lockPath)
    const before = archiveBytesOf(archive)
    let failure
    try { usageArchiveModule.archiveLedger(archive, { pathContext }) } catch (error) { failure = error }
    return {
      code: failure === undefined ? '' : failure.code,
      before,
      after: archiveBytesOf(archive),
      residualsBefore,
      residualsAfter: archiveResiduals(directory),
      lockBefore,
      lockAfter: existsSync(lockPath),
    }
  } finally {
    fixture.cleanup()
  }
}
const assertArchiveRejected = (testLabel, text, code, fixtureLabel) => {
  const rejection = archiveReject(text, fixtureLabel)
  checkTrue(testLabel + ' 原错误code', rejection.code === code)
  checkTrue(testLabel + ' archive bytes不变', rejection.before === rejection.after)
  checkTrue(testLabel + ' archive hash不变', sha256Text(rejection.before) === sha256Text(rejection.after))
  checkTrue(testLabel + ' 发布前无tmp/bak/stale残留', rejection.residualsBefore.length === 0)
  checkTrue(testLabel + ' 发布后无tmp/bak/stale残留', rejection.residualsAfter.length === 0)
  checkTrue(testLabel + ' 发布前无lock', rejection.lockBefore === false)
  checkTrue(testLabel + ' 发布后锁已释放', rejection.lockAfter === false)
  return rejection
}
// 注入式扫描行（scanUsageRows 口径：schemaVersion 2 + calls），供直调入口在不扫描真实会话日志时验证聚合。
const scanRowOf = (patch = {}) => ({
  schemaVersion: 2,
  ts: '2026-10-22T00:00:00.000Z',
  sessionId: 'm6-session',
  parentSessionId: 'm6-parent',
  rootSessionId: 'm6-root',
  agentPreset: 'extra-plan-executor',
  delegationDepth: 1,
  role: 'executor',
  model: 'm6-model',
  provider: 'm6-provider-a',
  inputTokens: 1,
  cacheReadTokens: 2,
  cacheWriteTokens: 3,
  outputTokens: 4,
  seq: 1,
  calls: 1,
  ...patch,
})

// M6-G2-3：strict archive 同一完整身份的多累计行在发布前拒绝，账本字节保持不变。
{
  const dir = makeWTemp('dsh-g2-duplicate-archive')
  try {
    const archive = join(dir, STEP00_ARCHIVE_FILE_NAME)
    archiveWriteRows(archive, [archiveRow({ sessionId: 'g2-duplicate', provider: 'g2-duplicate-provider', inputTokens: 10, seq: 10 }), archiveRow({ sessionId: 'g2-duplicate', provider: 'g2-duplicate-provider', inputTokens: 30, seq: 20 })])
    const archiveBefore = archiveBytesOf(archive)
    let failure
    try { usageArchiveModule.archiveLedger(archive, { pathContext: STEP00_PATH_CONTEXT }) } catch (error) { failure = error }
    checkTrue('M6-G2-3 strict archive同完整身份多累计行发布前duplicate-archive拒绝且账本/lock/temp不变', failure !== undefined && failure.code === 'duplicate-archive' && archiveBytesOf(archive) === archiveBefore && !existsSync((archive + '.lock')) && archiveResiduals(dir).length === 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
{
  const dir = makeWTemp('dsh-g3-archive')
  try {
    const archive = join(dir, STEP00_ARCHIVE_FILE_NAME)
    const archiveRow1 = archiveRow({ ts: '2026-10-22T00:00:01.000Z', inputTokens: 10, cacheReadTokens: 20, cacheWriteTokens: 30, outputTokens: 40, seq: 1 })
    // 扫描行是「身份总量」（scanUsageRows 已按身份求和），覆盖 archive 旧值而不累加；求和口径由 M6-T2② 覆盖。
    const scanRow2 = scanRowOf({ ts: '2026-10-22T00:00:02.000Z', inputTokens: 11, cacheReadTokens: 22, cacheWriteTokens: 33, outputTokens: 44, seq: 2, calls: 2 })
    const archiveRowProviderB = archiveRow({ ts: '2026-10-22T00:00:05.000Z', provider: 'm6-provider-b', inputTokens: 5, cacheReadTokens: 6, cacheWriteTokens: 7, outputTokens: 8, seq: 5 })
    archiveWriteRows(archive, [archiveRow1, archiveRowProviderB])
    const archiveBefore = archiveBytesOf(archive)
    // 锁只挂在 startupArchive 入口（usage-ledger.js 简易互斥段），直调 archiveLedger 只做聚合与发布、不取锁；
    // 因此「直调前 lock 不存在」恒真。改为直调入口的真实事实：预置 stale lock 时仍覆盖式发布、不抛错、无临时残留。
    const lockProbeArchive = join(dir, 'lock-probe-' + STEP00_ARCHIVE_FILE_NAME)
    archiveWriteRows(lockProbeArchive, [archiveRow({ provider: 'm6-lock-probe', inputTokens: 1, seq: 1 })])
    writeFileSync(lockProbeArchive + '.lock', '{"pid":0,"token":"stale"}', 'utf8')
    let lockProbeThrew = false
    let lockProbeResult
    try { lockProbeResult = usageArchiveModule.archiveLedger(lockProbeArchive, { pathContext: STEP00_PATH_CONTEXT, rows: [scanRowOf({ provider: 'm6-lock-probe', inputTokens: 9, seq: 1 })] }) } catch (probeError) { lockProbeThrew = true }
    const lockProbeRow = decodeArchiveProduct(archiveBytesOf(lockProbeArchive)).rows.find((row) => row.provider === 'm6-lock-probe')
    unlinkSync(lockProbeArchive + '.lock')
    unlinkSync(lockProbeArchive)
    checkTrue('M6 直调archiveLedger不取canonical lock：预置stale lock仍覆盖式发布、不抛错且无tmp/bak/lock残留',
      lockProbeThrew === false && lockProbeResult !== undefined && lockProbeResult.status === 'archived' && lockProbeResult.monotonicWarnings === 0
      && lockProbeRow !== undefined && lockProbeRow.inputTokens === 9
      && archiveResiduals(dir).length === 0)
    // 直调路径不含锁语义（锁语义由 M6-T2 启动路径覆盖），下两处仅需确认无 tmp/bak/lock 残留。
    const stats = usageStats.statLedger(archive, { pathContext: STEP00_PATH_CONTEXT })
    const statsA = stats.groups.find((group) => group.provider === 'm6-provider-a')
    const statsB = stats.groups.find((group) => group.provider === 'm6-provider-b')
    checkTrue('M6 默认archive统计零写且完整provider分组/四桶/maxSeq/ts/无calls',
      stats.groups.length === 2
      && statsA !== undefined && statsA.inputTokens === 10 && statsA.cacheReadTokens === 20 && statsA.cacheWriteTokens === 30 && statsA.outputTokens === 40 && statsA.maxSeq === 1 && statsA.latestTs === '2026-10-22T00:00:01.000Z'
      && statsB !== undefined && statsB.inputTokens === 5 && statsB.cacheReadTokens === 6 && statsB.cacheWriteTokens === 7 && statsB.outputTokens === 8 && statsB.maxSeq === 5 && statsB.latestTs === '2026-10-22T00:00:05.000Z'
      && stats.groups.every((group) => !Object.hasOwn(group, 'calls'))
      && archiveBytesOf(archive) === archiveBefore
      && archiveResiduals(dir).length === 0)
    const layoutErrorPath = join(dir, 'line-number.jsonl')
    writeFileSync(layoutErrorPath, '\n' + JSON.stringify(archiveRow1) + '\n\n无效记录\n', 'utf8')
    let layoutFailure
    try { usageArchiveModule.archiveLedger(layoutErrorPath, { pathContext: STEP00_PATH_CONTEXT }) } catch (error) { layoutFailure = error }
    checkTrue('M6 09-10 空行前置时严格解析指向物理第4行', layoutFailure?.code === 'bad-json' && layoutFailure.message.includes('第4行'))
    unlinkSync(layoutErrorPath)
    let candidateFailure
    try { usageArchiveModule.archiveLedger(archive, { pathContext: STEP00_PATH_CONTEXT, rows: [scanRowOf({ provider: 'bad-clock', ts: 'not-a-timestamp' })] }) } catch (error) { candidateFailure = error }
    checkTrue('M6 09-03 成品时间非法时保留旧账本字节且无临时残留', candidateFailure?.code === 'invalid-v2' && archiveBytesOf(archive) === archiveBefore && archiveResiduals(dir).length === 0)
    const archiveResult = usageArchiveModule.archiveLedger(archive, { pathContext: STEP00_PATH_CONTEXT, rows: [scanRow2] })
    const archiveAfter = archiveBytesOf(archive)
    const archiveProduct = decodeArchiveProduct(archiveAfter)
    checkTrue('M6 成功archive按身份覆盖聚合（扫描总量覆盖旧值不累加）/说明行首行/无calls/无残留',
      archiveResult.status === 'archived' && archiveResult.rows === 2 && archiveResult.groups === 2 && archiveResult.monotonicWarnings === 0
      && archiveProduct.rows.length === 2 && archiveProduct.noticeLines === 1
      && archiveProduct.rows.some((row) => row.provider === 'm6-provider-a' && row.inputTokens === 11 && row.cacheReadTokens === 22 && row.cacheWriteTokens === 33 && row.outputTokens === 44 && row.seq === 2)
      && archiveProduct.rows.some((row) => row.provider === 'm6-provider-b' && row.inputTokens === 5 && row.cacheReadTokens === 6 && row.cacheWriteTokens === 7 && row.outputTokens === 8 && row.seq === 5)
      && archiveProduct.rows.every((row) => !Object.hasOwn(row, 'calls'))
      && archiveResiduals(dir).length === 0)
    usageArchiveModule.archiveLedger(archive, { pathContext: STEP00_PATH_CONTEXT, rows: [scanRow2] })
    checkTrue('M6 二次archive字节稳定（覆盖式幂等）', archiveBytesOf(archive) === archiveAfter && archiveResiduals(dir).length === 0)
    const lowerResult = usageArchiveModule.archiveLedger(archive, { pathContext: STEP00_PATH_CONTEXT, rows: [scanRowOf({ ts: '2026-10-22T00:00:01.000Z', inputTokens: 1, cacheReadTokens: 2, cacheWriteTokens: 3, outputTokens: 4, seq: 1 })] })
    const guardedRow = decodeArchiveProduct(archiveBytesOf(archive)).rows.find((row) => row.provider === 'm6-provider-a')
    checkTrue('M6 直调单调性保护：扫描侧更小则保留archive旧值且告警1条、字节不变', lowerResult.monotonicWarnings === 1 && guardedRow !== undefined && guardedRow.inputTokens === 11 && guardedRow.cacheReadTokens === 22 && guardedRow.cacheWriteTokens === 33 && guardedRow.outputTokens === 44 && archiveBytesOf(archive) === archiveAfter)
    checkTrue('M6 直调单调回退默认策略保留archive旧ts', guardedRow !== undefined && guardedRow.ts === archiveProduct.rows.find((row) => row.provider === 'm6-provider-a')?.ts)

    const invalidCases = [
      ['V1拒绝', JSON.stringify({ schemaVersion: 1, sessionId: 'v1' }) + '\n', 'non-v2'],
      ['坏JSON拒绝', '{"schemaVersion":2\n', 'bad-json'],
      ['额外键拒绝', JSON.stringify({ ...archiveRow(), calls: [] }) + '\n', 'invalid-v2'],
    ]
    for (const [index, [label, text, code]] of invalidCases.entries()) {
      assertArchiveRejected('M6 ' + label + '真实archiveLedger拒绝', text, code, 'dsh-m6-' + index + '-invalid-v2')
    }

    // M6-B9：启动遇内容损坏的旧账本时，锁内复核后把坏账本改名留档 .corrupt-、按原错误码写一条诊断并用本轮全量扫描重建；第二次启动应为 up-to-date。
    {
      const b9SessionId = 'b9b9b9b9-1111-4222-8333-000000000001'
      const b9BadJsonText = '{"schemaVersion":2,"sessionId":"' + b9SessionId + '"\n'
      const b9Identity = { sessionId: b9SessionId, rootSessionId: b9SessionId, parentSessionId: '', delegationDepth: 0, agentPreset: 'extra-plan-executor', role: 'main', model: 'b9-model', provider: 'b9-provider', inputTokens: 11, cacheReadTokens: 22, cacheWriteTokens: 33, outputTokens: 44 }
      const b9DuplicateText = [archiveRow({ ...b9Identity, seq: 1 }), archiveRow({ ...b9Identity, seq: 2 })].map((row) => JSON.stringify(row) + '\n').join('')
      const b9Scenarios = [
        { label: 'bad-json', text: b9BadJsonText, code: 'bad-json' },
        { label: 'duplicate-archive', text: b9DuplicateText, code: 'duplicate-archive' },
      ]
      for (const scenario of b9Scenarios) {
        const b9Dir = makeWTemp('dsh-m6-b9-' + scenario.label)
        try {
          const b9Home = join(b9Dir, 'home')
          mkdirSync(b9Home, { recursive: true })
          const b9Context = createPathContext({ workspaceRoot: b9Dir, hostDataRoot: b9Home })
          const b9LedgerDir = join(b9Home, 'logs', 'dsh-extra-plan')
          const b9Archive = join(b9LedgerDir, STEP00_ARCHIVE_FILE_NAME)
          const b9Diagnostic = join(b9LedgerDir, 'extra-plan-usage-errors.jsonl')
          mkdirSync(b9LedgerDir, { recursive: true })
          const b9Log = join(b9Home, 'sessions', 'w1', 'session-' + b9SessionId, 'session.v4.jsonl.zstd')
          mkdirSync(dirname(b9Log), { recursive: true })
          const b9Events = [
            { type: 'session', version: 4, id: b9SessionId, cwd: b9Dir, createdAt: Date.UTC(2026, 9, 22), agentPreset: '', delegationDepth: 0, parentSession: '', origin: '' },
            { type: 'agent-preset/selected', agentPreset: 'extra-plan-executor', time: Date.UTC(2026, 9, 22, 0, 0, 1) },
            { type: 'assistant/message', seq: 7, time: Date.UTC(2026, 9, 22, 0, 0, 7), data: { usage: { inputTokens: 11, cacheReadTokens: 22, cacheWriteTokens: 33, outputTokens: 44 }, message: { source: { model: 'b9-model', provider: 'b9-provider' } } } },
          ]
          writeFileSync(b9Log, zstdCompressSync(Buffer.from(b9Events.map((event) => JSON.stringify(event)).join('\n') + '\n', 'utf8')))
          const b9CorruptBytes = Buffer.from(scenario.text, 'utf8')
          writeFileSync(b9Archive, b9CorruptBytes)
          const quarantinePrefix = 'extra-plan-usage-ledger.jsonl.corrupt-'
          const quarantineNamesOf = () => readdirSync(b9LedgerDir).filter((name) => name.startsWith(quarantinePrefix))
          const diagnosticsBefore = diagnosticRowsOf(b9Diagnostic)
          const first = usageArchiveModule.startupArchive(b9Context, { budgetMs: 5000 })
          const firstBytes = archiveBytesOf(b9Archive)
          let firstProduct
          try { firstProduct = decodeArchiveProduct(firstBytes) } catch { firstProduct = { rows: [], noticeLines: 0 } }
          const firstRow = firstProduct.rows.find((row) => row.sessionId === b9SessionId)
          const firstRowExact = firstRow !== undefined
            && firstRow.schemaVersion === 2 && firstRow.rootSessionId === b9SessionId && firstRow.sessionId === b9SessionId && firstRow.parentSessionId === ''
            && firstRow.agentPreset === 'extra-plan-executor' && firstRow.delegationDepth === 0 && firstRow.role === 'main' && firstRow.model === 'b9-model' && firstRow.provider === 'b9-provider'
            && firstRow.inputTokens === 11 && firstRow.cacheReadTokens === 22 && firstRow.cacheWriteTokens === 33 && firstRow.outputTokens === 44
          checkTrue('M6-B9 ' + scenario.label + ' 首次startup返回archived且重建账本含该会话精确身份/四桶/单说明行', first.status === 'archived' && firstProduct.noticeLines === 1 && firstProduct.rows.length === 1 && firstRowExact)
          const quarantineNames = quarantineNamesOf()
          const quarantinePath = quarantineNames.length === 1 ? join(b9LedgerDir, quarantineNames[0]) : undefined
          const quarantineBytes = quarantinePath !== undefined && existsSync(quarantinePath) ? readFileSync(quarantinePath) : null
          checkTrue('M6-B9 ' + scenario.label + ' 留档文件恰一份且.corrupt-前缀正确/字节等于写入坏账本原文', quarantineNames.length === 1 && quarantineBytes !== null && quarantineBytes.equals(b9CorruptBytes))
          checkTrue('M6-B9 ' + scenario.label + ' 留档后无archive锁且除留档外无tmp/bak等残留', quarantineNames.length === 1 && !existsSync(b9Archive + '.lock') && archiveResiduals(b9LedgerDir, quarantineNames).length === 0)
          const diagnosticsAfterFirst = diagnosticRowsOf(b9Diagnostic)
          const diagnostic = diagnosticsAfterFirst.length === 1 ? diagnosticsAfterFirst[0] : null
          const diagnosticExact = diagnostic !== null && typeof diagnostic === 'object' && !Array.isArray(diagnostic)
            && Object.keys(diagnostic).sort().join(',') === 'message,reason,ts'
            && typeof diagnostic.ts === 'string' && !Number.isNaN(Date.parse(diagnostic.ts)) && new Date(diagnostic.ts).toISOString() === diagnostic.ts
            && diagnostic.reason === scenario.code
            && typeof diagnostic.message === 'string' && quarantinePath !== undefined && diagnostic.message.includes(quarantinePath) && diagnostic.message.includes('重建')
          checkTrue('M6-B9 ' + scenario.label + ' 首次startup仅新增一条三键诊断且reason为原错误码/message含留档路径与重建', diagnosticsBefore.length === 0 && diagnosticsAfterFirst.length === 1 && diagnosticExact)
          const second = usageArchiveModule.startupArchive(b9Context, { budgetMs: 5000 })
          const secondBytes = archiveBytesOf(b9Archive)
          const diagnosticsAfterSecond = diagnosticRowsOf(b9Diagnostic)
          const quarantineNamesAfterSecond = quarantineNamesOf()
          console.log('M6-B9 EVIDENCE ' + JSON.stringify({ scenario: scenario.label, firstStatus: first.status, firstReason: first.reason ?? null, quarantineCount: quarantineNames.length, diagnosticCount: diagnosticsAfterFirst.length, diagnosticReason: diagnostic === null ? null : diagnostic.reason, secondStatus: second.status, secondReason: second.reason ?? null, secondArchiveUnchanged: secondBytes === firstBytes }))
          checkTrue('M6-B9 ' + scenario.label + ' 二次startup为up-to-date且账本字节一致/诊断与留档数量不再增加', second.status === 'up-to-date' && secondBytes === firstBytes && diagnosticsAfterSecond.length === diagnosticsAfterFirst.length && quarantineNamesAfterSecond.length === quarantineNames.length && quarantineNames.length === 1)
        } finally {
          rmSync(b9Dir, { recursive: true, force: true })
        }
      }
    }

    // 多行归档模块严格解析中途预算超时；阶段探针锚定 parse-archive。
    // 预算阈值刻意放宽（60000ms），超时唯一来源是 onCheck 阶段探针，不依赖真实时钟与机器速度。
    {
      const budgetDir = makeWTemp('dsh-g3-budget-parse')
      try {
        const budgetArchive = join(budgetDir, STEP00_ARCHIVE_FILE_NAME)
        const parseArchiveRows = Array.from({ length: 4 }, (_, index) => archiveRow({ sessionId: 'm6-parse-archive-' + index, provider: 'parse-archive-' + index, seq: index + 1 }))
        archiveWriteRows(budgetArchive, parseArchiveRows)
        const parseBefore = archiveBytesOf(budgetArchive)
        const parseIo = { write: 0, move: 0, remove: 0 }
        const parsePhaseChecks = []
        let parseChecks = 0
        let parseFailure
        try {
          usageArchiveModule.archiveLedger(budgetArchive, { pathContext: STEP00_PATH_CONTEXT,
            budgetMs: 60000,
            onCheck: (phase) => {
              parsePhaseChecks.push(phase)
              if (phase !== 'parse-archive') return false
              parseChecks += 1
              // start入口后：首行依次经历「循环前/解析后/入rows后」，第5次才进入下一输入前。
              return parseChecks >= 5
            },
            fsOps: {
              writeFileSync: (...args) => { parseIo.write += 1; return writeFileSync(...args) },
              renameSync: (...args) => { parseIo.move += 1; return renameSync(...args) },
              unlinkSync: (...args) => { parseIo.remove += 1; return unlinkSync(...args) },
            },
          })
        } catch (error) { parseFailure = error }
        checkTrue('M6-B1 多行解析首行处理后budget-timeout：命中parse-archive循环、零发布IO且旧账本字节不变', parseFailure !== undefined && parseFailure.code === 'budget-timeout' && parseChecks === 5 && parsePhaseChecks[0] === 'start' && parsePhaseChecks[1] === 'parse-archive' && parsePhaseChecks.slice(1).every((phase) => phase === 'parse-archive') && parseIo.write === 0 && parseIo.move === 0 && parseIo.remove === 0 && archiveBytesOf(budgetArchive) === parseBefore && archiveResiduals(budgetDir).length === 0)
      } finally { rmSync(budgetDir, { recursive: true, force: true }) }
    }
    // 多组 archiveTextOf 序列化中途预算超时；阶段探针锚定 serialize——只有序列化阶段才判超时且发布尚未开始。
    {
      const budgetDir = makeWTemp('dsh-g3-budget-archive-text')
      try {
        const budgetArchive = join(budgetDir, STEP00_ARCHIVE_FILE_NAME)
        const serializeArchiveRows = Array.from({ length: 4 }, (_, index) => archiveRow({ sessionId: 'm6-serialize-archive-' + index, provider: 'serialize-archive-' + index, seq: index + 1 }))
        archiveWriteRows(budgetArchive, serializeArchiveRows)
        const serializeBefore = archiveBytesOf(budgetArchive)
        const serializeIo = { write: 0, move: 0, remove: 0 }
        const serializePhaseChecks = []
        let serializeChecks = 0
        let serializeFailure
        try {
          usageArchiveModule.archiveLedger(budgetArchive, { pathContext: STEP00_PATH_CONTEXT,
            budgetMs: 60000,
            onCheck: (phase) => {
              serializePhaseChecks.push(phase)
              if (phase !== 'serialize') return false
              serializeChecks += 1
              // serialize入口为第1次；首个group完成前后各一次，第4次才进入下一group前。
              return serializeChecks >= 4
            },
            fsOps: {
              writeFileSync: (...args) => { serializeIo.write += 1; return writeFileSync(...args) },
              renameSync: (...args) => { serializeIo.move += 1; return renameSync(...args) },
              unlinkSync: (...args) => { serializeIo.remove += 1; return unlinkSync(...args) },
            },
          })
        } catch (error) { serializeFailure = error }
        checkTrue('M6-B2 多组archiveTextOf首组处理后budget-timeout：命中serialize循环、零发布IO且旧账本字节不变', serializeFailure !== undefined && serializeFailure.code === 'budget-timeout' && serializeChecks === 4 && serializePhaseChecks[0] === 'start' && serializePhaseChecks.indexOf('parse-archive') > 0 && serializePhaseChecks.indexOf('unique') > serializePhaseChecks.indexOf('parse-archive') && serializePhaseChecks.slice(-4).every((phase) => phase === 'serialize') && serializeIo.write === 0 && serializeIo.move === 0 && serializeIo.remove === 0 && archiveBytesOf(budgetArchive) === serializeBefore && archiveResiduals(budgetDir).length === 0)
      } finally { rmSync(budgetDir, { recursive: true, force: true }) }
    }

    // M6 探针反证：与 B2 相同 fixture 与 budgetMs 60000，但 onCheck 恒返回 false——归档必须正常成功，
    // 证明放宽预算后真实时钟在测试期内不会自然超时，B1/B2 的超时唯一来源是 onCheck 阶段探针。
    {
      const probeDir = makeWTemp('dsh-m6-probe-control')
      try {
        const probeArchive = join(probeDir, STEP00_ARCHIVE_FILE_NAME)
        const probeArchiveRows = Array.from({ length: 4 }, (_, index) => archiveRow({ sessionId: 'm6-serialize-archive-' + index, provider: 'serialize-archive-' + index, seq: index + 1 }))
        const probeScanRows = Array.from({ length: 4 }, (_, index) => scanRowOf({ sessionId: 'm6-serialize-active-' + index, provider: 'serialize-active-' + index, seq: index + 5 }))
        archiveWriteRows(probeArchive, probeArchiveRows)
        const probeResult = usageArchiveModule.archiveLedger(probeArchive, { pathContext: STEP00_PATH_CONTEXT, rows: probeScanRows, budgetMs: 60000, onCheck: () => false })
        const probeProduct = decodeArchiveProduct(archiveBytesOf(probeArchive))
        checkTrue('M6 探针反证 onCheck恒false且budgetMs60000：归档archived且预算不自然超时', probeResult.status === 'archived' && probeResult.rows === 8 && probeResult.groups === 8 && probeProduct.rows.length === 8 && archiveResiduals(probeDir).length === 0)
      } finally { rmSync(probeDir, { recursive: true, force: true }) }
    }

    // 唯一性阶段必须在入口后处理过至少一行，才在下一轮检查触发预算超时。
    {
      const budgetDir = makeWTemp('dsh-g3-budget-unique')
      try {
        const budgetArchive = join(budgetDir, STEP00_ARCHIVE_FILE_NAME)
        const uniqueRows = Array.from({ length: 5 }, (_, index) => archiveRow({ sessionId: 'g3-unique-' + index, provider: 'g3-unique-provider-' + index, seq: index + 1 }))
        archiveWriteRows(budgetArchive, uniqueRows)
        const before = archiveBytesOf(budgetArchive)
        const io = { write: 0, move: 0, remove: 0 }
        const phaseChecks = []
        let uniqueChecks = 0
        let failure
        try {
          usageArchiveModule.archiveLedger(budgetArchive, {
            pathContext: STEP00_PATH_CONTEXT,
            budgetMs: 60000,
            onCheck: (phase) => {
              phaseChecks.push(phase)
              if (phase !== 'unique') return false
              uniqueChecks += 1
              // unique入口为第1次；第3次已完成首行并进入下一行前，不能命中入口check。
              return uniqueChecks >= 3
            },
            fsOps: {
              writeFileSync: (...args) => { io.write += 1; return writeFileSync(...args) },
              renameSync: (...args) => { io.move += 1; return renameSync(...args) },
              unlinkSync: (...args) => { io.remove += 1; return unlinkSync(...args) },
            },
          })
        } catch (error) { failure = error }
        checkTrue('M6-B3 唯一性阶段首行处理后budget-timeout：阶段顺序正确且无发布IO/账本不变/无锁残留', failure !== undefined && failure.code === 'budget-timeout' && uniqueChecks === 3 && phaseChecks[0] === 'start' && phaseChecks.indexOf('parse-archive') > 0 && phaseChecks.indexOf('unique') > phaseChecks.indexOf('parse-archive') && phaseChecks.slice(-3).every((phase) => phase === 'unique') && io.write === 0 && io.move === 0 && io.remove === 0 && archiveBytesOf(budgetArchive) === before && !existsSync((budgetArchive + '.lock')) && archiveResiduals(budgetDir).length === 0)
      } finally { rmSync(budgetDir, { recursive: true, force: true }) }
    }
    // 当前实现没有独立 archiveEntries 阶段，发布前拒绝由现有 publish 入口检查覆盖。
    {
      const budgetDir = makeWTemp('dsh-g3-budget-publish')
      try {
        const budgetArchive = join(budgetDir, STEP00_ARCHIVE_FILE_NAME)
        const publishRows = Array.from({ length: 5 }, (_, index) => archiveRow({ sessionId: 'g3-publish-' + index, provider: 'g3-publish-provider-' + index, seq: index + 1 }))
        archiveWriteRows(budgetArchive, publishRows)
        const before = archiveBytesOf(budgetArchive)
        const io = { write: 0, move: 0, remove: 0 }
        const phaseChecks = []
        let failure
        try {
          usageArchiveModule.archiveLedger(budgetArchive, {
            pathContext: STEP00_PATH_CONTEXT,
            budgetMs: 60000,
            onCheck: (phase) => {
              phaseChecks.push(phase)
              return phase === 'publish'
            },
            fsOps: {
              writeFileSync: (...args) => { io.write += 1; return writeFileSync(...args) },
              renameSync: (...args) => { io.move += 1; return renameSync(...args) },
              unlinkSync: (...args) => { io.remove += 1; return unlinkSync(...args) },
            },
          })
        } catch (error) { failure = error }
        checkTrue('M6-B4 现有publish入口预算超时：阶段顺序正确且发布前零IO/账本不变/无锁残留', failure !== undefined && failure.code === 'budget-timeout' && phaseChecks[0] === 'start' && phaseChecks.indexOf('parse-archive') > 0 && phaseChecks.indexOf('unique') > phaseChecks.indexOf('parse-archive') && phaseChecks.indexOf('serialize') > phaseChecks.indexOf('unique') && phaseChecks[phaseChecks.length - 1] === 'publish' && phaseChecks.filter((phase) => phase === 'publish').length === 1 && io.write === 0 && io.move === 0 && io.remove === 0 && archiveBytesOf(budgetArchive) === before && !existsSync((budgetArchive + '.lock')) && archiveResiduals(budgetDir).length === 0)
      } finally { rmSync(budgetDir, { recursive: true, force: true }) }
    }

    archiveWriteRows(archive, [archiveRow({ seq: 9, ts: '2026-10-22T00:00:09.000Z' })])
    const budgetBefore = archiveBytesOf(archive)
    let budgetFailure
    try { usageArchiveModule.archiveLedger(archive, { pathContext: STEP00_PATH_CONTEXT, budgetMs: 0, clock: () => 0 }) } catch (error) { budgetFailure = error }
    checkTrue('M6 archive预算超时循环在发布前拒绝且账本字节不变', budgetFailure !== undefined && budgetFailure.code === 'budget-timeout' && archiveBytesOf(archive) === budgetBefore && !existsSync((archive + '.lock')) && archiveResiduals(dir).length === 0)

    // 故障点按「IO 类型 + 该类型调用序号」注入，不依赖内部临时件命名（lib 改文件名不影响本组）。
    // 发布只经「写临时件 → rename 覆盖」两步且无备份/回滚，故故障点恰为 2 个（写、rename）。
    const publishFaultCases = [
      ['archive-temp-write', 'write', 1],
      ['archive-publish-move', 'move', 1],
    ]
    for (const [label, op, ordinal] of publishFaultCases) {
      const faultDir = makeWTemp('dsh-g3-publish-' + label)
      try {
        const faultArchive = join(faultDir, STEP00_ARCHIVE_FILE_NAME)
        archiveWriteRows(faultArchive, [archiveRow({ sessionId: 'm6-publish-archive-' + label, provider: 'publish-archive', seq: 1 })])
        const before = archiveBytesOf(faultArchive)
        const io = { write: 0, move: 0, remove: 0 }
        let injected = false
        const inject = () => {
          injected = true
          const error = new Error('injected publish fault: ' + label)
          error.code = 'EIO'
          throw error
        }
        let failure
        try {
          usageArchiveModule.archiveLedger(faultArchive, { pathContext: STEP00_PATH_CONTEXT, rows: [scanRowOf({ sessionId: 'm6-publish-scan-' + label, provider: 'publish-scan', seq: 2 })],
            fsOps: {
              writeFileSync: (target, ...args) => {
                io.write += 1
                if (!injected && op === 'write' && io.write === ordinal) inject()
                return writeFileSync(target, ...args)
              },
              renameSync: (from, to) => {
                io.move += 1
                if (!injected && op === 'move' && io.move === ordinal) inject()
                return renameSync(from, to)
              },
              unlinkSync: (target) => {
                io.remove += 1
                if (!injected && op === 'remove' && io.remove === ordinal) inject()
                return unlinkSync(target)
              },
            },
          })
        } catch (error) { failure = error }
        const reached = io[op] >= ordinal
        checkTrue('M6 发布故障点 ' + label + ' 独立注入且账本原字节保留、无tmp/bak残留', failure instanceof Error && typeof failure.code === 'string' && failure.code !== '' && injected && reached && archiveBytesOf(faultArchive) === before && !existsSync((faultArchive + '.lock')) && archiveResiduals(faultDir).length === 0)
      } finally { rmSync(faultDir, { recursive: true, force: true }) }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
// M6-T2：启动扫描覆盖式更新（启动时扫描 <DSH_HOME>/sessions 的 v4 会话日志 → 覆盖式写 logs/dsh-extra-plan/extra-plan-usage-ledger.jsonl）
{
  const dir = makeWTemp('dsh-startup-scan-archive')
  try {
    const home = join(dir, 'home')
    mkdirSync(home, { recursive: true })
    const context = createPathContext({ workspaceRoot: dir, hostDataRoot: home })
    const ledgerDir = join(home, 'logs', 'dsh-extra-plan')
    const archive = join(ledgerDir, STEP00_ARCHIVE_FILE_NAME)
    mkdirSync(ledgerDir, { recursive: true })
    for (const [index, name] of SHARED_LOG_NAMES.entries()) writeFileSync(join(ledgerDir, name), JSON.stringify({ fixture: 'existing-shared-log', index }) + '\n', 'utf8')
    const sharedLogSnapshot = snapshotNamedFiles(ledgerDir, SHARED_LOG_NAMES)
    const keptSessionId = '6d2f4c8a-1f11-4b2c-8e5a-000000000001'
    const skippedSessionId = '6d2f4c8a-1f11-4b2c-8e5a-000000000002'
    const writeSessionLog = (workspace, directoryName, logText, targetHome = home) => {
      const target = join(targetHome, 'sessions', workspace, directoryName, 'session.v4.jsonl.zstd')
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, zstdCompressSync(Buffer.from(logText, 'utf8')))
      return target
    }
    const jsonlOf = (events) => events.map((event) => JSON.stringify(event)).join('\n') + '\n'
    const sessionEventOf = (id, patch = {}) => ({ type: 'session', version: 4, id, cwd: dir, createdAt: Date.UTC(2026, 9, 22), agentPreset: '', delegationDepth: 0, parentSession: '', origin: '', ...patch })
    const presetEventOf = (preset) => ({ type: 'agent-preset/selected', agentPreset: preset, time: Date.UTC(2026, 9, 22, 0, 0, 1) })
    const usageEventOf = (seq, usage, model, provider) => ({ type: 'assistant/message', seq, time: Date.UTC(2026, 9, 22, 0, 0, seq), data: { usage, message: { source: { model, provider } } } })
    writeSessionLog('w1', 'session-' + keptSessionId, jsonlOf([
      sessionEventOf(keptSessionId),
      presetEventOf('extra-plan-executor'),
      usageEventOf(1, { inputTokens: 1, cacheReadTokens: 2, cacheWriteTokens: 3, outputTokens: 4 }, 'scan-model', 'scan-provider'),
      usageEventOf(2, { inputTokens: 10, cacheReadTokens: 20, cacheWriteTokens: 30, outputTokens: 40 }, 'scan-model', 'scan-provider'),
    ]))
    writeSessionLog('w1', 'session-' + skippedSessionId, jsonlOf([
      sessionEventOf(skippedSessionId, { agentPreset: 'not-a-role-preset' }),
      usageEventOf(1, { inputTokens: 100, cacheReadTokens: 200, cacheWriteTokens: 300, outputTokens: 400 }, 'skip-model', 'skip-provider'),
    ]))
    const first = usageArchiveModule.startupArchive(context, { budgetMs: 5000 })
    const firstProduct = decodeArchiveProduct(archiveBytesOf(archive))
    const keptRow = firstProduct.rows[0]
    const diagnosticPath = join(ledgerDir, 'extra-plan-usage-errors.jsonl')
    checkTrue('M6-T2 默认只产生新账本且共享既有日志bytes/mtime不变', existsSync(archive) && !existsSync(diagnosticPath) && namedFilesUnchanged(ledgerDir, sharedLogSnapshot) && archiveResiduals(ledgerDir, SHARED_LOG_NAMES).length === 0)
    // ① archive 被创建，数据行数等于身份数（说明行单独计一行）。
    checkTrue('M6-T2 启动扫描创建archive且数据行数等于身份数', first.status === 'archived' && existsSync(archive) && first.rows === 1 && first.groups === 1 && first.scannedSessions === 2 && firstProduct.rows.length === 1 && firstProduct.noticeLines === 1)
    checkTrue('M6-T2 首扫识别会话数与实际用量解码数分离', first.scannedSessions === 2 && first.scannedUsageSessions === 1 && first.scannedRows === 1)
    // ② 同身份四桶为两条 usage 之和，身份字段取扫描结果。
    checkTrue('M6-T2 同身份四桶为两条usage之和且身份字段精确', keptRow !== undefined && keptRow.sessionId === keptSessionId && keptRow.agentPreset === 'extra-plan-executor' && keptRow.role === 'main' && keptRow.rootSessionId === keptSessionId && keptRow.model === 'scan-model' && keptRow.provider === 'scan-provider' && keptRow.inputTokens === 11 && keptRow.cacheReadTokens === 22 && keptRow.cacheWriteTokens === 33 && keptRow.outputTokens === 44 && keptRow.seq === 2)
    // ③ 重复执行字节完全一致（覆盖式幂等）。
    const firstBytes = archiveBytesOf(archive)
    const again = usageArchiveModule.startupArchive(context, { budgetMs: 5000 })
    checkTrue('M6-T2 重复启动扫描增量幂等：up-to-date且archive字节完全一致且无单调性告警', again.status === 'up-to-date' && archiveBytesOf(archive) === firstBytes && again.monotonicWarnings === 0)
    // 预置他人锁反证健康路径不取锁、不写 archive 或模式缓存。
    const healthyIo = { write: 0, move: 0, remove: 0 }
    writeFileSync(archive + '.lock', 'busy', 'utf8')
    const healthy = usageArchiveModule.startupArchive(context, { budgetMs: 5000, fsOps: {
      writeFileSync: (...args) => { healthyIo.write += 1; return writeFileSync(...args) },
      renameSync: (...args) => { healthyIo.move += 1; return renameSync(...args) },
      unlinkSync: (...args) => { healthyIo.remove += 1; return unlinkSync(...args) },
    } })
    checkTrue('M6-T2 健康重复调用零锁零写且零用量重扫', healthy.status === 'up-to-date' && healthy.monotonicWarnings === 0 && healthy.scannedRows === 0 && healthy.scannedFiles === 0 && healthy.scannedUsageSessions === 0 && healthyIo.write === 0 && healthyIo.move === 0 && healthyIo.remove === 0 && existsSync(archive + '.lock') && archiveBytesOf(archive) === firstBytes)
    unlinkSync(archive + '.lock')
    // ④ 人为抬高某身份四桶后重跑：出现单调性告警且保留旧值不覆盖。
    archiveWriteRows(archive, [{ ...keptRow, inputTokens: 100, cacheReadTokens: 200, cacheWriteTokens: 300, outputTokens: 400 }])
    const touchedAt = Date.parse('2026-10-22T00:10:00.000Z')
    utimesSync(join(home, 'sessions', 'w1', 'session-' + keptSessionId, 'session.v4.jsonl.zstd'), new Date(touchedAt), new Date(touchedAt))
    utimesSync(join(home, 'sessions', 'w1', 'session-' + skippedSessionId, 'session.v4.jsonl.zstd'), new Date(touchedAt), new Date(touchedAt))
    const guarded = usageArchiveModule.startupArchive(context, { budgetMs: 5000 })
    const guardedRow = decodeArchiveProduct(archiveBytesOf(archive)).rows[0]
    checkTrue('M6-T2 抬高四桶后重跑：单调性告警1条且保留旧值不回退', guarded.status === 'archived' && guarded.monotonicWarnings === 1 && guardedRow !== undefined && guardedRow.inputTokens === 100 && guardedRow.cacheReadTokens === 200 && guardedRow.cacheWriteTokens === 300 && guardedRow.outputTokens === 400)
    checkTrue('M6-T2 启动回退保四桶并刷新文件mtime水位', guardedRow !== undefined && Date.parse(guardedRow.ts) === new Date(statSync(join(home, 'sessions', 'w1', 'session-' + keptSessionId, 'session.v4.jsonl.zstd')).mtimeMs).getTime())
    // ⑤ 目录内无非允许的终态文件、残留锁及临时文件。
    checkTrue('M6-T2 启动扫描无额外文件、锁或临时残留', !existsSync(archive + '.lock') && archiveResiduals(ledgerDir, SHARED_LOG_NAMES).length === 0 && namedFilesUnchanged(ledgerDir, sharedLogSnapshot) && readdirSync(ledgerDir).every((name) => !name.includes('.stale-')))
    // ⑥ 白名单外 preset 的会话整体跳过，不产出身份行。
    checkTrue('M6-T2 白名单外preset会话整体跳过', firstProduct.rows.every((row) => row.sessionId !== skippedSessionId) && guardedRow.sessionId !== skippedSessionId && !archiveBytesOf(archive).includes(skippedSessionId))
    const keptLog = join(home, 'sessions', 'w1', 'session-' + keptSessionId, 'session.v4.jsonl.zstd')
    const sessionPresets = join(ledgerDir, 'session-presets.json')
    const touchMtimeMs = Date.parse('2026-10-22T00:12:00.000Z')
    const beforeTouchRows = decodeArchiveProduct(archiveBytesOf(archive)).rows
    const beforeTouchKept = beforeTouchRows.find((row) => row.sessionId === keptSessionId)
    utimesSync(keptLog, new Date(touchMtimeMs), new Date(touchMtimeMs))
    const touched = usageArchiveModule.startupArchive(context, { budgetMs: 5000 })
    const touchedRows = decodeArchiveProduct(archiveBytesOf(archive)).rows
    const touchedKept = touchedRows.find((row) => row.sessionId === keptSessionId)
    checkTrue('M6-T2 触碰白名单日志仅重扫且更新ts', touched.status === 'archived' && touchedKept !== undefined && touchedKept.inputTokens === 100 && touchedKept.cacheReadTokens === 200 && touchedKept.cacheWriteTokens === 300 && touchedKept.outputTokens === 400 && Date.parse(touchedKept.ts) === statSync(keptLog).mtimeMs && beforeTouchKept !== undefined && touchedKept.sessionId === beforeTouchKept.sessionId)
    const legacyCacheBefore = '{"legacy":"do-not-touch"}\\n'
    writeFileSync(sessionPresets, legacyCacheBefore, 'utf8')
    const legacyIo = { read: 0, write: 0, move: 0, remove: 0 }
    const legacyPath = (value) => String(value) === sessionPresets || String(value).startsWith(sessionPresets + '.')
    const legacyFsOps = {
      readFileSync: (...args) => { if (legacyPath(args[0])) legacyIo.read += 1; return readFileSync(...args) },
      writeFileSync: (...args) => { if (legacyPath(args[0])) legacyIo.write += 1; return writeFileSync(...args) },
      renameSync: (...args) => { if (legacyPath(args[0]) || legacyPath(args[1])) legacyIo.move += 1; return renameSync(...args) },
      unlinkSync: (...args) => { if (legacyPath(args[0])) legacyIo.remove += 1; return unlinkSync(...args) },
    }
    const bytesBeforeLegacy = archiveBytesOf(archive)
    const legacyHealthy = usageArchiveModule.startupArchive(context, { budgetMs: 5000, fsOps: legacyFsOps })
    checkTrue('M6-T2 显式旧缓存健康忽略且不读写删、零用量重扫', legacyHealthy.status === 'up-to-date' && legacyHealthy.scannedRows === 0 && legacyHealthy.scannedFiles === 0 && legacyHealthy.scannedUsageSessions === 0 && archiveBytesOf(archive) === bytesBeforeLegacy && readFileSync(sessionPresets, 'utf8') === legacyCacheBefore && legacyIo.read === 0 && legacyIo.write === 0 && legacyIo.move === 0 && legacyIo.remove === 0)
    rmSync(sessionPresets, { force: true })
    const bytesBeforeNoCache = archiveBytesOf(archive)
    const missingPreset = usageArchiveModule.startupArchive(context, { budgetMs: 5000 })
    checkTrue('M6-T2 健康账本up-to-date且零完整重扫', missingPreset.status === 'up-to-date' && missingPreset.scannedRows === 0 && missingPreset.scannedFiles === 0 && missingPreset.scannedUsageSessions === 0 && archiveBytesOf(archive) === bytesBeforeNoCache)
    writeFileSync(sessionPresets, '{broken-json', 'utf8')
    const corruptCacheBefore = readFileSync(sessionPresets, 'utf8')
    const corruptPreset = usageArchiveModule.startupArchive(context, { budgetMs: 5000, fsOps: legacyFsOps })
    checkTrue('M6-T2 显式坏旧缓存健康忽略且不读写删', corruptPreset.status === 'up-to-date' && corruptPreset.scannedRows === 0 && corruptPreset.scannedFiles === 0 && corruptPreset.scannedUsageSessions === 0 && archiveBytesOf(archive) === bytesBeforeNoCache && readFileSync(sessionPresets, 'utf8') === corruptCacheBefore && legacyIo.read === 0 && legacyIo.write === 0 && legacyIo.move === 0 && legacyIo.remove === 0)
    rmSync(sessionPresets, { force: true })
    checkTrue('M6-T2 旧缓存夹具清理后终态目录仅含精确允许文件', archiveResiduals(ledgerDir, SHARED_LOG_NAMES).length === 0 && namedFilesUnchanged(ledgerDir, sharedLogSnapshot))
    const rowsBeforeNewSession = decodeArchiveProduct(archiveBytesOf(archive)).rows
    const newSessionId = '6d2f4c8a-1f11-4b2c-8e5a-000000000003'
    writeSessionLog('w1', 'session-' + newSessionId, jsonlOf([
      sessionEventOf(newSessionId),
      presetEventOf('extra-plan-executor'),
      usageEventOf(1, { inputTokens: 7, cacheReadTokens: 8, cacheWriteTokens: 9, outputTokens: 10 }, 'new-scan-model', 'new-scan-provider'),
    ]))
    const appended = usageArchiveModule.startupArchive(context, { budgetMs: 5000 })
    const rowsAfterNewSession = decodeArchiveProduct(archiveBytesOf(archive)).rows
    checkTrue('M6-T2 新白名单会话仅增量扫描且既有行不变', appended.status === 'archived' && rowsAfterNewSession.length === rowsBeforeNewSession.length + 1 && rowsBeforeNewSession.every((row, index) => JSON.stringify(row) === JSON.stringify(rowsAfterNewSession[index])) && rowsAfterNewSession.some((row) => row.sessionId === newSessionId))
    checkTrue('M6-T2 新白名单会话仅解码新日志且识别统计完整', appended.scannedUsageSessions === 1 && appended.scannedSessions === 3)
    // 走 Worker 使用的真实启动入口，验证日志归属而不是运行态对象。
    {
      const arHome = join(dir, 'ar-home')
      mkdirSync(arHome, { recursive: true })
      const arContext = createPathContext({ workspaceRoot: dir, hostDataRoot: arHome })
      const sessionIdOf = (n) => n === null ? '' : (n === 0 ? 'session-' : '') + '7e47c181-4714-4a07-8000-' + String(n).padStart(12, '0')
      const preset = 'extra-plan'
      // 编号、父编号、预期根编号、预设、委派深度、预期角色。
      const cases = [
        [0, null, 0, preset, 0, 'main'],
        [1, 0, 0, preset + '-planner', 1, 'planner'],
        [2, 1, 0, preset + '-reviewer', 2, 'reviewer'],
        [8, 7, 0, preset + '-executor', 8, 'executor'],
        [9, 8, null, preset + '-executor', 9, 'executor'],
        [10, 20, 20, preset + '-prober', 1, 'prober'],
        [11, 0, 0, preset, 1, 'child'],
        [12, 21, null, preset + '-prober', 2, 'prober'],
        [13, 13, null, preset + '-executor', 2, 'executor'],
        [14, 15, null, preset + '-reviewer', 2, 'reviewer'],
      ]
      const metadataOnly = [
        ...[3, 4, 5, 6, 7].map((n) => [n, n - 1, null, preset + '-executor', n]),
        [15, 14, null, preset + '-reviewer', 2],
      ]
      const tokenUsage = { inputTokens: 1, cacheReadTokens: 2, cacheWriteTokens: 3, outputTokens: 4 }
      const model = 'ar-model'
      const provider = 'ar-provider'
      const seq = 7
      const archiveCases = new Map()
      for (const [n, parent, root, agentPreset, delegationDepth, role] of [...cases, ...metadataOnly, [16, 0, null, preset + '-unknown', 1]]) {
        const sessionId = sessionIdOf(n)
        const parentSessionId = sessionIdOf(parent)
        const events = [sessionEventOf(sessionId, { agentPreset, delegationDepth, parentSession: parentSessionId, origin: n === 0 ? '' : 'subagent' })]
        if (role !== undefined || n === 16) events.push(usageEventOf(seq, tokenUsage, model, provider))
        const path = writeSessionLog('w-ar', sessionId, jsonlOf(events), arHome)
        if (role !== undefined) {
          // 不同会话 mtime 固定错开，验证后续会话不影响早期分组时间。
          const sessionTime = (Date.parse('2026-10-22T00:00:00.000Z') + n * 10000) / 1000
          utimesSync(path, sessionTime, sessionTime)
          archiveCases.set(sessionId, {
            schemaVersion: 2, sessionId, parentSessionId, rootSessionId: sessionIdOf(root), agentPreset, delegationDepth, role,
            model, provider, ...tokenUsage, seq, ts: new Date(statSync(path).mtimeMs).toISOString(),
          })
        }
      }
      const result = usageArchiveModule.startupArchive(arContext, { budgetMs: 5000 })
      const product = decodeArchiveProduct(archiveBytesOf(join(arHome, 'logs', 'dsh-extra-plan', STEP00_ARCHIVE_FILE_NAME)))
      const byId = new Map(product.rows.map((row) => [row.sessionId, row]))
      checkTrue('M6-T2 用量归属：真实启动扫描 17 个会话、16 个白名单日志，产出 10 条唯一数据行', result.status === 'archived' && result.scannedSessions === 17 && result.scannedUsageSessions === 16 && result.scannedRows === 10 && result.rows === 10 && product.noticeLines === 1 && product.rows.length === 10 && byId.size === 10)
      checkTrue('M6-T2 用量归属：纯元数据和未知预设无归档行', [...metadataOnly.map(([n]) => n), 16].every((n) => !byId.has(sessionIdOf(n))))
      const labels = ['主会话', '规划者', '验收者', '执行者深度8', '执行者深度9', '探查者一级缺父', '白名单内默认child', '深层缺父', '自指', '成环']
      for (const [index, [sessionId, expected]] of [...archiveCases].entries()) {
        const actual = byId.get(sessionId)
        checkTrue('M6-T2 用量归属：' + labels[index] + ' 的归档字段精确', isDeepStrictEqual(actual, expected))
      }
    }
    {
      const precisionDir = makeWTemp('dsh-startup-mtime-precision')
      try {
        const precisionHome = join(precisionDir, 'home')
        mkdirSync(precisionHome, { recursive: true })
        const precisionContext = createPathContext({ workspaceRoot: precisionDir, hostDataRoot: precisionHome })
        const precisionSessionId = '6d2f4c8a-1f11-4b2c-8e5a-000000000004'
        const precisionLog = join(precisionHome, 'sessions', 'w1', 'session-' + precisionSessionId, 'session.v4.jsonl.zstd')
        mkdirSync(dirname(precisionLog), { recursive: true })
        writeFileSync(precisionLog, zstdCompressSync(Buffer.from(jsonlOf([
          sessionEventOf(precisionSessionId),
          presetEventOf('extra-plan-executor'),
          usageEventOf(1, { inputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4, outputTokens: 5 }, 'precision-model', 'precision-provider'),
        ]), 'utf8')))
        const precisionArchive = join(precisionHome, 'logs', 'dsh-extra-plan', STEP00_ARCHIVE_FILE_NAME)
        const precisionTenMinute = Date.parse('2026-10-22T00:10:00.000Z')
        utimesSync(precisionLog, precisionTenMinute / 1000, precisionTenMinute / 1000)
        const precisionFirst = usageArchiveModule.startupArchive(precisionContext, { budgetMs: 5000 })
        const precisionFirstRow = decodeArchiveProduct(archiveBytesOf(precisionArchive)).rows[0]
        const precisionFirstBytes = archiveBytesOf(precisionArchive)
        const precisionEqual = usageArchiveModule.startupArchive(precisionContext, { budgetMs: 5000 })
        checkTrue('M6-T2 固定10分mtime解析仍记录文件mtime而非墙钟', precisionFirst.status === 'archived' && precisionFirstRow !== undefined && Date.parse(precisionFirstRow.ts) === precisionTenMinute)
        checkTrue('M6-T2 同ISO毫秒mtime相等跳过且archive字节不变', precisionEqual.status === 'up-to-date' && precisionEqual.scannedRows === 0 && precisionEqual.scannedUsageSessions === 0 && archiveBytesOf(precisionArchive) === precisionFirstBytes)
        const precisionTwelveMinute = Date.parse('2026-10-22T00:12:00.000Z')
        utimesSync(precisionLog, precisionTwelveMinute / 1000, precisionTwelveMinute / 1000)
        const precisionForward = usageArchiveModule.startupArchive(precisionContext, { budgetMs: 5000 })
        const precisionForwardRow = decodeArchiveProduct(archiveBytesOf(precisionArchive)).rows[0]
        const precisionElevenMinute = Date.parse('2026-10-22T00:11:00.000Z')
        utimesSync(precisionLog, precisionElevenMinute / 1000, precisionElevenMinute / 1000)
        const precisionRollback = usageArchiveModule.startupArchive(precisionContext, { budgetMs: 5000 })
        const precisionRollbackRow = decodeArchiveProduct(archiveBytesOf(precisionArchive)).rows[0]
        checkTrue('M6-T2 不同毫秒mtime含前进与回退都重扫且ts严格取文件mtime', precisionForward.status === 'archived' && precisionForward.scannedUsageSessions === 1 && precisionForwardRow !== undefined && Date.parse(precisionForwardRow.ts) === precisionTwelveMinute && precisionRollback.status === 'archived' && precisionRollback.scannedUsageSessions === 1 && precisionRollbackRow !== undefined && Date.parse(precisionRollbackRow.ts) === precisionElevenMinute)
        const precisionLockedBytes = archiveBytesOf(precisionArchive)
        const precisionNewMinute = Date.parse('2026-10-22T00:13:00.000Z')
        utimesSync(precisionLog, precisionNewMinute / 1000, precisionNewMinute / 1000)
        mkdirSync(precisionArchive + '.lock')
        const protectedLockResult = usageArchiveModule.startupArchive(precisionContext, { budgetMs: 5000 })
        checkTrue('M6-T2 09-01 独立锁目标类型非法时不改账本也不清理现存目标', protectedLockResult.status === 'failed' && existsSync(precisionArchive + '.lock') && archiveBytesOf(precisionArchive) === precisionLockedBytes)

      } finally {
        rmSync(precisionDir, { recursive: true, force: true })
      }
    }
    {
      const failureDir = makeWTemp('dsh-startup-scan-failure-retry')
      try {
        const failureHome = join(failureDir, 'home')
        mkdirSync(failureHome, { recursive: true })
        const failureContext = createPathContext({ workspaceRoot: failureDir, hostDataRoot: failureHome })
        const failureSessionId = '6d2f4c8a-1f11-4b2c-8e5a-000000000005'
        const failureLog = join(failureHome, 'sessions', 'w1', 'session-' + failureSessionId, 'session.v4.jsonl.zstd')
        mkdirSync(dirname(failureLog), { recursive: true })
        const failureGoodFrame = zstdCompressSync(Buffer.from(jsonlOf([
          sessionEventOf(failureSessionId),
          presetEventOf('extra-plan-executor'),
          usageEventOf(1, { inputTokens: 13, cacheReadTokens: 14, cacheWriteTokens: 15, outputTokens: 16 }, 'failure-model', 'failure-provider'),
        ]), 'utf8'))
        writeFileSync(failureLog, failureGoodFrame)
        const failureArchive = join(failureHome, 'logs', 'dsh-extra-plan', STEP00_ARCHIVE_FILE_NAME)
        const failureInitial = usageArchiveModule.startupArchive(failureContext, { budgetMs: 5000 })
        const seededMtime = Date.parse('2026-10-22T00:10:00.000Z')
        utimesSync(failureLog, seededMtime / 1000, seededMtime / 1000)
        const failureSeeded = usageArchiveModule.startupArchive(failureContext, { budgetMs: 5000 })
        const failureDiagnostic = join(failureHome, 'logs', 'dsh-extra-plan', 'extra-plan-usage-errors.jsonl')
        checkTrue('M6-T2 正常扫描不预建错误JSONL', failureInitial.status === 'archived' && failureSeeded.status === 'archived' && !existsSync(failureDiagnostic))
        const archiveBeforeFailure = archiveBytesOf(failureArchive)
        const failureRowBefore = decodeArchiveProduct(archiveBeforeFailure).rows.find((row) => row.sessionId === failureSessionId)
        const failureTsBefore = failureRowBefore?.ts
        const badTailMtime = Date.parse('2026-10-22T00:11:00.000Z')
        const badTailBytes = Buffer.concat([failureGoodFrame, Buffer.from([0x28, 0xb5, 0x2f, 0xfd])])
        writeFileSync(failureLog, badTailBytes)
        const scanFailureMessage = '本轮扫描有1个日志未完整解码或指纹不稳定，保留既有archive并等待重试'
        const diagnosticMessage = '诊断引号"中文\n换行'
        const diagnosticExpectedMessage = '读取账本失败 ' + failureArchive + ': ' + diagnosticMessage
        const diagnosticFsOps = {
          readFileSync: (...args) => {
            if (String(args[0]) === failureArchive) {
              const error = new Error(diagnosticMessage)
              error.code = 'fixture-diagnostic'
              throw error
            }
            return readFileSync(...args)
          },
        }
        utimesSync(failureLog, badTailMtime / 1000, badTailMtime / 1000)
        const badTailFirst = usageArchiveModule.startupArchive(failureContext, { budgetMs: 5000 })
        const badTailFirstRow = decodeArchiveProduct(archiveBytesOf(failureArchive)).rows.find((row) => row.sessionId === failureSessionId)
        const diagnosticsAfterFirst = diagnosticRowsOf(failureDiagnostic)
        checkTrue('M6-T2 坏zstd尾帧失败不推进archive/ts且错误JSONL三字段可解析', badTailFirst.status === 'skipped' && badTailFirst.reason === 'scan-failed' && archiveBytesOf(failureArchive) === archiveBeforeFailure && badTailFirstRow?.ts === failureTsBefore && diagnosticsAfterFirst.length === 1 && diagnosticRowIsExact(diagnosticsAfterFirst[0], 'scan-failed', scanFailureMessage))
        const badTailSecond = usageArchiveModule.startupArchive(failureContext, { budgetMs: 5000 })
        const badTailSecondRow = decodeArchiveProduct(archiveBytesOf(failureArchive)).rows.find((row) => row.sessionId === failureSessionId)
        const diagnosticsAfterSecond = diagnosticRowsOf(failureDiagnostic)
        checkTrue('M6-T2 文件不变连续失败仍持续重试且archive/ts不推进、错误JSONL追加不覆盖', badTailSecond.status === 'skipped' && badTailSecond.reason === 'scan-failed' && archiveBytesOf(failureArchive) === archiveBeforeFailure && badTailSecondRow?.ts === failureTsBefore && diagnosticsAfterSecond.length === 2 && diagnosticsAfterSecond.every((row) => diagnosticRowIsExact(row, 'scan-failed', scanFailureMessage)))
        writeFileSync(failureLog, failureGoodFrame)
        utimesSync(failureLog, badTailMtime / 1000, badTailMtime / 1000)
        const recovered = usageArchiveModule.startupArchive(failureContext, { budgetMs: 5000 })
        const recoveredArchive = archiveBytesOf(failureArchive)
        const recoveredRow = decodeArchiveProduct(recoveredArchive).rows.find((row) => row.sessionId === failureSessionId)
        const recoveredHealthy = usageArchiveModule.startupArchive(failureContext, { budgetMs: 5000 })
        checkTrue('M6-T2 修复后推进到文件mtime并在下一次真正up-to-date', recovered.status === 'archived' && recovered.scannedRows === 1 && recovered.scannedUsageSessions === 1 && recoveredArchive !== archiveBeforeFailure && recoveredRow !== undefined && Date.parse(recoveredRow.ts) === badTailMtime && recoveredHealthy.status === 'up-to-date' && recoveredHealthy.reason === 'no-changed-logs' && recoveredHealthy.scannedRows === 0 && recoveredHealthy.scannedUsageSessions === 0 && diagnosticRowsOf(failureDiagnostic).length === 2)
        const diagnosticBeforeFailure = archiveBytesOf(failureArchive)
        const diagnosticFailure = usageArchiveModule.startupArchive(failureContext, { budgetMs: 5000, fsOps: diagnosticFsOps })
        const diagnosticsAfterEscapedMessage = diagnosticRowsOf(failureDiagnostic)
        checkTrue('M6-T2 fsOps故障注入的引号中文换行消息保持单行JSONL语义', diagnosticFailure.status === 'failed' && diagnosticFailure.reason === 'fixture-diagnostic' && archiveBytesOf(failureArchive) === diagnosticBeforeFailure && diagnosticsAfterEscapedMessage.length === 3 && diagnosticRowIsExact(diagnosticsAfterEscapedMessage[2], 'fixture-diagnostic', diagnosticExpectedMessage))
        const emptySessionId = '6d2f4c8a-1f11-4b2c-8e5a-000000000006'
        const emptyLog = join(failureHome, 'sessions', 'w1', 'session-' + emptySessionId, 'session.v4.jsonl.zstd')
        mkdirSync(dirname(emptyLog), { recursive: true })
        writeFileSync(emptyLog, zstdCompressSync(Buffer.from(jsonlOf([sessionEventOf(emptySessionId), presetEventOf('extra-plan-executor')]), 'utf8')))
        const emptyMtime = Date.parse('2026-10-22T00:13:00.000Z')
        utimesSync(emptyLog, emptyMtime / 1000, emptyMtime / 1000)
        const emptyUsage = usageArchiveModule.startupArchive(failureContext, { budgetMs: 5000 })
        const emptyRows = decodeArchiveProduct(archiveBytesOf(failureArchive)).rows
        const archiveBeforeBadJson = archiveBytesOf(failureArchive)
        checkTrue('M6-T2 未入账无有效用量不造占位行且无额外长期文件', emptyUsage.status === 'archived' && !emptyRows.some((row) => row.sessionId === emptySessionId) && archiveResiduals(dirname(failureArchive)).length === 0)
        const badJsonFrame = zstdCompressSync(Buffer.from('{"type":"assistant/message"\n', 'utf8'))
        const jsonFailureMtime = Date.parse('2026-10-22T00:14:00.000Z')
        writeFileSync(failureLog, Buffer.concat([failureGoodFrame, badJsonFrame]))
        utimesSync(failureLog, jsonFailureMtime / 1000, jsonFailureMtime / 1000)
        const badJson = usageArchiveModule.startupArchive(failureContext, { budgetMs: 5000 })
        checkTrue('M6-T2 目标JSON事件解析失败不推进成功水位', badJson.status === 'skipped' && badJson.reason === 'scan-failed' && archiveBytesOf(failureArchive) === archiveBeforeBadJson && diagnosticRowsOf(failureDiagnostic).length === 4 && archiveResiduals(dirname(failureArchive)).length === 0)
      } finally {
        rmSync(failureDir, { recursive: true, force: true })
      }
    }

  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

{
  const targetBindingRoot = makeWTemp('dsh-startup-target-binding')
  const targetBindingHome = join(targetBindingRoot, 'home')
  const targetBindingContext = createPathContext({ workspaceRoot: targetBindingRoot, hostDataRoot: targetBindingHome })
  const targetBindingArchive = join(targetBindingHome, 'logs', 'dsh-extra-plan', STEP00_ARCHIVE_FILE_NAME)
  const targetBindingRelative = 'logs/dsh-extra-plan/' + STEP00_ARCHIVE_FILE_NAME
  const targetBindingWArchive = join(targetBindingRoot, targetBindingRelative)
  const targetBindingWLock = targetBindingWArchive + '.lock'
  const targetBindingSessionId = '6d2f4c8a-1f11-4b2c-8e5a-0000000000a7'
  const targetBindingLog = join(targetBindingHome, 'sessions', 'w1', 'session-' + targetBindingSessionId, 'session.v4.jsonl.zstd')
  const targetBindingDiagnostic = join(dirname(targetBindingArchive), 'extra-plan-usage-errors.jsonl')
  const targetBindingJsonl = (events) => events.map((event) => JSON.stringify(event)).join(String.fromCharCode(10)) + String.fromCharCode(10)
  const { createHash } = await import('node:crypto')
  const { appendFileSync: targetBindingAppendFileSync } = await import('node:fs')
  const targetBindingDigest = (bytes) => createHash('sha256').update(bytes).digest('hex')
  const targetBindingLogInputs = []
  const targetBindingSnapshot = (path) => {
    if (!existsSync(path)) return { exists: false, bytes: 0, sha256: null }
    const bytes = readFileSync(path)
    return { exists: true, bytes: bytes.length, sha256: targetBindingDigest(bytes) }
  }
  const targetBindingSnapshotSet = () => ({
    hArchive: targetBindingSnapshot(targetBindingArchive),
    hLock: targetBindingSnapshot(targetBindingArchive + '.lock'),
    cwdArchive: targetBindingSnapshot(targetBindingWArchive),
    cwdLock: targetBindingSnapshot(targetBindingWLock),
    diagnostic: targetBindingSnapshot(targetBindingDiagnostic),
  })
  const targetBindingWriteSession = (phase, tokens, mtime) => {
    mkdirSync(dirname(targetBindingLog), { recursive: true })
    const input = Buffer.from(targetBindingJsonl([
      { type: 'session', version: 4, id: targetBindingSessionId, cwd: targetBindingRoot, createdAt: Date.UTC(2026, 9, 22), agentPreset: '', delegationDepth: 0, parentSession: '', origin: '' },
      { type: 'agent-preset/selected', agentPreset: 'extra-plan-executor', time: Date.UTC(2026, 9, 22, 0, 0, 1) },
      { type: 'assistant/message', seq: 1, time: Date.UTC(2026, 9, 22, 0, 0, 1), data: { usage: tokens, message: { source: { model: 'target-binding-model', provider: 'target-binding-provider' } } } }
    ]), 'utf8')
    const compressed = zstdCompressSync(input)
    targetBindingLogInputs.push({ phase, inputBytes: input.length, inputSha256: targetBindingDigest(input), compressedBytes: compressed.length, compressedSha256: targetBindingDigest(compressed) })
    writeFileSync(targetBindingLog, compressed)
    utimesSync(targetBindingLog, mtime / 1000, mtime / 1000)
  }
  const targetBindingIo = { read: [], write: [], publish: [], release: [], mkdir: [], append: [] }
  const targetBindingResetIo = () => {
    targetBindingIo.read.length = 0
    targetBindingIo.write.length = 0
    targetBindingIo.publish.length = 0
    targetBindingIo.release.length = 0
    targetBindingIo.mkdir.length = 0
    targetBindingIo.append.length = 0
  }
  const targetBindingFsOps = {
    readFileSync: (...args) => { targetBindingIo.read.push(String(args[0])); return readFileSync(...args) },
    writeFileSync: (...args) => { targetBindingIo.write.push(String(args[0])); return writeFileSync(...args) },
    renameSync: (...args) => { targetBindingIo.publish.push([String(args[0]), String(args[1])]); return renameSync(...args) },
    unlinkSync: (...args) => { targetBindingIo.release.push(String(args[0])); return unlinkSync(...args) },
    mkdirSync: (...args) => { targetBindingIo.mkdir.push(String(args[0])); return mkdirSync(...args) },
    appendFileSync: (...args) => { targetBindingIo.append.push(String(args[0])); return targetBindingAppendFileSync(...args) },
  }
  const { createRequire, syncBuiltinESMExports } = await import('node:module')
  const targetBindingNativeFs = createRequire(import.meta.url)('node:fs')
  const targetBindingOriginalOpenSync = targetBindingNativeFs.openSync
  const targetBindingNativeWx = []
  targetBindingNativeFs.openSync = (...args) => {
    if (String(args[1]) === 'wx' && String(args[0]).endsWith('.lock')) targetBindingNativeWx.push(String(args[0]))
    return targetBindingOriginalOpenSync(...args)
  }
  syncBuiltinESMExports()
  const targetBindingOriginalCwd = process.cwd()
  const targetBindingFailuresBefore = fail
  try {
    mkdirSync(targetBindingHome, { recursive: true })
    targetBindingWriteSession('seed', { inputTokens: 1, cacheReadTokens: 2, cacheWriteTokens: 3, outputTokens: 4 }, Date.parse('2026-10-22T00:20:00.000Z'))
    const targetBindingSeed = usageArchiveModule.startupArchive(targetBindingContext, { budgetMs: 5000 })
    const targetBindingHBefore = readFileSync(targetBindingArchive)
    const targetBindingWText = targetBindingHBefore.toString('utf8').split(String.fromCharCode(10)).filter(Boolean).map((line) => {
      const row = JSON.parse(line)
      if (row.schemaVersion === 2) row.ts = '2026-10-22T00:00:00.000Z'
      return JSON.stringify(row)
    }).join(String.fromCharCode(10)) + String.fromCharCode(10)
    mkdirSync(dirname(targetBindingWArchive), { recursive: true })
    writeFileSync(targetBindingWArchive, targetBindingWText, 'utf8')
    writeFileSync(targetBindingWLock, 'cwd-lock-sentinel', 'utf8')
    const targetBindingWBefore = readFileSync(targetBindingWArchive)
    const targetBindingWLockBefore = readFileSync(targetBindingWLock)
    process.chdir(targetBindingRoot)
    const targetBindingRelativeBefore = targetBindingSnapshotSet()
    targetBindingResetIo()
    targetBindingNativeWx.length = 0
    const targetBindingRelativeNoChange = usageArchiveModule.startupArchive(targetBindingContext, { archivePath: targetBindingRelative, budgetMs: 5000, fsOps: targetBindingFsOps })
    const targetBindingHAfterRelative = readFileSync(targetBindingArchive)
    const targetBindingWAfterRelative = readFileSync(targetBindingWArchive)
    const targetBindingRelativeAfter = targetBindingSnapshotSet()
    checkTrue('G1-M2 相对请求只读H绝对账本且无变化早返、不读cwd同名账本/锁', targetBindingSeed.status === 'archived' && targetBindingRelativeNoChange.status === 'up-to-date' && targetBindingRelativeNoChange.archivePath === targetBindingArchive && targetBindingIo.read.length > 0 && targetBindingIo.read.every((path) => path === targetBindingArchive) && targetBindingIo.write.length === 0 && targetBindingIo.publish.length === 0 && targetBindingIo.release.length === 0 && targetBindingNativeWx.length === 0 && targetBindingHAfterRelative.equals(targetBindingHBefore) && targetBindingWAfterRelative.equals(targetBindingWBefore) && readFileSync(targetBindingWLock).equals(targetBindingWLockBefore))
    const targetBindingRelativeObserved = { reads: targetBindingIo.read.slice(), writes: targetBindingIo.write.slice(), publishes: targetBindingIo.publish.slice(), releases: targetBindingIo.release.slice(), nativeWx: targetBindingNativeWx.slice() }
    const targetBindingAbsoluteBefore = targetBindingSnapshotSet()
    targetBindingResetIo()
    targetBindingNativeWx.length = 0
    const targetBindingAbsoluteNoChange = usageArchiveModule.startupArchive(targetBindingContext, { archivePath: targetBindingArchive, budgetMs: 5000, fsOps: targetBindingFsOps })
    const targetBindingAbsoluteAfter = targetBindingSnapshotSet()
    checkTrue('G1-M2 绝对请求与相对请求同一H目标且无变化零发布零释放', targetBindingAbsoluteNoChange.status === 'up-to-date' && targetBindingAbsoluteNoChange.archivePath === targetBindingArchive && targetBindingIo.read.length > 0 && targetBindingIo.read.every((path) => path === targetBindingArchive) && targetBindingIo.write.length === 0 && targetBindingIo.publish.length === 0 && targetBindingIo.release.length === 0 && targetBindingNativeWx.length === 0 && readFileSync(targetBindingArchive).equals(targetBindingHBefore) && readFileSync(targetBindingWArchive).equals(targetBindingWBefore) && readFileSync(targetBindingWLock).equals(targetBindingWLockBefore))
    const targetBindingAbsoluteObserved = { reads: targetBindingIo.read.slice(), writes: targetBindingIo.write.slice(), publishes: targetBindingIo.publish.slice(), releases: targetBindingIo.release.slice(), nativeWx: targetBindingNativeWx.slice() }
    targetBindingWriteSession('changed', { inputTokens: 10, cacheReadTokens: 20, cacheWriteTokens: 30, outputTokens: 40 }, Date.parse('2026-10-22T00:21:00.000Z'))
    writeFileSync(targetBindingArchive + '.lock', 'h-lock-sentinel', 'utf8')
    const targetBindingBusyBefore = targetBindingSnapshotSet()
    const targetBindingBusyLockBefore = readFileSync(targetBindingArchive + '.lock')
    targetBindingResetIo()
    targetBindingNativeWx.length = 0
    const targetBindingBusy = usageArchiveModule.startupArchive(targetBindingContext, { archivePath: targetBindingRelative, budgetMs: 5000, fsOps: targetBindingFsOps })
    const targetBindingBusyLockAfter = readFileSync(targetBindingArchive + '.lock')
    const targetBindingBusyAfter = targetBindingSnapshotSet()
    checkTrue('G1-M2 变化时H真实wx锁被占用返回lock-busy且不删H锁/不发布', targetBindingBusy.status === 'skipped' && targetBindingBusy.reason === 'lock-busy' && targetBindingBusyLockAfter.equals(targetBindingBusyLockBefore) && targetBindingDigest(targetBindingBusyLockAfter) === targetBindingDigest(targetBindingBusyLockBefore) && targetBindingBusyAfter.hLock.sha256 === targetBindingBusyBefore.hLock.sha256 && existsSync(targetBindingArchive + '.lock') && targetBindingNativeWx.includes(targetBindingArchive + '.lock') && targetBindingIo.publish.length === 0 && targetBindingIo.release.length === 0 && readFileSync(targetBindingArchive).equals(targetBindingHBefore))
    const targetBindingBusyObserved = { reads: targetBindingIo.read.slice(), writes: targetBindingIo.write.slice(), publishes: targetBindingIo.publish.slice(), releases: targetBindingIo.release.slice(), nativeWx: targetBindingNativeWx.slice() }
    unlinkSync(targetBindingArchive + '.lock')
    const targetBindingChangedBefore = targetBindingSnapshotSet()
    targetBindingResetIo()
    targetBindingNativeWx.length = 0
    const targetBindingChanged = usageArchiveModule.startupArchive(targetBindingContext, { archivePath: targetBindingRelative, budgetMs: 5000, fsOps: targetBindingFsOps })
    const targetBindingHAfterChanged = readFileSync(targetBindingArchive)
    const targetBindingWAfterChanged = readFileSync(targetBindingWArchive)
    const targetBindingWLockAfterChanged = readFileSync(targetBindingWLock)
    const targetBindingChangedAfter = targetBindingSnapshotSet()
    checkTrue('G1-M2 解锁后变化请求真实发布到H、原生wx与注入读写释放路径同一绝对目标', targetBindingChanged.status === 'archived' && targetBindingChanged.archivePath === targetBindingArchive && !targetBindingHAfterChanged.equals(targetBindingHBefore) && targetBindingIo.read.length > 0 && targetBindingIo.read.every((path) => path === targetBindingArchive) && targetBindingIo.write.length > 0 && targetBindingIo.write.every((path) => path.startsWith(dirname(targetBindingArchive))) && targetBindingIo.publish.some((paths) => paths[1] === targetBindingArchive) && targetBindingIo.release.includes(targetBindingArchive + '.lock') && targetBindingNativeWx.includes(targetBindingArchive + '.lock') && !existsSync(targetBindingArchive + '.lock') && targetBindingWAfterChanged.equals(targetBindingWBefore) && targetBindingWLockAfterChanged.equals(targetBindingWLockBefore))
    const targetBindingChangedObserved = { reads: targetBindingIo.read.slice(), writes: targetBindingIo.write.slice(), publishes: targetBindingIo.publish.slice(), releases: targetBindingIo.release.slice(), nativeWx: targetBindingNativeWx.slice() }
    const targetBindingHBeforeReject = readFileSync(targetBindingArchive)
    const targetBindingWBeforeReject = readFileSync(targetBindingWArchive)
    const targetBindingWLockBeforeReject = readFileSync(targetBindingWLock)
    const targetBindingRejectedBefore = targetBindingSnapshotSet()
    const targetBindingDiagnosticBeforeRows = targetBindingRejectedBefore.diagnostic.exists ? readFileSync(targetBindingDiagnostic, 'utf8').split(String.fromCharCode(10)).filter(Boolean).map((line) => JSON.parse(line)) : []
    targetBindingResetIo()
    targetBindingNativeWx.length = 0
    const targetBindingRejected = usageArchiveModule.startupArchive(targetBindingContext, { archivePath: targetBindingWArchive, budgetMs: 5000, fsOps: targetBindingFsOps })
    const targetBindingRejectedAfter = targetBindingSnapshotSet()
    const targetBindingDiagnosticAfterRows = targetBindingRejectedAfter.diagnostic.exists ? readFileSync(targetBindingDiagnostic, 'utf8').split(String.fromCharCode(10)).filter(Boolean).map((line) => JSON.parse(line)) : []
    checkTrue('G1-M2 H外W目标拒绝且不读写目标、不创建W锁（仅允许标准诊断）', targetBindingRejected.status === 'failed' && targetBindingRejected.reason === 'ROOT_ESCAPE' && targetBindingRejectedAfter.hArchive.sha256 === targetBindingRejectedBefore.hArchive.sha256 && targetBindingRejectedAfter.cwdArchive.sha256 === targetBindingRejectedBefore.cwdArchive.sha256 && targetBindingRejectedAfter.cwdLock.sha256 === targetBindingRejectedBefore.cwdLock.sha256 && targetBindingIo.read.length === 0 && targetBindingIo.write.length === 0 && targetBindingIo.publish.length === 0 && targetBindingIo.release.length === 0 && targetBindingIo.mkdir.length === 2 && targetBindingIo.mkdir.every((path) => path === dirname(targetBindingArchive)) && targetBindingIo.append.length === 1 && targetBindingIo.append[0] === targetBindingDiagnostic && targetBindingNativeWx.length === 0 && targetBindingDiagnosticAfterRows.length === targetBindingDiagnosticBeforeRows.length + 1 && targetBindingDiagnosticAfterRows.at(-1)?.reason === 'ROOT_ESCAPE' && targetBindingIo.read.every((path) => path !== targetBindingWArchive) && targetBindingIo.write.every((path) => path !== targetBindingWArchive) && targetBindingIo.publish.every((paths) => paths[0] !== targetBindingWArchive && paths[1] !== targetBindingWArchive) && targetBindingIo.release.every((path) => path !== targetBindingWArchive + '.lock') && readFileSync(targetBindingArchive).equals(targetBindingHBeforeReject) && readFileSync(targetBindingWArchive).equals(targetBindingWBeforeReject) && readFileSync(targetBindingWLock).equals(targetBindingWLockBeforeReject))
    const targetBindingRejectedObserved = { reads: targetBindingIo.read.slice(), writes: targetBindingIo.write.slice(), publishes: targetBindingIo.publish.slice(), releases: targetBindingIo.release.slice(), nativeWx: targetBindingNativeWx.slice() }
    if (output.mode === 'full' || fail > targetBindingFailuresBefore) console.log('G1_STARTUP_TARGET_BINDING=' + JSON.stringify({ requested: { relative: targetBindingRelative, absolute: targetBindingArchive, rejected: targetBindingWArchive }, seed: targetBindingSeed, relativeNoChange: targetBindingRelativeNoChange, absoluteNoChange: targetBindingAbsoluteNoChange, busy: targetBindingBusy, changed: targetBindingChanged, rejected: targetBindingRejected, observed: { relativeNoChange: targetBindingRelativeObserved, absoluteNoChange: targetBindingAbsoluteObserved, busy: targetBindingBusyObserved, changed: targetBindingChangedObserved, rejected: targetBindingRejectedObserved }, inputs: targetBindingLogInputs, snapshots: { relativeNoChange: { before: targetBindingRelativeBefore, after: targetBindingRelativeAfter }, absoluteNoChange: { before: targetBindingAbsoluteBefore, after: targetBindingAbsoluteAfter }, busy: { before: targetBindingBusyBefore, after: targetBindingBusyAfter, lockBeforeSha256: targetBindingDigest(targetBindingBusyLockBefore), lockAfterSha256: targetBindingDigest(targetBindingBusyLockAfter) }, changed: { before: targetBindingChangedBefore, after: targetBindingChangedAfter }, rejected: { before: targetBindingRejectedBefore, after: targetBindingRejectedAfter } }, diagnostic: { beforeRows: targetBindingDiagnosticBeforeRows.length, afterRows: targetBindingDiagnosticAfterRows.length, lastReason: targetBindingDiagnosticAfterRows.at(-1)?.reason || null }, artifacts: { hArchive: targetBindingArchive, cwdArchive: targetBindingWArchive, cwdLock: targetBindingWLock, hArchiveSha256: targetBindingDigest(readFileSync(targetBindingArchive)), cwdArchiveSha256: targetBindingDigest(readFileSync(targetBindingWArchive)), cwdLockSha256: targetBindingDigest(readFileSync(targetBindingWLock)) } }))
  } finally {
    process.chdir(targetBindingOriginalCwd)
    targetBindingNativeFs.openSync = targetBindingOriginalOpenSync
    syncBuiltinESMExports()
    rmSync(targetBindingRoot, { recursive: true, force: true })
  }
}
// ── M6-WORKER：默认真实Worker、取消提交线与非阻塞响应矩阵 ──
{
  const workerMatrixRoot = makeWTemp('dsh-worker-matrix')
  const busyMarker = join(workerMatrixRoot, 'busy-running.marker')
  const cancelledMarker = join(workerMatrixRoot, 'cancelled-running.marker')
  const queueMarker = join(workerMatrixRoot, 'queue-running.marker')
  const syncRoot = join(workerMatrixRoot, 'sync')
  const workerRoot = join(workerMatrixRoot, 'worker')
  const failureRoot = join(workerMatrixRoot, 'failure')
  mkdirSync(syncRoot, { recursive: true })
  mkdirSync(workerRoot, { recursive: true })
  mkdirSync(failureRoot, { recursive: true })
  const matrixJsonl = (events) => events.map((event) => JSON.stringify(event)).join('\n') + '\n'
  const matrixSessionEvent = (id, patch = {}) => ({ type: 'session', version: 4, id, cwd: workerMatrixRoot, createdAt: Date.UTC(2026, 9, 22), agentPreset: '', delegationDepth: 0, parentSession: '', origin: '', ...patch })
  const matrixPresetEvent = (preset) => ({ type: 'agent-preset/selected', agentPreset: preset, time: Date.UTC(2026, 9, 22, 0, 0, 1) })
  const matrixUsageEvent = (seq, inputTokens, model = 'worker-model', provider = 'worker-provider') => ({ type: 'assistant/message', seq, time: Date.UTC(2026, 9, 22, 0, 0, seq), data: { usage: { inputTokens, cacheReadTokens: inputTokens + 1, cacheWriteTokens: inputTokens + 2, outputTokens: inputTokens + 3 }, message: { source: { model, provider } } } })
  const matrixLogOf = (home, id, inputTokens = 1, preset = 'extra-plan-executor') => {
    const log = join(home, 'sessions', 'w1', 'session-' + id, 'session.v4.jsonl.zstd')
    mkdirSync(dirname(log), { recursive: true })
    writeFileSync(log, zstdCompressSync(Buffer.from(matrixJsonl([matrixSessionEvent(id), matrixPresetEvent(preset), matrixUsageEvent(1, inputTokens)]), 'utf8')))
    return log
  }
  const matrixArchiveOf = (home) => join(home, 'logs', 'dsh-extra-plan', STEP00_ARCHIVE_FILE_NAME)
  const matrixEmptyLogOf = (home, id, preset = 'extra-plan-executor') => {
    const log = join(home, 'sessions', 'w1', 'session-' + id, 'session.v4.jsonl.zstd')
    mkdirSync(dirname(log), { recursive: true })
    writeFileSync(log, zstdCompressSync(Buffer.from(matrixJsonl([matrixSessionEvent(id), matrixPresetEvent(preset)]), 'utf8')))
    return log
  }
  const matrixHomeOf = (root) => join(root, 'home')
  const runBackground = async (owner, context, options = {}) => (await startUsageLedgerBackground(owner, context, options)).done
  const workerSourceOf = (resultStatus, busy, markerPath) => [
    "import { parentPort, threadId, workerData } from 'node:worker_threads'",
    "import { writeFileSync } from 'node:fs'",
    "const release = new Int32Array(workerData.cancelBuffer)",
    "let finished = false",
    "let runStarted = false",
    "const finish = (status) => { if (finished) return; finished = true; const result = { status }; if (status === 'cancelled') result.reason = 'cancel-requested'; parentPort.postMessage({ type: 'result', version: 1, id: workerData.id, result }); parentPort.close() }",
    "parentPort.postMessage({ type: 'ready', version: 1, id: workerData.id, threadId })",
    "parentPort.on('message', (message) => {",
    "  if (message.type === 'cancel') { Atomics.store(release, 0, 1); if (!runStarted) finish('cancelled'); return }",
    "  if (message.type !== 'run' || runStarted) return",
    "  runStarted = true",
    "  parentPort.postMessage({ type: 'running', version: 1, id: workerData.id, threadId })",
    busy ? "  let progress = false; while (Atomics.load(release, 0) === 0) { let value = 0; for (let index = 0; index < 50000; index += 1) value = (value + index) & 65535; if (!progress) { progress = true; writeFileSync(" + JSON.stringify(markerPath).replaceAll('\\', '/') + ", 'busy-progress') } }" : "  writeFileSync(" + JSON.stringify(markerPath).replaceAll('\\', '/') + ", 'quick-progress')",
    "  finish('" + resultStatus + "')",
    "})",
  ].join('\n')
  let busyWorkerFile
  let cancelledWorkerFile
  let quickWorkerFile
  const waitForMarker = async (markerPath, state) => {
    for (let index = 0; index < 100000; index += 1) {
      if (existsSync(markerPath) && (state === undefined || state.runningSeen === true)) return true
      await new Promise((resolve) => setImmediate(resolve))
    }
    return existsSync(markerPath) && (state === undefined || state.runningSeen === true)
  }
  let server
  let busyHandle
  let cancelledHandle
  const busyState = { runningSeen: false }
  const cancelledState = { runningSeen: false }
  const singleState = { runningSeen: false }
  const workerWithRunningObserver = (workerFile, state, workerOptions) => {
    const worker = new Worker(workerFile, workerOptions)
    worker.on('message', (message) => { if (message !== null && typeof message === 'object' && message.type === 'running') state.runningSeen = true })
    return worker
  }
  try {
    busyWorkerFile = join(workerMatrixRoot, 'busy-worker.mjs')
    cancelledWorkerFile = join(workerMatrixRoot, 'cancelled-worker.mjs')
    quickWorkerFile = join(workerMatrixRoot, 'quick-worker.mjs')
    writeFileSync(busyWorkerFile, workerSourceOf('archived', true, busyMarker), 'utf8')
    writeFileSync(cancelledWorkerFile, workerSourceOf('cancelled', true, cancelledMarker), 'utf8')
    writeFileSync(quickWorkerFile, workerSourceOf('archived', false, queueMarker), 'utf8')
    const parseEmbeddedWorker = (sourcePath) => {
      const source = readFileSync(sourcePath, 'utf8').split('\n').filter((line) => !line.startsWith('import ')).join('\n')
      try {
        new Function(source)
        return ''
      } catch (error) {
        return String(error && error.message || error)
      }
    }
    const embeddedParseErrors = [busyWorkerFile, cancelledWorkerFile, quickWorkerFile].map(parseEmbeddedWorker).filter((message) => message !== '')
    checkTrue('M6-WORKER 内嵌Worker正文展开后逐文件解析回放' + (embeddedParseErrors.length === 0 ? '' : ' [' + embeddedParseErrors.join('; ') + ']'), embeddedParseErrors.length === 0)
    const syncHome = matrixHomeOf(syncRoot)
    const workerHome = matrixHomeOf(workerRoot)
    const failureHome = matrixHomeOf(failureRoot)
    mkdirSync(syncHome, { recursive: true })
    mkdirSync(workerHome, { recursive: true })
    mkdirSync(failureHome, { recursive: true })
    const workerLedgerDir = join(workerHome, 'logs', 'dsh-extra-plan')
    const failureLedgerDir = join(failureHome, 'logs', 'dsh-extra-plan')
    mkdirSync(workerLedgerDir, { recursive: true })
    mkdirSync(failureLedgerDir, { recursive: true })
    for (const [index, name] of SHARED_LOG_NAMES.entries()) {
      writeFileSync(join(workerLedgerDir, name), JSON.stringify({ fixture: 'worker-shared-log', index }) + '\n', 'utf8')
      writeFileSync(join(failureLedgerDir, name), JSON.stringify({ fixture: 'worker-failure-shared-log', index }) + '\n', 'utf8')
    }
    const workerSharedLogSnapshot = snapshotNamedFiles(workerLedgerDir, SHARED_LOG_NAMES)
    const failureSharedLogSnapshot = snapshotNamedFiles(failureLedgerDir, SHARED_LOG_NAMES)
    const matrixSessionId = '6d2f4c8a-1f11-4b2c-8e5a-000000000010'
    const syncLog = matrixLogOf(syncHome, matrixSessionId, 11)
    const workerLog = matrixLogOf(workerHome, matrixSessionId, 11)
    const fixedMtime = Date.parse('2026-10-22T00:01:00.000Z')
    utimesSync(syncLog, fixedMtime / 1000, fixedMtime / 1000)
    utimesSync(workerLog, fixedMtime / 1000, fixedMtime / 1000)
    const syncContext = createPathContext({ workspaceRoot: syncRoot, hostDataRoot: syncHome })
    const workerContext = createPathContext({ workspaceRoot: workerRoot, hostDataRoot: workerHome })
    const syncFirst = usageArchiveModule.startupArchive(syncContext, { budgetMs: 5000 })
    const defaultOwner = {}
    const defaultFirst = await runBackground(defaultOwner, workerContext)
    const syncArchiveBytes = archiveBytesOf(matrixArchiveOf(syncHome))
    const workerArchiveBytes = archiveBytesOf(matrixArchiveOf(workerHome))
    checkTrue('M6-WORKER 默认真实Worker首次归档与同步基准对拍且threadId非主线程', syncFirst.status === 'archived' && defaultFirst.status === 'archived' && workerArchiveBytes === syncArchiveBytes && defaultFirst.threadId > 0)
    const defaultHealthy = await runBackground(defaultOwner, workerContext)
    checkTrue('M6-WORKER 默认Worker健康重复调用up-to-date且零锁零写', defaultHealthy.status === 'up-to-date' && defaultHealthy.scannedRows === 0 && archiveResiduals(workerLedgerDir, SHARED_LOG_NAMES).length === 0 && namedFilesUnchanged(workerLedgerDir, workerSharedLogSnapshot))
    const equalBytesBefore = archiveBytesOf(matrixArchiveOf(workerHome))
    const equalMtime = await runBackground(defaultOwner, workerContext)
    checkTrue('M6-WORKER 同ISO毫秒mtime相等up-to-date且零完整用量重扫', equalMtime.status === 'up-to-date' && equalMtime.scannedRows === 0 && equalMtime.scannedUsageSessions === 0 && archiveBytesOf(matrixArchiveOf(workerHome)) === equalBytesBefore)
    const forwardMtime = Date.parse('2026-10-22T00:02:00.000Z')
    utimesSync(workerLog, forwardMtime / 1000, forwardMtime / 1000)
    const workerForward = await runBackground(defaultOwner, workerContext)
    const workerForwardRow = decodeArchiveProduct(archiveBytesOf(matrixArchiveOf(workerHome))).rows[0]
    const rollbackMtime = Date.parse('2026-10-22T00:00:00.000Z')
    utimesSync(workerLog, rollbackMtime / 1000, rollbackMtime / 1000)
    const workerRollback = await runBackground(defaultOwner, workerContext)
    const workerRollbackRow = decodeArchiveProduct(archiveBytesOf(matrixArchiveOf(workerHome))).rows[0]
    checkTrue('M6-WORKER 不同mtime含前进与回退均重扫且ts取文件mtime', workerForward.status === 'archived' && workerForward.scannedUsageSessions === 1 && workerForwardRow !== undefined && Date.parse(workerForwardRow.ts) === forwardMtime && workerRollback.status === 'archived' && workerRollback.scannedUsageSessions === 1 && workerRollbackRow !== undefined && Date.parse(workerRollbackRow.ts) === rollbackMtime && archiveResiduals(workerLedgerDir, SHARED_LOG_NAMES).length === 0 && namedFilesUnchanged(workerLedgerDir, workerSharedLogSnapshot))
    const failureSessionId = '6d2f4c8a-1f11-4b2c-8e5a-000000000011'
    const failureLog = matrixLogOf(failureHome, failureSessionId, 21)
    const failureGoodBytes = readFileSync(failureLog)
    const failureContext = createPathContext({ workspaceRoot: failureRoot, hostDataRoot: failureHome })
    const failureOwner = {}
    const failureFirst = await runBackground(failureOwner, failureContext)
    const failureArchive = matrixArchiveOf(failureHome)
    const failureArchiveBefore = archiveBytesOf(failureArchive)
    const failureRowBefore = decodeArchiveProduct(failureArchiveBefore).rows.find((row) => row.sessionId === failureSessionId)
    const failureTsBefore = failureRowBefore?.ts
    const refusedEnumeration = (code) => ({ readdirSync() { throw Object.assign(new Error('fixture scan failure'), { code }) } })
    const blockedArchive = join(failureLedgerDir, 'extra-plan-fixture-not-published.jsonl')
    const deniedScan = usageArchiveModule.startupArchive(failureContext, { fsOps: refusedEnumeration('EACCES') })
    const ioScan = usageArchiveModule.startupArchive(failureContext, { archivePath: blockedArchive, fsOps: refusedEnumeration('EIO') })
    const disappearedScan = usageArchiveModule.startupArchive(failureContext, { fsOps: refusedEnumeration('ENOENT') })
    checkTrue('M6 枚举权限和 IO 失败不得按空会话发布或覆盖账本', deniedScan.status === 'skipped' && deniedScan.reason === 'scan-failed' && ioScan.status === 'skipped' && ioScan.reason === 'scan-failed' && archiveBytesOf(failureArchive) === failureArchiveBefore && !existsSync(blockedArchive))
    checkTrue('M6 已消失的扫描目录按正常缺失处理', disappearedScan.status === 'up-to-date' && archiveBytesOf(failureArchive) === failureArchiveBefore)
    checkTrue('M6-WORKER 默认失败夹具终态目录符合白名单', failureFirst.status === 'archived' && archiveResiduals(failureLedgerDir, SHARED_LOG_NAMES).length === 0 && namedFilesUnchanged(failureLedgerDir, failureSharedLogSnapshot))
    writeFileSync(failureLog, Buffer.concat([failureGoodBytes, Buffer.from([0xfd, 0x2f, 0xb5, 0x28])]))
    utimesSync(failureLog, Date.parse('2026-10-22T00:04:00.000Z') / 1000, Date.parse('2026-10-22T00:04:00.000Z') / 1000)
    const failureBadFirst = await runBackground(failureOwner, failureContext)
    const failureBadFirstRow = decodeArchiveProduct(archiveBytesOf(failureArchive)).rows.find((row) => row.sessionId === failureSessionId)
    const failureBadSecond = await runBackground(failureOwner, failureContext)
    const failureBadSecondRow = decodeArchiveProduct(archiveBytesOf(failureArchive)).rows.find((row) => row.sessionId === failureSessionId)
    checkTrue('M6-WORKER 坏尾帧连续失败不推进archive/ts且持续重试', failureFirst.status === 'archived' && failureBadFirst.status === 'skipped' && failureBadFirst.reason === 'scan-failed' && failureBadSecond.status === 'skipped' && failureBadSecond.reason === 'scan-failed' && archiveBytesOf(failureArchive) === failureArchiveBefore && failureBadFirstRow?.ts === failureTsBefore && failureBadSecondRow?.ts === failureTsBefore)
    writeFileSync(failureLog, failureGoodBytes)
    utimesSync(failureLog, Date.parse('2026-10-22T00:04:00.000Z') / 1000, Date.parse('2026-10-22T00:04:00.000Z') / 1000)
    const failureRecovered = await runBackground(failureOwner, failureContext)
    const failureRecoveredRow = decodeArchiveProduct(archiveBytesOf(failureArchive)).rows.find((row) => row.sessionId === failureSessionId)
    checkTrue('M6-WORKER 坏尾帧修复后按文件mtime恢复归档', failureRecovered.status === 'archived' && failureRecoveredRow !== undefined && Date.parse(failureRecoveredRow.ts) === Date.parse('2026-10-22T00:04:00.000Z') && archiveResiduals(failureLedgerDir, SHARED_LOG_NAMES).length === 0 && namedFilesUnchanged(failureLedgerDir, failureSharedLogSnapshot))
    const newFailureSessionId = '6d2f4c8a-1f11-4b2c-8e5a-000000000012'
    matrixLogOf(failureHome, newFailureSessionId, 31)
    const failureRowsBeforeAppend = decodeArchiveProduct(archiveBytesOf(failureArchive)).rows
    const failureAppended = await runBackground(failureOwner, failureContext)
    const failureRowsAfterAppend = decodeArchiveProduct(archiveBytesOf(failureArchive)).rows
    checkTrue('M6-WORKER 新会话增量扫描只增加新身份行', failureAppended.status === 'archived' && failureAppended.scannedUsageSessions === 1 && failureRowsAfterAppend.length === failureRowsBeforeAppend.length + 1 && failureRowsAfterAppend.some((row) => row.sessionId === newFailureSessionId))
    const failureBusyMtime = Date.parse('2026-10-22T00:06:00.000Z')
    utimesSync(failureLog, failureBusyMtime / 1000, failureBusyMtime / 1000)
    const failureBusyArchiveBefore = archiveBytesOf(failureArchive)
    writeFileSync(failureArchive + '.lock', 'busy', 'utf8')
    const failureBusy = await runBackground(failureOwner, failureContext)
    checkTrue('M6-WORKER 变化日志持他人锁返回lock-busy且不删锁/不改archive', failureBusy.status === 'skipped' && failureBusy.reason === 'lock-busy' && existsSync(failureArchive + '.lock') && archiveBytesOf(failureArchive) === failureBusyArchiveBefore)
    unlinkSync(failureArchive + '.lock')
    const cancelRoot = join(workerMatrixRoot, 'cancel')
    const cancelHome = matrixHomeOf(cancelRoot)
    mkdirSync(cancelHome, { recursive: true })
    const cancelContext = createPathContext({ workspaceRoot: cancelRoot, hostDataRoot: cancelHome })
    const cancelBeforeScan = usageArchiveModule.startupArchive(cancelContext, { shouldCancel: () => true })
    checkTrue('M6-WORKER 同步startupArchive取消归一化cancelled且不刷失败', cancelBeforeScan.status === 'cancelled' && cancelBeforeScan.reason === 'cancel-requested' && !existsSync(join(cancelHome, 'logs', 'dsh-extra-plan')))
    const cancelArchive = join(cancelHome, 'logs', 'dsh-extra-plan', STEP00_ARCHIVE_FILE_NAME)
    mkdirSync(dirname(cancelArchive), { recursive: true })
    const oldArchive = usageArchiveModule.SCHEMA_DOC_LINE + '\n'
    writeFileSync(cancelArchive, oldArchive, 'utf8')
    let cancelTempWritten = false
    let cancelBeforeError
    try {
      usageArchiveModule.archiveLedger(cancelArchive, {
        pathContext: cancelContext,
        rows: [archiveRow({ sessionId: 'm6-worker-cancel-before-rename' })],
        shouldCancel: () => cancelTempWritten,
        fsOps: { writeFileSync: (...args) => { const result = writeFileSync(...args); if (String(args[0]).includes('.tmp-')) cancelTempWritten = true; return result } },
      })
    } catch (error) {
      cancelBeforeError = error
    }
    checkTrue('M6-WORKER 首次archive rename前取消保留旧archive并清本人temp', cancelBeforeError?.code === 'archive-cancelled' && archiveBytesOf(cancelArchive) === oldArchive && archiveResiduals(dirname(cancelArchive)).length === 0)
    let cancelRenamed = false
    const cancelAfter = usageArchiveModule.archiveLedger(cancelArchive, {
      pathContext: cancelContext,
      rows: [archiveRow({ sessionId: 'm6-worker-cancel-after-rename' })],
      shouldCancel: () => cancelRenamed,
      fsOps: { renameSync: (...args) => { const result = renameSync(...args); cancelRenamed = true; return result } },
    })
    checkTrue('M6-WORKER 首次archive rename后取消仍完成真实archived并无残留', cancelAfter.status === 'archived' && cancelRenamed && archiveResiduals(dirname(cancelArchive)).length === 0)
    const startupCancelRoot = join(workerMatrixRoot, 'startup-cancel')
    const startupCancelHome = matrixHomeOf(startupCancelRoot)
    mkdirSync(startupCancelHome, { recursive: true })
    const startupCancelId = '6d2f4c8a-1f11-4b2c-8e5a-000000000013'
    const startupCancelLog = matrixLogOf(startupCancelHome, startupCancelId, 41)
    const startupCancelContext = createPathContext({ workspaceRoot: startupCancelRoot, hostDataRoot: startupCancelHome })
    const startupSeed = usageArchiveModule.startupArchive(startupCancelContext, { budgetMs: 5000 })
    const startupArchivePath = matrixArchiveOf(startupCancelHome)
    const startupLedgerDir = dirname(startupArchivePath)
    const startupArchiveBefore = archiveBytesOf(startupArchivePath)
    const startupArchiveMtimeBefore = statSync(startupArchivePath).mtimeMs
    const startupDiagnosticPath = join(startupLedgerDir, 'extra-plan-usage-errors.jsonl')
    const startupDiagnosticBeforeExists = existsSync(startupDiagnosticPath)
    const startupDiagnosticBeforeBytes = startupDiagnosticBeforeExists ? readFileSync(startupDiagnosticPath) : undefined
    utimesSync(startupCancelLog, Date.parse('2026-10-22T00:03:00.000Z') / 1000, Date.parse('2026-10-22T00:03:00.000Z') / 1000)
    let startupTempWritten = false
    const startupCancelWarnings = []
    const startupCancelWarn = console.warn
    let startupCancelled
    try {
      console.warn = (...args) => startupCancelWarnings.push(args.map(String).join(' '))
      startupCancelled = usageArchiveModule.startupArchive(startupCancelContext, {
        shouldCancel: () => startupTempWritten,
        fsOps: { writeFileSync: (...args) => { const result = writeFileSync(...args); if (String(args[0]).includes('.tmp-')) startupTempWritten = true; return result } },
      })
    } finally {
      console.warn = startupCancelWarn
    }
    const startupArchiveAfterCancel = archiveBytesOf(startupArchivePath)
    const startupDiagnosticAfterExists = existsSync(startupDiagnosticPath)
    const startupDiagnosticAfterBytes = startupDiagnosticAfterExists ? readFileSync(startupDiagnosticPath) : undefined
    const startupDiagnosticUnchanged = startupDiagnosticAfterExists === startupDiagnosticBeforeExists && (!startupDiagnosticBeforeExists || (startupDiagnosticAfterBytes !== undefined && startupDiagnosticAfterBytes.equals(startupDiagnosticBeforeBytes)))
    checkTrue('M6-WORKER 实际startup持锁archive temp后rename前取消归一化且零warn/诊断/残留', startupSeed.status === 'archived' && startupCancelled.status === 'cancelled' && startupCancelled.reason === 'cancel-requested' && startupCancelWarnings.length === 0 && startupDiagnosticUnchanged && startupArchiveAfterCancel === startupArchiveBefore && statSync(startupArchivePath).mtimeMs === startupArchiveMtimeBefore && archiveResiduals(startupLedgerDir).length === 0)
    console.log('MID_LOCK_CANCEL=' + JSON.stringify({ seeded: startupSeed.status, status: startupCancelled.status, reason: startupCancelled.reason, warns: startupCancelWarnings.length, diagnosticsUnchanged: startupDiagnosticUnchanged, archiveUnchanged: startupArchiveAfterCancel === startupArchiveBefore, lockExists: archiveResiduals(startupLedgerDir).some((name) => name.endsWith('.lock')) }))
    const startupRecovered = usageArchiveModule.startupArchive(startupCancelContext, { budgetMs: 5000 })
    checkTrue('M6-WORKER 实际startup取消后无取消重试可正常归档', startupRecovered.status === 'archived' && archiveResiduals(startupLedgerDir).length === 0)
    utimesSync(startupCancelLog, Date.parse('2026-10-22T00:04:00.000Z') / 1000, Date.parse('2026-10-22T00:04:00.000Z') / 1000)
    let startupArchiveRenamed = false
    const startupCommitted = usageArchiveModule.startupArchive(startupCancelContext, {
      shouldCancel: () => startupArchiveRenamed,
      fsOps: { renameSync: (...args) => { const result = renameSync(...args); if (String(args[1]) === startupArchivePath) startupArchiveRenamed = true; return result } },
    })
    const startupCommittedRow = decodeArchiveProduct(archiveBytesOf(startupArchivePath)).rows.find((row) => row.sessionId === startupCancelId)
    checkTrue('M6-WORKER 实际startup archive提交后取消仍返回archived且ts匹配文件mtime', startupCommitted.status === 'archived' && startupArchiveRenamed && startupCommittedRow !== undefined && Date.parse(startupCommittedRow.ts) === statSync(startupCancelLog).mtimeMs && archiveResiduals(startupLedgerDir).length === 0)
    console.log('STARTUP_POST_COMMIT_CANCEL=' + JSON.stringify({ status: startupCommitted.status, archiveRenamed: startupArchiveRenamed, lockOrTempResiduals: archiveResiduals(startupLedgerDir) }))
    const emptyStartupRoot = join(workerMatrixRoot, 'empty-session')
    const emptyStartupHome = matrixHomeOf(emptyStartupRoot)
    mkdirSync(emptyStartupHome, { recursive: true })
    const emptyStartupId = '6d2f4c8a-1f11-4b2c-8e5a-000000000014'
    matrixEmptyLogOf(emptyStartupHome, emptyStartupId)
    const emptyStartup = usageArchiveModule.startupArchive(createPathContext({ workspaceRoot: emptyStartupRoot, hostDataRoot: emptyStartupHome }), { budgetMs: 5000 })
    const emptyStartupArchive = matrixArchiveOf(emptyStartupHome)
    const emptyStartupLedgerDir = dirname(emptyStartupArchive)
    checkTrue('M6-WORKER 空会话无用量不造占位行且目录仅允许归档', emptyStartup.status === 'archived' && existsSync(emptyStartupArchive) && decodeArchiveProduct(archiveBytesOf(emptyStartupArchive)).rows.length === 0 && archiveResiduals(emptyStartupLedgerDir).length === 0)
    const failureModesRoot = join(workerMatrixRoot, 'failure-modes')
    const failureModesHome = matrixHomeOf(failureModesRoot)
    mkdirSync(failureModesHome, { recursive: true })
    const failureModesContext = createPathContext({ workspaceRoot: failureModesRoot, hostDataRoot: failureModesHome })
    let unhandledRejectionCount = 0
    const onUnhandledRejection = () => { unhandledRejectionCount += 1 }
    process.on('unhandledRejection', onUnhandledRejection)
    let constructionResult
    try {
      constructionResult = await startUsageLedgerBackground({}, failureModesContext, { workerFactory: () => { throw new Error('g5-construction-failure') } }).done
    } finally {
      process.off('unhandledRejection', onUnhandledRejection)
    }
    checkTrue('M6-WORKER Worker构造失败归一化failed且不回退同步扫描', constructionResult.status === 'failed' && !existsSync(join(failureModesHome, 'logs', 'dsh-extra-plan', 'extra-plan-usage-ledger.jsonl')) && !existsSync(join(failureModesHome, 'logs', 'dsh-extra-plan', 'extra-plan-usage-errors.jsonl')))
    const invalidWorkerFile = join(failureModesRoot, 'invalid-worker.mjs')
    const protocolWorkerFile = join(failureModesRoot, 'protocol-worker.mjs')
    const unknownWorkerFile = join(failureModesRoot, 'unknown-worker.mjs')
    const noResultWorkerFile = join(failureModesRoot, 'no-result-worker.mjs')
    writeFileSync(invalidWorkerFile, 'export ???', 'utf8')
    writeFileSync(protocolWorkerFile, "import { parentPort, threadId } from 'node:worker_threads'; parentPort.postMessage({ type: 'ready', version: 999, id: 'wrong-id', threadId }); parentPort.close()", 'utf8')
    writeFileSync(unknownWorkerFile, "import { parentPort, threadId, workerData } from 'node:worker_threads'; parentPort.postMessage({ type: 'ready', version: 1, id: workerData.id, threadId }); parentPort.on('message', (message) => { if (message.type === 'run') { parentPort.postMessage({ type: 'running', version: 1, id: workerData.id, threadId }); parentPort.postMessage({ type: 'unexpected-message', version: 1, id: workerData.id, payload: 'must-fail-closed' }); parentPort.postMessage({ type: 'result', version: 1, id: workerData.id, result: { status: 'archived' } }); parentPort.close() } })", 'utf8')
    writeFileSync(noResultWorkerFile, "import { parentPort } from 'node:worker_threads'; parentPort.close()", 'utf8')
    let importResult
    let protocolResult
    let unknownResult
    let noResult
    let failureUnhandled = 0
    const onFailureUnhandled = () => { failureUnhandled += 1 }
    process.on('unhandledRejection', onFailureUnhandled)
    try {
      importResult = await startUsageLedgerBackground({}, failureModesContext, { workerFactory: (_url, workerOptions) => new Worker(invalidWorkerFile, workerOptions) }).done
      protocolResult = await startUsageLedgerBackground({}, failureModesContext, { workerFactory: (_url, workerOptions) => new Worker(protocolWorkerFile, workerOptions) }).done
      unknownResult = await startUsageLedgerBackground({}, failureModesContext, { workerFactory: (_url, workerOptions) => new Worker(unknownWorkerFile, workerOptions) }).done
      noResult = await startUsageLedgerBackground({}, failureModesContext, { workerFactory: (_url, workerOptions) => new Worker(noResultWorkerFile, workerOptions) }).done
      await new Promise((resolve) => setImmediate(resolve))
    } finally {
      process.off('unhandledRejection', onFailureUnhandled)
    }
    checkTrue('M6-WORKER 模块导入失败归一化failed且无同步回退', importResult?.status === 'failed' && !existsSync(join(failureModesHome, 'logs', 'dsh-extra-plan', 'extra-plan-usage-ledger.jsonl')) && !existsSync(join(failureModesHome, 'logs', 'dsh-extra-plan', 'extra-plan-usage-errors.jsonl')))
    checkTrue('M6-WORKER 协议错误归一化failed且无UnhandledRejection', protocolResult?.status === 'failed' && failureUnhandled === 0)
    checkTrue('M6-WORKER 正确id/version未知消息fail-closed且后续合法result不能冲掉错误', unknownResult?.status === 'failed' && unknownResult.reason === 'worker-protocol' && failureUnhandled === 0)
    console.log('UNKNOWN_MESSAGE_RESULT=' + JSON.stringify({ status: unknownResult?.status, reason: unknownResult?.reason, threadId: unknownResult?.threadId }))
    checkTrue('M6-WORKER 无结果退出归一化failed且不伪造成功', noResult?.status === 'failed' && noResult.reason === 'worker-exit-no-result' && unhandledRejectionCount === 0)
    const initFailure = await startUsageLedgerBackground({}, failureModesContext, { workerFactory: (url, opts) => new Worker(url, { ...opts, workerData: { ...opts.workerData, pathContext: null } }) }).done
    checkTrue('M6-WORKER 09-07/09-08 合法初始化失败携带真实编号与正文', initFailure?.reason === 'worker-init-failed' && initFailure.error?.code === 'worker-init-failed' && initFailure.error?.message === 'WorkerData pathContext 无效')
    const reportRunFailure = () => {
      const { parentPort, threadId, workerData } = require('node:worker_threads')
      const post = (type, fields) => parentPort.postMessage({ type, version: 1, id: workerData.id, ...fields })
      post('ready', { threadId })
      parentPort.once('message', () => {
        post('running', { threadId })
        post('result', { result: { status: 'failed', reason: 'fixture-report', error: { code: 'fixture-report', message: '合成账本读回失败' } } })
        parentPort.close()
      })
    }
    const detailedFailure = await startUsageLedgerBackground({}, failureModesContext, { workerFactory: (_url, opts) => new Worker('(' + reportRunFailure.toString() + ')()', { ...opts, eval: true }) }).done
    checkTrue('M6-WORKER 09-08 运行失败的结构化错误正文保真', detailedFailure?.reason === 'fixture-report' && detailedFailure.error?.message === '合成账本读回失败')
    const neutralContext = createPathContext({ workspaceRoot: failureModesRoot })
    const diagnosticRead = { type: 'file', path: join(failureModesRoot, 'diagnostic.jsonl'), access: 'read' }
    const capabilityContext = createPathContext({
      workspaceRoot: failureModesRoot,
      hostCapabilities: { optional: diagnosticRead, scoped: { ...diagnosticRead, purpose: 'config-editor' } },
    })
    let sentCapabilities
    const purposeMessages = []
    const purposeResult = await runBackground({}, capabilityContext, { workerFactory: (url, opts) => {
      sentCapabilities = opts.workerData.pathContext.hostCapabilities
      const worker = new Worker(url, opts)
      worker.on('message', ({ type }) => { purposeMessages.push(type) })
      return worker
    } })
    const syncPurposeResult = usageArchiveModule.startupArchive(capabilityContext)
    const { purpose: _optionalPurpose, ...optionalFields } = capabilityContext.hostCapabilities.optional
    console.log('B8_PURPOSE_ROUND_TRIP=' + JSON.stringify({ status: purposeResult.status, reason: purposeResult.reason, code: purposeResult.error?.code, messages: purposeMessages, onWire: sentCapabilities?.optional?.purpose, sync: syncPurposeResult.status }))
    checkTrue('M6-WORKER B8 缺省 purpose 不破坏授权重建及真实 Worker 往返', _optionalPurpose === null && !Object.hasOwn(sentCapabilities.optional, 'purpose') && isDeepStrictEqual(sentCapabilities.optional, optionalFields) && isDeepStrictEqual(sentCapabilities.scoped, capabilityContext.hostCapabilities.scoped) && purposeMessages.join(',') === 'ready,running,result' && purposeResult.threadId > 0 && purposeResult.status === 'skipped' && purposeResult.reason === 'no-host-root' && purposeResult.status === syncPurposeResult.status && purposeResult.reason === syncPurposeResult.reason)
    const invalidPurposeResult = await runBackground({}, neutralContext, { workerFactory: (url, opts) => {
      const pathContext = { ...opts.workerData.pathContext, hostCapabilities: { optional: { ...optionalFields, purpose: 17 } } }
      return new Worker(url, { ...opts, workerData: { ...opts.workerData, pathContext } })
    } })
    checkTrue('M6-WORKER B8 WorkerData 非字符串 purpose 仍被拒绝', invalidPurposeResult.status === 'failed' && invalidPurposeResult.reason === 'worker-init-failed' && invalidPurposeResult.error?.code === 'PURPOSE_REQUIRED')
    let explicitNullError
    try { createPathContext({ workspaceRoot: failureModesRoot, hostCapabilities: { optional: { ...diagnosticRead, purpose: null } } }) } catch (error) { explicitNullError = error }
    checkTrue('M6-WORKER B8 路径策略仍拒绝显式 null purpose', explicitNullError?.code === 'PURPOSE_REQUIRED')

    const b8WorkerFile = join(failureModesRoot, 'b8-protocol-fixture.mjs')
    const b8WorkerSource = [
      "import { parentPort, threadId, workerData } from 'node:worker_threads'",
      "if (workerData.mode === 'post-failure') {",
      "  const observed = new Int32Array(workerData.observed)",
      "  const post = parentPort.postMessage.bind(parentPort)",
      "  const close = parentPort.close.bind(parentPort)",
      "  parentPort.postMessage = (message) => {",
      "    if (message.type !== 'result') return post(message)",
      "    Atomics.add(observed, 0, 1)",
      "    throw Object.assign(new Error('B8 injected result post failure'), { code: 'b8-result-post' })",
      "  }",
      "  parentPort.close = () => { Atomics.add(observed, 1, 1); close() }",
      "  await import(workerData.entry)",
      "} else {",
      "  const post = (type, payload) => parentPort.postMessage({ type, version: 1, id: workerData.id, ...payload })",
      "  post('ready', { threadId })",
      "  if (workerData.mode === 'repeat-ready') post('ready', { threadId })",
      "  post('running', { threadId })",
      "  post('result', { result: { status: workerData.mode === 'bad-status' ? 'unknown' : 'archived' } })",
      "  if (workerData.mode === 'nonzero') process.exitCode = 9",
      "  parentPort.close()",
      "}",
    ].join('\n')
    writeFileSync(b8WorkerFile, b8WorkerSource, 'utf8')
    const { spawnSync: b8SyntaxCheck } = await import('node:child_process')
    const b8Syntax = b8SyntaxCheck(process.execPath, ['--check', b8WorkerFile], { stdio: 'inherit', timeout: 15000 })
    if (b8Syntax.status !== 0) throw b8Syntax.error || new Error('B8 Worker fixture syntax check failed')
    for (const [mode, reason] of [['repeat-ready', 'worker-protocol'], ['bad-status', 'worker-protocol'], ['nonzero', 'worker-exit']]) {
      const b8Result = await runBackground({}, neutralContext, { workerFactory: (_url, opts) => new Worker(b8WorkerFile, { ...opts, workerData: { ...opts.workerData, mode } }) })
      checkTrue('M6-WORKER B8 协议异常明确失败 ' + mode, b8Result.status === 'failed' && b8Result.reason === reason && b8Result.error?.code === reason)
    }

    const observed = new SharedArrayBuffer(8)
    const counts = new Int32Array(observed)
    const postMessages = []
    let postWorker
    let exitSeen = false
    let timeout
    const postHandle = startUsageLedgerBackground({}, neutralContext, { workerFactory: (url, opts) => {
      postWorker = new Worker(b8WorkerFile, { ...opts, workerData: { ...opts.workerData, mode: 'post-failure', entry: url.href, observed } })
      postWorker.on('message', ({ type }) => { postMessages.push(type) })
      postWorker.on('exit', () => { exitSeen = true })
      return postWorker
    } })
    const nextSameRoot = startUsageLedgerBackground({}, neutralContext)
    const postResult = await Promise.race([postHandle.done, new Promise((resolve) => { timeout = setTimeout(() => resolve(null), 4000) })])
    clearTimeout(timeout)
    const postEvidence = { timedOut: postResult === null, exitSeen, postAttempts: Atomics.load(counts, 0), closeCalls: Atomics.load(counts, 1), messages: postMessages, result: postResult }
    if (postResult === null && postWorker !== undefined) {
      await postWorker.terminate() // 只清理失败夹具，不参与通过判定。
      await postHandle.done
    }
    const nextSameRootResult = await nextSameRoot.done
    console.log('B8_RESULT_POST_FAILURE=' + JSON.stringify({ ...postEvidence, nextStatus: nextSameRootResult.status }))
    checkTrue('M6-WORKER B8 result 发送抛错仍 close，自然退出后保留原错且释放同根队列', !postEvidence.timedOut && postEvidence.exitSeen && postEvidence.postAttempts === 1 && postEvidence.closeCalls === 1 && postMessages.join(',') === 'ready,running' && postResult.status === 'failed' && postResult.reason === 'b8-result-post' && postResult.error?.code === 'b8-result-post' && postResult.error?.message === 'B8 injected result post failure' && nextSameRootResult.status === 'skipped' && nextSameRootResult.reason === 'no-host-root')

    const busyWorkerSource = readFileSync(busyWorkerFile, 'utf8')
    const busyParseReplay = busyWorkerSource.includes("parentPort.postMessage({ type: 'running'") && busyWorkerSource.includes('Atomics.load(release, 0)')
    checkTrue('M6-WORKER 忙算Worker正文回放含running与共享release轮询', busyParseReplay)
    server = createServer((_request, response) => { response.writeHead(200, { 'content-type': 'text/plain' }); response.end('worker-http-ok') })
    const port = await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve(server.address().port)) })
    let busyDone = false
    rmSync(busyMarker, { force: true })
    busyHandle = startUsageLedgerBackground({}, workerContext, { workerFactory: (_url, workerOptions) => workerWithRunningObserver(busyWorkerFile, busyState, workerOptions) })
    const busyStarted = await waitForMarker(busyMarker, busyState)
    const busyDonePromise = busyHandle.done.then((result) => { busyDone = true; return result })
    const httpResponse = await fetch('http://127.0.0.1:' + port + '/')
    const httpText = await httpResponse.text()
    checkTrue('M6-WORKER 真实忙算期间主线程HTTP先完成再释放', busyStarted && httpResponse.status === 200 && httpText === 'worker-http-ok' && busyDone === false)
    console.log('BUSY_HTTP_ORDER=' + JSON.stringify({ runningObserved: busyState.runningSeen, progressObserved: busyStarted, httpStatus: httpResponse.status, httpCompletedBeforeDone: busyDone === false, releaseBeforeHttp: false }))
    busyHandle.cancel()
    const busyResult = await busyDonePromise
    checkTrue('M6-WORKER 忙算Worker释放后真实done退出且threadId非主线程', busyResult.status === 'archived' && busyResult.threadId > 0)
    await new Promise((resolve) => server.close(resolve))
    server = undefined
    let cancelledWorkerCount = 0
    rmSync(cancelledMarker, { force: true })
    cancelledHandle = startUsageLedgerBackground({}, workerContext, { workerFactory: (_url, workerOptions) => { cancelledWorkerCount += 1; return workerWithRunningObserver(cancelledWorkerFile, cancelledState, workerOptions) } })
    const cancelledStarted = await waitForMarker(cancelledMarker, cancelledState)
    cancelledHandle.cancel()
    const cancelledWorkerResult = await cancelledHandle.done
    checkTrue('M6-WORKER 实际Worker运行中协作取消后result/exit归一化', cancelledStarted && cancelledWorkerCount === 1 && cancelledWorkerResult.status === 'cancelled' && cancelledWorkerResult.threadId > 0)
    let queueWorkerCount = 0
    const queueFactory = (_url, workerOptions) => { queueWorkerCount += 1; return new Worker(quickWorkerFile, workerOptions) }
    const queueRoot = join(workerMatrixRoot, 'queue')
    const queueHome = matrixHomeOf(queueRoot)
    mkdirSync(queueHome, { recursive: true })
    const queueContext = createPathContext({ workspaceRoot: queueRoot, hostDataRoot: queueHome })
    rmSync(queueMarker, { force: true })
    const queueFirst = startUsageLedgerBackground({}, queueContext, { workerFactory: queueFactory })
    const queueSecond = startUsageLedgerBackground({}, queueContext, { workerFactory: queueFactory })
    const queueStarted = await waitForMarker(queueMarker)
    queueSecond.cancel()
    queueFirst.cancel()
    const queueFirstResult = await queueFirst.done
    const queueSecondResult = await queueSecond.done
    checkTrue('M6-WORKER 同根跨owner串行且排队取消不建Worker', queueStarted && queueWorkerCount === 1 && queueFirstResult.status === 'archived' && queueSecondResult.status === 'cancelled')
    let singleWorkerCount = 0
    const singleFactory = (_url, workerOptions) => { singleWorkerCount += 1; return workerWithRunningObserver(busyWorkerFile, singleState, workerOptions) }
    const singleOwner = {}
    rmSync(busyMarker, { force: true })
    const singleFirst = startUsageLedgerBackground(singleOwner, queueContext, { workerFactory: singleFactory })
    const singleSecond = startUsageLedgerBackground(singleOwner, queueContext, { workerFactory: singleFactory })
    checkTrue('M6-WORKER owner单飞返回同一进行中句柄', singleFirst === singleSecond)
    const singleStarted = await waitForMarker(busyMarker, singleState)
    singleFirst.cancel()
    const singleResult = await singleFirst.done
    checkTrue('M6-WORKER owner单飞仅创建一个Worker并正常退出', singleStarted && singleWorkerCount === 1 && singleResult.status === 'archived')
    const layoutRoot = join(workerMatrixRoot, 'layout')
    const layoutLib = join(layoutRoot, 'node_modules', 'fixture-ledger', 'lib')
    const layoutOtherCwd = join(layoutRoot, 'other-cwd')
    mkdirSync(layoutLib, { recursive: true })
    mkdirSync(layoutOtherCwd, { recursive: true })
    for (const name of ['usage-ledger.js', 'usage-ledger-background.js', 'usage-ledger-protocol.js', 'usage-ledger-worker.js', 'path-policy.js', 'role-contract.js', 'runtime-static.js']) copyFileSync(join('lib', name), join(layoutLib, name))
    // 复制闭包补齐 lib/host/：lib/usage-ledger.js 现 import './host/usage-log.js'，
    // 只复制上述顶层文件会让被复制包解析不到该说明符（ERR_MODULE_NOT_FOUND）；宿主目录整体带上，
    // 后续 import 链新增宿主模块也无需再改这里。判据不变：仍是同目录 type布局 + 不同 cwd 下加载并归档。
    mkdirSync(join(layoutLib, 'host'), { recursive: true })
    for (const name of readdirSync(join('lib', 'host'))) {
      if (!name.endsWith('.js')) continue
      copyFileSync(join('lib', 'host', name), join(layoutLib, 'host', name))
    }
    writeFileSync(join(layoutRoot, 'node_modules', 'fixture-ledger', 'package.json'), JSON.stringify({ type: 'module' }), 'utf8')
    let layoutResult
    const originalCwd = process.cwd()
    try {
      process.chdir(layoutOtherCwd)
      const copiedController = await import(pathToFileURL(join(layoutLib, 'usage-ledger-background.js')).href + '?g5-layout=1')
      const layoutContext = createPathContext({ workspaceRoot: layoutRoot, hostDataRoot: layoutRoot })
      layoutResult = await copiedController.startUsageLedgerBackground({}, layoutContext).done
    } catch (error) {
      layoutResult = { status: 'failed', reason: String(error && error.message || error) }
    } finally {
      process.chdir(originalCwd)
    }
    checkTrue('M6-WORKER W复制包type布局不同cwd固定相对URL可加载' + (layoutResult?.status === 'failed' ? ' [' + layoutResult.reason + ']' : ''), layoutResult !== undefined && ['archived', 'up-to-date'].includes(layoutResult.status) && layoutResult.threadId > 0)
  } finally {
    if (server !== undefined) await new Promise((resolve) => server.close(resolve))
    if (busyHandle !== undefined) { try { busyHandle.cancel(); await busyHandle.done } catch {} }
    if (cancelledHandle !== undefined) { try { cancelledHandle.cancel(); await cancelledHandle.done } catch {} }
    rmSync(workerMatrixRoot, { recursive: true, force: true })
  }
}

// ── RENDER 系列:save_plan 渲染契约（v0.1.3 回归：必须返回 ContentBlock[]）──
const rendered = renderSavePlan({
  paths: ['a.md', 'b.md'],
  plan: 'PLAN_FIELD_SENTINEL',
  checklist: 'CHECKLIST_FIELD_SENTINEL',
})
check('RENDER1 render 返回数组', Array.isArray(rendered), true)
check('RENDER2 单文本块且类型正确', rendered.length === 1 && rendered[0].type === 'text' && typeof rendered[0].text === 'string', true)
check('RENDER3 文本精确为双路径且不回流正文sentinel/结构/摘要', rendered.length === 1 && rendered[0].text === 'a.md\nb.md' && !rendered[0].text.includes('PLAN_FIELD_SENTINEL') && !rendered[0].text.includes('CHECKLIST_FIELD_SENTINEL') && !rendered[0].text.includes('派遣摘要（') && !rendered[0].text.includes('[任务'), true)

// ── PR 系列:validateProbe 机械校验（save_probe，v3） ──────────────────────
const prFixtureRoot = makeWTemp('dsh-pr-probe')
const prExistingPath = join(prFixtureRoot, 'readme.md')
writeFileSync(prExistingPath, 'fixture readme\n', 'utf8')
const PR_PATH_CONTEXT = createPathContext({ workspaceRoot: prFixtureRoot })
const EXISTING = 'readme.md'
mkdirSync(join(prFixtureRoot, 'probe-directory'))
const validProbe = () => ({
  fileMap: [{ path: EXISTING, relation: '主文档' }],
  focusAreas: [{ path: EXISTING, note: '重点' }],
  exclusions: [{ scope: 'node_modules', note: '无关' }],
  background: [{ topic: '背景', detail: '细节' }],
})
const fileMapN = (count) => Array.from({ length: count }, (_, i) => ({ path: EXISTING, relation: `关系${i}` }))
const focusAreasN = (count) => Array.from({ length: count }, (_, i) => ({ path: EXISTING, note: `重点${i}` }))
const exclusionsN = (count) => Array.from({ length: count }, (_, i) => ({ note: `排除${i}` }))
const backgroundN = (count) => Array.from({ length: count }, (_, i) => ({ topic: `主题${i}`, detail: `细节${i}` }))
// 构造四字段 JSON 总量恰为 target 的合法 probe：先填 background.detail（≤${PROBE_LIMITS.maxDetailLen}），
// 再逐条补 focusAreas.note（每条 ≤${PROBE_LIMITS.maxNoteLen}、至多 ${PROBE_LIMITS.maxEntries.focusAreas} 条）——只触发总量校验、不触发单条上限。
function probeWithTotal(target) {
  const p = { fileMap: [{ path: EXISTING, relation: '' }], focusAreas: [], exclusions: [], background: [{ topic: 't', detail: '' }] }
  while (JSON.stringify(p).length < target) {
    const d = p.background[0].detail
    if (d.length < PROBE_LIMITS.maxDetailLen) { p.background[0].detail += 'x'; continue }
    if (p.focusAreas.length === 0 || p.focusAreas[p.focusAreas.length - 1].note.length >= PROBE_LIMITS.maxNoteLen) {
      if (p.focusAreas.length >= PROBE_LIMITS.maxEntries.focusAreas) break
      p.focusAreas.push({ path: EXISTING, note: '' })
    }
    p.focusAreas[p.focusAreas.length - 1].note += 'x'
  }
  return p
}
const PR = [
  ['PR1 缺 fileMap → 拒', { ...validProbe(), fileMap: undefined }, 'reject'],
  ['PR2 缺 focusAreas → 拒', { ...validProbe(), focusAreas: undefined }, 'reject'],
  ['PR3 缺 exclusions → 拒', { ...validProbe(), exclusions: undefined }, 'reject'],
  ['PR4 缺 background → 拒', { ...validProbe(), background: undefined }, 'reject'],
  ['PR5 fileMap 非数组 → 拒', { ...validProbe(), fileMap: 'not-array' }, 'reject'],
  ['PR6 background 非数组 → 拒', { ...validProbe(), background: {} }, 'reject'],
  ['PR7 fileMap 51 条 → 拒', { ...validProbe(), fileMap: fileMapN(PROBE_LIMITS.maxEntries.fileMap + 1) }, 'reject'],
  ['PR8 focusAreas 51 条 → 拒', { ...validProbe(), focusAreas: focusAreasN(PROBE_LIMITS.maxEntries.focusAreas + 1) }, 'reject'],
  ['PR9 exclusions 21 条 → 拒', { ...validProbe(), exclusions: exclusionsN(PROBE_LIMITS.maxEntries.exclusions + 1) }, 'reject'],
  ['PR10 background 21 条 → 拒', { ...validProbe(), background: backgroundN(PROBE_LIMITS.maxEntries.background + 1) }, 'reject'],
  ['PR11 path 1025 字符 → 拒', { ...validProbe(), fileMap: [{ path: 'a'.repeat(PROBE_LIMITS.maxPathLen + 1), relation: 'r' }] }, 'reject'],
  ['PR12 note 401 字符 → 拒', { ...validProbe(), focusAreas: [{ path: EXISTING, note: 'n'.repeat(PROBE_LIMITS.maxNoteLen + 1) }] }, 'reject'],
  ['PR13 四字段总量 20001 → 拒', probeWithTotal(PROBE_LIMITS.maxTotalChars + 1), 'reject'],
  ['PR14 四字段总量 20000 → 过', probeWithTotal(PROBE_LIMITS.maxTotalChars), 'pass'],
  ['PR15 path 不存在 → 拒并指明路径', { ...validProbe(), fileMap: [{ path: '不存在-文件-xyz.md', relation: 'r' }] }, 'reject-with', '不存在'],
  ['PR16 path 存在（相对）→ 过', validProbe(), 'pass'],
  ['PR16a fileMap 目录不是文件', { ...validProbe(), fileMap: [{ path: 'probe-directory', relation: 'r' }] }, 'reject-with', '目标不是文件'],
  ['PR16b focusAreas 目录不是文件', { ...validProbe(), focusAreas: [{ path: 'probe-directory', note: 'n' }] }, 'reject-with', '目标不是文件'],
  ['PR16c evidence 目录不是文件', { ...validProbe(), evidence: [{ path: 'probe-directory', line: '1', value: 'fixture' }] }, 'reject-with', '目标不是文件'],
  ['PR17 path 存在（绝对）→ 过', { ...validProbe(), fileMap: [{ path: prExistingPath, relation: 'r' }] }, 'pass'],
  ['PR18 range L12-x → 拒并指明', { ...validProbe(), focusAreas: [{ path: EXISTING, range: 'L12-x', note: 'n' }] }, 'reject-with', 'range'],
  ['PR19 range 12 → 过', { ...validProbe(), focusAreas: [{ path: EXISTING, range: '12', note: 'n' }] }, 'pass'],
  ['PR20 range L158-162 → 过', { ...validProbe(), focusAreas: [{ path: EXISTING, range: 'L158-162', note: 'n' }] }, 'pass'],
  ...[
    ['倒序', 'L34-12', 'reject-with', '结束行不得早于起始行'],
    ['大小写、前导零和等端点', 'l001-001', 'pass'],
    ['20 字含大整数正序', 'L01-9007199254740993', 'pass'],
    ['20 字含大整数倒序', 'L9007199254740993-01', 'reject-with', '结束行不得早于起始行'],
    ['21 字仍拒绝', 'L001-9007199254740993', 'reject-with', '长度'],
  ].map(([label, range, mode, detail]) => ['PR20b ' + label, { ...validProbe(), focusAreas: [{ path: EXISTING, range, note: 'n' }] }, mode, detail]),
  ['PR21 exclusions scope 概念边界（不校验存在性）→ 过', { ...validProbe(), exclusions: [{ scope: '某概念边界', note: 'n' }] }, 'pass'],
  ['PR22 evidence 非数组 → 拒', { ...validProbe(), evidence: 'not-array' }, 'reject'],
  ['PR23 evidence 151 条 → 拒', { ...validProbe(), evidence: Array.from({ length: PROBE_LIMITS.maxEvidenceEntries + 1 }, (_, i) => ({ path: EXISTING, value: `v${i}` })) }, 'reject'],
  ['PR24 evidence[0] 缺 line/value/text → 拒', { ...validProbe(), evidence: [{ path: EXISTING }] }, 'reject'],
  ['PR25 evidence[0].line 非法（如 L12-x）→ 拒', { ...validProbe(), evidence: [{ path: EXISTING, line: 'L12-x', value: 'v' }] }, 'reject'],
  ['PR26 evidence[0].path 不存在 → 拒并指明', { ...validProbe(), evidence: [{ path: '不存在-证据-xyz.md', value: 'v' }] }, 'reject-with', '不存在'],
  ['PR27 evidence[0].line 含区间（L12-34）→ 拒', { ...validProbe(), evidence: [{ path: EXISTING, line: 'L12-34', value: 'v' }] }, 'reject'],
  ['PR28 evidence 合法（path 存在 + line/value/text 之一）→ 过', { ...validProbe(), evidence: [{ path: EXISTING, line: 'L12', value: 'v', text: 't', note: 'n' }] }, 'pass'],
  ['PR29 evidence 总量超 maxEvidenceTotalChars → 拒', { ...validProbe(), evidence: Array.from({ length: Math.ceil(PROBE_LIMITS.maxEvidenceTotalChars / PROBE_LIMITS.maxEvidenceTextLen) + 1 }, () => ({ path: EXISTING, text: 't'.repeat(PROBE_LIMITS.maxEvidenceTextLen) })) }, 'reject'],
  ['PR30 evidence 未传 → 过（旧调用不变）', validProbe(), 'pass'],
  ['PR31 结构非法优先零IO（聚合）', { ...validProbe(), background: [{ topic: 't', detail: 'x'.repeat(PROBE_LIMITS.maxDetailLen + 1) }] }, 'reject-all', ['background[0].detail', '处违规']],
  ['PR32 evidence.line 区间报错含修正法', { ...validProbe(), evidence: [{ path: EXISTING, line: 'L158-162', value: 'v' }] }, 'reject-all', ['禁止区间', 'evidence.text', '单个行号']],
  ['PR33 focusAreas.range 非法报错含区间说明', { ...validProbe(), focusAreas: [{ path: EXISTING, range: 'L12-x', note: 'n' }] }, 'reject-all', ['range', '仅 focusAreas.range 允许从 1 开始的区间']],
  ['PR34 evidence[0].text 1000 字 → 过', { ...validProbe(), evidence: [{ path: EXISTING, text: 't'.repeat(PROBE_LIMITS.maxEvidenceTextLen) }] }, 'pass'],
  ['PR35 evidence[0].text 1001 字 → 拒', { ...validProbe(), evidence: [{ path: EXISTING, text: 't'.repeat(PROBE_LIMITS.maxEvidenceTextLen + 1) }] }, 'reject'],
  ['B2-01 taskName 32 字 → 过', { ...validProbe(), taskName: 'x'.repeat(PROBE_LIMITS.maxTaskNameLen) }, 'pass'],
  ['B2-02 taskName 33 字 → 拒并报实际长度与上限', { ...validProbe(), taskName: 'x'.repeat(PROBE_LIMITS.maxTaskNameLen + 1) }, 'reject-all', ['taskName', '长度 33', '上限 32']],
  ['B2-03 taskName 数字 123 → 拒', { ...validProbe(), taskName: 123 }, 'reject-all', ['taskName', '必须是字符串']],
  ['B2-04 taskName 对象 {} → 拒', { ...validProbe(), taskName: {} }, 'reject-all', ['taskName', '必须是字符串']],
  ['B2-05 taskName 显式 null → 过', { ...validProbe(), taskName: null }, 'pass'],
  ['B2-06 exclusions 缺省 scope → 过', { ...validProbe(), exclusions: [{ note: 'n' }] }, 'pass'],
  ['B2-07 exclusions scope 为 null → 过', { ...validProbe(), exclusions: [{ scope: null, note: 'n' }] }, 'pass'],
  ['B2-08 exclusions scope 为数字 1 → 拒', { ...validProbe(), exclusions: [{ scope: 1, note: 'n' }] }, 'reject-all', ['exclusions[0].scope', '必须是字符串']],
  ['B2-09 exclusions scope 为对象 {} → 拒', { ...validProbe(), exclusions: [{ scope: {}, note: 'n' }] }, 'reject-all', ['exclusions[0].scope', '必须是字符串']],
  ['B2-10 exclusions scope 为数组 [] → 拒', { ...validProbe(), exclusions: [{ scope: [], note: 'n' }] }, 'reject-all', ['exclusions[0].scope', '必须是字符串']],
]
for (const [name, args, mode, substr] of PR) {
  const got = validateProbe(args, prFixtureRoot, PR_PATH_CONTEXT)
  const okResult = mode === 'pass' ? got === null : mode === 'reject' ? typeof got === 'string' && got.length > 0 : mode === 'reject-all' ? typeof got === 'string' && Array.isArray(substr) && substr.every((s) => got.includes(s)) : typeof got === 'string' && got.includes(substr)
  if (okResult) { pass += 1 } else { fail += 1 }
  output.assertion(okResult, name, mode, got)
}
const pr31ZeroIoRoot = join(prFixtureRoot, 'not-created')
const pr31ZeroIo = validateProbe({ ...validProbe(), background: [{ topic: 't', detail: 'x'.repeat(PROBE_LIMITS.maxDetailLen + 1) }] }, pr31ZeroIoRoot, createPathContext({ workspaceRoot: pr31ZeroIoRoot }))
checkTrue('PR31 结构非法优先零IO且不探测路径', typeof pr31ZeroIo === 'string' && pr31ZeroIo.includes('background[0].detail') && !pr31ZeroIo.includes('路径'))
const reversedRangeNoIo = validateProbe({ ...validProbe(), focusAreas: [{ path: EXISTING, range: 'L34-12', note: 'n' }] }, pr31ZeroIoRoot, createPathContext({ workspaceRoot: pr31ZeroIoRoot }))
checkTrue('PR31b 倒序范围先于路径核对拒绝', typeof reversedRangeNoIo === 'string' && reversedRangeNoIo.includes('结束行不得早于起始行') && !reversedRangeNoIo.includes('路径'))
// ── PR36-PR39：宿主只读代码根（installRoot）授权与边界回归（0.2.2-rc.1 BUG-3） ──
const { prepareWriteTarget, resolveHostPath } = await import('../../lib/path-policy.js')
const prInstallRoot = join(prFixtureRoot, 'install-root')
mkdirSync(prInstallRoot, { recursive: true })
const prInstallFile = join(prInstallRoot, 'peer-package.json')
writeFileSync(prInstallFile, '{}\n')
const PR_INSTALL_CONTEXT = createPathContext({
  workspaceRoot: prFixtureRoot,
  hostCapabilities: { installRoot: { path: prInstallRoot, type: 'directory', access: 'read', purpose: 'probe-reference' } },
})
const pr36 = validateProbe({ ...validProbe(), fileMap: [{ path: prInstallFile, relation: 'r' }] }, prFixtureRoot, PR_INSTALL_CONTEXT)
checkTrue('PR36 installRoot 下既有文件（绝对路径）→ 过', pr36 === null)
const pr37 = validateProbe({ ...validProbe(), fileMap: [{ path: join(prInstallRoot, 'missing.json'), relation: 'r' }] }, prFixtureRoot, PR_INSTALL_CONTEXT)
checkTrue('PR37 installRoot 下不存在路径 → 拒并指明路径不存在', typeof pr37 === 'string' && pr37.includes('路径不存在'))
// ── PR40-PR44：工作区外绝对路径改为无根只读核实（相对路径口径未放宽） ──
const prOutsideRoot = makeWTemp('dsh-pr-outside')
const prOutsideFile = join(prOutsideRoot, 'outside.md')
writeFileSync(prOutsideFile, 'outside fixture\n', 'utf8')
const pr40 = validateProbe({ ...validProbe(), fileMap: [{ path: prOutsideFile, relation: '外部文件' }] }, prFixtureRoot, PR_PATH_CONTEXT)
checkTrue('PR40 工作区外真实绝对路径 → 过', pr40 === null)
const pr41 = validateProbe({ ...validProbe(), fileMap: [{ path: join(prOutsideRoot, 'missing.md'), relation: '缺失' }] }, prFixtureRoot, PR_PATH_CONTEXT)
checkTrue('PR41 工作区外不存在的绝对路径 → 拒并指明路径不存在', typeof pr41 === 'string' && pr41.includes('路径不存在'))
const pr42 = validateProbe({ ...validProbe(), fileMap: [{ path: prOutsideRoot, relation: '目录' }] }, prFixtureRoot, PR_PATH_CONTEXT)
checkTrue('PR42 工作区外目录绝对路径 → 拒并指明目标不是文件', typeof pr42 === 'string' && pr42.includes('目标不是文件'))
const pr43 = validateProbe({ ...validProbe(), fileMap: [{ path: 'D:\\$HOME\\probe-var.md', relation: '变量' }] }, prFixtureRoot, PR_PATH_CONTEXT)
checkTrue('PR43 绝对路径含变量字面量 → 拒并指明路径不可用与 VARIABLE_PATH', typeof pr43 === 'string' && pr43.includes('路径不可用') && pr43.includes('VARIABLE_PATH'))
const pr44 = validateProbe({ ...validProbe(), fileMap: [{ path: join('..', 'outside.txt'), relation: '越界' }] }, prFixtureRoot, PR_PATH_CONTEXT)
checkTrue('PR44 相对路径越出工作区 → 拒并指明路径不可用与 ROOT_ESCAPE', typeof pr44 === 'string' && pr44.includes('路径不可用') && pr44.includes('ROOT_ESCAPE'))
// ── B2：validateProbe 空 cwd 路径门禁、单次调用局部 IO 缓存回归 ──
const b2EmptyCwdMissingPath = 'b2-empty-cwd-missing.md'
const b2EmptyCwdMissingArgs = { ...validProbe(), fileMap: [{ path: b2EmptyCwdMissingPath, relation: 'r' }] }
const b2EmptyCwdMissing = validateProbe(b2EmptyCwdMissingArgs, '', PR_PATH_CONTEXT)
checkTrue('B2 #3 空 cwd+有效 ctx 缺失相对路径 → 拒并指明路径不存在', typeof b2EmptyCwdMissing === 'string' && b2EmptyCwdMissing.includes('路径不存在'))
const b2EmptyCwdExisting = validateProbe(validProbe(), '', PR_PATH_CONTEXT)
checkTrue('B2 #3 空 cwd+有效 ctx 合法相对路径 → 过', b2EmptyCwdExisting === null)
const b2EmptyCwdNoCtx = validateProbe(b2EmptyCwdMissingArgs, '')
checkTrue('B2 #3 空 cwd 且无 ctx 仍返回 null', b2EmptyCwdNoCtx === null)
const { default: b2Fs } = await import('node:fs')
const { syncBuiltinESMExports: b2SyncBuiltinESMExports } = await import('node:module')
const b2OriginalStatSync = b2Fs.statSync
let b2StatSyncCalls = 0
let b2CacheResult
try {
  b2Fs.statSync = function (...args) { b2StatSyncCalls += 1; return b2OriginalStatSync.apply(this, args) }
  b2SyncBuiltinESMExports()
  b2CacheResult = validateProbe({ ...validProbe(), evidence: [{ path: EXISTING, value: 'v' }] }, prFixtureRoot, PR_PATH_CONTEXT)
} finally {
  b2Fs.statSync = b2OriginalStatSync
  b2SyncBuiltinESMExports()
}
checkTrue('B2 #2 三处相同有效路径返回 null 且 statSync 计数恰为 2', b2CacheResult === null && b2StatSyncCalls === 2)
checkTrue('B2 #2 statSync 已恢复并同步回原导出', b2Fs.statSync === b2OriginalStatSync)
const b2MissingPath = 'B2-三处相同缺失路径.md'
const b2BadText = validateProbe({
  ...validProbe(),
  fileMap: [{ path: b2MissingPath, relation: 'r' }],
  focusAreas: [{ path: b2MissingPath, note: 'n' }],
  evidence: [{ path: b2MissingPath, value: 'v' }],
}, prFixtureRoot, PR_PATH_CONTEXT)
const b2BadSafe = typeof b2BadText === 'string' ? b2BadText : ''
const b2BadFileIndex = b2BadSafe.indexOf('save_probe: fileMap[0].path 路径不存在：' + b2MissingPath)
const b2BadFocusIndex = b2BadSafe.indexOf('save_probe: focusAreas[0].path 路径不存在：' + b2MissingPath)
const b2BadEvidenceIndex = b2BadSafe.indexOf('save_probe: evidence[0].path 路径不存在：' + b2MissingPath)
checkTrue('B2 #2 三处相同缺失路径聚合3条且按原顺序保留原值', b2BadSafe.includes('共发现 3 处违规') && b2BadFileIndex >= 0 && b2BadFocusIndex > b2BadFileIndex && b2BadEvidenceIndex > b2BadFocusIndex)
let pr38Text = ''
try {
  prepareWriteTarget(PR_INSTALL_CONTEXT, prInstallFile, { kind: 'host', capability: 'installRoot', purpose: 'probe-reference' })
} catch (error) {
  pr38Text = String(error && error.code ? error.code : error)
}
checkTrue('PR38 installRoot 只读，写入被拒并返回 HOST_RESOURCE_READONLY', pr38Text.includes('HOST_RESOURCE_READONLY'))
let pr39Text = ''
try {
  resolveHostPath(PR_INSTALL_CONTEXT, prInstallFile, { capability: 'installRoot', purpose: 'config-editor' })
} catch (error) {
  pr39Text = String(error && error.message ? error.message : error)
}
checkTrue('PR39 installRoot 用于其它 purpose → PURPOSE_MISMATCH', pr39Text.includes('用途') || pr39Text.includes('PURPOSE'))
rmSync(prFixtureRoot, { recursive: true, force: true })

// ── SCHEMA 系列：save_probe 注册后核验实际动态描述（不复制限制常量） ────────
const schemaRegistration = { listeners: {}, registered: [], includedRegistry: null }
// 0.3.0 取数面：四个工具由「插件根 ctx tools.include(自建 subset)」收编，宿主不再按 agent 调 register(tool)。
// 夹具据此提供 include：收到 subset 后按 getAll() 取全量定义（与宿主收编期同一取数），并记下该 registry；
// getAll 缺失或抛错时保持 registered 原样、不崩，disposer 一律返回空函数。
const schemaTools = {
  register: (definition) => schemaRegistration.registered.push(definition),
  include: (registry) => {
    try {
      if (registry !== null && typeof registry === 'object' && typeof registry.getAll === 'function') {
        const definitions = registry.getAll()
        if (Array.isArray(definitions)) {
          schemaRegistration.includedRegistry = registry
          for (const definition of definitions) schemaRegistration.registered.push(definition)
        }
      }
    } catch (error) {
      // 取数面错误不在夹具内吞成假通过：保持 registered 原样，由后续断言如实失败。
    }
    return () => {}
  },
}
const schemaCtx = {
  get: (name) => (name === 'tools' ? schemaTools : undefined),
  on(name, fn) {
    if (schemaRegistration.listeners[name] === undefined) schemaRegistration.listeners[name] = []
    schemaRegistration.listeners[name].push(fn)
  },
}
applyPlugin(schemaCtx, { anchoredBootstrap: false })
const schemaAgent = {
  session: { header: { id: 'schema-main' }, snapshotEvents: () => [] },
  ctx: { get: (name) => name === 'tools' ? schemaTools : undefined },
}
// 事件口径：启动注册由 agent/created（serial）承担。
schemaRegistration.listeners['agent/created'][0]({ agent: schemaAgent, source: 'startup' })

const schemaSaveProbe = schemaRegistration.registered.find((definition) => definition.name === 'save_probe')
const schemaSavePlan = schemaRegistration.registered.find((definition) => definition.name === 'save_plan')
const schemaPlanDescription = schemaSavePlan === undefined ? '' : String(schemaSavePlan.description || ''); const schemaPlanParameters = schemaSavePlan === undefined || schemaSavePlan.parameters === undefined ? {} : schemaSavePlan.parameters; const schemaDescription = schemaSaveProbe === undefined ? '' : String(schemaSaveProbe.description || ''); const planProperties = schemaPlanParameters.properties || {}; const probeParameters = schemaSaveProbe === undefined || schemaSaveProbe.parameters === undefined ? {} : schemaSaveProbe.parameters; const probeProperties = probeParameters.properties || {}; const planText = JSON.stringify(schemaPlanParameters); const probeText = JSON.stringify(probeParameters); const forbiddenPlan = ['原子双写', '插件将校验', '插件会净化', '不得编造内容、数值或行号']; const forbiddenProbe = ['pro 规划子代理', 'subagent_plan', '委派', '主会话线索模式', '超限会拒绝', '不静默截断', '插件会净化']
// schema 关键字白名单：save_plan 只允许宿主白名单关键字；出现校验约束类关键字（pattern/minItems/.../oneOf）即失败。
const SCHEMA1_ALLOWED_KEYWORDS = ['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'description']
const SCHEMA1_FORBIDDEN_KEYWORDS = ['pattern', 'minItems', 'maxItems', 'minLength', 'maxLength', 'oneOf']
const schemaKeywordScanOf = (schema, scan = { keywords: new Set(), forbidden: new Set() }) => {
  if (schema === null || typeof schema !== 'object') return scan
  for (const key of Object.keys(schema)) {
    scan.keywords.add(key)
    if (SCHEMA1_FORBIDDEN_KEYWORDS.includes(key)) scan.forbidden.add(key)
  }
  const schemaProperties = schema.properties !== null && typeof schema.properties === 'object' ? schema.properties : {}
  for (const name of Object.keys(schemaProperties)) schemaKeywordScanOf(schemaProperties[name], scan)
  if (schema.items !== undefined) schemaKeywordScanOf(schema.items, scan)
  return scan
}
const schema1KeywordScan = schemaKeywordScanOf(schemaPlanParameters)
check('SCHEMA1 save_plan schema 结构契约（不锁描述文案）', schemaSavePlan !== undefined && schemaPlanParameters.type === 'object' && JSON.stringify(schemaPlanParameters.required) === JSON.stringify(['spec']) && schemaPlanParameters.additionalProperties === false && JSON.stringify(Object.keys(planProperties).sort()) === JSON.stringify(['spec', 'taskName']) && ['spec', 'taskName'].every((key) => planProperties[key] !== undefined && typeof planProperties[key].description === 'string' && planProperties[key].description.trim().length > 0) && planProperties.spec.type === 'object' && planProperties.spec.additionalProperties === false && JSON.stringify(planProperties.spec.required) === JSON.stringify(['dispatchNote', 'reviewNote', 'tasks', 'checks']) && schemaSavePlan.output !== undefined && schemaSavePlan.output.schema !== undefined && JSON.stringify(Object.keys(schemaSavePlan.output.schema.properties || {})) === JSON.stringify(['paths']) && JSON.stringify(schemaSavePlan.output.schema.required) === JSON.stringify(['paths']) && schemaSavePlan.output.schema.additionalProperties === false && schemaPlanDescription.trim().length > 0 && JSON.stringify(schemaPlanParameters).length > 0 && forbiddenPlan.every((word) => !planText.includes(word)), true)
check('SCHEMA1b save_plan schema 只用宿主白名单关键字', schema1KeywordScan.keywords.size === SCHEMA1_ALLOWED_KEYWORDS.length && JSON.stringify(Array.from(schema1KeywordScan.keywords).sort()) === JSON.stringify(SCHEMA1_ALLOWED_KEYWORDS.slice().sort()) && schema1KeywordScan.forbidden.size === 0 && schema1KeywordScan.keywords.has('enum') && schema1KeywordScan.keywords.has('items'), true)
check('SCHEMA2 save_probe schema 结构契约（不锁描述文案与长度）', schemaDescription.trim().length > 0 && Object.keys(probeProperties).length === 6 && JSON.stringify(probeParameters.required) === JSON.stringify(['fileMap', 'focusAreas', 'exclusions', 'background']) && probeParameters.additionalProperties === false && ['fileMap', 'focusAreas', 'exclusions', 'background', 'evidence'].every((key) => probeProperties[key] !== undefined && typeof probeProperties[key].description === 'string' && probeProperties[key].description.trim().length > 0) && ['fileMap', 'focusAreas', 'exclusions', 'background'].every((key) => probeProperties[key].items !== undefined && probeProperties[key].items.properties !== undefined) && probeProperties.evidence.items.properties.line !== undefined && probeProperties.evidence.items.properties.value !== undefined && probeProperties.evidence.items.properties.text !== undefined && ['20000', '32000', '50', '20', '150', '1024', '400', '120', '1000', '240', '32'].every((value) => (schemaDescription + probeText).includes(value)) && forbiddenProbe.every((word) => !probeText.includes(word)), true)

// ── SCHEMA3/G2 系列：spec 字段集三向一致性（表驱动正向 / 九层快照 / 源码读取集反查）与未知键行为负例 ────────
// 三向口径相互独立：① 只读 schemaSavePlan.parameters 的 live schema 逐层核对；② JSON 快照锁死九层 properties/required 键集；③ 从 lib/save-plan-spec.js 源码文本正则提取真实读取字段并反查。
// 入表纪律：只收 normalizeSpec 无条件必读字段；条件必填（reason/dependencyReason/anchor/range/generation*）与可选字段（group/resources/expectations）不入表。
const schema3Node = (schema, path) => {
  let node = schema
  for (const key of path) {
    if (node === null || typeof node !== 'object') return undefined
    node = key === 'items' ? node.items : (node.properties === undefined ? undefined : node.properties[key])
  }
  return node === null || typeof node !== 'object' ? undefined : node
}
const SCHEMA3_LAYERS = [
  ['spec', ['spec'], ['dispatchNote', 'reviewNote', 'tasks', 'checks']],
  ['tasks[]', ['spec', 'tasks', 'items'], ['title', 'selfChecks', 'files', 'prohibitions', 'formalAcceptance']],
  ['files[]', ['spec', 'tasks', 'items', 'files', 'items'], ['path', 'operation', 'points']],
  ['points[]', ['spec', 'tasks', 'items', 'files', 'items', 'points', 'items'], ['action', 'acceptance']],
  ['acceptance', ['spec', 'tasks', 'items', 'files', 'items', 'points', 'items', 'acceptance'], ['location', 'expectations']],
  ['groups[]', ['spec', 'groups', 'items'], ['id']],
  ['closure', ['spec', 'closure'], ['actions', 'selfChecks', 'expectations', 'prohibitions', 'formalAcceptance']],
  ['globalAcceptance', ['spec', 'globalAcceptance'], ['expectations', 'prohibitions', 'formalAcceptance']],
  ['checks[]', ['spec', 'checks', 'items'], ['id', 'title', 'reviewGroup', 'evidenceMode', 'workdir', 'checks', 'evidence']],
]
const schema3LiveLayers = SCHEMA3_LAYERS.map(([layer, path, fields]) => ({ layer, fields, schema: schema3Node(schemaPlanParameters, path) }))
// ① 表驱动正向：表内字段必须同时出现在该层 properties 与 required（缺失即列出 层:字段）。
const schema3TableMissing = schema3LiveLayers.flatMap(({ layer, fields, schema }) => fields.filter((field) => schema === undefined || schema.properties === undefined || schema.properties[field] === undefined || !Array.isArray(schema.required) || !schema.required.includes(field)).map((field) => layer + ':' + field))
check('SCHEMA3a 无条件必读字段∈该层 properties∩required（九层表驱动·live schema）', schema3TableMissing, [])
// ② JSON 快照：九层 properties/required 键集全量锁定（键排序后序列化，diff 即字段集漂移）。
const SCHEMA3_EXPECTED_SNAPSHOT = '[{"layer":"spec","properties":["backupFolder","checks","closure","dispatchNote","globalAcceptance","groups","reviewNote","tasks"],"required":["checks","dispatchNote","reviewNote","tasks"]},{"layer":"tasks[]","properties":["dependencyReason","dependsOn","expectations","files","formalAcceptance","group","prohibitions","resources","selfChecks","title"],"required":["files","formalAcceptance","prohibitions","selfChecks","title"]},{"layer":"files[]","properties":["encoding","operation","path","points"],"required":["operation","path","points"]},{"layer":"points[]","properties":["acceptance","action","anchor","generationCommand","generationOutputs","generationSources","range"],"required":["acceptance","action"]},{"layer":"acceptance","properties":["expectations","location"],"required":["expectations","location"]},{"layer":"groups[]","properties":["id","reason"],"required":["id"]},{"layer":"closure","properties":["actions","expectations","files","formalAcceptance","prohibitions","resources","selfChecks"],"required":["actions","expectations","formalAcceptance","prohibitions","selfChecks"]},{"layer":"globalAcceptance","properties":["expectations","formalAcceptance","prohibitions"],"required":["expectations","formalAcceptance","prohibitions"]},{"layer":"checks[]","properties":["checks","evidence","evidenceMode","id","resources","reviewGroup","title","workdir"],"required":["checks","evidence","evidenceMode","id","reviewGroup","title","workdir"]}]'
const schema3LiveSnapshot = JSON.stringify(schema3LiveLayers.map(({ layer, schema }) => ({ layer, properties: Object.keys((schema || {}).properties || {}).sort(), required: ((schema || {}).required || []).slice().sort() })))
check('SCHEMA3b 九层 properties/required 键集 JSON 快照', schema3LiveSnapshot, SCHEMA3_EXPECTED_SNAPSHOT)
// ③ 源码读取集反查：从 lib/save-plan-spec.js 文本提取 raw./spec./spec.closure./spec.globalAcceptance./.acceptance. 五类读取字段并集，schema 声明字段必须已被实现读取。
const schema3SpecSource = readFileSync(join(HERE, '..', '..', 'lib', 'save-plan-spec.js'), 'utf8')
const schema3ReadFields = new Set()
for (const schema3ReadPattern of [/\braw\.([A-Za-z_$][\w$]*)/g, /\bspec\.([A-Za-z_$][\w$]*)/g, /\bspec\.closure\.([A-Za-z_$][\w$]*)/g, /\bspec\.globalAcceptance\.([A-Za-z_$][\w$]*)/g, /\.acceptance\.([A-Za-z_$][\w$]*)/g]) {
  for (const schema3ReadMatch of schema3SpecSource.matchAll(schema3ReadPattern)) schema3ReadFields.add(schema3ReadMatch[1])
}
const SCHEMA3_READ_ALLOWLIST = ['taskName']
const schema3UndeclaredFields = schema3LiveLayers.flatMap(({ layer, schema }) => Object.keys((schema || {}).properties || {}).filter((key) => !schema3ReadFields.has(key) && !SCHEMA3_READ_ALLOWLIST.includes(key)).map((key) => layer + ':' + key))
check('SCHEMA3c 各层声明字段⊆源码读取字段并集∪{taskName}（反查未实现字段）', { extracted: ['dispatchNote', 'action', 'actions', 'prohibitions', 'location', 'generationOutputs'].every((field) => schema3ReadFields.has(field)), undeclared: schema3UndeclaredFields }, { extracted: true, undeclared: [] })
// 行为负例：夹具只在本区块自建（create 操作、双任务同组、含 checks），不引用文件后文符号。
const schema3BehaviorSpec = () => ({
  dispatchNote: '按计划派遣执行组 G1 落地两个新建文件',
  reviewNote: '按验收条目逐项复核并取证',
  tasks: [
    {
      title: '第一任务',
      group: 'G1',
      expectations: ['第一任务新建产物可用且结构成立'],
      selfChecks: ['node --check g3-fixture/created.js'],
      prohibitions: ['不得改动 g3-fixture 之外的文件'],
      formalAcceptance: ['check-a'],
      files: [{
        path: 'g3-fixture/created.js',
        operation: 'create',
        points: [{ action: '新建 g3-fixture/created.js 并导出常量', acceptance: { location: 'g3-fixture/created.js 存在且导出常量', expectations: ['文件存在且导出常量'] } }],
      }],
    },
    {
      title: '第二任务',
      group: 'G1',
      expectations: ['第二任务新建产物可用且结构成立'],
      selfChecks: ['node --check g3-fixture/second.js'],
      prohibitions: ['不得改动 g3-fixture 之外的目录'],
      formalAcceptance: ['check-b'],
      files: [{
        path: 'g3-fixture/second.js',
        operation: 'create',
        points: [{ action: '新建 g3-fixture/second.js 并导出函数', acceptance: { location: 'g3-fixture/second.js 存在且导出函数', expectations: ['文件存在且导出函数'] } }],
      }],
    },
  ],
  groups: [{ id: 'G1', reason: '两个任务共享同一新建目录，必须同组落地' }],
  checks: [
    { id: 'check-a', title: '第一任务结构检查', reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['node --check g3-fixture/created.js'], evidence: ['node --check 退出码 0'] },
    { id: 'check-b', title: '第二任务结构检查', reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['node --check g3-fixture/second.js'], evidence: ['node --check 退出码 0'] },
  ],
})
check('SCHEMA3d 负例夹具基线：合法 create 方案零诊断', normalizeSavePlanSpec(schema3BehaviorSpec()).diagnostics, [])
const schema3NoReasonSpec = schema3BehaviorSpec()
schema3NoReasonSpec.groups = [{ id: 'G1' }]
const schema3NoReasonDiagnostics = normalizeSavePlanSpec(schema3NoReasonSpec).diagnostics
check('SCHEMA3e 组内双任务缺 reason：required 放过、语义诊断兜底含分组理由', schema3NoReasonDiagnostics.length === 1 && schema3NoReasonDiagnostics[0].includes('spec.tasks[0].group') && schema3NoReasonDiagnostics[0].includes('分组理由'), true)
const schema3StraySpec = schema3BehaviorSpec()
schema3StraySpec.tasks[0].strayField = 'stray'
const schema3StrayDiagnostics = normalizeSavePlanSpec(schema3StraySpec).diagnostics
check('SCHEMA3f 未声明键：诊断精确到 spec.tasks[0].strayField 且含未声明', schema3StrayDiagnostics.length === 1 && schema3StrayDiagnostics[0].includes('spec.tasks[0].strayField') && schema3StrayDiagnostics[0].includes('未声明'), true)

const schema3Single = schema3BehaviorSpec()
schema3Single.tasks[0].group = 'G2'
delete schema3Single.tasks[1].group
schema3Single.groups = [{ id: 'G2', reason: '保留单组理由' }]
schema3Single.closure = { actions: ['汇总两份文档'], selfChecks: ['读文档'], expectations: ['索引完整'], prohibitions: ['不改其他文档'], formalAcceptance: ['check-a'], resources: 'report-index' }
const schema3Normalized = normalizeSavePlanSpec(schema3Single)
check('SCHEMA3g 分配独立默认组，保留单组理由与收尾资源', [schema3Normalized.diagnostics, schema3Normalized.tasks.map((task) => [task.group, task.groupReason]), schema3Normalized.closure.resources], [[], [['G2', '保留单组理由'], ['G3', '无']], 'report-index'])
const schema3Dependency = schema3BehaviorSpec()
Object.assign(schema3Dependency.tasks[1], { dependsOn: [1, 1], dependencyReason: '先完成第一份文档' })
checkTrue('SCHEMA3h 重复依赖前置拒绝', normalizeSavePlanSpec(schema3Dependency).diagnostics.some((line) => line.startsWith('spec.tasks[1].dependsOn[1]')))
const schema3Deep = schema3BehaviorSpec()
schema3Deep.tasks[0].files[0].points[0].acceptance.note = '补充一项验收'
checkTrue('SCHEMA3i 深层未知字段明确拒绝', normalizeSavePlanSpec(schema3Deep).diagnostics.some((line) => line.includes('spec.tasks[0].files[0].points[0].acceptance.note') && line.includes('未声明字段') && !line.includes('会被忽略')))

// ── SAVE-CONTRACT/G2 系列：真实生产合同结构、交接、摘要与工厂接线 ────────
// 这些夹具只拼接合同文本并调用生产导出，不在测试中复制解析器或固化本轮任务数量。
function g2Point(id = 'M1', overrides = {}) {
  return Object.assign({
    id,
    location: 'L1',
    anchor: 'fixture line',
    action: '完成具体修改',
    acceptance: '修改后的 fixture line 结构成立',
    expectations: ['结果可验证'],
    sources: [],
    commands: [],
    outputs: [],
  }, overrides)
}

function g2File(path, overrides = {}) {
  const operation = overrides.operation || '修改'
  const defaultPoint = operation === '修改'
    ? g2Point('M1')
    : operation === '生成'
      ? g2Point('M1', { location: '', anchor: '', sources: ['g2-synthetic/generator-source.js'], commands: ['node generator.mjs'], outputs: ['生成目标文件'] })
      : g2Point('M1', { location: '', anchor: '', action: operation === '删除' ? '整文件删除，理由是测试替换；清理全部引用和调用' : '新建一个独立目标文件' })
  const record = { path, role: 'main', operation, points: [defaultPoint] }
  if (operation === '修改') record.encoding = 'utf-8'
  return Object.assign(record, overrides)
}

// 方案正文夹具：先在文件操作后插一条源编码行（仅修改文件），再交给共享的纯文本渲染函数写修改点。
function g2PlanFileWithEncoding(lines, label, record, actionLabel = '修改') {
  const start = lines.length
  g2PlanFile(lines, label, record, actionLabel)
  if (record.operation === '修改') lines.splice(start + 2, 0, '- 源编码：' + (record.encoding === undefined ? '' : record.encoding))
}

function g2Task(id, overrides = {}) {
  const task = Object.assign({
    id,
    title: '合成任务' + id,
    mainFile: 'g2-synthetic/task-' + id + '.js',
    relatedFiles: [],
    group: 'G' + id,
    dependencies: '无',
    dependencyReason: '无',
    groupReason: '无',
    selfChecks: ['核对合成任务' + id],
    resource: '无',
    acceptance: '[检查1]',
    fileOperation: '修改',
  }, overrides)
  if (!Object.prototype.hasOwnProperty.call(overrides, 'fileSpecs')) {
    task.fileSpecs = [g2File(task.mainFile, {
      role: 'main',
      operation: task.fileOperation,
      ...(task.points === undefined ? {} : { points: task.points }),
      ...(task.fileSpec || {}),
    })]
    for (const path of task.relatedFiles) task.fileSpecs.push(g2File(path, { role: 'related', operation: task.relatedOperation || task.fileOperation }))
  }
  return task
}

function g2Check(id, overrides = {}) {
  return Object.assign({
    id,
    title: '核对检查' + id,
    reviewGroup: 'R' + id,
    evidenceMode: '只读复核',
    workdir: '.',
    checks: ['读取合成文件并核对结果'],
    evidence: ['原始结果与期望一致'],
    resource: '无',
  }, overrides)
}

// 备份文件块：手写正文里凡有修改/删除文件就必须声明（纯新建/生成不声明），方案与验收写同一份目录与清单。
const g2BackupDir = '.extra-plan/g2-pair-backup-20261213233049'
// 只把 g2PlanText 正文里那条「- 备份目录：」行的值换成给定目录，其余行逐字保留；用于验证备份目录判据只认目录本身。
function g2PlanTextWithBackupDir(dir) {
  const lines = g2PlanText().split('\n')
  const index = lines.findIndex((line) => line.startsWith('- 备份目录：'))
  if (index >= 0) lines[index] = '- 备份目录：' + dir
  return lines.join('\n')
}
// 备份目录时间戳只在转正落盘前补一次（渲染不补）：仅当行尾恰好是「单连字符 + 14 位数字」这 15 个字符时剥掉。
// 剥离前后长度差必须恰为 15，且被剥段必须逐字匹配 /^-\d{14}$/；任一条不成立就原样返回，让逐字比对失败暴露问题，
// 不得静默放行，也不得在剥离里顺带做空白、换行、路径分隔符等任何其它归一化。
const g2PromotedTextOf = (text) => String(text).split('\n').map((line) => {
  if (!line.startsWith('- 备份目录：')) return line
  const stripped = line.slice(0, -15)
  const removed = line.slice(-15)
  return line.length - stripped.length === 15 && /^-\d{14}$/.test(removed) ? stripped : line
}).join('\n')
function g2BackupLinesOf(tasks, closure) {
  const files = []
  const collect = (record) => { if (record.operation === '修改' || record.operation === '删除') files.push(record.path) }
  for (const task of tasks) for (const record of task.fileSpecs || [g2File(task.mainFile)]) collect(record)
  if (closure !== null) for (const record of closure.fileSpecs || (closure.files || []).map((path) => g2File(path, { role: 'closure' }))) collect(record)
  const unique = Array.from(new Set(files))
  return unique.length === 0 ? [] : ['[备份文件]', '- 备份目录：' + g2BackupDir, ...unique.map((path) => '- 备份文件：' + path)]
}

function g2PlanText({ tasks = [g2Task(1)], instruction = '先读两份工件，完成后冻结再验收', closure = null } = {}) {
  const lines = ['- 派遣说明：' + instruction, ...g2BackupLinesOf(tasks, closure)]
  for (const task of tasks) {
    lines.push('[任务' + task.id + '] ' + task.title)
    const specs = task.fileSpecs || [g2File(task.mainFile)]
    for (const record of specs) g2PlanFileWithEncoding(lines, record.role === 'related' ? '关联文件' : '主文件', record)
    lines.push('- 执行组：' + task.group)
    lines.push('- 依赖：' + task.dependencies)
    lines.push('- 依赖理由：' + task.dependencyReason)
    lines.push('- 分组理由：' + task.groupReason)
    for (const modification of task.modifications || []) lines.push('- 修改：' + modification)
    for (const selfCheck of task.selfChecks || []) lines.push('- 自检：' + selfCheck)
    lines.push('- 独占资源：' + task.resource)
  }
  if (closure !== null) {
    lines.push('[收尾]')
    const closureSpecs = closure.fileSpecs || (closure.files || []).map((path) => g2File(path, { role: 'closure' }))
    for (const record of closureSpecs) g2PlanFileWithEncoding(lines, '收尾文件', record, '收尾动作')
    lines.push('- 收尾依赖：' + closure.dependencies)
    for (const action of closure.actions || []) lines.push('- 收尾动作：' + action)
    for (const selfCheck of closure.selfChecks || []) lines.push('- 自检：' + selfCheck)
    lines.push('- 独占资源：' + (closure.resource || '无'))
  }
  return lines.join('\n')
}

function g2ChecklistText({ tasks = [g2Task(1)], instruction = '按检查ID复核，漏项不得通过', checks = [g2Check(1)], closure = null, global = null } = {}) {
  const lines = ['- 验收说明：' + instruction, ...g2BackupLinesOf(tasks, closure)]
  for (const task of tasks) {
    lines.push('[任务' + task.id + '] 验收' + task.title)
    const specs = task.fileSpecs || [g2File(task.mainFile)]
    for (const record of specs) g2ChecklistFile(lines, record.role === 'related' ? '关联文件' : '主文件', record)
    for (const expectation of task.expectations || []) lines.push('- 期望：' + expectation)
    for (const prohibition of task.prohibitions || ['不得越界修改']) lines.push('- 禁止：' + prohibition)
    lines.push('- 正式验收：' + (task.acceptance || '[检查1]'))
  }
  if (closure !== null) {
    lines.push('[收尾]')
    const closureSpecs = closure.fileSpecs || (closure.files || []).map((path) => g2File(path, { role: 'closure' }))
    for (const record of closureSpecs) g2ChecklistFile(lines, '收尾文件', record)
    for (const expectation of closure.expectations || []) lines.push('- 期望：' + expectation)
    for (const prohibition of closure.prohibitions || ['不得遗漏收尾']) lines.push('- 禁止：' + prohibition)
    lines.push('- 正式验收：' + (closure.acceptance || '[检查1]'))
  }
  for (const check of checks) {
    lines.push('[检查' + check.id + '] ' + check.title)
    lines.push('- 验收组：' + check.reviewGroup)
    lines.push('- 取证方式：' + check.evidenceMode)
    lines.push('- 工作目录：' + check.workdir)
    for (const action of check.checks || []) lines.push('- 检查：' + action)
    for (const evidence of check.evidence || []) lines.push('- 验收证据：' + evidence)
    lines.push('- 独占资源：' + check.resource)
  }
  if (global !== null) {
    lines.push('[全局验收]')
    for (const expectation of global.expectations || ['全部范围可恢复']) lines.push('- 期望：' + expectation)
    for (const prohibition of global.prohibitions || ['不得漏项']) lines.push('- 禁止：' + prohibition)
    lines.push('- 正式验收：' + (global.acceptance || '[检查1]'))
  }
  return lines.join('\n')
}

function g2Pair({ tasks = [g2Task(1)], checks = [g2Check(1)], planInstruction, checklistInstruction, closure = null, global = null } = {}) {
  return {
    plan: g2PlanText({ tasks, instruction: planInstruction || '先读两份工件，完成后冻结再验收', closure }),
    checklist: g2ChecklistText({ tasks, instruction: checklistInstruction || '按检查ID复核，漏项不得通过', checks, closure, global }),
  }
}

function g2Tasks(count, mapper) {
  return Array.from({ length: count }, (_, index) => mapper === undefined ? g2Task(index + 1) : mapper(index + 1))
}

function g2Pad(text, minimum = 200) {
  if (text.length >= minimum) return text
  return text + '\n普通说明：' + 'x'.repeat(minimum - text.length + 1)
}

function g2Reject(name, pair, options) {
  const result = validateRealSavePlanContract(pair.plan, pair.checklist, options)
  check(name, result.ok, false)
  return result
}

const g2OneTaskPair = g2Pair()
const g2OneTaskResult = validateRealSavePlanContract(g2OneTaskPair.plan, g2OneTaskPair.checklist)
check('G2-A 一个任务通过且方案首行为派遣说明', g2OneTaskResult.ok === true && g2OneTaskPair.plan.split('\n')[0] === '- 派遣说明：先读两份工件，完成后冻结再验收' && g2OneTaskPair.checklist.split('\n')[0] === '- 验收说明：按检查ID复核，漏项不得通过', true)
const g2TaskCountRange = [2, Math.floor(REAL_SAVE_PLAN_LIMITS.maxTasks / 2), REAL_SAVE_PLAN_LIMITS.maxTasks]
check('G2-A 两个任务至 maxTasks 任务数区间全部通过', g2TaskCountRange.every((count) => {
  const pair = g2Pair({ tasks: g2Tasks(count) })
  return validateRealSavePlanContract(pair.plan, pair.checklist).ok === true
}), true)
const g2OverMaxPair = g2Pair({ tasks: g2Tasks(REAL_SAVE_PLAN_LIMITS.maxTasks + 1) })
const g2OverMaxResult = validateRealSavePlanContract(g2OverMaxPair.plan, g2OverMaxPair.checklist)
check('G2-A maxTasks+1 任务数拒绝且诊断字段为任务数', g2OverMaxResult.ok === false && String(g2OverMaxResult.error).includes('字段「任务数」值「' + (REAL_SAVE_PLAN_LIMITS.maxTasks + 1) + '」') && String(g2OverMaxResult.error).includes('任务数不得超过 ' + REAL_SAVE_PLAN_LIMITS.maxTasks + ' 个'), true)
g2Reject('G2-A 空说明拒绝', { plan: g2OneTaskPair.plan.replace('- 派遣说明：先读两份工件，完成后冻结再验收', '- 派遣说明：'), checklist: g2OneTaskPair.checklist.replace('- 验收说明：按检查ID复核，漏项不得通过', '- 验收说明：') })
g2Reject('G2-A 说明出现在任务后拒绝', { plan: g2OneTaskPair.plan + '\n- 派遣说明：迟到说明', checklist: g2OneTaskPair.checklist })
g2Reject('G2-A 空字段拒绝', { plan: g2OneTaskPair.plan.replace('- 主文件：g2-synthetic/task-1.js', '- 主文件：'), checklist: g2OneTaskPair.checklist })
g2Reject('G2-A 职责错位字段拒绝', { plan: g2OneTaskPair.plan + '\n- 检查：方案任务不应出现检查定义', checklist: g2OneTaskPair.checklist + '\n- 修改：验收任务不应声明修改' })
const g2OneTaskFieldMutations = [
  ['主文件', '- 主文件：g2-synthetic/task-1.js'],
  ['执行组', '- 执行组：G1'],
  ['依赖', '- 依赖：无'],
  ['依赖理由', '- 依赖理由：无'],
  ['分组理由', '- 分组理由：无'],
  ['独占资源', '- 独占资源：无'],
]
for (const field of g2OneTaskFieldMutations) {
  g2Reject('G2-A 单值字段' + field[0] + '重复拒绝', { plan: g2OneTaskPair.plan.replace(field[1], field[1] + '\n' + field[1]), checklist: g2OneTaskPair.checklist })
}
g2Reject('G2-A 验收任务正式验收单值重复拒绝', { plan: g2OneTaskPair.plan, checklist: g2OneTaskPair.checklist.replace('- 正式验收：[检查1]', '- 正式验收：[检查1]\n- 正式验收：[检查1]') })
g2Reject('G2-A 非连续任务ID拒绝', g2Pair({ tasks: [g2Task(1), g2Task(3)] }))
g2Reject('G2-A 重复任务ID拒绝', g2Pair({ tasks: [g2Task(1), g2Task(1)] }))
const g2MultiValuePair = g2Pair({
  tasks: [g2Task(1, { modifications: ['动作一', '动作二'], selfChecks: ['自检一', '自检二'] })],
  checks: [g2Check(1, { checks: ['检查一', '检查二'], evidence: ['证据一', '证据二'] })],
})
check('G2-A 多值修改/自检/检查/证据重复行合法', validateRealSavePlanContract(g2MultiValuePair.plan, g2MultiValuePair.checklist).ok, true)
const g2Fence = String.fromCharCode(96).repeat(3)
const g2PseudoPrefix = g2Fence + '\n[任务99] 围栏伪任务\n- 主文件：not-real.js\n' + g2Fence + '\n  [任务88] 缩进伪任务\n'
check('G2-A 围栏与缩进示例不成为结构块', validateRealSavePlanContract(g2PseudoPrefix + g2OneTaskPair.plan, g2PseudoPrefix + g2OneTaskPair.checklist).ok, true)

const g2WithClosure = {
  files: ['g2-synthetic/closure.md'],
  dependencies: '[任务1]',
  actions: ['完成收尾核对'],
  selfChecks: ['复核收尾文件'],
  expectations: ['收尾期望可验证'],
  prohibitions: ['不得绕过收尾'],
  acceptance: '[检查1]',
}
const g2WithGlobal = { expectations: ['全局范围可恢复'], prohibitions: ['不得静默漏项'], acceptance: '[检查1]' }
const g2ClosureGlobalPair = g2Pair({ closure: g2WithClosure, global: g2WithGlobal })
const g2ClosureGlobalResult = validateRealSavePlanContract(g2ClosureGlobalPair.plan, g2ClosureGlobalPair.checklist)
check('G2-A 检查/收尾/全局边界不吞入前任务', g2ClosureGlobalResult.ok && g2ClosureGlobalResult.summary.hasClosure && g2ClosureGlobalResult.summary.hasGlobalAcceptance, true)

// G2-07：围栏、诊断归属、单边缺失与双卷摘要只调用生产实现。
{
  const { parseTaskDocument } = await import('../../lib/save-plan-validation.js')
  const tick = String.fromCharCode(96)
  const headingsOf = (lines) => parseTaskDocument(lines.join('\n'), 'plan').tasks.map((item) => [item.id, item.line])
  for (const marker of [tick, '~']) {
    const open = marker.repeat(4)
    const short = marker.repeat(3)
    check('G2-07 围栏长度、字符与尾文字不误闭合 ' + marker, headingsOf([
      '- 派遣说明：测试', ' ' + open + 'markdown', short, '[任务98] 短围栏内例', open + '尾文字', '[任务99] 尾文字内例',
      (marker === '~' ? tick : '~').repeat(5), '[任务97] 另一字符例', '   ' + marker.repeat(5) + '\t', '[任务1] 正式',
    ]), [[1, 10]])
  }
  check('G2-07 反引号 info 中的反引号使 opener 无效', headingsOf(['- 派遣说明：测试', tick.repeat(3) + 'lang' + tick, '[任务1] 正式']), [[1, 3]])
  check('G2-07 合法未闭合围栏到 EOF、普通缩进结构仍忽略', headingsOf(['- 派遣说明：测试', '[任务1] 正式', '    [任务2] 缩进内容', '  ~~~', '[任务99] 示例']), [[1, 2]])
  const valid = validateRealSavePlanContract
  const lines = g2OneTaskPair.checklist.replace('- 验收组：R1', '- 验收组：G1').split('\n')
  const badLine = lines.indexOf('- 验收组：G1') + 1
  const wrongGroup = valid(g2OneTaskPair.plan, lines.join('\r\n'))
  const groupDiag = wrongGroup.diagnostics.find((item) => item.field === '验收组')
  check('G2-07 CRLF 验收组定位检查1字段实际行', [groupDiag?.kind, groupDiag?.subjectId, groupDiag?.line, groupDiag?.lineKind], ['check', 1, badLine, 'actual'])
  checkTrue('G2-07 保存错误用检查而非任务、显示实际行', wrongGroup.error.includes('checklist 检查1 字段「验收组」') && wrongGroup.error.includes('；位置：第 ' + badLine + ' 行'))
  const extraCheck = lines.slice(lines.findIndex((line) => line.startsWith('[检查1]')))
  const idError = valid(g2OneTaskPair.plan, lines.concat(extraCheck).join('\n'))
  const duplicate = idError.diagnostics.find((item) => item.field === '检查ID' && item.message.includes('不得重复'))
  check('G2-07 重复检查报告第二个标题的实际行', [duplicate?.kind, duplicate?.subjectId, duplicate?.line, duplicate?.lineKind], ['check', 1, lines.length + 1, 'actual'])
  const gap = valid(g2OneTaskPair.plan, g2OneTaskPair.checklist.replaceAll('[检查1]', '[检查2]'))
  checkTrue('G2-07 缺号只给标题参考', gap.diagnostics.some((item) => item.field === '检查ID' && item.kind === 'check' && item.lineKind === 'reference') && gap.error.includes('参考位置：第 '))
  const wrong = parseTaskDocument(['- 验收说明：测试', '[任务0] 错标题', '[任务1] 条目', '- 依赖：无', '- 主文件：'].join('\r\n'), 'checklist').diagnostics
  check('G2-07 坏标题、错位和空字段带实际行', wrong.map((item) => [item.kind, item.line, item.value]), [['task', 2, '[任务0] 错标题'], ['task', 4, '无'], ['task', 5, '']])
  checkTrue('G2-07 错卷建议移除或移动而不是照填非法字段', wrong[1]?.template.includes('移到') && !wrong[1]?.template.startsWith('- 依赖：'))
  const repeatInstruction = parseTaskDocument('- 派遣说明：甲\n\n- 派遣说明：乙\n', 'plan').diagnostics
  check('G2-07 重复卷首定位第二处、完全缺失无实际行', [repeatInstruction[0]?.line, parseTaskDocument('[任务1] 仅任务', 'plan').diagnostics[0]?.line], [3, null])
  const checklistMissingTask = valid(g2OneTaskPair.plan, '- 验收说明：只有卷首')
  const taskHint = checklistMissingTask.diagnostics.find((item) => item.document === 'checklist' && item.field === '任务块')?.template ?? ''
  const checkHint = checklistMissingTask.diagnostics.find((item) => item.field === '检查块')?.template ?? ''
  checkTrue('G2-07 验收任务建议不含方案字段、检查提示字段够用', taskHint.includes('验收定位') && !/执行组|依赖/.test(taskHint) && checkHint.includes('检查动作') && checkHint.includes('验收证据'))
  const noFileClosure = g2Pair({ closure: { ...g2WithClosure, files: [] }, global: g2WithGlobal })
  const missingClosureAndGlobal = noFileClosure.checklist.replace('- 期望：收尾期望可验证\n', '').replace('- 期望：全局范围可恢复\n', '')
  const ownerResult = valid(noFileClosure.plan, missingClosureAndGlobal)
  checkTrue('G2-07 收尾和全局缺项区别显示', ['closure', 'global'].every((kind) => ownerResult.diagnostics.some((item) => item.kind === kind && item.field === '期望' && item.lineKind === 'reference')))
  const related = g2Pair({ tasks: [g2Task(1, { relatedFiles: ['g2-synthetic/extra.js'] })] })
  for (const [base, extended, kind] of [[g2OneTaskPair, related, 'task'], [noFileClosure, g2ClosureGlobalPair, 'closure']]) {
    const note = (left, right) => valid(left.plan, right.checklist).diagnostics.find((item) => item.field === '文件记录' && item.kind === kind)?.message
    check('G2-07 文件缺哪一侧就指向哪一侧 ' + kind, [note(base, extended), note(extended, base)], ['方案缺少验收中的文件记录', '方案文件缺少验收对应文件记录'])
  }
  const generatedPoint = { location: '', anchor: '', sources: ['g2-synthetic/source.js'], commands: ['node generator.mjs'], outputs: [] }
  const generated = (action) => g2Pair({ tasks: [g2Task(1, { fileOperation: '生成', points: [g2Point('M1', { ...generatedPoint, action })] })] })
  const missing = generated('')
  const noAction = valid(missing.plan, missing.checklist)
  checkTrue('G2-07 只用修改项提示补生成动作和产物，不再另报产物', noAction.diagnostics.some((item) => item.field === '修改' && item.message.includes('并描述产物'))
    && !noAction.diagnostics.some((item) => item.field === '生成产物'))
  const noStandalone = generated('生成含订单字段的接口文档')
  check('G2-07 产物可在动作说明而不单列字段', valid(noStandalone.plan, noStandalone.checklist).ok, true)
  const summary = g2ClosureGlobalResult.summary
  for (const [label, owner] of [['任务', summary.tasks[0]], ['收尾', summary.closure]]) {
    const left = owner.fileRecords[0].points[0]
    const right = owner.acceptanceFileRecords[0].points[0]
    check('G2-07 摘要只填本卷的位置且保留键 ' + label, [left.modificationLocation, left.acceptanceLocation, right.modificationLocation, right.acceptanceLocation], ['L1', '', '', '修改后的 fixture line 结构成立'])
  }
  checkTrue('G2-07 原摘要文本与验收覆盖字段保持原口径', formatRealSavePlanSummary(summary).includes('修改位置=L1') && formatRealSavePlanSummary(summary).includes('验收定位=修改后的 fixture line 结构成立')
    && summary.checks[0].coverage.tasks.includes(1) && summary.checks[0].coverage.closure === true && summary.checks[0].coverage.global === true)
}


const g2PathCases = [
  ['绝对路径', '/abs/a.js'],
  ['反斜杠路径', 'g2-synthetic\\a.js'],
  ['点段路径', 'g2-synthetic/../a.js'],
  ['空路径段', 'g2-synthetic//a.js'],
  ['尾斜杠路径', 'g2-synthetic/'],
  ['Markdown包裹路径', '[g2-synthetic/a.js]'],
  ['空路径', ''],
]
for (const item of g2PathCases) {
  const task = g2Task(1, { mainFile: item[1] })
  g2Reject('G2-B ' + item[0] + '拒绝', g2Pair({ tasks: [task] }))
}
const g2WinOptions = { platform: 'win32' }
const g2WinAccept = (label, pair) => check('G2-B ' + label + '通过词法校验', validateRealSavePlanContract(pair.plan, pair.checklist, g2WinOptions).ok, true)
g2WinAccept('Windows盘符正斜杠绝对修改路径', g2Pair({ tasks: [g2Task(1, { mainFile: 'C:/outside/task.js' })] }))
g2WinAccept('Windows盘符反斜杠绝对修改路径', g2Pair({ tasks: [g2Task(1, { mainFile: 'C:\\outside\\task.js' })] }))
const g2ExternalCreateTask = g2Task(1, { mainFile: 'C:/outside/not-yet-created.js', fileOperation: '新建' })
g2WinAccept('外部明确绝对新建目标', g2Pair({ tasks: [g2ExternalCreateTask] }))
const g2ExternalDeleteTask = g2Task(1, { mainFile: 'C:/outside/obsolete.js', fileOperation: '删除' })
g2WinAccept('外部明确绝对删除目标', g2Pair({ tasks: [g2ExternalDeleteTask] }))
const g2ExternalGeneratePoint = (sources, action) => g2Point('M1', { location: '', anchor: '', action, sources, commands: ['node generator.mjs'], outputs: ['生成目标文件'] })
const g2ExternalGenerateTask = g2Task(1, { mainFile: 'C:/outside/generated.txt', fileOperation: '生成', points: [g2ExternalGeneratePoint(['g2-synthetic/generator-source.js'], '生成外部绝对路径产物')] })
g2WinAccept('外部明确绝对生成目标', g2Pair({ tasks: [g2ExternalGenerateTask] }))
const g2ExternalSourceTask = g2Task(1, { mainFile: 'g2-synthetic/generated.txt', fileOperation: '生成', points: [g2ExternalGeneratePoint(['C:/outside/generator-source.js'], '由外部绝对路径来源生成产物')] })
g2WinAccept('外部明确绝对生成来源', g2Pair({ tasks: [g2ExternalSourceTask] }))
const g2ExternalClosure = Object.assign({}, g2WithClosure, { files: ['C:/outside/closure.md'] })
g2WinAccept('外部明确绝对收尾修改文件', g2Pair({ closure: g2ExternalClosure }))
const g2DangerousPaths = [
  ['UNC反斜杠', '\\\\fixture-server\\fixture-share\\a.js'],
  ['UNC正斜杠', '//fixture-server/fixture-share/a.js'],
  ['盘符相对', 'C:relative/a.js'],
  ['百分号变量', '%TEMP%/a.js'],
  ['美元变量', '$HOME/a.js'],
  ['URI协议', 'file:///C:/outside/a.js'],
  ['网络协议', 'https://example.invalid/a.js'],
  ['绝对路径含点段', 'C:/outside/../a.js'],
  ['绝对路径含反斜杠点段', 'C:\\outside\\..\\a.js'],
  ['绝对路径尾斜杠', 'C:/outside/'],
  ['绝对路径空段', 'C:/outside//a.js'],
]
for (const [label, value] of g2DangerousPaths) {
  g2Reject('G2-B ' + label + '拒绝', g2Pair({ tasks: [g2Task(1, { mainFile: value })] }), g2WinOptions)
}

// G2-B encoding：修改文件必填、合法别名规范化、不支持标签精简文案、非修改不得携带、方案正文源编码行。
const g2EncodingLine = '- 文件操作：修改\n- 源编码：utf-8\n- 修改点：M1'
check('G2-B 修改夹具默认带utf-8且方案正文在文件操作后输出源编码行', g2File('g2-synthetic/encoding-default.js').encoding === 'utf-8' && g2OneTaskPair.plan.includes(g2EncodingLine) && !g2OneTaskPair.checklist.includes('源编码'), true)
const g2NonModifyOperations = ['新建', '删除', '生成']
const g2NonModifyRecords = g2NonModifyOperations.map((operation) => g2File('g2-synthetic/encoding-nonmodify.js', { operation }))
check('G2-B 非修改夹具不带encoding且方案正文不输出源编码行', g2NonModifyRecords.every((record) => !Object.prototype.hasOwnProperty.call(record, 'encoding')) && g2NonModifyOperations.every((operation) => !g2Pair({ tasks: [g2Task(1, { fileOperation: operation })] }).plan.includes('源编码')), true)
const g2MissingEncodingResult = validateRealSavePlanContract(g2OneTaskPair.plan.replace('- 源编码：utf-8\n', ''), g2OneTaskPair.checklist)
checkTrue('G2-B modify缺encoding拒绝并报修改操作必须填写encoding', g2MissingEncodingResult.ok === false && g2MissingEncodingResult.diagnostics.some((diagnostic) => diagnostic.field === '源编码' && diagnostic.message === '修改操作必须填写 encoding'))
const g2UnsupportedEncodings = ['auto', 'AUTO', 'utf-32', 'cp936']
const g2UnsupportedEncodingResults = g2UnsupportedEncodings.map((label) => {
  const result = validateRealSavePlanContract(g2OneTaskPair.plan.replace('- 源编码：utf-8', '- 源编码：' + label), g2OneTaskPair.checklist)
  return { label, ok: result.ok, messages: result.diagnostics.filter((diagnostic) => diagnostic.field === '源编码').map((diagnostic) => diagnostic.message) }
})
check('G2-B auto/AUTO/utf-32/cp936各自只给一条精确的不支持编码诊断', g2UnsupportedEncodingResults.map((item) => [item.label, item.ok, item.messages]), g2UnsupportedEncodings.map((label) => [label, false, ['不支持的编码标签：' + label]]))
checkTrue('G2-B 不支持编码诊断文案简短且不枚举可用标签', g2UnsupportedEncodingResults.every((item) => item.messages.length === 1 && item.messages[0].length === ('不支持的编码标签：' + item.label).length && ['gbk', 'gb18030', 'utf-16le', 'windows-1252', '例如', '可用'].every((word) => !item.messages[0].includes(word))))
const g2AliasEncodings = [['GB2312', 'gbk'], ['UTF-8', 'utf-8'], ['GB18030', 'gb18030'], ['UTF-16LE', 'utf-16le'], ['UTF-16BE', 'utf-16be'], ['Windows-1252', 'windows-1252']]
const g2AliasEncodingResults = g2AliasEncodings.map(([raw, canonical]) => {
  const result = validateRealSavePlanContract(g2OneTaskPair.plan.replace('- 源编码：utf-8', '- 源编码：' + raw), g2OneTaskPair.checklist)
  return { raw, canonical, ok: result.ok, encoding: result.summary === undefined ? null : result.summary.tasks[0].fileRecords[0].encoding }
})
check('G2-B 合法编码别名在合同摘要中规范化为canonical标签', g2AliasEncodingResults.map((item) => [item.raw, item.ok, item.encoding]), g2AliasEncodings.map(([raw, canonical]) => [raw, true, canonical]))
const g2NonModifyEncodingResults = g2NonModifyOperations.map((operation) => {
  const pair = g2Pair({ tasks: [g2Task(1, { mainFile: 'g2-synthetic/encoding-nonmodify-' + operation + '.js', fileOperation: operation })] })
  const withEncoding = validateRealSavePlanContract(pair.plan.replace('- 文件操作：' + operation, '- 文件操作：' + operation + '\n- 源编码：utf-8'), pair.checklist)
  return { operation, ok: withEncoding.ok, messages: withEncoding.diagnostics.filter((diagnostic) => diagnostic.field === '源编码').map((diagnostic) => diagnostic.message) }
})
check('G2-B 非修改操作携带encoding各自拒绝且只提示仅修改可填', g2NonModifyEncodingResults.map((item) => [item.operation, item.ok, item.messages]), g2NonModifyOperations.map((operation) => [operation, false, ['只有修改操作可以填写 encoding']]))
const g2NewTargetPair = g2Pair({ tasks: [g2Task(1, { mainFile: 'g2-synthetic/not-yet-created.js', fileOperation: '新建' })] })
check('G2-B 合法新增目标不要求预先存在', validateRealSavePlanContract(g2NewTargetPair.plan, g2NewTargetPair.checklist).ok, true)
const g2RelatedTask = g2Task(1, { relatedFiles: ['g2-synthetic/helper.js'], groupReason: '主文件与辅助文件必须同一修改上下文' })
check('G2-B 单个关联文件有非空拆分理由通过', validateRealSavePlanContract(g2Pair({ tasks: [g2RelatedTask] }).plan, g2Pair({ tasks: [g2RelatedTask] }).checklist).ok, true)
g2Reject('G2-B 任意关联文件缺分组理由拒绝', g2Pair({ tasks: [g2Task(1, { relatedFiles: ['g2-synthetic/helper.js'], groupReason: '无' })] }))
const g2CrossDocumentMismatch = g2Pair()
g2Reject('G2-B 双文档主文件不一致拒绝', { plan: g2CrossDocumentMismatch.plan, checklist: g2CrossDocumentMismatch.checklist.replace('g2-synthetic/task-1.js', 'g2-synthetic/other.js') })
const g2RelatedMismatchPlan = g2Pair({ tasks: [g2RelatedTask] })
g2Reject('G2-B 双文档关联文件集合不一致拒绝', { plan: g2RelatedMismatchPlan.plan, checklist: g2OneTaskPair.checklist })
g2Reject('G2-B 同组跨任务重复文件拒绝', g2Pair({ tasks: [g2Task(1, { mainFile: 'g2-synthetic/shared.js', group: 'G1', groupReason: '同组共同实现' }), g2Task(2, { mainFile: 'g2-synthetic/shared.js', group: 'G1', groupReason: '同组共同实现' })] }))
const g2CasePair = g2Pair({ tasks: [g2Task(1, { mainFile: 'g2-synthetic/A.js' }), g2Task(2, { mainFile: 'g2-synthetic/a.js' })] })
check('G2-B Windows大小写文件冲突拒绝', validateRealSavePlanContract(g2CasePair.plan, g2CasePair.checklist, { platform: 'win32' }).ok, false)
check('G2-B 大小写敏感平台区分路径通过', validateRealSavePlanContract(g2CasePair.plan, g2CasePair.checklist, { platform: 'posix' }).ok, true)

const g2ChainTasks = [
  g2Task(1, { group: 'G1', groupReason: '同组按内部拓扑共同实现' }),
  g2Task(2, { group: 'G1', dependencies: '[任务1]', dependencyReason: '先完成任务1再继续', groupReason: '同组按内部拓扑共同实现' }),
  g2Task(3, { group: 'G2', dependencies: '[任务2]', dependencyReason: '先取得G1交付', groupReason: '无' }),
]
const g2ChainResult = validateRealSavePlanContract(g2Pair({ tasks: g2ChainTasks }).plan, g2Pair({ tasks: g2ChainTasks }).checklist)
check('G2-C 真实链与同组内部顺序通过', g2ChainResult.ok && JSON.stringify(g2ChainResult.summary.groups[0].internalOrder) === JSON.stringify([1, 2]) && JSON.stringify(g2ChainResult.summary.groups[1].groupDependsOn) === JSON.stringify(['G1']) && g2ChainResult.summary.groups[1].initialState === 'waiting', true)
const g2DiamondTasks = [
  g2Task(1, { group: 'G1' }),
  g2Task(2, { group: 'G2', dependencies: '[任务1]', dependencyReason: '先取得根任务结果' }),
  g2Task(3, { group: 'G3', dependencies: '[任务1]', dependencyReason: '先取得根任务结果' }),
  g2Task(4, { group: 'G4', dependencies: '[任务2]、[任务3]', dependencyReason: '汇合两个前置结果' }),
]
check('G2-C 菱形依赖与并列根通过', validateRealSavePlanContract(g2Pair({ tasks: g2DiamondTasks }).plan, g2Pair({ tasks: g2DiamondTasks }).checklist).ok, true)
g2Reject('G2-C 不存在依赖引用拒绝', g2Pair({ tasks: [g2Task(1), g2Task(2, { dependencies: '[任务9]', dependencyReason: '缺失前置' })] }))
g2Reject('G2-C 自依赖拒绝', g2Pair({ tasks: [g2Task(1, { dependencies: '[任务1]', dependencyReason: '自依赖错误' }), g2Task(2)] }))
g2Reject('G2-C 重复依赖引用拒绝', g2Pair({ tasks: [g2Task(1), g2Task(2, { dependencies: '[任务1]、[任务1]', dependencyReason: '重复前置' })] }))
g2Reject('G2-C 任务依赖环拒绝', g2Pair({ tasks: [g2Task(1, { group: 'G1', dependencies: '[任务2]', dependencyReason: '先取得任务2' }), g2Task(2, { group: 'G2', dependencies: '[任务1]', dependencyReason: '先取得任务1' })] }))
const g2GroupCycleTasks = [
  g2Task(1, { group: 'G1', groupReason: '同组共同实现', dependencies: '[任务2]', dependencyReason: '先取得G2中间结果' }),
  g2Task(2, { group: 'G2', dependencies: '[任务3]', dependencyReason: '先取得G1后续结果' }),
  g2Task(3, { group: 'G1', groupReason: '同组共同实现' }),
]
g2Reject('G2-C 任务无环但组折叠成环拒绝', g2Pair({ tasks: g2GroupCycleTasks }))
g2Reject('G2-C 无依赖却写非无理由拒绝', g2Pair({ tasks: [g2Task(1, { dependencyReason: '错误依赖理由' })] }))
g2Reject('G2-C 有依赖却写无理由拒绝', g2Pair({ tasks: [g2Task(1), g2Task(2, { dependencies: '[任务1]', dependencyReason: '无' })] }))
g2Reject('G2-C 同组理由不一致拒绝', g2Pair({ tasks: [g2Task(1, { group: 'G1', groupReason: '同组共同实现' }), g2Task(2, { group: 'G1', groupReason: '另一理由' })] }))
g2Reject('G2-C 同组多任务写无理由拒绝', g2Pair({ tasks: [g2Task(1, { group: 'G1', groupReason: '无' }), g2Task(2, { group: 'G1', groupReason: '无' })] }))
const g2ResourceSameGroup = g2Pair({ tasks: [g2Task(1, { group: 'G1', groupReason: '同组共享资源顺序实现', resource: 'repo-regression' }), g2Task(2, { group: 'G1', groupReason: '同组共享资源顺序实现', resource: 'repo-regression' })] })
check('G2-C 同组共享执行资源通过', validateRealSavePlanContract(g2ResourceSameGroup.plan, g2ResourceSameGroup.checklist).ok, true)
g2Reject('G2-C 跨执行组资源冲突拒绝', g2Pair({ tasks: [g2Task(1, { group: 'G1', resource: 'repo-regression' }), g2Task(2, { group: 'G2', resource: 'repo-regression' })] }))
g2Reject('G2-C 单字段资源标识重复拒绝', g2Pair({ tasks: [g2Task(1, { resource: 'cache,cache' })] }))
const g2IndependentGroups = validateRealSavePlanContract(g2Pair({ tasks: [g2Task(1, { group: 'G1' }), g2Task(2, { group: 'G2' })] }).plan, g2Pair({ tasks: [g2Task(1, { group: 'G1' }), g2Task(2, { group: 'G2' })] }).checklist)
check('G2-C 独立执行组均为静态eligible且不等价人数', g2IndependentGroups.ok && g2IndependentGroups.summary.groups.every((group) => group.initialState === 'eligible') && g2IndependentGroups.summary.groupCount === 2 && g2IndependentGroups.summary.executorCount === undefined, true)

const g2SharedCheckPair = g2Pair({ tasks: [g2Task(1), g2Task(2)] })
const g2SharedCheckResult = validateRealSavePlanContract(g2SharedCheckPair.plan, g2SharedCheckPair.checklist)
check('G2-D 多任务复用一个检查通过并记录覆盖', g2SharedCheckResult.ok && JSON.stringify(g2SharedCheckResult.summary.checks[0].coverage.tasks) === JSON.stringify([1, 2]), true)
const g2TwoCheckTasks = [g2Task(1, { acceptance: '[检查1]、[检查2]' }), g2Task(2, { acceptance: '[检查1]' })]
const g2TwoChecks = [g2Check(1, { reviewGroup: 'R1' }), g2Check(2, { reviewGroup: 'R2', checks: ['核对第二范围'], evidence: ['第二范围证据'] })]
const g2TwoCheckResult = validateRealSavePlanContract(g2Pair({ tasks: g2TwoCheckTasks, checks: g2TwoChecks }).plan, g2Pair({ tasks: g2TwoCheckTasks, checks: g2TwoChecks }).checklist)
check('G2-D 一任务引用多个检查且R组独立通过', g2TwoCheckResult.ok && g2TwoCheckResult.summary.reviewGroupCount === 2, true)
const g2MissingReviewGroup = g2Pair().checklist.replace('- 验收组：R1\n', '')
g2Reject('G2-D 缺验收组字段拒绝', { plan: g2OneTaskPair.plan, checklist: g2MissingReviewGroup })
g2Reject('G2-D 非法取证方式拒绝', { plan: g2OneTaskPair.plan, checklist: g2OneTaskPair.checklist.replace('- 取证方式：只读复核', '- 取证方式：自由执行') })
const g2ExecutionEvidence = validateRealSavePlanContract(g2Pair({ checks: [g2Check(1, { evidenceMode: '执行取证' })] }).plan, g2Pair({ checks: [g2Check(1, { evidenceMode: '执行取证' })] }).checklist)
check('G2-D 执行取证只记录声明不放宽运行时权限', g2ExecutionEvidence.ok && g2ExecutionEvidence.summary.checks[0].evidenceMode === '执行取证', true)
g2Reject('G2-D 非法工作目录相对越界拒绝', { plan: g2OneTaskPair.plan, checklist: g2OneTaskPair.checklist.replace('- 工作目录：.', '- 工作目录：../outside') })
g2Reject('G2-D 非法工作目录盘符相对拒绝', { plan: g2OneTaskPair.plan, checklist: g2OneTaskPair.checklist.replace('- 工作目录：.', '- 工作目录：C:outside') })
const g2AbsoluteWorkdirChecks = [g2Check(1, { workdir: 'D:/outside/review' })]
const g2AbsoluteWorkdirPair = g2Pair({ tasks: [g2Task(1)], checks: g2AbsoluteWorkdirChecks })
const g2AbsoluteWorkdirResult = validateRealSavePlanContract(g2AbsoluteWorkdirPair.plan, g2AbsoluteWorkdirPair.checklist, { platform: 'win32' })
check('G2-D 外部明确绝对工作目录在plan/checklist往返通过', g2AbsoluteWorkdirResult.ok === true && g2AbsoluteWorkdirPair.checklist.includes('- 工作目录：D:/outside/review') && g2AbsoluteWorkdirResult.summary.checks[0].workdir === 'D:/outside/review', true)
for (const [platform, target, workdir] of [['win32', 'D:/review/input.js', 'D:/'], ['posix', '/opt/review/input.js', '/'], ['posix', '/opt/review/input.js', '/opt/review'], ['win32', 'D:/review/input.js', 'src/Build$Cache']]) {
  const pair = g2Pair({ tasks: [g2Task(1, { mainFile: target })], checks: [g2Check(1, { workdir })] })
  const result = validateRealSavePlanContract(pair.plan, pair.checklist, { platform })
  checkTrue('G2-D 文件与工作目录按相同目标平台解释 ' + platform + ' ' + workdir, result.ok && result.summary.checks[0].workdir === workdir)
}
for (const workdir of ['$ROOT/review', '%TEMP%/review', '//fixture-server/share', 'C:relative', 'file:///D:/review', 'a/../b', 'a/\u0001b', 'a/b/']) {
  g2Reject('G2-D 工作目录非法形态拒绝 ' + JSON.stringify(workdir), g2Pair({ checks: [g2Check(1, { workdir })] }), { platform: 'win32' })
}
const g2EquivalentWorkdirs = g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查2]' })], checks: [g2Check(1, { workdir: 'review' }), g2Check(2, { workdir: '/opt/w/review' })] })
const g2EquivResult = validateRealSavePlanContract(g2EquivalentWorkdirs.plan, g2EquivalentWorkdirs.checklist, { platform: 'posix', workspaceRoot: '/opt/w' })
checkTrue('G2-D 有显式根时等价目录拒绝重复、无根时不猜测', !g2EquivResult.ok && g2EquivResult.diagnostics.some((d) => d.message.includes('不同检查 ID 不得重复')) && validateRealSavePlanContract(g2EquivalentWorkdirs.plan, g2EquivalentWorkdirs.checklist, { platform: 'posix' }).ok)
g2Reject('G2-D 缺检查动作拒绝', { plan: g2OneTaskPair.plan, checklist: g2OneTaskPair.checklist.replace('- 检查：读取合成文件并核对结果\n', '') })
g2Reject('G2-D 缺验收证据拒绝', { plan: g2OneTaskPair.plan, checklist: g2OneTaskPair.checklist.replace('- 验收证据：原始结果与期望一致\n', '') })
const g2OrphanChecks = [g2Check(1), g2Check(2, { checks: ['孤儿检查动作'], evidence: ['孤儿证据'] })]
g2Reject('G2-D 孤儿检查定义拒绝', g2Pair({ checks: g2OrphanChecks }))
g2Reject('G2-D 不存在检查引用拒绝', g2Pair({ tasks: [g2Task(1, { acceptance: '[检查9]' })] }))
g2Reject('G2-D 重复检查引用拒绝', g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查1]' })] }))
const g2DuplicateSignatureChecks = [g2Check(1, { reviewGroup: 'R1' }), g2Check(2, { reviewGroup: 'R1', title: '相同签名不同标题' })]
g2Reject('G2-D 完全相同检查签名拒绝', g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查2]' })], checks: g2DuplicateSignatureChecks }))
const g2DistinctSignatureChecks = [g2Check(1, { checks: ['动作一', '动作二'] }), g2Check(2, { title: '顺序不同', checks: ['动作二', '动作一'] })]
check('G2-D 检查动作顺序不同不误合并', validateRealSavePlanContract(g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查2]' })], checks: g2DistinctSignatureChecks }).plan, g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查2]' })], checks: g2DistinctSignatureChecks }).checklist).ok, true)
const g2WorkdirDistinctChecks = [g2Check(1, { workdir: 'src' }), g2Check(2, { title: '目录不同', workdir: 'src/sub' })]
check('G2-D 检查工作目录不同不误合并', validateRealSavePlanContract(g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查2]' })], checks: g2WorkdirDistinctChecks }).plan, g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查2]' })], checks: g2WorkdirDistinctChecks }).checklist).ok, true)
const g2CheckCaseChecks = [g2Check(1, { workdir: 'src' }), g2Check(2, { title: '大小写目录', workdir: 'SRC' })]
const g2CheckCasePair = g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查2]' })], checks: g2CheckCaseChecks })
check('G2-D Windows工作目录规范化拒绝重复签名', validateRealSavePlanContract(g2CheckCasePair.plan, g2CheckCasePair.checklist, { platform: 'win32' }).ok, false)
check('G2-D posix工作目录大小写可区分', validateRealSavePlanContract(g2CheckCasePair.plan, g2CheckCasePair.checklist, { platform: 'posix' }).ok, true)
const g2ReviewResourceChecks = [g2Check(1, { reviewGroup: 'R1', resource: 'repo-regression' }), g2Check(2, { reviewGroup: 'R2', title: '资源冲突检查', checks: ['核对冲突'], evidence: ['冲突证据'], resource: 'repo-regression' })]
g2Reject('G2-D 跨验收组资源冲突拒绝', g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查2]' })], checks: g2ReviewResourceChecks }))
const g2ReviewResourceSame = [g2Check(1, { reviewGroup: 'R1', resource: 'repo-regression' }), g2Check(2, { reviewGroup: 'R1', title: '同组资源', checks: ['核对同组'], evidence: ['同组证据'], resource: 'repo-regression' })]
check('G2-D 同验收组资源可共享', validateRealSavePlanContract(g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查2]' })], checks: g2ReviewResourceSame }).plan, g2Pair({ tasks: [g2Task(1, { acceptance: '[检查1]、[检查2]' })], checks: g2ReviewResourceSame }).checklist).ok, true)

check('G2-E 无收尾无全局合法', validateRealSavePlanContract(g2OneTaskPair.plan, g2OneTaskPair.checklist).ok, true)
check('G2-E 仅收尾合法', validateRealSavePlanContract(g2Pair({ closure: g2WithClosure }).plan, g2Pair({ closure: g2WithClosure }).checklist).ok, true)
check('G2-E 仅全局合法', validateRealSavePlanContract(g2Pair({ global: g2WithGlobal }).plan, g2Pair({ global: g2WithGlobal }).checklist).ok, true)
check('G2-E 收尾和全局同时合法', g2ClosureGlobalResult.ok, true)
const g2NoFileClosure = { files: [], dependencies: '[任务1]', actions: ['完成无文件收尾'], selfChecks: ['核对无文件收尾'], expectations: ['无文件收尾结果可复核'], prohibitions: ['不得绕过只读收尾'], acceptance: '[检查1]' }
check('G2-E 无收尾文件但有收尾检查合法', validateRealSavePlanContract(g2Pair({ closure: g2NoFileClosure }).plan, g2Pair({ closure: g2NoFileClosure }).checklist).ok, true)
g2Reject('G2-E 收尾单边存在拒绝', { plan: g2Pair({ closure: g2WithClosure }).plan, checklist: g2OneTaskPair.checklist })
g2Reject('G2-E 收尾文件集合不一致拒绝', { plan: g2Pair({ closure: g2WithClosure }).plan, checklist: g2Pair({ closure: Object.assign({}, g2WithClosure, { files: ['g2-synthetic/other-closure.md'] }) }).checklist })
g2Reject('G2-E 收尾文件与任务文件重叠拒绝', { plan: g2Pair({ closure: Object.assign({}, g2WithClosure, { files: ['g2-synthetic/task-1.js'] }) }).plan, checklist: g2Pair({ closure: Object.assign({}, g2WithClosure, { files: ['g2-synthetic/task-1.js'] }) }).checklist })
g2Reject('G2-E 收尾依赖缺任务拒绝', { plan: g2Pair({ tasks: g2Tasks(2), closure: Object.assign({}, g2WithClosure, { dependencies: '[任务1]' }) }).plan, checklist: g2Pair({ tasks: g2Tasks(2), closure: Object.assign({}, g2WithClosure, { dependencies: '[任务1]' }) }).checklist })
g2Reject('G2-E 收尾依赖引用不存在任务拒绝', { plan: g2Pair({ closure: Object.assign({}, g2WithClosure, { dependencies: '[任务9]' }) }).plan, checklist: g2Pair({ closure: Object.assign({}, g2WithClosure, { dependencies: '[任务9]' }) }).checklist })
const g2DuplicateClosure = g2Pair({ closure: g2WithClosure })
g2Reject('G2-E 重复收尾块拒绝', { plan: g2DuplicateClosure.plan + '\n[收尾]\n- 收尾动作：重复', checklist: g2DuplicateClosure.checklist + '\n[收尾]\n- 期望：重复' })
const g2GlobalOutOfOrderPair = g2Pair({ global: g2WithGlobal })
const g2GlobalBlock = g2GlobalOutOfOrderPair.checklist.slice(g2GlobalOutOfOrderPair.checklist.indexOf('[全局验收]'))
const g2GlobalBeforeCheck = g2OneTaskPair.checklist.replace('[检查1] 核对检查1', g2GlobalBlock + '\n[检查1] 核对检查1')
g2Reject('G2-E 全局验收不在最后拒绝', { plan: g2OneTaskPair.plan, checklist: g2GlobalBeforeCheck })
g2Reject('G2-E 方案出现全局验收拒绝', { plan: g2Pair().plan + '\n[全局验收]\n- 期望：错误\n- 禁止：错误\n- 正式验收：[检查1]', checklist: g2OneTaskPair.checklist })
const g2DuplicateGlobal = g2Pair({ global: g2WithGlobal })
g2Reject('G2-E 重复全局验收块拒绝', { plan: g2OneTaskPair.plan, checklist: g2DuplicateGlobal.checklist + '\n[全局验收]\n- 期望：重复\n- 禁止：重复\n- 正式验收：[检查1]' })

const g2SummaryTasks = [
  g2Task(1, { group: 'G1', relatedFiles: ['g2-synthetic/related.js'], groupReason: '主文件与关联文件共同实现', acceptance: '[检查1]' }),
  g2Task(2, { group: 'G2', dependencies: '[任务1]', dependencyReason: '先取得G1交付', acceptance: '[检查1]、[检查2]' }),
]
const g2SummaryChecks = [g2Check(1, { reviewGroup: 'R1' }), g2Check(2, { reviewGroup: 'R2', title: '共享范围检查', checks: ['核对共享范围'], evidence: ['共享范围结果'] })]
const g2SummaryClosure = { files: ['g2-synthetic/closure-summary.md'], dependencies: '[任务1]、[任务2]', actions: ['完成总结收尾'], selfChecks: ['复核总结收尾'], acceptance: '[检查2]' }
const g2SummaryPair = g2Pair({ tasks: g2SummaryTasks, checks: g2SummaryChecks, closure: g2SummaryClosure, global: { expectations: ['所有范围可恢复'], prohibitions: ['不得把组数当人数'], acceptance: '[检查1]' } })
const g2SummaryResult = validateRealSavePlanContract(g2SummaryPair.plan, g2SummaryPair.checklist)
check('G2-F summary含完整任务/组/R组/共享检查/收尾全局', g2SummaryResult.ok && g2SummaryResult.summary.taskCount === 2 && g2SummaryResult.summary.taskFileCount === 3 && g2SummaryResult.summary.closureFileCount === 1 && g2SummaryResult.summary.fileCount === 4 && g2SummaryResult.summary.totalFileCount === 4 && g2SummaryResult.summary.groupCount === 2 && g2SummaryResult.summary.reviewGroupCount === 2 && g2SummaryResult.summary.checkCount === 2 && g2SummaryResult.summary.hasClosure && g2SummaryResult.summary.hasGlobalAcceptance && g2SummaryResult.summary.groups[1].initialState === 'waiting' && g2SummaryResult.summary.checks[1].coverage.closure && g2SummaryResult.summary.reviewGroups.length === 2, true)
const g2SummaryText = g2SummaryResult.ok ? formatRealSavePlanSummary(g2SummaryResult.summary) : ''
check('G2-F summary保留完整文件与职责说明且不暴露路径依赖', g2SummaryText.includes('g2-synthetic/closure-summary.md') && g2SummaryText.includes('执行组G1') && g2SummaryText.includes('验收组R2') && g2SummaryText.includes('工具只校验并在单次调用内写入/发布'), true)
const g2RenderedSummary = g2SummaryResult.ok
  ? renderRealSavePlan({
      paths: ['g2-synthetic/方案.md', 'g2-synthetic/验收.md'],
      plan: g2SummaryPair.plan + '\nPLAN_FIELD_SENTINEL',
      checklist: g2SummaryPair.checklist + '\nCHECKLIST_FIELD_SENTINEL',
    })
  : []
const g2RenderedSummaryText = Array.isArray(g2RenderedSummary) && g2RenderedSummary.length === 1 && g2RenderedSummary[0].type === 'text' ? g2RenderedSummary[0].text : ''
check('G2-F render精确双路径且不回流正文sentinel/结构/摘要', g2RenderedSummaryText === 'g2-synthetic/方案.md\ng2-synthetic/验收.md' && !g2RenderedSummaryText.includes('PLAN_FIELD_SENTINEL') && !g2RenderedSummaryText.includes('CHECKLIST_FIELD_SENTINEL') && !g2RenderedSummaryText.includes('派遣摘要（') && !g2RenderedSummaryText.includes('[任务'), true)
check('G2-F 计数使用生产限制且不把groupCount当executorCount', REAL_SAVE_PLAN_LIMITS.maxTasks === 20 && REAL_SAVE_PLAN_LIMITS.maxSummaryChars === 24000 && g2SummaryResult.summary.executorCount === undefined, true)
const g2SummaryBaseTasks = g2Tasks(REAL_SAVE_PLAN_LIMITS.maxTasks).map((task, index) => index === 0 ? Object.assign({}, task, { title: 'A' }) : task)
const g2SummaryBasePair = g2Pair({ tasks: g2SummaryBaseTasks })
const g2SummaryBaseResult = validateRealSavePlanContract(g2SummaryBasePair.plan, g2SummaryBasePair.checklist)
const g2SummaryBaseLength = g2SummaryBaseResult.ok ? formatRealSavePlanSummary(g2SummaryBaseResult.summary).length : -1
const g2SummaryExactExtra = Math.max(0, REAL_SAVE_PLAN_LIMITS.maxSummaryChars - g2SummaryBaseLength)
const g2SummaryExactTasks = g2SummaryBaseTasks.map((task, index) => index === 0 ? Object.assign({}, task, { title: 'A' + 'x'.repeat(g2SummaryExactExtra) }) : task)
const g2SummaryExactPair = g2Pair({ tasks: g2SummaryExactTasks })
const g2SummaryExactResult = validateRealSavePlanContract(g2SummaryExactPair.plan, g2SummaryExactPair.checklist)
const g2SummaryOverTasks = g2SummaryBaseTasks.map((task, index) => index === 0 ? Object.assign({}, task, { title: 'A' + 'x'.repeat(g2SummaryExactExtra + 1) }) : task)
const g2SummaryOverPair = g2Pair({ tasks: g2SummaryOverTasks })
const g2SummaryOverResult = validateRealSavePlanContract(g2SummaryOverPair.plan, g2SummaryOverPair.checklist)
check('G2-F 摘要恰上限24000字符通过', g2SummaryExactResult.ok && formatRealSavePlanSummary(g2SummaryExactResult.summary).length === REAL_SAVE_PLAN_LIMITS.maxSummaryChars, true)
check('G2-F 摘要上限加1字符拒绝', !g2SummaryOverResult.ok && g2SummaryOverResult.error.includes('派遣摘要'), true)

const g2Recovered = validateRealSavePlanContract(g2SummaryPair.plan, g2SummaryPair.checklist)
check(
  'G2-G 父会话仅凭两份合成正文恢复两执行组两验收组共享检查',
  g2Recovered.ok &&
    g2Recovered.summary.tasks[0].files.includes('g2-synthetic/related.js') &&
    g2Recovered.summary.groups[1].groupDependsOn[0] === 'G1' &&
    isDeepStrictEqual(g2Recovered.summary.reviewGroups.map((group) => group.reviewGroup), ['R1', 'R2']) &&
    isDeepStrictEqual(g2Recovered.summary.checks[0].coverage.tasks, [1, 2]),
  true,
)

const g2FactoryFixture = makeFixtureDir({ label: 'step00-factory' })
const g2FactoryEvidenceRoot = g2FactoryFixture.root
try {
  const g2FactoryCwd = join(g2FactoryEvidenceRoot, 'work')
  mkdirSync(join(g2FactoryCwd, 'g2-fixture'), { recursive: true })
  writeFileSync(join(g2FactoryCwd, 'g2-fixture', 'minimal.js'), 'fixture\n', 'utf8')
  // spec 是唯一入参真源；下面这份手写文本降级为「渲染对照常量」，只用于字段前缀比对与解析诊断对照。
  const g2MinimalPair = {
    plan: '- 派遣说明：x\n[备份文件]\n- 备份目录：.extra-plan/g2-bk-20261213233049\n- 备份文件：g2-fixture/minimal.js\n[任务1] x\n- 主文件：g2-fixture/minimal.js\n- 文件操作：修改\n- 源编码：utf-8\n- 修改点：M1\n- 修改位置：L1-1\n- 定位锚点：fixture\n- 修改：x\n- 执行组：G1\n- 依赖：无\n- 依赖理由：无\n- 分组理由：无\n- 自检：x',
    checklist: '- 验收说明：x\n[备份文件]\n- 备份目录：.extra-plan/g2-bk-20261213233049\n- 备份文件：g2-fixture/minimal.js\n[任务1] x\n- 主文件：g2-fixture/minimal.js\n- 文件操作：修改\n- 对应修改点：M1\n- 验收定位：minimal.js exists\n- 期望：x\n- 禁止：x\n- 正式验收：[检查1]\n[检查1] x\n- 验收组：R1\n- 取证方式：只读复核\n- 工作目录：.\n- 检查：x\n- 验收证据：x',
  }
  // g2MinimalSpec：plan.dispatch 一句话、1 任务、g2-fixture/minimal.js 修改、1 点 anchor='fixture'、checklist.note、1 验收任务、1 检查 id='check-1'。
  const g2MinimalSpec = {
    backupFolder: 'g2-bk-20261213233049',
    dispatchNote: '按 g2-fixture/minimal.js 完成最小改动',
    reviewNote: '按最小改动逐项复核',
    tasks: [{
      title: '最小改动任务',
      group: 'G1',
      expectations: ['最小改动后 g2-fixture/minimal.js 结构与行为成立'],
      selfChecks: ['node --check g2-fixture/minimal.js'],
      prohibitions: ['不得改动授权范围外的文件'],
      formalAcceptance: ['check-1'],
      files: [{
        path: 'g2-fixture/minimal.js',
        operation: 'modify',
        encoding: 'utf-8',
        points: [{
          action: '完成 g2-fixture/minimal.js 的最小结构与行为修改',
          range: 'L1-1',
          anchor: 'fixture',
          acceptance: { location: 'g2-fixture/minimal.js 结构与行为成立', expectations: ['修改后结构成立'] },
        }],
      }],
    }],
    checks: [{ id: 'check-1', title: '最小结构检查', reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['node --check g2-fixture/minimal.js'], evidence: ['node --check 退出码 0'] }],
  }
  // 渲染产物=真实执行口径：normalize → 按真实源文件锚点反查回填修改位置 → 渲染（插件内部固定顺序）。
  const g2RenderOf = (spec) => {
    const model = normalizeSavePlanSpec(spec)
    const resolver = createSavePlanSourceResolver(createPathContext({ workspaceRoot: g2FactoryCwd }))
    for (const task of model.tasks) {
      for (const file of task.files) {
        if (file.operation !== 'modify') continue
        const entry = resolver.resolve(file.path, { encoding: file.encoding })
        for (const point of file.points) lookupSavePlanAnchor(entry, file.path, point)
      }
    }
    return { plan: renderSavePlanPlanMarkdown(model), checklist: renderSavePlanChecklistMarkdown(model), diagnostics: model.diagnostics }
  }
  const g2MinimalRendered = g2RenderOf(g2MinimalSpec)
  const g2MinimalRenderedAgain = g2RenderOf(g2MinimalSpec)
  check('G2-H 修改spec渲染输出规范源编码行且验收卷无源编码', g2MinimalRendered.diagnostics.length === 0 && g2MinimalRendered.plan.includes('- 文件操作：修改\n- 源编码：utf-8\n- 修改点：M1') && !g2MinimalRendered.checklist.includes('源编码') && normalizeSavePlanSpec(g2MinimalSpec).tasks[0].files[0].encoding === 'utf-8', true)
  check('G2-H 单行修改渲染唯一完整位置', g2MinimalRendered.plan.split('\n').filter((line) => line.startsWith('- 修改位置：')), ['- 修改位置：L1-1'])
  const g2AliasRenderSpec = structuredClone(g2MinimalSpec)
  g2AliasRenderSpec.tasks[0].files[0].encoding = 'GB2312'
  const g2AliasRendered = g2RenderOf(g2AliasRenderSpec)
  const g2AliasParsed = validateRealSavePlanContract(g2AliasRendered.plan, g2AliasRendered.checklist)
  check('G2-H 编码别名经模型与正文渲染统一为规范标签gbk且双摘要同形', g2AliasRendered.diagnostics.length === 0 && normalizeSavePlanSpec(g2AliasRenderSpec).tasks[0].files[0].encoding === 'gbk' && g2AliasRendered.plan.includes('- 文件操作：修改\n- 源编码：gbk\n- 修改点：M1') && !g2AliasRendered.checklist.includes('源编码') && g2AliasParsed.ok === true && g2AliasParsed.summary.tasks[0].fileRecords[0].encoding === 'gbk', true)
  const g2CreateRenderSpec = structuredClone(g2MinimalSpec)
  const g2CreateRenderFile = g2CreateRenderSpec.tasks[0].files[0]
  g2CreateRenderFile.operation = 'create'
  delete g2CreateRenderFile.encoding
  delete g2CreateRenderFile.points[0].anchor
  delete g2CreateRenderFile.points[0].range
  const g2CreateRendered = g2RenderOf(g2CreateRenderSpec)
  check('G2-H 非modify spec无需encoding且方案与验收均不渲染源编码行', g2CreateRendered.diagnostics.length === 0 && normalizeSavePlanSpec(g2CreateRenderSpec).tasks[0].files[0].encoding === '' && g2CreateRendered.plan.includes('- 文件操作：新建\n- 修改点：M1') && !g2CreateRendered.plan.includes('源编码') && !g2CreateRendered.checklist.includes('源编码'), true)
  const g2MissingEncodingSpec = structuredClone(g2MinimalSpec)
  delete g2MissingEncodingSpec.tasks[0].files[0].encoding
  const g2AutoEncodingSpec = structuredClone(g2MinimalSpec)
  g2AutoEncodingSpec.tasks[0].files[0].encoding = 'auto'
  const g2NonModifyEncodingSpec = structuredClone(g2CreateRenderSpec)
  g2NonModifyEncodingSpec.tasks[0].files[0].encoding = 'utf-8'
  check('G2-H spec层encoding缺失/不支持/非修改带值各自只报精确诊断', [
    normalizeSavePlanSpec(g2MissingEncodingSpec).diagnostics,
    normalizeSavePlanSpec(g2AutoEncodingSpec).diagnostics,
    normalizeSavePlanSpec(g2NonModifyEncodingSpec).diagnostics,
  ], [
    ['spec.tasks[0].files[0].encoding：修改操作必须填写 encoding'],
    ['spec.tasks[0].files[0].encoding：不支持的编码标签'],
    ['spec.tasks[0].files[0].encoding：只有修改操作可以填写 encoding'],
  ])
  // 阈值 260 的由来（实测，非随手放宽）：备份块是含修改/删除文件方案的必需结构后，用真实 validator 能构造的最短
  // 合法正文为 plan 200 字、checklist 225 字（备份目录只留 14 位时间戳、锚点取 1 字的最简写法，见 G2-A 备份块形状）；
  // 本夹具保留可读值后为 plan 212 字、checklist 247 字。260 仍远短于常规方案正文，断言意图「validator 不设正文长度下限」不变。
  check('G2-H 纯validator允许短正文', g2MinimalPair.plan.length < 260 && g2MinimalPair.checklist.length < 260 && validateRealSavePlanContract(g2MinimalPair.plan, g2MinimalPair.checklist).ok, true)
  // 备份目录判据改走 pathIssue 后：盘符、绝对路径、点段、反斜杠四种越界写法必须各产一条方案侧备份目录诊断，
  // 合法的工作区相对目录必须零诊断。只认 document='plan' 且 field='备份目录' 的那条，避免被两卷不一致诊断冒充。
  const g2BackupDirCases = [
    ['盘符路径', 'C:/outside/backup-20261213233049'],
    ['以斜杠开头的绝对路径', '/outside/backup-20261213233049'],
    ['含双点段', '.extra-plan/../outside/backup-20261213233049'],
    ['含反斜杠', '.extra-plan\\backup-20261213233049'],
  ].map(([label, dir]) => {
    const result = validateRealSavePlanContract(g2PlanTextWithBackupDir(dir), g2OneTaskPair.checklist)
    const hit = result.diagnostics.some((diagnostic) => diagnostic.document === 'plan' && diagnostic.field === '备份目录')
    return { label, ok: result.ok, hit }
  })
  check('G2-H 危险备份目录四种写法各产方案侧备份目录诊断', g2BackupDirCases.every((item) => item.ok === false && item.hit === true), true)
  const g2LegalBackupDirResult = validateRealSavePlanContract(g2PlanTextWithBackupDir(g2BackupDir), g2OneTaskPair.checklist)
  check('G2-H 合法工作区相对备份目录零备份目录诊断', g2LegalBackupDirResult.ok === true && !g2LegalBackupDirResult.diagnostics.some((diagnostic) => diagnostic.field === '备份目录'), true)
  const g2FactoryIo = { atomic: 0, committed: null }
  const g2Factories = createSaveToolFactories({
    savePlanDir: '.extra-plan',
    atomicCommit: (...args) => { g2FactoryIo.atomic += 1; g2FactoryIo.committed = args },
    getPathContext: () => createPathContext({ workspaceRoot: g2FactoryCwd }),
  })
  const g2SavePlanDefinition = g2Factories.defineSavePlan()
  const g2PointSchema = g2SavePlanDefinition.parameters.properties.spec.properties.tasks.items.properties.files.items.properties.points.items
  const g2DescribesEmptyException = (description) => description.includes('非空文件') && /空文件[^；。]*省略 range/u.test(description)
  checkTrue('G2-H 总说明和修改点说明区分非空必填与真空免填', [g2SavePlanDefinition.description, g2PointSchema.description].every(g2DescribesEmptyException)
    && ['L41-43', 'L41-41', '120 行', '拆成多个 M 点'].every((text) => g2SavePlanDefinition.description.includes(text))
    && g2PointSchema.properties.anchor.description.includes('范围首行') && g2PointSchema.properties.range.description.includes('空文件不填'))
  const g2RangeFile = (ranges, path = g2MinimalSpec.tasks[0].files[0].path) => {
    const file = g2MinimalSpec.tasks[0].files[0]
    return { ...file, path, points: ranges.map((range) => range === null ? null : { ...file.points[0], range }) }
  }
  const g2RangeSpec = (files) => ({ ...g2MinimalSpec, tasks: [{ ...g2MinimalSpec.tasks[0], files }] })
  check('G2-H 区间重叠指向原始点下标', normalizeSavePlanSpec(g2RangeSpec([g2RangeFile([null, 'L20-22', 'L22-25'])])).diagnostics, [
    'spec.tasks[0].files[0].points[0]：值类型必须是 object',
    'spec.tasks[0].files[0].points[0]：必须是对象',
    'spec.tasks[0].files[0].points[2].range：同一文件内修改点区间不得重叠：M2 与 M3 都覆盖 L22',
  ])
  check('G2-H 相邻区间不算重叠', normalizeSavePlanSpec(g2RangeSpec([g2RangeFile(['L41-43', 'L44-45'])])).diagnostics, [])
  const g2TenPairs = normalizeSavePlanSpec(g2RangeSpec([g2RangeFile(Array(5).fill('L1-1'))])).diagnostics
  checkTrue('G2-H 每文件恰十对重叠只列明细', g2TenPairs.length === 10 && g2TenPairs.every((line) => line.includes('区间不得重叠')))
  const g2CappedRanges = g2RangeSpec([g2RangeFile(Array(6).fill('L1-1')), g2RangeFile(['L1-1', 'L1-1'], 'g2-fixture/overlap-related.js')])
  g2CappedRanges.groups = [{ id: 'G1', reason: '同组核对主文件与关联文件各自的重叠诊断' }]
  g2CappedRanges.closure = {
    files: [g2RangeFile(['L1-1', 'L1-1'], 'g2-fixture/overlap-closure.js')],
    actions: ['完成收尾'], selfChecks: ['检查收尾'], expectations: ['收尾可复核'], prohibitions: ['禁止越界'], formalAcceptance: ['check-1'],
  }
  check('G2-H 第十一对重叠限量但继续诊断关联文件及收尾', normalizeSavePlanSpec(g2CappedRanges).diagnostics, [
    ...g2TenPairs,
    'spec.tasks[0].files[0].points：同一文件内修改点区间的其余重叠已省略（仅列前 10 对）',
    'spec.tasks[0].files[1].points[1].range：同一文件内修改点区间不得重叠：M1 与 M2 都覆盖 L1',
    'spec.closure.files[0].points[1].range：同一文件内修改点区间不得重叠：M1 与 M2 都覆盖 L1',
  ])
  const g2FactoryExec = { agent: { session: { header: { cwd: g2FactoryCwd, id: 'g2-factory' } } } }
  // ② 缺 spec / 非对象：报错含「spec 参数缺失」且不落草稿、零 atomic（旧字符串入参形状同样必须拒绝）。
  const g2SpecGuardCases = [
    ['旧字符串入参', { plan: g2MinimalPair.plan, checklist: g2MinimalPair.checklist }],
    ['缺 spec', {}],
    ['spec 为 null', { spec: null }],
    ['spec 为数组', { spec: [g2MinimalSpec] }],
  ]
  const g2SpecGuardResults = []
  for (const [label, args] of g2SpecGuardCases) {
    const guardBefore = g2FactoryIo.atomic
    let guardError = ''
    try { await g2SavePlanDefinition.execute(args, g2FactoryExec) } catch (error) { guardError = error instanceof Error ? error.message : String(error) }
    g2SpecGuardResults.push({ label, error: guardError, delta: g2FactoryIo.atomic - guardBefore })
  }
  check('G2-H 缺spec或非对象报错含spec参数缺失且零atomic', g2SpecGuardResults.length === 4 && g2SpecGuardResults.every((item) => item.error.includes('spec 参数缺失') && item.delta === 0), true)
  // ③ taskName 超 32 字（33 字）：报错含「taskName」且不落草稿、零 atomic（不再静默截断）。
  const g2TaskNameBefore = g2FactoryIo.atomic
  const g2TaskNameRaw = 'x'.repeat(33)
  let g2TaskNameError = ''
  try { await g2SavePlanDefinition.execute({ spec: g2MinimalSpec, taskName: g2TaskNameRaw }, g2FactoryExec) } catch (error) { g2TaskNameError = error instanceof Error ? error.message : String(error) }
  check('G2-H taskName33字报错含taskName且零atomic', g2TaskNameRaw.length === 33 && g2TaskNameError.includes('taskName') && g2FactoryIo.atomic === g2TaskNameBefore, true)
  const g2MultiCommandSpec = structuredClone(g2MinimalSpec)
  const g2GenerateFile = g2MultiCommandSpec.tasks[0].files[0]
  g2GenerateFile.operation = 'generate'
  delete g2GenerateFile.encoding
  delete g2GenerateFile.points[0].anchor
  delete g2GenerateFile.points[0].range
  g2GenerateFile.points[0].generationSources = ['g2-fixture/source.js']
  g2GenerateFile.points[0].generationCommand = 'node generate.mjs' + String.fromCharCode(10) + 'node check.mjs'
  let g2MultiCommandError = ''
  try { await g2SavePlanDefinition.execute({ spec: g2MultiCommandSpec }, g2FactoryExec) } catch (error) { g2MultiCommandError = String(error.message) }
  const [planDraft, checkDraft] = g2FactoryIo.committed?.[2] ?? []
  const { readSpecDraftPair } = await import('../../lib/save-contract.js')
  const commandBase = planDraft?.name.slice('方案-'.length, -'.md_mid'.length)
  const commandDraft = planDraft && checkDraft && readSpecDraftPair(commandBase, planDraft.content, checkDraft.content)
  checkTrue('G2-H 多行生成命令不转正、不合并，原值完整留待修区', g2MultiCommandError.includes('.generationCommand') && g2MultiCommandError.includes('单行') && g2FactoryIo.atomic === g2TaskNameBefore + 1 && planDraft?.name.endsWith('.md_mid') && checkDraft?.name.endsWith('.md_mid') && commandDraft?.json && JSON.parse(commandDraft.json).tasks[0].files[0].points[0].generationCommand === g2GenerateFile.points[0].generationCommand)
  // ⑤ 同一 spec 渲染两次字节一致；渲染产物与手写对照文本的字段前缀集合一致（渲染不新增/不漏字段）。
  const g2FieldPrefixSetOf = (text) => Array.from(new Set(String(text).split('\n').filter((line) => line !== '').map((line) => {
    if (line.startsWith('[任务') || line.startsWith('[检查')) return line.slice(0, line.indexOf(']') + 1)
    const colon = line.indexOf('：')
    return line.startsWith('- ') && colon > 2 ? line.slice(0, colon + 1) : line
  }))).sort()
  check('G2-H 同一spec两次渲染字节一致', g2MinimalRendered.plan.length > 0 && g2MinimalRendered.checklist.length > 0 && g2MinimalRendered.plan === g2MinimalRenderedAgain.plan && g2MinimalRendered.checklist === g2MinimalRenderedAgain.checklist, true)
  check('G2-H 渲染产物与对照文本字段前缀一致', g2FieldPrefixSetOf(g2MinimalRendered.plan).length > 5 && JSON.stringify(g2FieldPrefixSetOf(g2MinimalRendered.plan)) === JSON.stringify(g2FieldPrefixSetOf(g2MinimalPair.plan)) && JSON.stringify(g2FieldPrefixSetOf(g2MinimalRendered.checklist)) === JSON.stringify(g2FieldPrefixSetOf(g2MinimalPair.checklist)), true)
  // ⑥ 行断言：每行只可能是「- 字段：值」或标题行，无 \r、无未闭合引号。
  const g2BadRenderLinesOf = (label, text) => {
    const bad = []
    const lines = String(text).split('\n')
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]
      if (line === '') continue
      const shaped = /^\[任务\d+\] .+$/.test(line) || /^\[检查\d+\] .+$/.test(line) || /^\[收尾\]$/.test(line) || /^\[全局验收\]$/.test(line) || /^\[备份文件\]$/.test(line) || /^- [^：]+：.*$/.test(line)
      const asciiQuotes = (line.match(/"/g) || []).length
      const openQuotes = (line.match(/“/g) || []).length
      const closeQuotes = (line.match(/”/g) || []).length
      if (!shaped || line.includes('\r') || asciiQuotes % 2 !== 0 || openQuotes !== closeQuotes) bad.push([label, index + 1, line])
    }
    return bad
  }
  const g2BadRenderLines = g2BadRenderLinesOf('plan', g2MinimalRendered.plan).concat(g2BadRenderLinesOf('checklist', g2MinimalRendered.checklist))
  check('G2-H 渲染产物每行「- 字段：值」且无残留换行或未闭合引号', g2MinimalRendered.plan.split('\n').length > 5 && g2MinimalRendered.checklist.split('\n').length > 5 && g2BadRenderLines.length === 0, true)
  // ⑦ 续行诊断正反用例：渲染单行化后仍要抓「字段值被换行拆开」的手改文本。
  const g2ContinuationPlan = g2MinimalPair.plan.replace('- 修改：x', '- 修改：第一行\n第二行续写')
  const g2ContinuationDiagnostics = parseSavePlanTaskDocument(g2ContinuationPlan, 'plan').diagnostics
  check('G2-H 续行诊断正例·裸续行恰1条且归任务1', g2ContinuationPlan.includes('第二行续写') && Array.isArray(g2ContinuationDiagnostics) && g2ContinuationDiagnostics.length === 1 && String(g2ContinuationDiagnostics[0].message).includes('疑似续行') && g2ContinuationDiagnostics[0].field === '修改' && g2ContinuationDiagnostics[0].subjectId === 1, true)
  check('G2-H 续行诊断反例·对照文本与渲染产物解析诊断0', parseSavePlanTaskDocument(g2MinimalPair.plan, 'plan').diagnostics.length === 0 && parseSavePlanTaskDocument(g2MinimalPair.checklist, 'checklist').diagnostics.length === 0 && parseSavePlanTaskDocument(g2MinimalRendered.plan, 'plan').diagnostics.length === 0 && parseSavePlanTaskDocument(g2MinimalRendered.checklist, 'checklist').diagnostics.length === 0, true)
  const g2ChecklistLines = g2MinimalRendered.checklist.split(String.fromCharCode(10))
  const g2CheckFieldIndex = g2ChecklistLines.findIndex((line) => line.startsWith('- 检查：'))
  const g2ChecklistWithLine = (line) => [...g2ChecklistLines.slice(0, g2CheckFieldIndex + 1), line, ...g2ChecklistLines.slice(g2CheckFieldIndex + 1)].join(String.fromCharCode(10))
  const g2BareCheck = parseSavePlanTaskDocument(g2ChecklistWithLine('第二行检查说明'), 'checklist').diagnostics
  checkTrue('G2-H 新生成文本检查续行按真实行号诊断，不误报缩进说明', g2BareCheck.length === 1 && g2BareCheck[0].field === '检查' && g2BareCheck[0].kind === 'check' && g2BareCheck[0].line === g2CheckFieldIndex + 2 && parseSavePlanTaskDocument(g2ChecklistWithLine('  第二行缩进说明'), 'checklist').diagnostics.length === 0)
  // ⑧a 空 spec 没有可修字段，零草稿；有内容的结构错误由 DRAFT 专项覆盖。
  const g2NormalizeBefore = g2FactoryIo.atomic
  let g2NormalizeError = ''
  try { await g2SavePlanDefinition.execute({ spec: {}, taskName: 'normalize-fail' }, g2FactoryExec) } catch (error) { g2NormalizeError = error instanceof Error ? error.message : String(error) }
  check('G2-H 空 spec 以「请修正 spec 后重新提交」结尾且零草稿零atomic', g2NormalizeError.includes('spec 结构规范失败') && g2NormalizeError.trimEnd().endsWith('请修正 spec 后重新提交') && g2FactoryIo.atomic === g2NormalizeBefore, true)
  // ⑧b 合同失败（spec 合法、渲染后的合同不通过）：报错含「可用 edit_plan_draft 修改草稿」，草稿正文=渲染产物。
  const g2DuplicateCheckSpec = JSON.parse(JSON.stringify(g2MinimalSpec))
  g2DuplicateCheckSpec.checks.push({ id: 'check-2', title: '最小结构检查', reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['node --check g2-fixture/minimal.js'], evidence: ['node --check 退出码 0'] })
  g2DuplicateCheckSpec.tasks[0].formalAcceptance = ['check-1', 'check-2']
  const g2DuplicateRendered = g2RenderOf(g2DuplicateCheckSpec)
  const g2ContractBefore = g2FactoryIo.atomic
  let g2ContractError = ''
  try { await g2SavePlanDefinition.execute({ spec: g2DuplicateCheckSpec, taskName: 'contract-fail' }, g2FactoryExec) } catch (error) { g2ContractError = error instanceof Error ? error.message : String(error) }
  // 待修区一律是 spec-draft JSON 封装：按 base 解回原 spec，不再与渲染产物比较。
  const g2SpecDraftOf = (files) => {
    const planDraft = Array.isArray(files) ? files.find((file) => String(file.name).startsWith('方案-')) : undefined
    const checkDraft = Array.isArray(files) ? files.find((file) => String(file.name).startsWith('验收-')) : undefined
    if (planDraft === undefined || checkDraft === undefined) return null
    const base = String(planDraft.name).slice('方案-'.length, -'.md_mid'.length)
    return { planDraft, checkDraft, pair: readSpecDraftPair(base, String(planDraft.content), String(checkDraft.content)) }
  }
  const g2ContractDrafts = g2SpecDraftOf(g2FactoryIo.committed === null ? [] : g2FactoryIo.committed[2])
  const g2ContractPlanDraft = g2ContractDrafts === null ? undefined : g2ContractDrafts.planDraft
  const g2ContractCheckDraft = g2ContractDrafts === null ? undefined : g2ContractDrafts.checkDraft
  const g2ContractSpecPair = g2ContractDrafts === null ? null : g2ContractDrafts.pair
  check('G2-H 合同失败含「可用 edit_plan_draft 修改草稿」且草稿正文=spec-draft 封装', g2DuplicateRendered.diagnostics.some((text) => String(text).includes('不同检查 ID 不得重复定义相同的取证方式')) && g2ContractError.includes('spec 结构规范失败') && g2ContractError.includes('不同检查 ID 不得重复定义相同的取证方式') && g2ContractError.includes('可用 edit_plan_draft 修改草稿') && g2FactoryIo.atomic === g2ContractBefore + 1 && g2ContractPlanDraft !== undefined && g2ContractCheckDraft !== undefined && String(g2ContractPlanDraft.name).endsWith('.md_mid') && String(g2ContractCheckDraft.name).endsWith('.md_mid') && String(g2ContractPlanDraft.content).startsWith('<!-- extra-plan:spec-draft:plan:') && String(g2ContractCheckDraft.content).startsWith('<!-- extra-plan:spec-draft:checklist:') && String(g2ContractPlanDraft.content) !== g2DuplicateRendered.plan && g2ContractSpecPair !== null && typeof g2ContractSpecPair.json === 'string' && JSON.stringify(JSON.parse(g2ContractSpecPair.json)) === JSON.stringify(g2DuplicateCheckSpec), true)
  // ⑧c L191 空值按链去影：直调合同校验验证 skipEmptyLocation 两方向；execute 级锁定锚点空值由 spec 层拦截的现状（save_plan 反查链上 L191 空值当前不可达，本选项为三类聚合的前置防御）。
  const g2L191PlanWithEmpty = g2MinimalRendered.plan.replace('- 修改位置：L1-1', '- 修改位置：')
  checkTrue('G2-L191 直调合同校验：默认对修改位置空值报「修改位置必须是」', !validateRealSavePlanContract(g2L191PlanWithEmpty, g2MinimalRendered.checklist).ok && validateRealSavePlanContract(g2L191PlanWithEmpty, g2MinimalRendered.checklist).error.includes('修改位置必须是'))
  checkTrue('G2-L191 直调合同校验：skipEmptyLocation=true 时空值不再阻止通过', validateRealSavePlanContract(g2L191PlanWithEmpty, g2MinimalRendered.checklist, { skipEmptyLocation: true }).ok === true)
  const g2NoAnchorSpec = structuredClone(g2MinimalSpec)
  delete g2NoAnchorSpec.tasks[0].files[0].points[0].anchor
  let g2NoAnchorError = ''
  try { await g2SavePlanDefinition.execute({ spec: g2NoAnchorSpec, taskName: 'no-anchor' }, g2FactoryExec) } catch (error) { g2NoAnchorError = error instanceof Error ? error.message : String(error) }
  checkTrue('G2-L191 锚点空值由 spec 层拦截报「modify 操作必须填写定位锚点」并落待修区草稿', g2NoAnchorError.includes('spec 结构规范失败') && g2NoAnchorError.includes('modify 操作必须填写定位锚点') && g2NoAnchorError.includes('可用 edit_plan_draft 修改草稿'))
  // ⑧d 三类聚合：C 类检查签名诊断、锚点反查失败与合同校验失败同轮报出，spec 诊断先于锚点失败、锚点先于合同，仍落 spec-draft 草稿对。
  const g2AggSpec = structuredClone(g2MinimalSpec)
  g2AggSpec.tasks[0].files[0].points[0].anchor = '不存在的锚点文本'
  g2AggSpec.checks.push({ id: 'check-agg', title: '最小结构检查', reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['node --check g2-fixture/minimal.js'], evidence: ['node --check g2-fixture/minimal.js'] })
  g2AggSpec.tasks[0].formalAcceptance = ['check-1', 'check-agg']
  let g2AggError = ''
  try { await g2SavePlanDefinition.execute({ spec: g2AggSpec, taskName: 'aggregate' }, g2FactoryExec) } catch (error) { g2AggError = error instanceof Error ? error.message : String(error) }
  checkTrue('G2-AGG 锚点反查失败与合同失败并存时同轮报出且顺序正确并落草稿对', g2AggError.includes('spec 结构规范失败') && g2AggError.includes('不同检查 ID 不得重复定义相同的取证方式') && g2AggError.includes('锚点反查失败') && g2AggError.includes('锚点未找到：') && g2AggError.includes('可用 edit_plan_draft 修改草稿') && g2AggError.indexOf('spec 结构规范失败') < g2AggError.indexOf('锚点反查失败') && g2AggError.indexOf('不同检查 ID 不得重复定义相同的取证方式') < g2AggError.indexOf('锚点反查失败'))
  // G2-NOISE：g2AggSpec 由 g2MinimalSpec 派生、point 不含 location，锚点反查失败后不回填位置，修复前源核实必然级联「修改位置格式无效」；修复后该级联被抑制、锚点诊断保留。
  checkTrue('G2-NOISE 锚点失败引发的源核实级联被抑制：同轮不出现源核实失败且锚点诊断保留', !g2AggError.includes('源核实失败') && g2AggError.includes('锚点反查失败') && g2AggError.includes('锚点未找到：'))
  const g2AggDrafts = g2SpecDraftOf(g2FactoryIo.committed === null ? [] : g2FactoryIo.committed[2])
  checkTrue('G2-AGG 草稿对以 .md_mid 落盘且正文含 spec-draft 标记、可解回本 spec、零正式工件', g2AggDrafts !== null && String(g2AggDrafts.planDraft.name).endsWith('.md_mid') && String(g2AggDrafts.checkDraft.name).endsWith('.md_mid') && String(g2AggDrafts.planDraft.content).includes('<!-- extra-plan:spec-draft:plan:') && String(g2AggDrafts.checkDraft.content).includes('<!-- extra-plan:spec-draft:checklist:') && g2AggDrafts.pair !== null && typeof g2AggDrafts.pair.json === 'string' && JSON.stringify(JSON.parse(g2AggDrafts.pair.json)) === JSON.stringify(g2AggSpec) && g2FactoryIo.committed[2].every((item) => !String(item.name).endsWith('.md')))
  // G2-SPEC：占位写法必须被 spec 层拦截（不经文本层），占位锚点点位不再触发锚点反查（两档抑制第一档）。
  const g2PlaceholderSpec = structuredClone(g2MinimalSpec)
  g2PlaceholderSpec.tasks[0].files[0].points[0].anchor = '……'
  let g2PlaceholderError = ''
  try { await g2SavePlanDefinition.execute({ spec: g2PlaceholderSpec, taskName: 'placeholder-anchor' }, g2FactoryExec) } catch (error) { g2PlaceholderError = error instanceof Error ? error.message : String(error) }
  const g2PlaceholderDrafts = g2SpecDraftOf(g2FactoryIo.committed === null ? [] : g2FactoryIo.committed[2])
  checkTrue('G2-SPEC 省略号锚点在 spec 层被拦、锚点反查不再重复报且落草稿对', g2PlaceholderError.includes('spec 结构规范失败') && g2PlaceholderError.includes('定位锚点必须是') && !g2PlaceholderError.includes('锚点未找到') && !g2PlaceholderError.includes('源核实失败') && g2PlaceholderDrafts !== null && g2PlaceholderDrafts.pair !== null)
  const g2PlaceholderAcceptSpec = structuredClone(g2MinimalSpec)
  g2PlaceholderAcceptSpec.tasks[0].files[0].points[0].acceptance.location = '略'
  let g2PlaceholderAcceptError = ''
  try { await g2SavePlanDefinition.execute({ spec: g2PlaceholderAcceptSpec, taskName: 'placeholder-accept' }, g2FactoryExec) } catch (error) { g2PlaceholderAcceptError = error instanceof Error ? error.message : String(error) }
  const g2PlaceholderAcceptDrafts = g2SpecDraftOf(g2FactoryIo.committed === null ? [] : g2FactoryIo.committed[2])
  checkTrue('G2-SPEC 略验收定位在 spec 层被拦且落草稿对', g2PlaceholderAcceptError.includes('spec 结构规范失败') && g2PlaceholderAcceptError.includes('不得使用同方案、同上、同前、纯 M 编号或旧行号占位') && g2PlaceholderAcceptDrafts !== null && g2PlaceholderAcceptDrafts.pair !== null)
  // 门槛不满足（tasks 非数组）：下游不够格跑，只报 spec 诊断、不崩溃，仍落 spec-draft 草稿对。
  const g2AggGateSpec = JSON.parse(JSON.stringify(g2AggSpec))
  g2AggGateSpec.tasks = { 0: g2AggGateSpec.tasks[0] }
  const g2AggGateBefore = g2FactoryIo.atomic
  let g2AggGateError = ''
  try { await g2SavePlanDefinition.execute({ spec: g2AggGateSpec, taskName: 'aggregate-gate' }, g2FactoryExec) } catch (error) { g2AggGateError = error instanceof Error ? error.message : String(error) }
  const g2AggGateDrafts = g2SpecDraftOf(g2FactoryIo.committed === null ? [] : g2FactoryIo.committed[2])
  checkTrue('G2-AGG 门槛不满足时只报 spec 诊断且不崩溃、草稿仍为 spec-draft 封装', g2AggGateError.startsWith('save_plan: spec 结构规范失败：') && g2AggGateError.includes('spec.tasks：至少需要一个任务') && !g2AggGateError.includes('TypeError') && !g2AggGateError.includes('Cannot read') && !g2AggGateError.includes('文件级任务合同校验不通过') && !g2AggGateError.includes('锚点反查失败') && g2FactoryIo.atomic === g2AggGateBefore + 1 && g2AggGateDrafts !== null && g2AggGateDrafts.pair !== null && typeof g2AggGateDrafts.pair.json === 'string' && JSON.stringify(JSON.parse(g2AggGateDrafts.pair.json)) === JSON.stringify(g2AggGateSpec))
  // ④ 合法 spec：返回双 paths 且 atomic 恰一次；落盘正文=渲染产物（不再与入参文本比）。
  const g2ValidBefore = g2FactoryIo.atomic
  let g2FactoryResult = null
  let g2FactoryError = null
  try {
    g2FactoryResult = await g2SavePlanDefinition.execute({ spec: g2MinimalSpec, taskName: 'minimal' }, g2FactoryExec)
  } catch (error) { g2FactoryError = error instanceof Error ? error.message : String(error) }
  const g2CommittedFiles = g2FactoryIo.committed === null ? [] : g2FactoryIo.committed[2]
  check('G2-H 合法spec返回双paths且atomic恰一次', g2FactoryError === null && g2FactoryResult !== null && Array.isArray(g2FactoryResult.paths) && g2FactoryResult.paths.length === 2 && g2FactoryResult.paths.every((path) => typeof path === 'string' && path.endsWith('.md')) && g2FactoryResult.paths[0].includes('方案-') && g2FactoryResult.paths[1].includes('验收-') && g2FactoryIo.atomic === g2ValidBefore + 1, true)
  const g2CommittedPlanText = Array.isArray(g2CommittedFiles) && g2CommittedFiles[0] !== undefined ? String(g2CommittedFiles[0].content) : ''
  const g2CommittedChecklistText = Array.isArray(g2CommittedFiles) && g2CommittedFiles[1] !== undefined ? String(g2CommittedFiles[1].content) : ''
  check('G2-H 落盘正文=渲染产物且渲染产物再解析无诊断', g2PromotedTextOf(g2CommittedPlanText) === g2MinimalRendered.plan && g2PromotedTextOf(g2CommittedChecklistText) === g2MinimalRendered.checklist && parseSavePlanTaskDocument(g2CommittedPlanText, 'plan').diagnostics.length === 0 && parseSavePlanTaskDocument(g2CommittedChecklistText, 'checklist').diagnostics.length === 0, true)
  const g2FactoryRendered = g2FactoryResult === null ? [] : g2SavePlanDefinition.output.render({ spec: g2MinimalSpec, taskName: 'minimal' }, g2FactoryResult)
  const g2FactoryRenderText = Array.isArray(g2FactoryRendered) && g2FactoryRendered.length === 1 && g2FactoryRendered[0].type === 'text' ? g2FactoryRendered[0].text : ''
  const g2FactoryExpectedText = g2FactoryResult !== null && Array.isArray(g2FactoryResult.paths) ? g2FactoryResult.paths.map((path) => String(path)).join('\n') : ''
  check('G2-H factory structured output只含paths且render精确双路径', JSON.stringify(Object.keys(g2SavePlanDefinition.output.schema.properties || {})) === JSON.stringify(['paths']) && JSON.stringify(g2SavePlanDefinition.output.schema.required) === JSON.stringify(['paths']) && g2SavePlanDefinition.output.schema.additionalProperties === false && g2FactoryResult !== null && Array.isArray(g2FactoryRendered) && g2FactoryRendered.length === 1 && g2FactoryRendered[0].type === 'text' && g2FactoryRenderText === g2FactoryExpectedText, true)
  check('G2-H schema与renderer字符可测且token口径保持NOT-RUN', typeof schemaPlanDescription === 'string' && schemaPlanDescription.length > 0 && JSON.stringify(schemaPlanParameters).length > 0 && g2FactoryRendered.length === 1 && g2FactoryRenderText === g2FactoryExpectedText && !g2FactoryRenderText.includes('PLAN_FIELD_SENTINEL') && !g2FactoryRenderText.includes('CHECKLIST_FIELD_SENTINEL') && !g2FactoryRenderText.includes('派遣摘要（') && !g2FactoryRenderText.includes('[任务') && !g2FactoryRenderText.includes('token'), true)
} finally {
  rmSync(g2FactoryEvidenceRoot, { recursive: true, force: true })
}

// ── RENDER4+ 系列:renderSaveProbe / renderProbeMarkdown 契约（v3） ────────
const probeRendered = renderSaveProbe({ path: 'C:/w/.extra-plan/线索-x-20260816090000.md' })
check('RENDER4 renderSaveProbe 返回数组', Array.isArray(probeRendered), true)
check('RENDER5 renderSaveProbe 单文本块', probeRendered.length === 1 && probeRendered[0].type === 'text', true)
check('RENDER6 renderSaveProbe 文本含「探查线索已落盘」与路径原文', typeof probeRendered[0].text === 'string' && probeRendered[0].text.includes('探查线索已落盘') && probeRendered[0].text.includes('C:/w/.extra-plan/线索-x-20260816090000.md'), true)
const probeMd = renderProbeMarkdown(validProbe())
const probeWithRangeMd = renderProbeMarkdown({ ...validProbe(), focusAreas: [{ path: EXISTING, range: 'L12-34', note: '重点' }] })
const probeNoScopeMd = renderProbeMarkdown({ ...validProbe(), exclusions: [{ note: '排除说明' }] })
check('RENDER7 线索 Markdown 标题与卷首声明', probeMd.includes('# 探查线索（save_probe 落盘，非结论）') && probeMd.includes('只有定位线索、没有证据') && probeMd.includes('不得引用本文件的行号/数值/文案作为【已探查核实】证据'), true)
check('RENDER8 线索 Markdown 四节标题', ['## 一、文件地图', '## 二、重点区域', '## 三、排除项', '## 四、背景与意图'].every((s) => probeMd.includes(s)), true)
check('RENDER9 fileMap/focusAreas 渲染（range 有则带括号）', probeMd.includes(`- ${EXISTING}：主文档`) && probeMd.includes(`- ${EXISTING}：重点`) && probeWithRangeMd.includes(`- ${EXISTING}（L12-34）：重点`), true)
check('RENDER10 exclusions/background 渲染', probeNoScopeMd.includes('- （未指明范围）：排除说明') && probeMd.includes('- node_modules：无关') && probeMd.includes('- 背景：细节'), true)

// ── RENDER11+ 系列:renderProbeMarkdown / renderSaveProbe 证据报告契约（v0.2） ──
const probeEvMd = renderProbeMarkdown({ ...validProbe(), evidence: [{ path: EXISTING, line: 'L12', value: 'v', text: 't', note: 'n' }] })
check('RENDER11 证据报告 Markdown 标题与卷首声明', probeEvMd.includes('# 探查证据报告（探查者 save_probe 落盘）') && probeEvMd.includes('探查者已核实的证据报告') && probeEvMd.includes('【探查者已核实】证据引用'), true)
check('RENDER12 证据报告含「## 五、证据」节与条目渲染', probeEvMd.includes('## 五、证据') && probeEvMd.includes(`- ${EXISTING}（L12）：v｜t｜n`), true)
check('RENDER13 无 evidence 时标题仍为线索模板（回退契约）', probeMd.includes('# 探查线索（save_probe 落盘，非结论）') && !probeMd.includes('探查证据报告') && !probeMd.includes('## 五、证据'), true)
check('RENDER14 renderSaveProbe(含 evidence) 文案含「探查证据报告已落盘」', renderSaveProbe({ path: 'C:/w/.extra-plan/证据-x.md' }, true)[0].text.includes('探查证据报告已落盘'), true)
check('RENDER15 renderSaveProbe(无 evidence) 文案仍为「探查线索已落盘」（回退契约）', renderSaveProbe({ path: 'C:/w/.extra-plan/证据-x.md' })[0].text.includes('探查线索已落盘') && renderSaveProbe({ path: 'C:/w/.extra-plan/证据-x.md' }, true)[0].text.includes('C:/w/.extra-plan/证据-x.md'), true)

// ── E 系列:extractProbeEvidenceRefs（save_plan 证据引用提取纯函数） ───────────
const E = [
  ['E1 空串 → []', extractProbeEvidenceRefs(''), []],
  ['E2 无标记 → []', extractProbeEvidenceRefs('普通方案文本，无证据标记'), []],
  ['E3 标准标注 → 提取路径', extractProbeEvidenceRefs('步骤1：【探查者已核实】·证据：.extra-plan/证据-a.md'), ['.extra-plan/证据-a.md']],
  ['E4 行内多标记去重 → 唯一数组', extractProbeEvidenceRefs('【探查者已核实】·证据：证据-a.md 与【探查者已核实】·证据：证据-a.md'), ['证据-a.md']],
  ['E5 无「证据：」前缀的标注 → 不提取', extractProbeEvidenceRefs('【探查者已核实】步骤已完成'), []],
]
for (const [name, got, expected] of E) check(name, got, expected)

// ── E6-E9:证据引用装饰剥除（反引号包裹 / 顿号连列 / 绝对路径；拆分+清洗语义） ──────
// 用例引用的证据文件在 .extra-plan 下真实存在；E9 对提取结果逐个做存在性断言
// （probePathOf 解析 + existsSync），故「剥装饰后得到的即真实路径」是实测判据。
const EVIDENCE_REL_A = 'READAI.md'
const EVIDENCE_REL_B = 'pe-test/docs/ai-概览.md'
const WORKSPACE_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const EVIDENCE_ABS_A = join(WORKSPACE_ROOT, EVIDENCE_REL_A)
const E6_E8 = [
  ['E6 反引号包裹 → 剥装饰后提取裸路径', extractProbeEvidenceRefs(`【探查者已核实】·证据：\`${EVIDENCE_REL_A}\``), [EVIDENCE_REL_A]],
  ['E7 顿号连列（各带反引号）→ 拆分为两条', extractProbeEvidenceRefs(`【探查者已核实】·证据：\`${EVIDENCE_REL_A}\`、\`${EVIDENCE_REL_B}\``), [EVIDENCE_REL_A, EVIDENCE_REL_B]],
  ['E8 绝对路径带反引号 → 剥装饰后原样提取', extractProbeEvidenceRefs(`【探查者已核实】·证据：\`${EVIDENCE_ABS_A}\``), [EVIDENCE_ABS_A]],
]
for (const [name, got, expected] of E6_E8) check(name, got, expected)
const E6_E8_REFS = E6_E8.flatMap(([, got]) => got)
check('E9 E6-E8 提取结果逐一 probePathOf(工作区根, ref) + existsSync 为真', E6_E8_REFS.length === 4 && E6_E8_REFS.every((ref) => existsSync(probePathOf(WORKSPACE_ROOT, ref))), true)

// ── E10-E12:清洗误伤修正（成对剥除；单侧装饰不剥） ──────────────────────────
// 上一轮曾用「单侧循环剥除」，把合法文件名自身的首字符也剥掉（`_private.md` → `private.md`、
// `(abc).md` → `abc).md`），表现为「文件存在却判不存在」。E10/E11 钉住「单侧不剥」，
// E12 钉住「成对剥除生效后不继续误剥内部字符」。
const E10_E12 = [
  ['E10 单侧下划线开头 → 不剥，原样保留', extractProbeEvidenceRefs('【探查者已核实】·证据：_private.md'), ['_private.md']],
  ['E11 单侧首括号 → 不剥，原样保留', extractProbeEvidenceRefs('【探查者已核实】·证据：(abc).md'), ['(abc).md']],
  ['E12 反引号成对包裹下划线文件名 → 剥成裸路径', extractProbeEvidenceRefs('【探查者已核实】·证据：`_private.md`'), ['_private.md']],
]
for (const [name, got, expected] of E10_E12) check(name, got, expected)

{
  const mark = '【探查者已核实】证据来源：'
  const tick = String.fromCharCode(96)
  const quoted = (path) => tick + path + tick
  const relative = '报告/客户 A/线索-核对.md'
  const windows = 'D:\\AI Projects\\线索-a.md'
  const forward = 'D:/AI Projects/线索-a.md'
  for (const path of [relative, windows, forward]) {
    check('E13 含空格报告路径精确往返：' + path, extractProbeEvidenceRefs(mark + quoted(path)), [path])
  }
  check('E14 相邻标记不吞且首见去重', extractProbeEvidenceRefs(mark + quoted(relative) + '。' + mark + 'a.md ' + mark + quoted(relative)), [relative, 'a.md'])
  check('E15 旧的整列装饰、顿号及半角逗号', extractProbeEvidenceRefs(mark + quoted('a,b.md、c.md')), ['a,b.md', 'c.md'])
  check('E16 未闭合引用仍留错误 token，且不吞后一标记', extractProbeEvidenceRefs(mark + tick + '报告/客户 A ' + mark + quoted(relative)), [tick + '报告/客户', relative])
  check('E17 新写法不跨行也不把裸空格吃掉', [extractProbeEvidenceRefs(mark + tick + 'a\n b.md' + tick), extractProbeEvidenceRefs(mark + relative)], [[tick + 'a'], ['报告/客户']])
  const preview = renderSaveProbe({ path: relative }, true)
  check('RENDER16 证据预览仅用成对反引号包装含空格路径', preview, [{ type: 'text', text: '探查证据报告已落盘：\n- ' + quoted(relative) }])
  check('RENDER17 复制实际预览路径即可引用', extractProbeEvidenceRefs(mark + preview[0].text.split('\n- ').at(-1)), [relative])
  check('RENDER18 不改普通证据路径及线索预览', [renderSaveProbe({ path: '报告/普通.md' }, true), renderSaveProbe({ path: relative }, false)], [[{ type: 'text', text: '探查证据报告已落盘：\n- 报告/普通.md' }], [{ type: 'text', text: '探查线索已落盘：\n- ' + relative }]])
}


// ── PM 系列:decidePlannerModelUse（静默降级判定纯函数） ─────────────────
// provider 目录只作降级启发式：目录成功且清单非空且未命中 → 静默降级（继承主会话模型）；
// 清单为空 / 查询抛错（NO_ADAPTER）/ 取不到 llm → 保守沿用（advisory 语义，防误杀
// 未实现发现能力的适配器）；provider 无值与 plannerModel='' → 沿用/继承，均不落诊断。
const CAT_OK = (ids) => ({ kind: 'ok', ids })
const PM = [
  ['PM1 命中（目录非空且含该模型）→ 用 plannerModel', decidePlannerModelUse('deepseek-v4-pro', 'deepseek-official', CAT_OK(['deepseek-flash', 'deepseek-v4-pro'])), { use: true, degraded: false, diag: null, reason: 'catalog-hit' }],
  ['PM7 唯一大小写变体保持旧命中合同', decidePlannerModelUse('GPT-6.2-SOL', 'p', CAT_OK(['gpt-6.2-sol', 'gpt-6.2-sol'])), { use: true, degraded: false, diag: null, reason: 'catalog-hit' }],
  ['PM8 不同准确 ID 折叠歧义视为未命中', decidePlannerModelUse('GPT-6.2-SOL', 'p', CAT_OK(['gpt-6.2-sol', 'Gpt-6.2-Sol'])), { use: false, degraded: true, diag: 'inherit-parent', reason: 'catalog-miss' }],
  ['PM9 原样 ID 优先不受变体歧义影响', decidePlannerModelUse('GPT-6.2-SOL', 'p', CAT_OK(['gpt-6.2-sol', 'Gpt-6.2-Sol', 'GPT-6.2-SOL'])), { use: true, degraded: false, diag: null, reason: 'catalog-hit' }],
  ['PM2 未命中+清单非空 → 不覆盖（静默降级 inherit-parent）', decidePlannerModelUse('gpt-5.6-terra', 'deepseek-official', CAT_OK(['deepseek-flash', 'deepseek-v4-pro'])), { use: false, degraded: true, diag: 'inherit-parent', reason: 'catalog-miss' }],
  ['PM3 清单空 → 无法确认候选，继承主会话', decidePlannerModelUse('gpt-5.6-terra', 'deepseek-official', { kind: 'empty' }), { use: false, degraded: true, diag: 'inherit-parent', reason: 'catalog-empty' }],
  ['PM4 目录查询抛错 → 无法确认候选，继承主会话', decidePlannerModelUse('gpt-5.6-terra', 'deepseek-official', { kind: 'error' }), { use: false, degraded: true, diag: 'inherit-parent', reason: 'catalog-error' }],
  ['PM4b 取不到 llm 服务 → 无法确认候选，继承主会话', decidePlannerModelUse('gpt-5.6-terra', 'deepseek-official', { kind: 'no-llm' }), { use: false, degraded: true, diag: 'inherit-parent', reason: 'catalog-unavailable' }],
  ['PM5 provider 无值 → 不接受候选', decidePlannerModelUse('deepseek-v4-pro', undefined, { kind: 'no-llm' }), { use: false, degraded: true, diag: 'inherit-parent', reason: 'no-provider' }],
  ['PM6 plannerModel 空串（T4 置空=继承主会话）→ 不覆盖', decidePlannerModelUse('', 'deepseek-official', CAT_OK(['deepseek-v4-pro'])), { use: false, degraded: false, diag: null, reason: 'empty-config' }],
]
for (const [name, got, expected] of PM) check(name, got, expected)

// ── PLANNER 系列：fake AgentLoop 边界 + True/False LLM 分流 ───────────────
function deferredPlanner() {
  let resolve
  let reject
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

function plannerTick() {
  return new Promise((resolve) => setImmediate(resolve))
}

function plannerRequestShape(call) {
  const request = call.request
  const message = request !== null && typeof request === 'object' && Array.isArray(request.messages) ? request.messages[0] : undefined
  const forbidden = ['system', 'tools', 'sessionId', 'purpose']
  return request !== null && typeof request === 'object'
    && request.provider === call.provider
    && request.model === call.model
    && request.maxTokens === 1
    && forbidden.every((key) => !Object.prototype.hasOwnProperty.call(request, key))
    && Array.isArray(request.messages) && request.messages.length === 1
    && message !== undefined && message.role === 'user'
    && message.source !== undefined && message.source.kind === 'plugin:dsh-extra-plan'
    && Array.isArray(message.content) && message.content.length === 1
    && message.content[0].type === 'text' && message.content[0].text === 'OK'
}

function makePlannerFake(spec, timeline) {
  const state = { listProviders: 0, listModels: [], preflightCalls: [], prepareCalls: [], streamCalls: [] }
  const providers = Array.isArray(spec.providers) ? spec.providers : []
  const catalogs = spec.catalogs || {}
  const behaviors = spec.behaviors || {}
  const behaviorFor = (provider, model) => behaviors[provider + '/' + model] || behaviors[provider] || {}
  const llm = {
    listProviders() {
      state.listProviders += 1
      timeline.push('listProviders')
      return Promise.resolve(providers)
    },
    listModels(provider) {
      state.listModels.push(provider)
      timeline.push('listModels:' + provider)
      const catalog = catalogs[provider]
      if (catalog === 'reject') return Promise.reject(new Error('synthetic listModels failure: ' + provider))
      if (catalog === 'timeout') return new Promise(() => {})
      return Promise.resolve(Array.isArray(catalog) ? catalog : [])
    },
    async resolveCallConfig(config, signal) {
      state.preflightCalls.push({ ...config })
      const behavior = behaviorFor(config.provider, config.model)
      if (behavior.rejectEffort !== undefined && config.reasoningEffort === behavior.rejectEffort) {
        throw Object.assign(new Error('unsupported reasoning effort'), { code: 'UNSUPPORTED_REASONING_EFFORT' })
      }
      if (behavior.preflight === 'timeout') return new Promise(() => {})
      if (behavior.preflightGate !== undefined) await behavior.preflightGate.promise
      signal?.throwIfAborted()
      return { ...config, ...behavior.resolvedConfig }
    },
    prepareCall(config, signal) {
      const provider = config.provider
      const model = config.model
      const behavior = behaviorFor(provider, model)
      state.prepareCalls.push({ provider, model, config, signal })
      timeline.push('probe-prepare:' + provider + '/' + model)
      if (behavior.rejectEffort !== undefined && config.reasoningEffort === behavior.rejectEffort) {
        return Promise.reject(Object.assign(new Error('unsupported reasoning effort'), { code: 'UNSUPPORTED_REASONING_EFFORT' }))
      }
      if (behavior.prepare === 'reject') return Promise.reject(new Error('synthetic prepare failure: ' + provider + '/' + model))
      const preparedConfig = { ...config, ...(behavior.preparedConfig || {}) }
      return Promise.resolve({
        config: preparedConfig,
        stream(request) {
          state.streamCalls.push({ provider, model, request, signal })
          timeline.push('probe-stream:' + provider + '/' + model)
          if (behavior.stream === 'throw') throw new Error('synthetic stream failure: ' + provider + '/' + model)
          if (behavior.stream === 'timeout') return (async function* () { await new Promise(() => {}) })()
          return (async function* () {
            if (behavior.gate !== undefined) await behavior.gate.promise
            if (behavior.finish === 'none') {
              yield { type: 'text-delta', index: 0, text: 'OK' }
              return
            }
            yield { type: 'block-start', index: 0, blockType: 'text' }
            yield { type: 'text-delta', index: 0, text: 'OK' }
            yield { type: 'block-end', index: 0, block: { type: 'text', text: 'OK' } }
            timeline.push('probe-finish:' + provider + '/' + model)
            const kind = behavior.finish || 'stop'
            const reason = kind === 'error' || kind === 'aborted' ? { kind, failure: { message: 'synthetic ' + kind, code: 'SYNTHETIC' } } : { kind }
            yield { type: 'finish', reason }
          })()
        },
      })
    },
  }
  return { llm, state }
}

function makePlannerHarness(options = {}) {
  const timeline = options.timeline || []
  const parentConfig = options.parentConfig === undefined
    ? { provider: 'p-parent', model: 'parent-model', maxTokens: 512, reasoningEffort: 'low' }
    : options.parentConfig
  const parent = { session: { header: { id: 'parent-id' }, requestHeader: () => ({ config: parentConfig }) } }
  // 0.2.2-rc.1 契约：模型选择改为创建期 agent.model.select，request 期只读 selection。
  const selectionState = { value: undefined }
  const agent = {
    session: {
      // planner 身份判据为 header.agentPreset（descriptor.mode 恒 continuable，不再作判据）。
      header: { id: 'planner-id', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-id', agentPreset: 'extra-plan-planner' },
      snapshotEvents: () => [{ type: 'subagent/descriptor', data: { mode: 'continuable' } }],
      append: () => {},
    },
    model: {
      select(selection) { selectionState.value = { ...selection } },
      current() { return selectionState.value },
    },
  }
  const listeners = {}
  const ctx = {
    get(name) {
      if (name === 'agents') return { get: (id) => id === 'parent-id' ? parent : undefined }
      if (name === 'llm') return options.llm
      return undefined
    },
    on(name, fn) {
      if (listeners[name] === undefined) listeners[name] = []
      listeners[name].push(fn)
    },
  }
  const config = {
    anchoredBootstrap: false,
    plannerModel: options.plannerModel === undefined ? 'planner-model' : options.plannerModel,
    plannerReasoningEffort: options.plannerReasoningEffort ?? '',
    otherAgentModel: options.otherAgentModel === undefined ? '' : options.otherAgentModel,
  }
  if (Object.prototype.hasOwnProperty.call(options, 'crossProviderPlannerModel')) config.crossProviderPlannerModel = options.crossProviderPlannerModel
  applyPlugin(ctx, config)
  return { agent, parent, listeners, timeline, selectionState, config }
}

async function fireAgentCreated(harness, agent, signal, source = 'startup') {
  const created = harness.listeners['agent/created']
  if (!Array.isArray(created)) return
  for (const listener of created) await listener({ agent, source, signal })
}

async function invokePlanner(harness, signal) {
  await fireAgentCreated(harness, harness.agent, signal)
  return requestPlanner(harness, signal)
}

function requestPlanner(harness, signal) {
  const listener = harness.listeners['agent/request']
  if (!Array.isArray(listener) || listener.length === 0) throw new Error('agent/request 监听器未注册')
  const selected = harness.selectionState === undefined ? undefined : harness.selectionState.value
  return listener[0]({ agent: harness.agent, turn: 1, step: 1, signal }, async () => {
    harness.timeline.push('agent/request-next')
    const base = { provider: 'upstream', model: 'upstream-model', maxTokens: harness.agent.session.requestHeader?.()?.config?.maxTokens ?? 99 }
    if (selected === undefined) return base
    return { ...base, provider: selected.provider, model: selected.model, ...(selected.reasoningEffort !== undefined ? { reasoningEffort: selected.reasoningEffort } : {}) }
  })
}

async function invokePlannerMarked(harness, signal) {
  const result = await invokePlanner(harness, signal)
  harness.timeline.push('selection-return')
  return result
}

function markActualPlanner(harness) {
  harness.timeline.push('actual-prepare')
  harness.timeline.push('actual-stream')
}

check('模型选路默认毫秒兼容导出', PLANNER_PROBE_TIMEOUT_MS, 3000)
async function withControlledPlannerDeadline(task) {
  const originalSetTimeout = globalThis.setTimeout
  const originalClearTimeout = globalThis.clearTimeout
  const active = new Map()
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay !== PLANNER_PROBE_TIMEOUT_MS) return originalSetTimeout(callback, delay, ...args)
    const handle = {}
    active.set(handle, () => callback(...args))
    return handle
  }
  globalThis.clearTimeout = (handle) => {
    if (!active.delete(handle)) originalClearTimeout(handle)
  }
  try {
    return await task(active)
  } finally {
    globalThis.setTimeout = originalSetTimeout
    globalThis.clearTimeout = originalClearTimeout
  }
}

async function expirePlannerDeadlines(active) {
  await plannerTick()
  for (const expire of active.values()) expire()
}

const plannerSignal = () => new AbortController().signal
const plannerCandidate = (id, name) => ({ id, name })
const plannerModelCatalog = [{ id: 'planner-model', name: 'Planner Model' }]
const PLANNER = [
  ['PL case 单提供商保存值不变，创建选择及后续请求都用准确 ID，不以 name 匹配', async () => {
    const timeline = []
    const wanted = 'GPT-6.2-SOL'
    const options = [
      ['unique', [{ id: 'gpt-6.2-sol' }]],
      ['exact', [{ id: 'gpt-6.2-sol' }, { id: wanted }]],
      ['name-only', [{ id: 'different', name: wanted }]],
    ]
    const results = []
    for (const [label, rows] of options) {
      const fake = makePlannerFake({ catalogs: { 'p-parent': rows } }, timeline)
      const harness = makePlannerHarness({ llm: fake.llm, timeline, plannerModel: wanted, crossProviderPlannerModel: false })
      const request = await invokePlanner(harness, plannerSignal())
      results.push([label, harness.config.plannerModel, harness.selectionState.value?.model, request.model, request.maxTokens, request.reasoningEffort, fake.state.prepareCalls.length])
    }
    return results
  }, [
    ['unique', 'GPT-6.2-SOL', 'gpt-6.2-sol', 'gpt-6.2-sol', 512, 'low', 0],
    ['exact', 'GPT-6.2-SOL', 'GPT-6.2-SOL', 'GPT-6.2-SOL', 512, 'low', 0],
    ['name-only', 'GPT-6.2-SOL', 'parent-model', 'parent-model', 512, 'low', 0],
  ]],
  ['PL1 排序普通 name/id、主 provider 倒数第二、官方最后', () => {
    const sorted = sortPlannerCandidates([
      plannerCandidate('deepseek-official', 'DeepSeek Official'),
      plannerCandidate('p-parent', 'Parent'),
      plannerCandidate('p-z', 'Zeta'),
      plannerCandidate('p-a', 'Alpha'),
      plannerCandidate('p-a2', 'Alpha'),
    ], 'p-parent')
    return sorted.map((item) => item.id)
  }, ['p-a', 'p-a2', 'p-z', 'p-parent', 'deepseek-official']],
  ['PL2 子会话先等待高优先级，通过后不等低优先级在途探针', async () => {
    const timeline = ['child-created', 'child-wait']
    const gates = { 'p-z': deferredPlanner(), 'p-a': deferredPlanner(), 'p-parent': deferredPlanner(), 'deepseek-official': deferredPlanner() }
    const behaviors = {}
    for (const id of Object.keys(gates)) behaviors[id + '/planner-model'] = { gate: gates[id] }
    const fake = makePlannerFake({
      providers: [plannerCandidate('p-z', 'Zeta'), plannerCandidate('p-a', 'Alpha'), plannerCandidate('p-parent', 'Parent'), plannerCandidate('deepseek-official', 'DeepSeek Official')],
      catalogs: { 'p-z': plannerModelCatalog, 'p-a': plannerModelCatalog, 'p-parent': plannerModelCatalog, 'deepseek-official': plannerModelCatalog },
      behaviors,
    }, timeline)
    const harness = makePlannerHarness({ llm: fake.llm, timeline, crossProviderPlannerModel: true })
    const pending = invokePlannerMarked(harness, plannerSignal())
    await plannerTick()
    const firstGateStarted = timeline.includes('probe-stream:p-z/planner-model')
    const noEarlySelection = !timeline.includes('selection-return') && !timeline.includes('actual-prepare') && !timeline.includes('actual-stream')
    gates['p-z'].resolve()
    await plannerTick()
    const waitedForPriority = !timeline.includes('selection-return')
    gates['p-a'].resolve()
    await plannerTick()
    const selectionIndex = timeline.indexOf('selection-return')
    const earlySelection = selectionIndex >= 0 && !timeline.includes('probe-finish:p-parent/planner-model') && !fake.state.streamCalls.some((call) => call.signal.aborted)
    gates['p-parent'].resolve()
    gates['deepseek-official'].resolve()
    const result = await pending
    const launchOrder = fake.state.listModels.join('|') === 'p-a|p-z|p-parent|deepseek-official'
    const shapes = fake.state.streamCalls.length === 4 && fake.state.streamCalls.every((call) => plannerRequestShape(call) && call.request.reasoningEffort === 'low') && fake.state.prepareCalls.every((prepare) => Object.keys(prepare.config).join('|') === 'provider|model|maxTokens|reasoningEffort' && prepare.config.reasoningEffort === 'low' && fake.state.streamCalls.some((stream) => stream.provider === prepare.provider && stream.model === prepare.model && stream.signal === prepare.signal))
    markActualPlanner(harness)
    return { result: { provider: result.provider, model: result.model }, firstGateStarted, noEarlySelection, waitedForPriority, earlySelection, launchOrder, shapes, actualAfterSelection: timeline.indexOf('actual-prepare') > selectionIndex && timeline.indexOf('actual-stream') > selectionIndex }
  }, { result: { provider: 'p-a', model: 'planner-model' }, firstGateStarted: true, noEarlySelection: true, waitedForPriority: true, earlySelection: true, launchOrder: true, shapes: true, actualAfterSelection: true }],
  ['PL3 list/prepare/stream/error/aborted/no-finish/timeout 单 provider 失败隔离后仍选成功者', async () => withControlledPlannerDeadline(async (active) => {
    const timeline = []
    const providers = [
      plannerCandidate('p-list-reject', 'List Reject'), plannerCandidate('p-list-timeout', 'List Timeout'), plannerCandidate('p-prepare', 'Prepare'), plannerCandidate('p-stream', 'Stream'), plannerCandidate('p-error', 'Error'), plannerCandidate('p-aborted', 'Aborted'), plannerCandidate('p-no-finish', 'No Finish'), plannerCandidate('p-timeout', 'Timeout'), plannerCandidate('p-good', 'Zulu'),
    ]
    const catalogs = {}
    for (const item of providers) catalogs[item.id] = plannerModelCatalog
    catalogs['p-list-reject'] = 'reject'
    catalogs['p-list-timeout'] = 'timeout'
    const fake = makePlannerFake({ providers, catalogs, behaviors: {
      'p-prepare': { prepare: 'reject' },
      'p-stream': { stream: 'throw' },
      'p-error': { finish: 'error' },
      'p-aborted': { finish: 'aborted' },
      'p-no-finish': { finish: 'none' },
      'p-timeout': { stream: 'timeout' },
      'p-good': { finish: 'stop' },
    } }, timeline)
    const harness = makePlannerHarness({ llm: fake.llm, timeline, crossProviderPlannerModel: true })
    const pending = invokePlannerMarked(harness, plannerSignal())
    await expirePlannerDeadlines(active)
    const result = await pending
    const selectionIndex = timeline.indexOf('selection-return')
    const actualBeforeSelection = timeline.some((item, index) => (item === 'actual-prepare' || item === 'actual-stream') && index < selectionIndex)
    // 调用节奏改关系式（不写死 9/7）：每个候选恰列一次；列表失败者不得再 prepare，其余候选各 prepare 恰一次。
    const listFailureProviders = Object.keys(catalogs).filter((id) => typeof catalogs[id] === 'string')
    const preparedProviders = fake.state.prepareCalls.map((prepare) => prepare.provider)
    const listEachCandidateOnce = fake.state.listModels.length === providers.length && new Set(fake.state.listModels).size === providers.length
    const prepareEachRemainingOnce = preparedProviders.length === providers.length - listFailureProviders.length && new Set(preparedProviders).size === preparedProviders.length && listFailureProviders.every((id) => !preparedProviders.includes(id))
    markActualPlanner(harness)
    return { provider: result.provider, model: result.model, listProviders: fake.state.listProviders, listEachCandidateOnce, prepareEachRemainingOnce, actualBeforeSelection, timerClean: active.size === 0, timeoutWasAttempted: fake.state.listModels.includes('p-timeout') && fake.state.streamCalls.some((call) => call.provider === 'p-timeout') }
  }), { provider: 'p-good', model: 'planner-model', listProviders: 1, listEachCandidateOnce: true, prepareEachRemainingOnce: true, actualBeforeSelection: false, timerClean: true, timeoutWasAttempted: true }],
  ['PL4 全候选失败直接继承父路由，不额外探测', async () => {
    const timeline = []
    const fake = makePlannerFake({
      providers: [plannerCandidate('p-a', 'Alpha'), plannerCandidate('p-parent', 'Parent')],
      catalogs: { 'p-a': plannerModelCatalog, 'p-parent': plannerModelCatalog },
      behaviors: {
        'p-a/planner-model': { finish: 'error' },
        'p-parent/planner-model': { finish: 'aborted' },
      },
    }, timeline)
    const harness = makePlannerHarness({ llm: fake.llm, timeline, crossProviderPlannerModel: true })
    const result = await invokePlannerMarked(harness, plannerSignal())
    const routes = fake.state.prepareCalls.map((call) => call.provider + '/' + call.model)
    const selectionIndex = timeline.indexOf('selection-return')
    markActualPlanner(harness)
    return { result: { provider: result.provider, model: result.model, maxTokens: result.maxTokens }, routes, fallbackDirect: routes.includes('p-parent/parent-model'), allProbeFinishBeforeSelection: timeline.filter((item) => item.startsWith('probe-finish:')).every((item) => timeline.indexOf(item) < selectionIndex) }
  }, { result: { provider: 'p-parent', model: 'parent-model', maxTokens: 512 }, routes: ['p-a/planner-model', 'p-parent/planner-model'], fallbackDirect: false, allProbeFinishBeforeSelection: true }],
  ['PL6 无 llm 或缺父路由仍在正式请求前拒绝', async () => {
    const run = async (options) => {
      const timeline = []
      const fakeBundle = options.withoutLlm ? null : makePlannerFake(options.spec, timeline)
      const fake = fakeBundle === null ? undefined : fakeBundle.llm
      const state = fakeBundle === null ? null : fakeBundle.state
      const harness = makePlannerHarness({ llm: fake, timeline, crossProviderPlannerModel: true, parentConfig: options.parentConfig })
      let message = ''
      try { await invokePlanner(harness, plannerSignal()); message = 'resolved' } catch (error) { message = String(error && error.message || error) }
      return { message, actual: timeline.filter((item) => item === 'actual-prepare' || item === 'actual-stream').length, state }
    }
    const failedSpec = { providers: [plannerCandidate('p-a', 'Alpha')], catalogs: { 'p-a': plannerModelCatalog }, behaviors: { 'p-a/planner-model': { finish: 'error' } } }
    const noParent = await run({ spec: failedSpec, parentConfig: { provider: 'p-parent' } })
    const noLlm = await run({ withoutLlm: true, parentConfig: { provider: 'p-parent', model: 'parent-model' } })
    return { noParent: { message: noParent.message, actual: noParent.actual }, noLlm: { message: noLlm.message, actual: noLlm.actual } }
  }, { noParent: { message: PLANNER_BLOCKED_REASON, actual: 0 }, noLlm: { message: PLANNER_BLOCKED_REASON, actual: 0 } }],
  ['PL7 True 空 plannerModel 零探针短路直接继承父 provider/model（成功桩与失败桩均不触发）', async () => {
    const run = async (finish) => {
      const timeline = []
      const fake = makePlannerFake({ behaviors: { 'p-parent/parent-model': { finish } } }, timeline)
      const harness = makePlannerHarness({ llm: fake.llm, timeline, plannerModel: '', crossProviderPlannerModel: true })
      let result = null
      let message = ''
      try { result = await invokePlannerMarked(harness, plannerSignal()) } catch (error) { message = String(error && error.message || error) }
      return { result: result === null ? null : { provider: result.provider, model: result.model }, message, listProviders: fake.state.listProviders, listModels: fake.state.listModels.length, prepareCalls: fake.state.prepareCalls.length, streamCalls: fake.state.streamCalls.length }
    }
    return { success: await run('stop'), failure: await run('error') }
  }, { success: { result: { provider: 'p-parent', model: 'parent-model' }, message: '', listProviders: 0, listModels: 0, prepareCalls: 0, streamCalls: 0 }, failure: { result: { provider: 'p-parent', model: 'parent-model' }, message: '', listProviders: 0, listModels: 0, prepareCalls: 0, streamCalls: 0 } }],
  ['PL8 False/缺失/非法开关只验证主 provider，空组合零 probe', async () => {
    const modes = [
      { label: 'missing', set: false },
      { label: 'false', set: true, value: false },
      { label: 'string', set: true, value: 'true' },
      { label: 'number', set: true, value: 1 },
      { label: 'null', set: true, value: null },
    ]
    const outputs = []
    for (const mode of modes) {
      const timeline = []
      const fake = makePlannerFake({ providers: [plannerCandidate('p-other', 'Other')], catalogs: { 'p-parent': plannerModelCatalog } }, timeline)
      const options = { llm: fake.llm, timeline }
      if (mode.set) options.crossProviderPlannerModel = mode.value
      const harness = makePlannerHarness(options)
      let result = null
      try { result = await invokePlanner(harness, plannerSignal()) } catch (error) { result = { error: String(error && error.message || error) } }
      outputs.push({ label: mode.label, result: result === null ? null : { provider: result.provider, model: result.model, maxTokens: result.maxTokens }, listProviders: fake.state.listProviders, listModels: fake.state.listModels.join('|'), prepareCalls: fake.state.prepareCalls.length, streamCalls: fake.state.streamCalls.length })
    }
    const emptyTimeline = []
    const emptyFake = makePlannerFake({ providers: [plannerCandidate('p-other', 'Other')], catalogs: {} }, emptyTimeline)
    const emptyHarness = makePlannerHarness({ llm: emptyFake.llm, timeline: emptyTimeline, plannerModel: '', crossProviderPlannerModel: false })
    const emptyResult = await invokePlanner(emptyHarness, plannerSignal())
    return { outputs, empty: { result: { provider: emptyResult.provider, model: emptyResult.model }, listProviders: emptyFake.state.listProviders, listModels: emptyFake.state.listModels.length, prepareCalls: emptyFake.state.prepareCalls.length, streamCalls: emptyFake.state.streamCalls.length } }
  }, { outputs: [
    { label: 'missing', result: { provider: 'p-parent', model: 'planner-model', maxTokens: 512 }, listProviders: 0, listModels: 'p-parent', prepareCalls: 0, streamCalls: 0 },
    { label: 'false', result: { provider: 'p-parent', model: 'planner-model', maxTokens: 512 }, listProviders: 0, listModels: 'p-parent', prepareCalls: 0, streamCalls: 0 },
    { label: 'string', result: { provider: 'p-parent', model: 'planner-model', maxTokens: 512 }, listProviders: 0, listModels: 'p-parent', prepareCalls: 0, streamCalls: 0 },
    { label: 'number', result: { provider: 'p-parent', model: 'planner-model', maxTokens: 512 }, listProviders: 0, listModels: 'p-parent', prepareCalls: 0, streamCalls: 0 },
    { label: 'null', result: { provider: 'p-parent', model: 'planner-model', maxTokens: 512 }, listProviders: 0, listModels: 'p-parent', prepareCalls: 0, streamCalls: 0 },
  ], empty: { result: { provider: 'p-parent', model: 'parent-model' }, listProviders: 0, listModels: 0, prepareCalls: 0, streamCalls: 0 } }],
  ['PL9 同一 Agent 成功/严格 rejection 均缓存 in-flight promise，后续不重探', async () => {
    const successTimeline = []
    const successFake = makePlannerFake({ providers: [plannerCandidate('p-good', 'Good')], catalogs: { 'p-good': plannerModelCatalog }, behaviors: { 'p-good/planner-model': { finish: 'stop' } } }, successTimeline)
    const successHarness = makePlannerHarness({ llm: successFake.llm, timeline: successTimeline, crossProviderPlannerModel: true })
    const successPair = await Promise.all([invokePlanner(successHarness, plannerSignal()), invokePlanner(successHarness, plannerSignal())])
    const successThird = await invokePlanner(successHarness, plannerSignal())
    const failureTimeline = []
    const failureFake = makePlannerFake({ providers: [plannerCandidate('p-bad', 'Bad')], catalogs: { 'p-bad': plannerModelCatalog }, behaviors: { 'p-bad/planner-model': { finish: 'error' } } }, failureTimeline)
    const failureHarness = makePlannerHarness({ llm: failureFake.llm, timeline: failureTimeline, crossProviderPlannerModel: true, parentConfig: { provider: 'p-parent' } })
    const failureResults = await Promise.all([
      invokePlanner(failureHarness, plannerSignal()).then(() => 'resolved', (error) => String(error && error.message || error)),
      invokePlanner(failureHarness, plannerSignal()).then(() => 'resolved', (error) => String(error && error.message || error)),
    ])
    return { success: { providers: successFake.state.listProviders, models: successFake.state.listModels.length, prepares: successFake.state.prepareCalls.length, streams: successFake.state.streamCalls.length, routes: successPair.concat([successThird]).map((result) => result.provider + '/' + result.model) }, failure: { providers: failureFake.state.listProviders, prepares: failureFake.state.prepareCalls.length, results: failureResults } }
  }, { success: { providers: 1, models: 1, prepares: 1, streams: 1, routes: ['p-good/planner-model', 'p-good/planner-model', 'p-good/planner-model'] }, failure: { providers: 1, prepares: 1, results: [PLANNER_BLOCKED_REASON, PLANNER_BLOCKED_REASON] } }],
  ['PL10 外部 turn abort 原样传播，不改写成无有效路由', async () => {
    const timeline = []
    const fake = makePlannerFake({ providers: [plannerCandidate('p-a', 'Alpha')], catalogs: { 'p-a': plannerModelCatalog } }, timeline)
    const harness = makePlannerHarness({ llm: fake.llm, timeline, crossProviderPlannerModel: true })
    const controller = new AbortController()
    const reason = new Error('caller-aborted')
    controller.abort(reason)
    let message = ''
    try { await invokePlanner(harness, controller.signal) } catch (error) { message = String(error && error.message || error) }
    return { message, listProviders: fake.state.listProviders, prepareCalls: fake.state.prepareCalls.length }
  }, { message: 'caller-aborted', listProviders: 0, prepareCalls: 0 }],
  ['PL11 优先级并发五家：A 通过即定胜，或 A 失败/超时后立即用已通过的 B', async () => {
    const cases = []
    for (const mode of ['wins', 'error', 'timeout']) {
      cases.push(await withControlledPlannerDeadline(async (timers) => {
        const timeline = []
        const ids = ['p-01', 'p-02', 'p-03', 'p-04', 'p-05', 'p-06', 'p-07', 'p-08']
        const gates = Object.fromEntries(ids.map((id) => [id, deferredPlanner()]))
        const behaviors = Object.fromEntries(ids.map((id, index) => [id, { gate: gates[id], finish: index === 0 && mode === 'error' ? 'error' : 'stop' }]))
        const catalogs = Object.fromEntries(ids.map((id) => [id, plannerModelCatalog]))
        const providers = [...ids].reverse().map((id) => plannerCandidate(id, id))
        const fake = makePlannerFake({ providers, catalogs, behaviors }, timeline)
        const harness = makePlannerHarness({ llm: fake.llm, timeline, crossProviderPlannerModel: true })
        const controller = new AbortController()
        const pending = invokePlannerMarked(harness, controller.signal)
        await plannerTick()
        const initial = fake.state.listModels.join('|')
        const firstDeadline = timers.values().next().value
        let waited = true
        if (mode !== 'wins') {
          gates['p-02'].resolve()
          await plannerTick()
          waited = !timeline.includes('selection-return') && fake.state.listModels.length === 6
        }
        if (mode === 'timeout') firstDeadline?.()
        else gates['p-01'].resolve()
        await plannerTick()
        const early = timeline.includes('selection-return') && !timeline.includes('probe-finish:p-03/planner-model')
        const held = fake.state.streamCalls.filter((call) => !['p-01', 'p-02'].includes(call.provider))
        const notAborted = held.length > 0 && held.every((call) => !call.signal.aborted)
        const startedAtDecision = fake.state.listModels.join('|')
        const selectedAtDecision = harness.selectionState.value
        if (mode === 'wins') controller.abort(new Error('parent cancels after selection'))
        gates['p-03'].reject(new Error('late candidate failure'))
        for (const gate of Object.values(gates)) gate.resolve()
        const result = await pending
        await plannerTick()
        return { mode, initial, waited, early, notAborted, winner: result.provider, startedAtDecision, unchanged: fake.state.listModels.join('|') === startedAtDecision && selectedAtDecision === harness.selectionState.value, cleaned: timers.size === 0 }
      }))
    }
    return cases
  }, ['wins', 'error', 'timeout'].map((mode) => {
    const initial = 'p-01|p-02|p-03|p-04|p-05'
    return { mode, initial, waited: true, early: true, notAborted: true, winner: mode === 'wins' ? 'p-01' : 'p-02', startedAtDecision: mode === 'wins' ? initial : initial + '|p-06', unchanged: true, cleaned: true }
  })],
]
for (const [name, fn, expected] of PLANNER) check(name, await fn(), expected)

// ── NP 系列：非 planner child 统一模型解析、真实探针、回退与 per-Agent cache ──
const OTHER_MODEL = 'other-model'
const nonPlannerRoles = ['executor', 'reviewer', 'probe', 'workflow-worker', 'ralph-worker']

function makeNonPlannerHarness(options = {}) {
  const timeline = options.timeline || []
  const mainConfig = options.mainConfig === undefined
    ? { provider: 'p-main', model: 'main-model', maxTokens: 512, reasoningEffort: 'low' }
    : options.mainConfig
  const plannerConfig = options.plannerConfig === undefined
    ? { provider: 'p-planner', model: 'planner-model', maxTokens: 1024, reasoningEffort: 'medium' }
    : options.plannerConfig
  const main = {
    session: {
      header: { id: 'main-id', origin: 'main' },
      snapshotEvents: () => [],
      requestHeader: () => ({ config: mainConfig }),
    },
  }
  if (options.mainSelection !== undefined) main.model = { current: () => options.mainSelection }
  const planner = {
    session: {
      header: { id: 'planner-id', origin: 'subagent', delegationDepth: 1, parentSession: 'main-id', agentPreset: 'extra-plan-planner' },
      snapshotEvents: () => [{ type: 'subagent/descriptor', data: { mode: 'continuable' } }],
      requestHeader: () => ({ config: plannerConfig }),
    },
  }
  const specs = Array.isArray(options.agentSpecs) && options.agentSpecs.length > 0
    ? options.agentSpecs
    : [{ id: options.agentId || 'child-id', role: options.role || 'executor', parentSession: options.parentSession || 'main-id' }]
  const registry = new Map([['main-id', main], ['planner-id', planner]])
  const agents = new Map()
  const rolePresets = { executor: 'extra-plan-executor', planner: 'extra-plan-planner', reviewer: 'extra-plan-reviewer', probe: 'extra-plan-prober' }
  for (const spec of specs) {
    const role = spec.role || 'executor'
    const schemas = spec.schemas !== undefined
      ? spec.schemas
      : role === 'probe' ? [{ name: 'save_probe' }] : role === 'reviewer' ? [{ name: 'read' }] : [{ name: 'write' }]
    const selectionState = { value: undefined }
    const agent = {
      session: {
        header: { id: spec.id, origin: 'subagent', delegationDepth: 2, parentSession: spec.parentSession || 'main-id', agentPreset: rolePresets[role] },
        snapshotEvents: () => [],
        append: () => {},
      },
      model: {
        select(selection) { selectionState.value = { ...selection } },
        current() { return selectionState.value },
      },
      ctx: {
        get(name) {
          if (name === 'tools') return { registrations: { getAll: () => schemas }, register: () => {} }
          return undefined
        },
      },
      selectionState,
    }
    if (spec.explicitOptions !== undefined) agent.options = spec.explicitOptions
    agents.set(spec.id, agent)
    registry.set(spec.id, agent)
  }
  const listeners = {}
  const ctx = {
    get(name) {
      if (name === 'agents') return { get: (id) => registry.get(id) }
      if (name === 'llm') return options.llm
      return undefined
    },
    on(name, fn) {
      if (listeners[name] === undefined) listeners[name] = []
      listeners[name].push(fn)
    },
  }
  const config = {
    anchoredBootstrap: false,
    plannerModel: options.plannerModel ?? 'planner-model',
    plannerReasoningEffort: options.plannerReasoningEffort ?? '',
    reviewerUsesPlannerModel: options.reviewerUsesPlannerModel ?? false,
    otherAgentModel: options.otherAgentModel === undefined ? OTHER_MODEL : options.otherAgentModel,
    otherAgentReasoningEffort: options.otherAgentReasoningEffort ?? '',
  }
  if (Object.prototype.hasOwnProperty.call(options, 'crossProviderPlannerModel')) config.crossProviderPlannerModel = options.crossProviderPlannerModel
  applyPlugin(ctx, config)
  return { main, planner, registry, agents, agent: agents.values().next().value, listeners, timeline, config }
}

function directRouteFor(harness, agent) {
  const child = typeof agent === 'string' ? harness.agents.get(agent) : agent
  const parent = harness.registry.get(child.session.header.parentSession)
  const header = parent !== undefined && parent.session !== undefined && typeof parent.session.requestHeader === 'function'
    ? parent.session.requestHeader() : undefined
  const config = header !== undefined && header.config !== undefined && header.config !== null ? header.config : {}
  return {
    ...(typeof config.provider === 'string' ? { provider: config.provider } : {}),
    ...(typeof config.model === 'string' ? { model: config.model } : {}),
    ...(typeof config.maxTokens === 'number' ? { maxTokens: config.maxTokens } : {}),
    ...(typeof config.reasoningEffort === 'string' ? { reasoningEffort: config.reasoningEffort } : {}),
  }
}

async function invokeNonPlanner(harness, agentOrId, resolved, signal) {
  const agent = typeof agentOrId === 'string' ? harness.agents.get(agentOrId) : (agentOrId || harness.agent)
  const requestSignal = signal === undefined ? new AbortController().signal : signal
  await fireAgentCreated(harness, agent, requestSignal)
  const listener = harness.listeners['agent/request']
  if (!Array.isArray(listener) || listener.length === 0) throw new Error('agent/request 非 planner listener 未注册')
  const base = resolved === undefined ? directRouteFor(harness, agent) : resolved
  const selected = agent.selectionState === undefined ? undefined : agent.selectionState.value
  const { reasoningEffort: _inheritedEffort, ...requestControls } = base
  const routeBase = selected === undefined
    ? base
    : { ...requestControls, provider: selected.provider, model: selected.model, ...(selected.reasoningEffort !== undefined ? { reasoningEffort: selected.reasoningEffort } : {}) }
  return listener[0]({ agent, turn: 1, step: 1, signal: requestSignal }, async () => {
    harness.timeline.push('agent/request-next')
    return routeBase
  })
}

function markActualNonPlanner(harness) {
  harness.timeline.push('actual-prepare')
  harness.timeline.push('actual-stream')
}

function routeView(result) {
  if (result === null || result === undefined) return null
  return {
    provider: result.provider,
    model: result.model,
    maxTokens: result.maxTokens,
    reasoningEffort: result.reasoningEffort,
  }
}

const NON_PLANNER = [
  ['NP1 executor/reviewer/probe/workflow/ralph 均走 otherAgentModel（cross=false）', async () => {
    const outputs = []
    for (const role of nonPlannerRoles) {
      const timeline = []
      const fake = makePlannerFake({ catalogs: { 'p-main': [{ id: OTHER_MODEL, name: 'Other Model' }] } }, timeline)
      const harness = makeNonPlannerHarness({ role, llm: fake.llm, timeline, crossProviderPlannerModel: false })
      const result = await invokeNonPlanner(harness)
      markActualNonPlanner(harness)
      const actualIndex = timeline.indexOf('actual-prepare')
      outputs.push({ role, route: routeView(result), listProviders: fake.state.listProviders, listModels: fake.state.listModels.join('|'), prepareCalls: fake.state.prepareCalls.length, streamCalls: fake.state.streamCalls.length, resolverBeforeActual: timeline.indexOf('listModels:p-main') < actualIndex })
    }
    return outputs
  }, nonPlannerRoles.map((role) => ({ role, route: { provider: 'p-main', model: OTHER_MODEL, maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: 'p-main', prepareCalls: 0, streamCalls: 0, resolverBeforeActual: true }))],
  ['NP2 cross=false/缺失/非法、空/未命中/空目录/异常/无 llm 均回退主会话且不真实 probe', async () => {
    const cases = [
      { label: 'empty', otherAgentModel: '', catalog: [{ id: OTHER_MODEL }], crossProviderPlannerModel: false },
      { label: 'whitespace', otherAgentModel: '   ', catalog: [{ id: OTHER_MODEL }], crossProviderPlannerModel: false },
      { label: 'miss', catalog: [{ id: 'different-model' }], crossProviderPlannerModel: false },
      { label: 'empty-catalog', catalog: [], crossProviderPlannerModel: false },
      { label: 'catalog-error', catalog: 'reject', crossProviderPlannerModel: false },
      { label: 'no-llm', noLlm: true, crossProviderPlannerModel: false },
      { label: 'missing-switch', catalog: [{ id: OTHER_MODEL }] },
      { label: 'string-switch', catalog: [{ id: OTHER_MODEL }], crossProviderPlannerModel: 'true' },
      { label: 'number-switch', catalog: [{ id: OTHER_MODEL }], crossProviderPlannerModel: 1 },
      { label: 'null-switch', catalog: [{ id: OTHER_MODEL }], crossProviderPlannerModel: null },
    ]
    const outputs = []
    for (const item of cases) {
      const timeline = []
      const fakeBundle = item.noLlm ? null : makePlannerFake({ catalogs: { 'p-main': item.catalog } }, timeline)
      const harness = makeNonPlannerHarness({ role: 'executor', llm: fakeBundle === null ? undefined : fakeBundle.llm, timeline, otherAgentModel: item.otherAgentModel === undefined ? OTHER_MODEL : item.otherAgentModel, ...(item.crossProviderPlannerModel === undefined ? {} : { crossProviderPlannerModel: item.crossProviderPlannerModel }) })
      const result = await invokeNonPlanner(harness)
      markActualNonPlanner(harness)
      outputs.push({ label: item.label, route: routeView(result), listProviders: fakeBundle === null ? 0 : fakeBundle.state.listProviders, listModels: fakeBundle === null ? '' : fakeBundle.state.listModels.join('|'), prepareCalls: fakeBundle === null ? 0 : fakeBundle.state.prepareCalls.length, streamCalls: fakeBundle === null ? 0 : fakeBundle.state.streamCalls.length })
    }
    return outputs
  }, [
    { label: 'empty', route: { provider: 'p-main', model: 'main-model', maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: '', prepareCalls: 0, streamCalls: 0 },
    { label: 'whitespace', route: { provider: 'p-main', model: 'main-model', maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: '', prepareCalls: 0, streamCalls: 0 },
    { label: 'miss', route: { provider: 'p-main', model: 'main-model', maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: 'p-main', prepareCalls: 0, streamCalls: 0 },
    { label: 'empty-catalog', route: { provider: 'p-main', model: 'main-model', maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: 'p-main', prepareCalls: 0, streamCalls: 0 },
    { label: 'catalog-error', route: { provider: 'p-main', model: 'main-model', maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: 'p-main', prepareCalls: 0, streamCalls: 0 },
    { label: 'no-llm', route: { provider: 'p-main', model: 'main-model', maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: '', prepareCalls: 0, streamCalls: 0 },
    { label: 'missing-switch', route: { provider: 'p-main', model: OTHER_MODEL, maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: 'p-main', prepareCalls: 0, streamCalls: 0 },
    { label: 'string-switch', route: { provider: 'p-main', model: OTHER_MODEL, maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: 'p-main', prepareCalls: 0, streamCalls: 0 },
    { label: 'number-switch', route: { provider: 'p-main', model: OTHER_MODEL, maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: 'p-main', prepareCalls: 0, streamCalls: 0 },
    { label: 'null-switch', route: { provider: 'p-main', model: OTHER_MODEL, maxTokens: 512, reasoningEffort: 'low' }, listProviders: 0, listModels: 'p-main', prepareCalls: 0, streamCalls: 0 },
  ]],
  ['NP3 四角色对普通 A、切到 B 但请求头仍为 A、多层继承和外部覆盖都走正常选路', async () => {
    const results = []
    for (const [role, reviewerUsesPlannerModel] of [['planner', false], ['probe', false], ['executor', false], ['reviewer', false], ['reviewer', true]]) {
      const model = role === 'planner' || reviewerUsesPlannerModel ? 'planner-model' : OTHER_MODEL
      for (const input of ['stable', 'pending', 'nested', 'external']) {
        const historical = { provider: 'p-main', model: 'main-model', reasoningEffort: 'low', maxTokens: 4096 }
        const mainSelection = input === 'stable' ? historical : { provider: 'p-current', model: 'new-main-model', reasoningEffort: 'medium' }
        const direct = { provider: 'p-chosen', model: 'middle-model', reasoningEffort: 'low', maxTokens: 1024 }
        const providers = [{ id: mainSelection.provider, name: 'Alpha' }, { id: 'p-chosen', name: 'Zulu' }]
        const fake = makePlannerFake({ providers, catalogs: { [mainSelection.provider]: [{ id: model }], 'p-chosen': [{ id: model }] } }, [])
        const h = makeNonPlannerHarness({ role, reviewerUsesPlannerModel, llm: fake.llm, crossProviderPlannerModel: true, mainConfig: historical, mainSelection, plannerConfig: direct, parentSession: input === 'nested' ? 'planner-id' : 'main-id', plannerReasoningEffort: 'xhigh', otherAgentReasoningEffort: 'xhigh' })
        h.agent.options = input === 'external' ? { provider: 'p-external', model: 'external-model' } : input === 'nested' ? direct : mainSelection
        const result = await invokeNonPlanner(h)
        const expectedTokens = input !== 'nested' || role === 'probe' ? 4096 : 1024
        results.push(result.provider === 'p-chosen' && result.model === model && result.reasoningEffort === 'xhigh' && result.maxTokens === expectedTokens && h.agent.selectionState.value?.provider === 'p-chosen' && fake.state.listProviders === 1 && fake.state.prepareCalls[0]?.config.reasoningEffort === 'xhigh')
      }
    }
    return results
  }, Array(20).fill(true)],
  ['NP4 嵌套于 planner 的普通 child/probe 均以顶层主会话为 fallback，且 probe 不绕过 resolver', async () => {
    const outputs = []
    for (const role of ['executor', 'probe']) {
      const timeline = []
      const fake = makePlannerFake({ catalogs: { 'p-main': [{ id: OTHER_MODEL }] } }, timeline)
      const harness = makeNonPlannerHarness({ role, parentSession: 'planner-id', llm: fake.llm, timeline, crossProviderPlannerModel: false, mainConfig: { provider: 'p-main', model: 'main-model', maxTokens: 4096, reasoningEffort: 'high' }, plannerConfig: { provider: 'p-planner', model: 'planner-model', maxTokens: 1024, reasoningEffort: 'low' } })
      const result = await invokeNonPlanner(harness)
      markActualNonPlanner(harness)
      outputs.push({ role, route: routeView(result), listModels: fake.state.listModels.join('|'), prepareCalls: fake.state.prepareCalls.length, streamCalls: fake.state.streamCalls.length })
    }
    return outputs
  }, [
    { role: 'executor', route: { provider: 'p-main', model: OTHER_MODEL, maxTokens: 1024, reasoningEffort: 'high' }, listModels: 'p-main', prepareCalls: 0, streamCalls: 0 },
    { role: 'probe', route: { provider: 'p-main', model: OTHER_MODEL, maxTokens: 4096, reasoningEffort: 'high' }, listModels: 'p-main', prepareCalls: 0, streamCalls: 0 },
  ]],
  ['NP case 原样优先、精确候选皆失败时才复验唯一变体，实际请求使用准确 ID', async () => {
    const wanted = 'GPT-6.2-SOL'
    const providers = [{ id: 'p-alt', name: 'Alpha' }, { id: 'p-main', name: 'Main' }]
    const output = []
    for (const label of ['exact-ok', 'unique-after-fail', 'ambiguous-after-fail', 'single']) {
      const timeline = []
      const catalogs = { 'p-alt': [{ id: 'gpt-6.2-sol' }], 'p-main': label === 'single' ? [{ id: 'gpt-6.2-sol' }] : [{ id: wanted }] }
      if (label === 'unique-after-fail') catalogs['p-main'].push({ id: 'gpt-6.2-sol' })
      if (label === 'ambiguous-after-fail') catalogs['p-main'].push({ id: 'Gpt-6.2-Sol' })
      const fake = makePlannerFake({ providers, catalogs, behaviors: label === 'exact-ok' ? {} : { ['p-main/' + wanted]: { finish: 'error' } } }, timeline)
      const harness = makeNonPlannerHarness({ role: 'executor', timeline, llm: fake.llm, otherAgentModel: wanted, crossProviderPlannerModel: label !== 'single' })
      const request = await invokeNonPlanner(harness)
      output.push({ label, set: harness.config.otherAgentModel, actual: request.provider + '/' + request.model,
        probes: fake.state.prepareCalls.map(({ provider, model }) => provider + '/' + model), listed: fake.state.listModels,
        streamIdsMatch: fake.state.streamCalls.every((call) => plannerRequestShape(call)),
        beforeSecond: label !== 'unique-after-fail' || timeline.indexOf('probe-finish:p-main/' + wanted) < timeline.indexOf('probe-prepare:p-alt/gpt-6.2-sol') })
    }
    return output
  }, [
    { label: 'exact-ok', set: 'GPT-6.2-SOL', actual: 'p-main/GPT-6.2-SOL', probes: ['p-main/GPT-6.2-SOL'], listed: ['p-alt', 'p-main'], streamIdsMatch: true, beforeSecond: true },
    { label: 'unique-after-fail', set: 'GPT-6.2-SOL', actual: 'p-alt/gpt-6.2-sol', probes: ['p-main/GPT-6.2-SOL', 'p-alt/gpt-6.2-sol', 'p-main/gpt-6.2-sol'], listed: ['p-alt', 'p-main'], streamIdsMatch: true, beforeSecond: true },
    { label: 'ambiguous-after-fail', set: 'GPT-6.2-SOL', actual: 'p-main/main-model', probes: ['p-main/GPT-6.2-SOL'], listed: ['p-alt', 'p-main'], streamIdsMatch: true, beforeSecond: true },
    { label: 'single', set: 'GPT-6.2-SOL', actual: 'p-main/gpt-6.2-sol', probes: [], listed: ['p-main'], streamIdsMatch: true, beforeSecond: true },
  ]],
  ['NP5 cross=true 并发探针（上限 5）按优先级启动并选择通过者', async () => {
    const timeline = []
    const providers = [
      { id: 'p-z', name: 'Zeta' }, { id: 'p-a', name: 'Alpha' }, { id: 'p-main', name: 'Main' }, { id: 'deepseek-official', name: 'DeepSeek Official' },
    ]
    const catalogs = {}
    const behaviors = {}
    for (const provider of providers) { catalogs[provider.id] = [{ id: OTHER_MODEL }]; behaviors[provider.id + '/' + OTHER_MODEL] = { finish: 'stop' } }
    const fake = makePlannerFake({ providers, catalogs, behaviors }, timeline)
    const harness = makeNonPlannerHarness({ role: 'workflow-worker', llm: fake.llm, timeline, crossProviderPlannerModel: true })
    const result = await invokeNonPlanner(harness)
    markActualNonPlanner(harness)
    const winnerBeforeActual = timeline.indexOf('probe-finish:p-a/' + OTHER_MODEL) >= 0 && timeline.indexOf('probe-finish:p-a/' + OTHER_MODEL) < timeline.indexOf('actual-prepare')
    return { route: routeView(result), listProviders: fake.state.listProviders, listModels: fake.state.listModels.join('|'), prepareRoutes: fake.state.prepareCalls.map((call) => call.provider + '/' + call.model), streamCalls: fake.state.streamCalls.length, winnerBeforeActual }
  }, { route: { provider: 'p-a', model: OTHER_MODEL, maxTokens: 512, reasoningEffort: 'low' }, listProviders: 1, listModels: 'p-a|p-z|p-main|deepseek-official', prepareRoutes: ['p-a/other-model', 'p-z/other-model', 'p-main/other-model', 'deepseek-official/other-model'], streamCalls: 4, winnerBeforeActual: true }],
  ['NP6 cross=true 覆盖 list/prepare/stream/error/aborted/no-finish/timeout 与直接继承/缺源拒绝', async () => withControlledPlannerDeadline(async (active) => {
    const timeline = []
    const providers = [
      { id: 'p-list-reject', name: 'List Reject' }, { id: 'p-list-timeout', name: 'List Timeout' }, { id: 'p-prepare', name: 'Prepare' }, { id: 'p-stream', name: 'Stream' }, { id: 'p-error', name: 'Error' }, { id: 'p-aborted', name: 'Aborted' }, { id: 'p-none', name: 'No Finish' }, { id: 'p-timeout', name: 'Timeout' },
    ]
    const catalogs = {}
    for (const provider of providers) catalogs[provider.id] = [{ id: OTHER_MODEL }]
    catalogs['p-list-reject'] = 'reject'
    catalogs['p-list-timeout'] = 'timeout'
    const behaviors = {
      'p-prepare/other-model': { prepare: 'reject' },
      'p-stream/other-model': { stream: 'throw' },
      'p-error/other-model': { finish: 'error' },
      'p-aborted/other-model': { finish: 'aborted' },
      'p-none/other-model': { finish: 'none' },
      'p-timeout/other-model': { stream: 'timeout' },
    }
    const fake = makePlannerFake({ providers, catalogs, behaviors }, timeline)
    const harness = makeNonPlannerHarness({ role: 'ralph-worker', llm: fake.llm, timeline, crossProviderPlannerModel: true })
    const pending = invokeNonPlanner(harness)
    await expirePlannerDeadlines(active)
    const result = await pending
    markActualNonPlanner(harness)
    const actualIndex = timeline.indexOf('actual-prepare')
    const resolverIndexes = timeline.map((item, index) => item.startsWith('list') || item.startsWith('probe-') ? index : -1).filter((index) => index >= 0)

    const failureTimeline = []
    const failureFake = makePlannerFake({ providers: [] }, failureTimeline)
    const failureHarness = makeNonPlannerHarness({ role: 'reviewer', llm: failureFake.llm, timeline: failureTimeline, crossProviderPlannerModel: true, mainConfig: { provider: 'p-main' } })
    let failureMessage = ''
    try { await invokeNonPlanner(failureHarness) } catch (error) { failureMessage = String(error && error.message || error) }

    return {
      fallbackSuccess: { route: routeView(result), listProviders: fake.state.listProviders, listModels: fake.state.listModels.join('|'), prepareRoutes: fake.state.prepareCalls.map((call) => call.provider + '/' + call.model), streamRoutes: fake.state.streamCalls.map((call) => call.provider + '/' + call.model), timeoutAttempted: fake.state.listModels.includes('p-list-timeout') && fake.state.streamCalls.some((call) => call.provider === 'p-timeout'), timerClean: active.size === 0, allProbeBeforeActual: resolverIndexes.every((index) => index < actualIndex) },
      strictReject: { message: failureMessage, listProviders: failureFake.state.listProviders, listModels: failureFake.state.listModels.join('|'), prepareRoutes: failureFake.state.prepareCalls.map((call) => call.provider + '/' + call.model), actual: failureTimeline.filter((item) => item === 'actual-prepare' || item === 'actual-stream').length },
    }
  }), { fallbackSuccess: { route: { provider: 'p-main', model: 'main-model', maxTokens: 512, reasoningEffort: 'low' }, listProviders: 1, listModels: 'p-aborted|p-error|p-list-reject|p-list-timeout|p-none|p-prepare|p-stream|p-timeout', prepareRoutes: ['p-aborted/other-model', 'p-error/other-model', 'p-none/other-model', 'p-prepare/other-model', 'p-stream/other-model', 'p-timeout/other-model'], streamRoutes: ['p-aborted/other-model', 'p-error/other-model', 'p-none/other-model', 'p-stream/other-model', 'p-timeout/other-model'], timeoutAttempted: true, timerClean: true, allProbeBeforeActual: true }, strictReject: { message: NON_PLANNER_BLOCKED_REASON, listProviders: 0, listModels: '', prepareRoutes: [], actual: 0 } }],
  ['NP startup 同一 apply 只在新选路时读磁盘上的新超时', async () => {
    const root = makeWTemp('np-timeout-hot')
    const file = join(root, 'cordis.patch.yml')
    const { DEFAULT_SETTINGS } = await import('../../lib/preset-defaults.generated.js')
    const config = { ...DEFAULT_SETTINGS, plannerModel: 'planner-model', crossProviderPlannerModel: true }
    const save = () => writeFileSync(file, JSON.stringify([{ id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config }]), 'utf8')
    const original = process.env.DSH_EXTRA_PLAN_CONFIG_PATH
    const set = globalThis.setTimeout
    const timers = []
    let nextSelection
    try {
      process.env.DSH_EXTRA_PLAN_CONFIG_PATH = file
      save()
      globalThis.setTimeout = (fn, ms, ...args) => {
        if (ms === 3000 || ms === 7000) timers.push(ms)
        return set(fn, ms, ...args)
      }
      const fake = makePlannerFake({ providers: [{ id: 'p-target' }], catalogs: { 'p-target': [{ id: 'planner-model' }] } }, [])
      const h = makePlannerHarness({ llm: fake.llm, crossProviderPlannerModel: true })
      h.agent.session.header.cwd = root
      const first = await invokePlanner(h, plannerSignal())
      const initial = timers.slice()
      config.modelProbeTimeoutSeconds = 7
      save()
      await fireAgentCreated(h, h.agent, plannerSignal())
      await requestPlanner(h, plannerSignal())
      const reused = timers.slice()
      const child = {
        ...h.agent,
        session: { ...h.agent.session, header: { ...h.agent.session.header, id: 'planner-id-next' } },
        model: { select(value) { nextSelection = value } },
      }
      await fireAgentCreated(h, child, plannerSignal())
      const evidence = { first: first.model, initial, reused, newTimers: timers.slice(initial.length), next: nextSelection?.model, prepares: fake.state.prepareCalls.length }
      console.log('MARKER NP hot timeout ' + JSON.stringify(evidence))
      return evidence
    } finally {
      globalThis.setTimeout = set
      if (original === undefined) delete process.env.DSH_EXTRA_PLAN_CONFIG_PATH
      else process.env.DSH_EXTRA_PLAN_CONFIG_PATH = original
    }
  }, { first: 'planner-model', initial: [3000, 3000], reused: [3000, 3000], newTimers: [7000, 7000], next: 'planner-model', prepares: 2 }],
  ['NP startup 候选按 xhigh 验证，全败回退至主会话档位，续聊与恢复不重新选路', async () => {
    const fake = makePlannerFake({ providers: [{ id: 'p-target' }], catalogs: { 'p-target': [{ id: 'planner-model' }] }, behaviors: { 'p-target': { rejectEffort: 'xhigh' } } }, [])
    const parentConfig = { provider: 'p-parent', model: 'parent-model', maxTokens: 512, reasoningEffort: 'high' }
    const harness = makePlannerHarness({ llm: fake.llm, parentConfig, crossProviderPlannerModel: true })
    harness.agent.options = { reasoningEffort: 'xhigh' }
    const first = await invokePlanner(harness, plannerSignal())
    const checksAfterStartup = fake.state.prepareCalls.length
    parentConfig.reasoningEffort = 'low'
    const continued = await requestPlanner(harness, plannerSignal())
    const checksAfterContinuation = fake.state.prepareCalls.length
    const cold = makePlannerHarness({ llm: fake.llm, parentConfig, crossProviderPlannerModel: true })
    cold.agent.session.header.id = harness.agent.session.header.id
    cold.selectionState.value = { provider: first.provider, model: first.model, reasoningEffort: first.reasoningEffort }
    cold.agent.session.requestHeader = () => ({ config: first })
    await fireAgentCreated(cold, cold.agent, plannerSignal(), 'resume')
    const restored = await requestPlanner(cold, plannerSignal())
    const newChild = makePlannerHarness({ llm: fake.llm, parentConfig, crossProviderPlannerModel: true })
    newChild.agent.options = { reasoningEffort: 'high' }
    const newRoute = await invokePlanner(newChild, plannerSignal())
    return { first: routeView(first), continued: routeView(continued), restored: routeView(restored), newRoute: routeView(newRoute), checksAfterStartup, checksAfterContinuation,
      attempts: fake.state.prepareCalls.map(({ config }) => [config.provider, config.model, config.reasoningEffort, config.maxTokens]) }
  }, { first: { provider: 'p-parent', model: 'parent-model', maxTokens: 512, reasoningEffort: 'high' },
    continued: { provider: 'p-parent', model: 'parent-model', maxTokens: 512, reasoningEffort: 'high' },
    restored: { provider: 'p-parent', model: 'parent-model', maxTokens: 512, reasoningEffort: 'high' },
    newRoute: { provider: 'p-target', model: 'planner-model', maxTokens: 512, reasoningEffort: 'high' }, checksAfterStartup: 1, checksAfterContinuation: 1,
    attempts: [['p-target', 'planner-model', 'xhigh', 1], ['p-target', 'planner-model', 'high', 1]] }],
  ['NP startup 目标拒绝且缺父路由时不发正式请求，恢复已记录失败也不重试', async () => {
    const fake = makePlannerFake({ providers: [{ id: 'p-target' }], catalogs: { 'p-target': [{ id: 'planner-model' }] }, behaviors: { 'p-target': { rejectEffort: 'xhigh' } } }, [])
    const parentConfig = { provider: 'p-parent', reasoningEffort: 'xhigh' }
    const harness = makePlannerHarness({ llm: fake.llm, parentConfig, crossProviderPlannerModel: true })
    let startupError
    try { await invokePlanner(harness, plannerSignal()); markActualPlanner(harness) } catch (error) { startupError = error.message }
    const restored = makePlannerHarness({ llm: fake.llm, parentConfig, crossProviderPlannerModel: true })
    restored.agent.session.snapshotEvents = () => [{ type: 'turn/end', data: { reason: { kind: 'error', error: { message: PLANNER_BLOCKED_REASON } } } }]
    await fireAgentCreated(restored, restored.agent, plannerSignal(), 'resume')
    let resumeError
    try { await requestPlanner(restored, plannerSignal()); markActualPlanner(restored) } catch (error) { resumeError = error.message }
    return { startupError, resumeError, probes: fake.state.prepareCalls.length, actual: harness.timeline.concat(restored.timeline).filter(x => x === 'actual-prepare').length }
  }, { startupError: PLANNER_BLOCKED_REASON, resumeError: PLANNER_BLOCKED_REASON, probes: 1, actual: 0 }],
  ['NP8 并发启动只选一次，同一子代理续请求只使用启动结果', async () => {
    const timeline = []
    const fake = makePlannerFake({ providers: [{ id: 'p-a', name: 'Alpha' }], catalogs: { 'p-a': [{ id: OTHER_MODEL }] }, behaviors: { ['p-a/' + OTHER_MODEL]: { finish: 'stop' } } }, timeline)
    const harness = makeNonPlannerHarness({ role: 'executor', llm: fake.llm, timeline, crossProviderPlannerModel: true })
    const pair = await Promise.all([invokeNonPlanner(harness), invokeNonPlanner(harness)])
    const third = await invokeNonPlanner(harness)
    const plannerTimeline = []
    const plannerFake = makePlannerFake({ providers: [{ id: 'p-other', name: 'Other' }, { id: 'p-parent', name: 'Parent' }], catalogs: { 'p-other': [{ id: 'planner-model' }], 'p-parent': [{ id: 'planner-model' }] }, behaviors: { 'p-other/planner-model': { finish: 'stop' }, 'p-parent/planner-model': { finish: 'stop' } } }, plannerTimeline)
    const plannerHarness = makePlannerHarness({ llm: plannerFake.llm, timeline: plannerTimeline, plannerModel: 'planner-model', otherAgentModel: OTHER_MODEL, crossProviderPlannerModel: true })
    const plannerResult = await invokePlanner(plannerHarness, plannerSignal())
    return { nonPlannerRoutes: pair.concat([third]).map(routeView), providers: fake.state.listProviders, listModels: fake.state.listModels.join('|'), prepareCalls: fake.state.prepareCalls.length, streams: fake.state.streamCalls.length, plannerRoute: routeView(plannerResult), plannerListProviders: plannerFake.state.listProviders, plannerModels: plannerFake.state.listModels.join('|') }
  }, { nonPlannerRoutes: [{ provider: 'p-a', model: OTHER_MODEL, maxTokens: 512, reasoningEffort: 'low' }, { provider: 'p-a', model: OTHER_MODEL, maxTokens: 512, reasoningEffort: 'low' }, { provider: 'p-a', model: OTHER_MODEL, maxTokens: 512, reasoningEffort: 'low' }], providers: 1, listModels: 'p-a', prepareCalls: 1, streams: 1, plannerRoute: { provider: 'p-other', model: 'planner-model', maxTokens: 512, reasoningEffort: 'low' }, plannerListProviders: 1, plannerModels: 'p-other|p-parent' }],
  ['NP10 cross=true 空 otherAgentModel 零探针短路仅取主会话 fallback，成功桩与失败桩均不枚举 provider', async () => {
    const run = async (finish) => {
      const timeline = []
      const fake = makePlannerFake({ providers: [{ id: 'p-a', name: 'A' }], catalogs: {}, behaviors: { 'p-main/main-model': { finish } } }, timeline)
      const harness = makeNonPlannerHarness({ role: 'probe', llm: fake.llm, timeline, crossProviderPlannerModel: true, otherAgentModel: '' })
      let result = null
      let message = ''
      try { result = await invokeNonPlanner(harness) } catch (error) { message = String(error && error.message || error) }
      return { route: routeView(result), message, listProviders: fake.state.listProviders, listModels: fake.state.listModels.length, prepareCalls: fake.state.prepareCalls.length, streamCalls: fake.state.streamCalls.length }
    }
    return { success: await run('stop'), failure: await run('error') }
  }, { success: { route: { provider: 'p-main', model: 'main-model', maxTokens: 512, reasoningEffort: 'low' }, message: '', listProviders: 0, listModels: 0, prepareCalls: 0, streamCalls: 0 }, failure: { route: { provider: 'p-main', model: 'main-model', maxTokens: 512, reasoningEffort: 'low' }, message: '', listProviders: 0, listModels: 0, prepareCalls: 0, streamCalls: 0 } }],
  ['NP11 非 planner 外部 turn abort 原样传播且不触发 provider/listModels', async () => {
    const timeline = []
    const fake = makePlannerFake({ providers: [{ id: 'p-a', name: 'A' }], catalogs: { 'p-a': [{ id: OTHER_MODEL }] } }, timeline)
    const harness = makeNonPlannerHarness({ role: 'executor', llm: fake.llm, timeline, crossProviderPlannerModel: true })
    const controller = new AbortController()
    controller.abort(new Error('caller-aborted'))
    let message = ''
    try { await invokeNonPlanner(harness, undefined, undefined, controller.signal) } catch (error) { message = String(error && error.message || error) }
    return { message, listProviders: fake.state.listProviders, listModels: fake.state.listModels.length, prepareCalls: fake.state.prepareCalls.length }
  }, { message: 'caller-aborted', listProviders: 0, listModels: 0, prepareCalls: 0 }],
  ['NP12 上溯链断裂时不伪造顶层选择，由宿主保留路由', async () => {
    const harness = makeNonPlannerHarness({
      role: 'probe',
      parentSession: 'planner-id',
      plannerConfig: { provider: 'p-pro', model: 'deepseek-v4-pro', maxTokens: 16384 },
      mainConfig: { provider: 'p-main', model: 'main-model', maxTokens: 8192, reasoningEffort: 'high' },
    })
    harness.registry.delete('main-id')
    const out = await invokeNonPlanner(harness)
    return { provider: out.provider, model: out.model, maxTokens: out.maxTokens, selected: harness.agent.model.current() !== undefined }
  }, { provider: 'p-pro', model: 'deepseek-v4-pro', maxTokens: 16384, selected: false }],
  ['NP13 两模式和四角色沿十二层完整父链，继承顶层当前组合和默认档', async () => {
    const results = []
    for (const role of ['planner', 'executor', 'probe', 'reviewer']) {
      for (const crossProviderPlannerModel of [false, true]) {
        for (const mode of ['high', 'default', 'broken', 'self-loop', 'loop', 'missing-parent']) {
          const fake = makePlannerFake({ providers: [{ id: 'never' }] }, [])
          const mainSelection = { provider: 'p-current', model: 'pending-model', ...(mode === 'high' ? { reasoningEffort: 'high' } : {}) }
          const h = makeNonPlannerHarness({ role, reviewerUsesPlannerModel: true, llm: fake.llm, crossProviderPlannerModel, otherAgentModel: '', plannerModel: '', mainSelection })
          h.agent.session.header.parentSession = 'chain-0'
          h.agent.options = { provider: 'p-middle', model: 'mid', reasoningEffort: 'xhigh' }
          for (let i = 0; i < 12; i += 1) {
            const id = 'chain-' + i
            const parentSession = i === 11 ? 'main-id' : 'chain-' + (i + 1)
            h.registry.set(id, { session: { header: { id, parentSession, origin: 'subagent' } }, options: h.agent.options })
          }
          if (mode === 'broken') h.registry.delete('chain-4')
          if (mode === 'self-loop') h.registry.get('chain-1').session.header.parentSession = 'chain-1'
          if (mode === 'loop') h.registry.get('chain-2').session.header.parentSession = 'chain-1'
          if (mode === 'missing-parent') delete h.registry.get('chain-2').session.header.parentSession
          await fireAgentCreated(h, h.agent, plannerSignal())
          const selection = h.agent.selectionState.value
          const expected = mode === 'high' || mode === 'default'
          results.push(fake.state.listProviders === 0 && fake.state.listModels.length === 0 && (expected ? selection?.provider === 'p-current' && selection.model === 'pending-model' && selection.reasoningEffort === (mode === 'high' ? 'high' : undefined) : selection === undefined))
        }
      }
    }
    return results
  }, Array(48).fill(true)],
  ['NP14 逐项补空、组合预检和成对回退：缺模型、拒档、无档位及 pending', async () => {
    const combinations = [
      ['valid', OTHER_MODEL, 'high', 'low', true, false],
      ['miss', OTHER_MODEL, 'high', 'low', false, false],
      ['reject', OTHER_MODEL, 'high', 'low', true, true],
      ['unset', OTHER_MODEL, 'high', undefined, true, true],
      ['effort-only', '', 'high', 'low', false, false],
      ['effort-only-rejected', '', 'high', 'low', false, true],
      ['model-only', OTHER_MODEL, '', 'low', true, false],
      ['model-only-default', OTHER_MODEL, '', undefined, true, false],
      ['pending', '', '', undefined, false, false],
      ['pending-stale-header', OTHER_MODEL, 'high', 'low', true, false],
    ]
    const rows = []
    for (const [label, otherAgentModel, otherAgentReasoningEffort, mainEffort, listed, rejected] of combinations) {
      const fake = makePlannerFake({ catalogs: { 'p-main': listed ? [{ id: OTHER_MODEL }] : [{ id: 'main-model' }] }, behaviors: { 'p-main': { rejectEffort: rejected ? 'high' : undefined, resolvedConfig: label === 'model-only-default' ? { reasoningEffort: 'adapter-default' } : undefined } } }, [])
      const h = makeNonPlannerHarness({ otherAgentModel, otherAgentReasoningEffort, llm: fake.llm, crossProviderPlannerModel: false, mainConfig: { provider: 'p-main', model: 'main-model', reasoningEffort: mainEffort } })
      if (label === 'pending') { h.main.model = { current: () => ({ provider: 'p-main', model: 'pending-model' }) }; delete h.main.session.requestHeader }
      if (label === 'pending-stale-header') { h.main.model = { current: () => ({ provider: 'p-main', model: 'pending-model' }) }; h.agent.options = { provider: 'p-main', model: 'pending-model' } }
      await fireAgentCreated(h, h.agent, plannerSignal())
      const out = h.agent.model.current()
      rows.push([label, out.model, Object.hasOwn(out, 'reasoningEffort'), out.reasoningEffort ?? null, fake.state.preflightCalls.map(c => [c.model, c.reasoningEffort ?? null]), fake.state.listProviders + fake.state.prepareCalls.length + fake.state.streamCalls.length])
    }
    return rows
  }, [
    ['valid', OTHER_MODEL, true, 'high', [[OTHER_MODEL, 'high']], 0],
    ['miss', 'main-model', true, 'low', [], 0],
    ['reject', 'main-model', true, 'low', [[OTHER_MODEL, 'high']], 0],
    ['unset', 'main-model', false, null, [[OTHER_MODEL, 'high']], 0],
    ['effort-only', 'main-model', true, 'high', [['main-model', 'high']], 0],
    ['effort-only-rejected', 'main-model', true, 'low', [['main-model', 'high']], 0],
    ['model-only', OTHER_MODEL, true, 'low', [[OTHER_MODEL, 'low']], 0],
    ['model-only-default', OTHER_MODEL, false, null, [[OTHER_MODEL, null]], 0],
    ['pending', 'pending-model', false, null, [], 0],
    ['pending-stale-header', OTHER_MODEL, true, 'high', [[OTHER_MODEL, 'high']], 0],
  ]],
  ['NP15 单 provider 预检超时整组回主；父取消原样传播且不选择', async () => {
    const builds = (behavior) => {
      const fake = makePlannerFake({ catalogs: { 'p-parent': plannerModelCatalog }, behaviors: { 'p-parent': behavior } }, [])
      const h = makePlannerHarness({ llm: fake.llm, crossProviderPlannerModel: false, plannerReasoningEffort: 'high' })
      return { fake, h }
    }
    const timeout = await withControlledPlannerDeadline(async (active) => {
      const { fake, h } = builds({ preflight: 'timeout' })
      const pending = fireAgentCreated(h, h.agent, plannerSignal())
      await expirePlannerDeadlines(active)
      await pending
      return [h.selectionState.value, active.size, fake.state.prepareCalls.length]
    })
    const gate = deferredPlanner()
    const { fake, h } = builds({ preflightGate: gate })
    const entered = deferredPlanner()
    const preflight = fake.llm.resolveCallConfig
    fake.llm.resolveCallConfig = (...args) => { entered.resolve(); return preflight(...args) }
    const owner = new AbortController()
    const reason = new Error('single provider caller cancelled')
    const pending = fireAgentCreated(h, h.agent, owner.signal).catch(e => e)
    await entered.promise
    owner.abort(reason)
    gate.resolve()
    return { timeout, sameError: await pending === reason, selected: h.selectionState.value !== undefined }
  }, { timeout: [{ provider: 'p-parent', model: 'parent-model', reasoningEffort: 'low' }, 0, 0], sameError: true, selected: false }],
]
for (const [name, fn, expected] of NON_PLANNER) check(name, await fn(), expected)

// ── AS 系列:pre-execute 整链（mock ctx 走插件 apply；harness 模式同 step-04 L92-106/L140-144） ──
function makeAskHarness() {
  const listeners = {}
  const ctx = {
    get: () => undefined,
    on: (name, fn) => {
      if (listeners[name] === undefined) listeners[name] = []
      listeners[name].push(fn)
    },
    provide: (name, value) => { ctx[name] = value },
  }
  applyPlugin(ctx, { anchoredBootstrap: false })
  return listeners
}
const askHarness = makeAskHarness()
const askMainAgent = {
  session: { header: { id: 'main-1', cwd: 'C:/work' }, snapshotEvents: () => [] },
  options: {},
  ctx: undefined,
}
function askPreExecute(name, argumentsObj, events = [], agent = askMainAgent) {
  const entry = askHarness['tools/pre-execute']
  if (entry === undefined || entry.length === 0) throw new Error('pre-execute 监听器未注册')
  const scoped = { ...agent, session: { ...agent.session, snapshotEvents: () => events } }
  const result = entry[0]({ agent: scoped, name, arguments: argumentsObj }, () => ({ kind: 'allow' }))
  if (result === null || result === undefined || typeof result !== 'object') throw new Error('pre-execute 返回值形状非法（name=' + name + '，实际=' + String(result) + '）')
  return result
}
// 子代理夹具：header.origin=subagent 即命中原始子代理判定（闸门与用户提问只属主会话）。
const askChildAgent = {
  session: { header: { id: 'child-1', cwd: 'C:/work', origin: 'subagent' }, snapshotEvents: () => [] },
  options: {},
  ctx: undefined,
}
const askRouteOkEvents = gateEvents('aa1', routePayload('main'))
const askPurposeOkEvents = [um(), ...gateEvents('aa1', routePayload('plan')), ...gateEvents('aa2', purposePayload('refine'))]
const AS = [
  ['AS1 main 发 ask_user_question（第二问带非空 options）→ allow（选项结构校验已退场）', (() => { const r = askPreExecute('ask_user_question', { questions: [{ id: 'q1', options: [{ label: '任意A' }, { label: '任意B' }] }, { id: 'q2', question: '补充', options: [{ label: '无' }] }] }); return r.kind === 'allow' })(), true],
  ['AS2 main 发 ask_user_question（无 options）→ allow', (() => { const r = askPreExecute('ask_user_question', { questions: [{ id: 'q1', question: '纯文本问题' }] }); return r.kind === 'allow' })(), true],
  ['AS3 main 调 extra_plan_gate(gate=route) route=none → allow（选项由插件生成，无前置条件）', (() => { const r = askPreExecute('extra_plan_gate', { gate: 'route' }, []); return r.kind === 'allow' })(), true],
  ['AS4 main 调 extra_plan_gate(gate=purpose) route=main → pre-execute 仍 allow（purpose 前置守卫在工具 execute 内）', (() => { const r = askPreExecute('extra_plan_gate', { gate: 'purpose' }, askRouteOkEvents); return r.kind === 'allow' })(), true],
  ['AS5 main 调 extra_plan_gate(gate=clarify) route=plan 已答目的 → allow', (() => { const r = askPreExecute('extra_plan_gate', { gate: 'clarify' }, askPurposeOkEvents); return r.kind === 'allow' })(), true],
  ['AS6 cordis_inspect 路由未确认 → allow', (() => { const r = askPreExecute('cordis_inspect', {}); return r.kind === 'allow' })(), true],
  ['AS7 子代理调 ask_user_question → deny（只属主会话）', (() => { const r = askPreExecute('ask_user_question', { questions: [{ id: 'q1', question: '纯文本问题' }] }, [], askChildAgent); return r.kind === 'deny' })(), true],
  ['AS8 子代理调 extra_plan_gate → deny（只属主会话）', (() => { const r = askPreExecute('extra_plan_gate', { gate: 'route' }, [], askChildAgent); return r.kind === 'deny' })(), true],
  ['AS9 子代理硬拒文案说明闸门与用户提问归属', (() => { const r = askPreExecute('extra_plan_gate', { gate: 'route' }, [], askChildAgent); return typeof r.reason === 'string' && r.reason.includes('只属于主会话') })(), true],
]
for (const [name, got, expected] of AS) check(name, got, expected)

// AS4b-d（2d）：purpose 前置守卫在工具 execute 内，直接执行工具定义验证三情形；双向断言防失明。
{
  const { defineGateTool } = await import('../../lib/extra-plan-gate-tool.js')
  const purposeAskMock = async ({ questions }) => ({ answers: [{ id: questions[0].id, selected: [gateRuntime.words.purposeRefine] }] })
  let askCalls = 0
  const mainStateTool = defineGateTool({}, { gateRuntime, ask: async () => { askCalls += 1; return { answers: [] } }, getState: () => ({ route: 'main', purpose: 'none', clarified: false }) })
  const guarded = await mainStateTool.execute({ gate: 'purpose' }, { agent: {}, signal: undefined })
  checkTrue('AS4b route=main 调 gate=purpose → 工具层返回 skipped（reason=route-not-plan）且不调用 ask', guarded !== null && typeof guarded === 'object' && guarded.outcome === 'skipped' && guarded.purpose === null && guarded.purposeLabel === null && guarded.reason === 'route-not-plan' && askCalls === 0)
  const planStateTool = defineGateTool({}, { gateRuntime, ask: purposeAskMock, getState: () => ({ route: 'plan', purpose: 'refine', clarified: true }) })
  const answered = await planStateTool.execute({ gate: 'purpose' }, { agent: {}, signal: undefined })
  checkTrue('AS4c route=plan 调 gate=purpose → 正常弹卡并返回 answered/refine', answered !== null && typeof answered === 'object' && answered.outcome === 'answered' && answered.purpose === 'refine' && answered.purposeLabel === gateRuntime.words.purposeRefine)
  const noStateTool = defineGateTool({}, { gateRuntime, ask: purposeAskMock })
  const unavailable = await noStateTool.execute({ gate: 'purpose' }, { agent: {}, signal: undefined })
  checkTrue('AS4d 未注入 getState 调 gate=purpose → skipped（reason=state-unavailable）且不弹卡', unavailable !== null && typeof unavailable === 'object' && unavailable.outcome === 'skipped' && unavailable.reason === 'state-unavailable')
  // AS4e-AS4g（094e6b9 实机崩溃回归）：render 曾返回裸字符串，宿主 spill-policy 的 post-execute 与 PTC
  // 提交都对 content 调 .some → TypeError；而状态机只解析首个 text 块 JSON，摘要同样会让三锚点停在原地。
  const parseGateBlock = (blocks) => {
    if (!Array.isArray(blocks) || blocks.length !== 1) return null
    const block = blocks[0]
    if (block === null || typeof block !== 'object' || block.type !== 'text' || typeof block.text !== 'string') return null
    try { return JSON.parse(block.text) } catch { return null }
  }
  const skippedRender = mainStateTool.output.render({ gate: 'purpose' }, guarded)
  const answeredRender = planStateTool.output.render({ gate: 'purpose' }, answered)
  const skippedParsed = parseGateBlock(skippedRender)
  const answeredParsed = parseGateBlock(answeredRender)
  checkTrue('AS4e render 返回恰一个 text ContentBlock（宿主按数组消费 content，裸字符串会崩 spill-policy/PTC）', Array.isArray(skippedRender) && skippedRender.length === 1 && skippedRender[0].type === 'text' && typeof skippedRender[0].text === 'string')
  checkTrue('AS4f render 正文是返回值整体 JSON（deriveFlowState 只解析首块，skipped 的 gate/outcome/reason 全部保真）', skippedParsed !== null && skippedParsed.gate === 'purpose' && skippedParsed.outcome === 'skipped' && skippedParsed.reason === 'route-not-plan')
  checkTrue('AS4g render JSON 保留用户选项字段（purpose/purposeLabel），原生模式模型据此判断选择', answeredParsed !== null && answeredParsed.outcome === 'answered' && answeredParsed.purpose === 'refine' && answeredParsed.purposeLabel === gateRuntime.words.purposeRefine)
}

// AS4h-AS4n（recommended 参数）：推荐只给对应选项的展示 label 追加推荐后缀，选项顺序、描述与词值一律不动；
// 非法值或跨组词不弹卡，直接以 channel-error/INVALID_RECOMMENDED 返回。期望值全部从 gateRuntime.words 派生。
{
  const { defineGateTool } = await import('../../lib/extra-plan-gate-tool.js')
  // 推荐后缀是宿主展示约定（宿主据此渲染「推荐」徽标），不是闸门词：闸门词仍然只从 gateRuntime.words 派生。
  const recommendSuffix = '（推荐）'
  const routeWords = [gateRuntime.words.routeMain, gateRuntime.words.routeExecutor, gateRuntime.words.routePlan, gateRuntime.words.routeDisagree]
  const purposeWords = [gateRuntime.words.purposeRefine, gateRuntime.words.purposeRedo]
  // 捕获型 ask：把宿主收到的 request.questions 存到外层 capture，并累计调用次数（断言「未弹卡」靠计数）。
  const captureAsk = (answers) => {
    const capture = { ask: null, calls: 0, questions: null }
    capture.ask = async (request) => {
      capture.calls += 1
      capture.questions = request.questions
      return { answers: request.questions.map((question, index) => ({ selected: answers[index]?.selected ?? [], id: question.id })) }
    }
    return capture
  }
  // 取第一问的选项 label 序列（形状不符返回 null，让断言直接判假而不是抛错）。
  const labelsOf = (capture) => {
    if (!Array.isArray(capture.questions) || capture.questions.length === 0) return null
    const first = capture.questions[0] !== null && typeof capture.questions[0] === 'object' ? capture.questions[0].options : null
    if (!Array.isArray(first)) return null
    return first.map((option) => option !== null && typeof option === 'object' ? option.label : undefined)
  }
  // 只允许第 index 项多出推荐后缀，其余项与词值逐字相等（顺序由下标同一性与 words 对齐表达）。
  const withSuffixAt = (labels, index, words) => Array.isArray(labels) && labels.length === words.length && labels.every((label, i) => label === (i === index ? words[i] + recommendSuffix : words[i]))
  const plainWords = (labels, words) => Array.isArray(labels) && labels.length === words.length && labels.every((label, i) => label === words[i])
  const anySuffix = (labels) => Array.isArray(labels) && labels.some((label) => typeof label === 'string' && label.endsWith(recommendSuffix))

  const hCapture = captureAsk([{ id: 'q1', selected: [gateRuntime.words.routeExecutor] }])
  const hTool = defineGateTool({}, { gateRuntime, ask: hCapture.ask })
  const hResult = await hTool.execute({ gate: 'route', recommended: gateRuntime.words.routeExecutor }, { agent: {}, signal: undefined })
  checkTrue('AS4h route 传非首项推荐词 → 传给 ask 的四项顺序与词值不变，仅第 2 项 label 带推荐后缀、第 1/3/4 项不带', withSuffixAt(labelsOf(hCapture), 1, routeWords) && hResult !== null && typeof hResult === 'object' && hResult.outcome === 'answered')

  const iCapture = captureAsk([{ id: 'q1', selected: [gateRuntime.words.routeMain] }])
  const iTool = defineGateTool({}, { gateRuntime, ask: iCapture.ask })
  const iResult = await iTool.execute({ gate: 'route', recommended: gateRuntime.words.routeMain }, { agent: {}, signal: undefined })
  checkTrue('AS4i route 传首项推荐词 → 第 1 项 label 带推荐后缀、其余三项逐字不变', withSuffixAt(labelsOf(iCapture), 0, routeWords) && iResult !== null && typeof iResult === 'object' && iResult.outcome === 'answered')

  const jCapture = captureAsk([{ id: 'q1', selected: [gateRuntime.words.routeMain] }])
  const jTool = defineGateTool({}, { gateRuntime, ask: jCapture.ask })
  const jResult = await jTool.execute({ gate: 'route', recommended: gateRuntime.words.purposeRefine }, { agent: {}, signal: undefined })
  const jMessage = jResult !== null && typeof jResult === 'object' && jResult.error !== null && typeof jResult.error === 'object' && typeof jResult.error.message === 'string' ? jResult.error.message : ''
  checkTrue('AS4j route 传跨组词（purpose 词）→ channel-error/INVALID_RECOMMENDED，message 含全部四个路线词且 ask 调用计数为 0', jResult !== null && typeof jResult === 'object' && jResult.outcome === 'channel-error' && jResult.error !== null && typeof jResult.error === 'object' && jResult.error.code === 'INVALID_RECOMMENDED' && routeWords.every((word) => jMessage.includes(word)) && jCapture.calls === 0)

  const kCapture = captureAsk([{ id: 'q1', selected: [gateRuntime.words.routeMain] }])
  const kTool = defineGateTool({}, { gateRuntime, ask: kCapture.ask })
  const kResult = await kTool.execute({ gate: 'route', recommended: 'bogus' }, { agent: {}, signal: undefined })
  const kMessage = kResult !== null && typeof kResult === 'object' && kResult.error !== null && typeof kResult.error === 'object' && typeof kResult.error.message === 'string' ? kResult.error.message : ''
  checkTrue('AS4k route 传任意非法值 → 与跨组词同判据（channel-error/INVALID_RECOMMENDED、message 含四词、ask 未调用）', kResult !== null && typeof kResult === 'object' && kResult.outcome === 'channel-error' && kResult.error !== null && typeof kResult.error === 'object' && kResult.error.code === 'INVALID_RECOMMENDED' && routeWords.every((word) => kMessage.includes(word)) && kCapture.calls === 0)

  const lCapture = captureAsk([{ id: 'q1', selected: [gateRuntime.words.purposeRedo] }])
  const lTool = defineGateTool({}, { gateRuntime, ask: lCapture.ask, getState: () => ({ route: 'plan', purpose: 'none', clarified: false }) })
  const lResult = await lTool.execute({ gate: 'purpose', recommended: gateRuntime.words.purposeRedo }, { agent: {}, signal: undefined })
  checkTrue('AS4l purpose 传第二项目的词（route=plan）→ 第 2 项 label 带推荐后缀、第 1 项不带', withSuffixAt(labelsOf(lCapture), 1, purposeWords) && lResult !== null && typeof lResult === 'object' && lResult.outcome === 'answered')

  const mCapture = captureAsk([{ id: 'q1', selected: [gateRuntime.words.routeMain + recommendSuffix] }])
  const mTool = defineGateTool({}, { gateRuntime, ask: mCapture.ask })
  const mResult = await mTool.execute({ gate: 'route', recommended: gateRuntime.words.routeMain }, { agent: {}, signal: undefined })
  checkTrue('AS4m 宿主回传 selected 为带推荐后缀的原 label → route 仍落 main、routeLabel 恰为纯词值 routeMain', mResult !== null && typeof mResult === 'object' && mResult.outcome === 'answered' && mResult.route === 'main' && mResult.routeLabel === gateRuntime.words.routeMain)

  const nCapture = captureAsk([{ id: 'q1', selected: [gateRuntime.words.routeMain] }])
  const nTool = defineGateTool({}, { gateRuntime, ask: nCapture.ask })
  const nOmitted = await nTool.execute({ gate: 'route' }, { agent: {}, signal: undefined })
  const nOmittedLabels = labelsOf(nCapture)
  const nEmpty = await nTool.execute({ gate: 'route', recommended: '' }, { agent: {}, signal: undefined })
  const nEmptyLabels = labelsOf(nCapture)
  checkTrue('AS4n 不传或传空串 recommended → 四项 label 与既有词值逐字相等且均不带推荐后缀', plainWords(nOmittedLabels, routeWords) && plainWords(nEmptyLabels, routeWords) && !anySuffix(nOmittedLabels) && !anySuffix(nEmptyLabels) && nCapture.calls === 2 && nOmitted !== null && typeof nOmitted === 'object' && nOmitted.outcome === 'answered' && nEmpty !== null && typeof nEmpty === 'object' && nEmpty.outcome === 'answered')
}

// AS4o：答复顺序由宿主决定，工具按请求问题 ID 对齐。
{
  const { defineGateTool } = await import('../../lib/extra-plan-gate-tool.js')
  const prior = { route: 'plan', purpose: 'refine', clarified: true }
  const runReply = async (gate, selected, mode = '') => defineGateTool({}, {
    gateRuntime,
    getState: () => prior,
    ask: async ({ questions }) => {
      if (mode === 'cancel') throw Object.assign(new Error('fixture cancelled'), { code: 'ASK_CANCELLED' })
      return { answers: questions.map((question, index) => ({ id: question.id, selected: index === 0 ? selected : [], custom: index === 0 ? '路线文本' : '备注文本' })).reverse() }
    },
  }).execute({ gate }, { agent: {} })
  const reversed = await runReply('route', [gateRuntime.words.routePlan])
  checkTrue('AS4o 路线与备注答复反序仍保留各自选项和自由文本', reversed.outcome === 'answered' && reversed.route === 'plan' && reversed.choiceNote === '路线文本' && reversed.note === '备注文本')
  const routeBad = await runReply('route', ['fixture-unknown-option'])
  const purposeBad = await runReply('purpose', ['fixture-unknown-option'])
  const priorEvents = [...gateEvents('route-prior', routePayload('plan')), ...gateEvents('purpose-prior', purposePayload('refine')), ...gateEvents('clarify-prior', clarifyPayload())]
  checkTrue('AS4p 未知选项返回 BAD_ANSWER 且保持三锚点', [routeBad, purposeBad].every(result => result.outcome === 'channel-error' && result.error?.code === 'BAD_ANSWER' && isDeepStrictEqual(deriveFlowState([um(), ...priorEvents, ...gateEvents('bad-answer', result)], gateRuntime), prior)))
  const disagree = await runReply('route', [gateRuntime.words.routeDisagree])
  const skipped = await runReply('route', [])
  const cancelled = await runReply('route', [], 'cancel')
  checkTrue('AS4q 真实不同意、跳过与取消仍各自可辨', disagree.outcome === 'answered' && disagree.route === 'none' && disagree.routeLabel === gateRuntime.words.routeDisagree && skipped.outcome === 'skipped' && skipped.routeLabel === '' && cancelled.outcome === 'cancelled')
}

// ── DRAFT 系列:save_plan 失败草稿与 edit_plan_draft 草稿合同（接线后的新契约） ──────────
// 期望全部从既有夹具与常量派生：savePlanDir 用插件默认的 '.extra-plan'、合法正文取自 g2Pair(新建操作)，
// 摘要上限取自 REAL_SAVE_PLAN_LIMITS.maxSummaryChars；落盘点一律在 makeWTemp 生成的临时工作区内，
// 断言不写死项目绝对路径；测毕删除本块创建的各临时根。
{
  const { createRuntimeLifecycle } = await import('../../lib/runtime-lifecycle.js')
  const { createPlanDraftToolFactories } = await import('../../lib/plan-draft-tool.js')
  const draftSavePlanDir = '.extra-plan'
  const draftToPosix = (value) => String(value).replace(/\\/g, '/')
  const draftSamePath = (left, right) => draftToPosix(left).toLowerCase() === draftToPosix(right).toLowerCase()
  const draftLinesOf = (text) => String(text).split('\n')
  const { encodeSpecDraft, readSpecDraftPair } = await import('../../lib/save-contract.js')
  const draftNamesOf = (dir) => (existsSync(dir) ? readdirSync(dir).sort() : [])
  const draftTreeOf = (root) => {
    const entries = []
    const visit = (dir, prefix) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const relative = prefix + entry.name
        entries.push(entry.isDirectory() ? relative + '/' : relative)
        if (entry.isDirectory()) visit(join(dir, entry.name), relative + '/')
      }
    }
    if (existsSync(root)) visit(root, '')
    return entries.sort()
  }
  // ① 引导期一致性：0.3.0 已删 register(tool, { when })，相位屏蔽落在「按 agent 的名字集」上，
  //    故直接取 lifecycle.toolNamesFor(agent) 的名字数组做断言，不复制插件判定逻辑、不写宿主工具面。
  const draftRegHarness = (label, phaseOf) => {
    const agent = { session: { header: { id: label } }, ctx: { get: () => undefined } }
    const lifecycle = createRuntimeLifecycle({
      isBootstrapPhase: phaseOf,
      isSubagentChild: () => false,
      isPlannerChild: () => false,
      toolSchemasOf: () => [],
      schemasHasWriteTools: () => false,
      isRunCodeSubCall: () => false,
      runCodeDispatchCapText: '',
    })
    return { agent, lifecycle }
  }
  const draftBoot = draftRegHarness('draft-boot', () => true)
  const draftLive = draftRegHarness('draft-live', () => false)
  const draftBootNames = draftBoot.lifecycle.toolNamesFor(draftBoot.agent)
  const draftLiveNames = draftLive.lifecycle.toolNamesFor(draftLive.agent)
  check('DRAFT1 引导期名字集为空数组（save_plan 与 edit_plan_draft 均不下发）', draftBootNames, [])
  const draftPlanIndex = draftLiveNames.indexOf('save_plan')
  checkTrue('DRAFT2 非引导期名字集同时含 save_plan 与 edit_plan_draft 且两名字紧邻有序', draftPlanIndex >= 0 && draftLiveNames[draftPlanIndex + 1] === 'edit_plan_draft')
  checkTrue('DRAFT3 引导期两次取名字集均不含 save_plan 与 edit_plan_draft（两工具均不激活）', [draftBootNames, draftBoot.lifecycle.toolNamesFor(draftBoot.agent)].every((names) => Array.isArray(names) && !names.includes('save_plan') && !names.includes('edit_plan_draft')))
  checkTrue('DRAFT4 两相位互为反证：引导期不含、非引导期含 save_plan 与 edit_plan_draft', ['save_plan', 'edit_plan_draft'].every((name) => !draftBootNames.includes(name) && draftLiveNames.includes(name)))
  const draftBootNamesAgain = draftBoot.lifecycle.toolNamesFor(draftBoot.agent)
  const draftLiveNamesAgain = draftLive.lifecycle.toolNamesFor(draftLive.agent)
  check('DRAFT5 同一 agent 重复调用 toolNamesFor 结果稳定（两相位各两次内容与顺序相同）', [draftBootNames, draftLiveNames], [draftBootNamesAgain, draftLiveNamesAgain])
  // ② 工具替身：atomicCommit/atomicReplace 按插件传入的绝对目录真实写盘（便于断言草稿内容与删除），
  //    getPathContext 指向各场景自己的临时工作区；savePlanDir 由调用方给出。
  const draftToolsFor = (root, savePlanDir) => {
    const io = []
    const writeFiles = (dir, files) => {
      mkdirSync(dir, { recursive: true })
      for (const file of files) writeFileSync(join(dir, file.name), file.content, 'utf8')
    }
    const deps = {
      savePlanDir,
      atomicCommit: (dir, base, files) => { io.push({ op: 'commit', dir, base, files }); writeFiles(dir, files) },
      atomicReplace: (dir, files) => { io.push({ op: 'replace', dir, files }); writeFiles(dir, files) },
      getPathContext: () => createPathContext({ workspaceRoot: root, hostDataRoot: isolatedDshHome }),
    }
    return { io, savePlan: createSaveToolFactories(deps).defineSavePlan(), draft: createPlanDraftToolFactories(deps).defineEditPlanDraft() }
  }
  const draftExecOf = (cwd) => ({ agent: { session: { header: { cwd, id: 'draft-exec' } } } })
  // spec 化夹具：spec 结构合法（normalize 0 诊断）+ 两个检查签名相同（只有合同层能拒），正文由渲染器给出。
  const draftCheckSpec = (id, scope) => ({ id, title: '草稿' + scope + '检查', reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['核对草稿' + scope + '结构'], evidence: ['草稿' + scope + '结构可复核'] })
  const draftCreateFile = (path) => ({ path, operation: 'create', points: [{ action: '新建 ' + path, acceptance: { location: path + ' 存在且内容可读', expectations: ['目标文件存在'] } }] })
  const draftRenderOf = (spec) => {
    const model = normalizeSavePlanSpec(spec)
    return { plan: renderSavePlanPlanMarkdown(model), checklist: renderSavePlanChecklistMarkdown(model), diagnostics: model.diagnostics }
  }
  const draftInvalidSpec = {
    backupFolder: 'draft-invalid-bk-20261213233049',
    dispatchNote: '草稿失败矩阵：合法 spec、渲染后合同不通过',
    reviewNote: '草稿失败矩阵：验收侧逐项复核',
    tasks: [{
      title: '草稿失败矩阵任务',
      group: 'G1',
      expectations: ['草稿失败矩阵任务的新建产物可复核'],
      selfChecks: ['核对草稿失败矩阵结构'],
      prohibitions: ['不得把占位正文当作合法输入'],
      formalAcceptance: ['check-1', 'check-2'],
      files: [draftCreateFile('g2-synthetic/draft-fail-target.js')],
    }],
    checks: [draftCheckSpec('check-1', '失败'), draftCheckSpec('check-2', '失败')],
  }
  const draftInvalidPair = draftRenderOf(draftInvalidSpec)
  const draftInvalidContract = validateRealSavePlanContract(draftInvalidPair.plan, draftInvalidPair.checklist)
  // 两个检查签名相同已从「只能合同层拒」上移到 normalizeSpec：夹具自证改为断言 spec 层拒绝（C 类检查签名诊断）。
  checkTrue('DRAFT6 合同失败夹具自证：检查签名重复由 spec 层拒绝（诊断精确到 spec.checks[1]）且非摘要超限', draftInvalidPair.diagnostics.some((text) => String(text).startsWith('spec.checks[1].checks：') && String(text).includes('不同检查 ID 不得重复定义相同的取证方式')) && draftInvalidContract.ok === false && draftInvalidContract.limitExceeded === false)
  const draftFailRoot = makeWTemp('dsh-plan-draft-fail')
  const draftFailTools = draftToolsFor(draftFailRoot, draftSavePlanDir)
  let draftFailError = ''
  try { await draftFailTools.savePlan.execute({ spec: draftInvalidSpec }, draftExecOf(draftFailRoot)) } catch (error) { draftFailError = error instanceof Error ? error.message : String(error) }
  const draftFailDir = join(draftFailRoot, draftSavePlanDir, 'draft')
  const draftFailNames = draftNamesOf(draftFailDir)
  const draftFailPlanName = draftFailNames.find((name) => name.startsWith('方案-'))
  const draftFailCheckName = draftFailNames.find((name) => name.startsWith('验收-'))
  checkTrue('DRAFT7 合同失败在 savePlanDir/draft 下写出 方案-/验收- 两份 .md_mid', draftFailNames.length === 2 && draftFailPlanName !== undefined && draftFailCheckName !== undefined && draftFailNames.every((name) => name.endsWith('.md_mid')))
  const draftFailBase = draftFailPlanName === undefined ? '' : draftFailPlanName.slice('方案-'.length, -'.md_mid'.length)
  const draftFailPair = draftFailPlanName === undefined || draftFailCheckName === undefined ? null : readSpecDraftPair(draftFailBase, readFileSync(join(draftFailDir, draftFailPlanName), 'utf8'), readFileSync(join(draftFailDir, draftFailCheckName), 'utf8'))
  checkTrue('DRAFT8 两份草稿正文=spec-draft JSON 封装（可解回原 spec，供 edit_plan_draft 按 jsonPath 就地修复）', draftFailPair !== null && typeof draftFailPair.json === 'string' && JSON.stringify(JSON.parse(draftFailPair.json)) === JSON.stringify(draftInvalidSpec) && readFileSync(join(draftFailDir, draftFailPlanName), 'utf8').startsWith('<!-- extra-plan:spec-draft:plan:') && readFileSync(join(draftFailDir, draftFailCheckName), 'utf8').startsWith('<!-- extra-plan:spec-draft:checklist:') && readFileSync(join(draftFailDir, draftFailPlanName), 'utf8') !== draftInvalidPair.plan)
  const draftFailPaths = [draftFailPlanName, draftFailCheckName].filter((name) => name !== undefined).map((name) => draftToPosix(join(draftSavePlanDir, 'draft', name)))
  checkTrue('DRAFT9 错误文本保留 spec 诊断并含两份草稿相对路径与 edit_plan_draft 提示、零正式工件', draftFailError.startsWith('save_plan: spec 结构规范失败：') && draftInvalidPair.diagnostics.every((text) => draftFailError.includes(text)) && draftFailPaths.length === 2 && draftFailPaths.every((value) => draftFailError.includes(value)) && draftFailError.includes('edit_plan_draft') && draftFailTools.io.filter((entry) => entry.op === 'commit').length === 0)
  const { atomicReplace: replaceDraftPair } = await import('../../lib/save-persistence.js')
  const validDraftSpec = () => {
    const spec = structuredClone(draftInvalidSpec)
    spec.checks.pop()
    spec.tasks[0].formalAcceptance.pop()
    return spec
  }
  const repairRoots = []
  async function openRepairPair(spec, label, mutateDeps = () => {}) {
    const root = makeWTemp('dsh-plan-repair-' + label)
    repairRoots.push(root)
    const exec = draftExecOf(root)
    const home = join(root, draftSavePlanDir)
    const dir = join(home, 'draft')
    const state = { commits: 0, replacements: 0 }
    const deps = {
      savePlanDir: draftSavePlanDir,
      getPathContext: () => createPathContext({ workspaceRoot: root, hostDataRoot: isolatedDshHome }),
      atomicReplace: (...args) => { state.replacements += 1; return replaceDraftPair(...args) },
      atomicCommit: (...args) => { state.commits += 1; return commitDraftPair(...args) },
    }
    let error = ''
    try { await createSaveToolFactories(deps).defineSavePlan().execute({ spec }, exec) } catch (caught) { error = String(caught.message) }
    const names = draftNamesOf(dir)
    if (names.length !== 2) throw new Error('未生成成对草稿·' + label + '：' + error)
    const planName = names.find((name) => name.startsWith('方案-'))
    const checkName = names.find((name) => name.startsWith('验收-'))
    const base = planName.slice('方案-'.length, -'.md_mid'.length)
    const planPath = join(dir, planName)
    const checkPath = join(dir, checkName)
    mutateDeps(deps, state)
    const tool = createPlanDraftToolFactories(deps).defineEditPlanDraft()
    const plan = () => readFileSync(planPath, 'utf8')
    const checklist = () => readFileSync(checkPath, 'utf8')
    const envelope = () => readSpecDraftPair(base, plan(), checklist())
    const edit = (edits, path = planPath) => tool.execute({ path, edits }, exec)
    const lineOf = (part) => draftLinesOf(plan()).findIndex((line) => line.includes(part)) + 1
    const formal = () => draftNamesOf(home).filter((name) => name.endsWith('.md'))
    const sameNames = () => JSON.stringify(draftNamesOf(dir)) === JSON.stringify(names)
    checkTrue('DRAFT-S ' + label + ' 初始报错提示 edit_plan_draft 和真实同 base 双路径，零正式提交', error.includes('可用 edit_plan_draft 修改草稿') && names.every((name) => error.includes(draftToPosix(join(draftSavePlanDir, 'draft', name))) && name.endsWith('.md_mid')) && checkName === '验收-' + base + '.md_mid' && state.commits === 0)
    return { root, dir, planPath, checkPath, plan, checklist, envelope, edit, lineOf, state, error, formal, sameNames }
  }
  {
    const spec = validDraftSpec()
    const sample = spec.tasks[0]
    // jsonPath 可改已存在字段，也可按 spec schema 白名单补写缺失字段（见 DRAFT-ADD）；分组理由与依赖理由仍先以空值声明、再用 jsonPath 补理由。
    spec.groups = ['G1', 'G2', 'G3'].map((id) => ({ id, reason: '' }))
    spec.tasks = ['G1', 'G2', 'G3', 'G1'].map((group, index) => ({ ...sample, title: '补理由任务' + index, group, dependencyReason: '',
      files: ['main', 'related'].map((role) => draftCreateFile('g2-synthetic/reason-' + index + '-' + role + '.js')) }))
    spec.tasks[1].dependsOn = [1]
    const pair = await openRepairPair(spec, 'reasons')
    check('DRAFT-S 缺 G1/G2/G3 与依赖理由，待修区完整保留原 spec', JSON.parse(pair.envelope().json), spec)
    checkTrue('DRAFT-S 缺理由仍报告原字段，不用渲染正文代替', ['G1', 'G2', 'G3', 'dependencyReason'].every((part) => pair.error.includes(part)) && !pair.plan().includes('- 分组理由：无'))
    const missingReasonDiagnostics = normalizeSavePlanSpec(spec).diagnostics
    const planBeforeReject = pair.plan()
    const emptyEdit = await pair.edit([])
    checkTrue('DRAFT-S 缺理由时空编辑不写入不转正', emptyEdit.status === 'not-saved' && pair.state.replacements === 1)
    checkTrue('DRAFT-S 空编辑未改变内容仍有结构诊断 → reject 只加一层前缀、diagnostics 为空且保留全部原诊断', missingReasonDiagnostics.length > 0 && missingReasonDiagnostics.every((text) => text.includes('spec.') && emptyEdit.error.includes(text)) && emptyEdit.status === 'not-saved' && emptyEdit.error.startsWith('edit_plan_draft: spec 结构规范失败：') && emptyEdit.error.split('edit_plan_draft:').length - 1 === 1 && !emptyEdit.error.includes('edit_plan_draft: edit_plan_draft') && !emptyEdit.error.includes('edit_plan_draft: save_plan') && Array.isArray(emptyEdit.diagnostics) && emptyEdit.diagnostics.length === 0 && pair.plan() === planBeforeReject && pair.state.replacements === 1 && pair.sameNames() && pair.formal().length === 0)
    const groups = ['G1', 'G2', 'G3'].map((id) => ({ id, reason: '接口与关联文件需同步修改' }))
    const partial = await pair.edit([{ jsonPath: 'groups', value: groups }])
    checkTrue('DRAFT-S 补分组理由只保存部分修改，依赖理由仍须补', partial.status === 'saved-with-errors' && !partial.error.includes('分组理由') && partial.error.includes('dependencyReason') && Array.isArray(partial.diagnostics) && partial.diagnostics.length === 0 && pair.sameNames() && pair.formal().length === 0)
    const wrong = await pair.edit([
      { jsonPath: 'tasks[1].dependencyReason', value: '任务2依赖任务1先发布接口' },
      { jsonPath: 'tasks[1].formalAcceptance[0]', value: 'check-typo' },
    ])
    checkTrue('DRAFT-S 补依赖后重新校验，新增错拼引用阻止转正且保留修改', wrong.status === 'saved-with-errors' && wrong.error.includes('check-typo') && !wrong.error.includes('dependencyReason') && Array.isArray(wrong.diagnostics) && wrong.diagnostics.length === 0 && pair.sameNames() && pair.state.commits === 0)
    const done = await pair.edit([{ jsonPath: 'tasks[1].formalAcceptance[0]', value: 'check-1' }])
    checkTrue('DRAFT-S 结构与后段均通过才双写并清理同对草稿', done.status === 'promoted' && pair.state.commits === 1 && pair.formal().length === 2 && draftNamesOf(pair.dir).length === 0)
  }
  {
    // DRAFT-ADD：jsonPath 可补写 spec schema 已声明但草稿缺失的字段（任务级期望与分组理由），未声明字段仍整批拒绝。
    const spec = validDraftSpec()
    delete spec.tasks[0].expectations
    delete spec.groups
    spec.tasks[0].files.push(draftCreateFile('g2-synthetic/add-field-related.js'))
    const pair = await openRepairPair(spec, 'add-field')
    const addNoSuch = await pair.edit([{ jsonPath: 'tasks[0].noSuchKey', value: 'x' }])
    checkTrue('DRAFT-ADD 未声明字段仍被拒且文案含不存在字段', addNoSuch.status === 'not-saved' && addNoSuch.error.includes('不存在字段 noSuchKey') && pair.sameNames() && pair.state.replacements === 1 && pair.state.commits === 0)
    const addPartial = await pair.edit([{ jsonPath: 'tasks[0].expectations', value: ['补写的任务级期望'] }])
    checkTrue('DRAFT-ADD 补写缺失的 expectations 后剩余诊断仍保留且已写入待修区', addPartial.status === 'saved-with-errors' && addPartial.error.includes('spec.tasks[0].group') && !addPartial.error.includes('expectations') && Array.isArray(addPartial.diagnostics) && addPartial.diagnostics.length === 0 && JSON.parse(pair.envelope().json).tasks[0].expectations[0] === '补写的任务级期望' && pair.sameNames() && pair.state.commits === 0)
    const addDone = await pair.edit([{ jsonPath: 'groups', value: [{ id: 'G1', reason: '主文件与关联文件需同步新建' }] }])
    checkTrue('DRAFT-ADD 补写缺失的 groups 后全链转正', addDone.status === 'promoted' && pair.state.commits === 1 && pair.formal().length === 2 && draftNamesOf(pair.dir).length === 0)
  }
  {
    // 旧格式（普通 Markdown，无 spec-draft 封装）草稿一律拒绝——行级编辑与旧 Markdown 草稿均不受支持。
    // 夹具正文取已回填「修改位置：」的合法方案，用来证明被拒理由是格式而不是正文内容。
    const root = makeWTemp('dsh-plan-repair-l191-plain')
    const exec = draftExecOf(root)
    const home = join(root, draftSavePlanDir)
    const dir = join(home, 'draft')
    mkdirSync(dir, { recursive: true })
    const base = 'l191-' + String(process.pid)
    const planPath = join(dir, '方案-' + base + '.md_mid')
    const checkPath = join(dir, '验收-' + base + '.md_mid')
    const legacyPlan = g2Pad(draftInvalidPair.plan)
    const legacyCheck = g2Pad(draftInvalidPair.checklist)
    writeFileSync(planPath, legacyPlan, 'utf8')
    writeFileSync(checkPath, legacyCheck, 'utf8')
    const tool = createPlanDraftToolFactories({
      savePlanDir: draftSavePlanDir,
      atomicReplace: () => { throw new Error('旧格式草稿不得写回') },
      atomicCommit: () => { throw new Error('旧格式草稿不得转正') },
      getPathContext: () => createPathContext({ workspaceRoot: root, hostDataRoot: isolatedDshHome }),
    }).defineEditPlanDraft()
    const edited = await tool.execute({ path: planPath, edits: [{ jsonPath: 'tasks', value: [] }] }, exec)
    checkTrue('DRAFT-L191 旧 Markdown 草稿被拒绝且零写回', legacyPlan.startsWith('- 派遣说明：') && edited.status === 'not-saved' && edited.error.includes('草稿不是 spec 待修区格式') && edited.error.includes('请重新调用 save_plan') && edited.error.includes('本次未写入任何字节') && readFileSync(planPath, 'utf8') === legacyPlan && readFileSync(checkPath, 'utf8') === legacyCheck && draftNamesOf(home).join('|') === 'draft')
  }
  {
    const spec = validDraftSpec()
    const max = REAL_SAVE_PLAN_LIMITS.maxTasks
    spec.tasks = Array.from({ length: max + 1 }, (_, index) => {
      const id = index + 1
      return { ...spec.tasks[0], title: '计数任务' + id, group: 'G' + id, files: [draftCreateFile('g2-synthetic/task-count-' + id + '.js')] }
    })
    const pair = await openRepairPair(spec, 'task-count')
    check('DRAFT-S 21 项任务不截断，原值在同对待修区', JSON.parse(pair.envelope().json), spec)
    const lastIndex = spec.tasks.length - 1
    const partial = await pair.edit([{ jsonPath: 'tasks[' + lastIndex + '].title', value: '计数任务' + (max + 1) + '（已续修）' }])
    checkTrue('DRAFT-S 部分修复后仍超任务数，只存待修区诊断不转正', partial.status === 'saved-with-errors' && partial.error.includes('最多 ' + max + ' 个任务') && JSON.parse(pair.envelope().json).tasks.at(-1).title.endsWith('（已续修）') && pair.sameNames() && pair.state.commits === 0)
    const keptTasks = JSON.parse(pair.envelope().json).tasks.slice(0, max)
    const final = await pair.edit([{ jsonPath: 'tasks', value: keptTasks }])
    checkTrue('DRAFT-S 用户在原稿改为 20 项后可通过全链转正', final.status === 'promoted' && final.paths.length === 2 && readFileSync(final.paths[0], 'utf8').includes('[任务20]') && !readFileSync(final.paths[0], 'utf8').includes('[任务21]') && pair.state.commits === 1 && draftNamesOf(pair.dir).length === 0)
  }
  {
    const spec = validDraftSpec()
    // jsonPath 可改已存在字段、可补写 schema 已声明缺失字段：可修项用空的任务级期望，错型与未知键只做保留断言。
    spec.tasks[0].expectations = []
    spec.tasks[0].files.push(draftCreateFile('g2-synthetic/other-repair.js'))
    spec.groups = [{ id: 'G1', reason: 42 }]
    spec.extra = { wording: '反斜杠\\、引号"、换行\n照存', values: [true, null, 0] }
    const pair = await openRepairPair(spec, 'raw')
    const originalPlan = pair.plan()
    const originalCheck = pair.checklist()
    check('DRAFT-S 待修区保留错类型与未知键的原值', JSON.parse(pair.envelope().json), spec)
    checkTrue('DRAFT-S 验收卷不重复数据，报错逐项指路', !originalCheck.includes('groups') && ['spec.tasks[0].expectations', 'spec.groups[0].reason', 'spec.extra'].every((part) => pair.error.includes(part)))
    // 行级编辑不受支持：任何 line/text/drop/insert（含与 jsonPath 并存）都整批拒绝且零写回。
    for (const [label, edits] of [
      ['空编辑', []],
      ['行级改文本', [{ line: 1, text: '- 派遣说明：伪装正文' }]],
      ['行级删行', [{ line: 2, drop: true }]],
      ['行级插入', [{ line: 3, insert: '插入行' }]],
      ['行与 jsonPath 并存', [{ line: 1, text: 'x', jsonPath: 'groups', value: [] }]],
    ]) {
      const result = await pair.edit(edits)
      checkTrue('DRAFT-S ' + label + ' 不写入不转正', result.status === 'not-saved' && pair.plan() === originalPlan && pair.checklist() === originalCheck && pair.state.replacements === 1 && pair.formal().length === 0)
    }
    // 封装任何一处被破坏（首标记/指示行/尾封装）都不写回：JSON 与正文不能混用。
    for (const [label, text] of [
      ['首标记损坏', originalPlan.replace('<!-- extra-plan:spec-draft:plan:', '<!-- 方案正文：')],
      ['指示行缺失', originalPlan.replace('> 本对草稿以方案卷待修区的 JSON 为准。', '')],
      ['尾封装缺失', originalPlan.replace('<!-- extra-plan:spec-draft:end -->', '')],
    ]) {
      writeFileSync(pair.planPath, text, 'utf8')
      const result = await pair.edit([{ jsonPath: 'groups', value: [{ id: 'G1', reason: '接口与关联文件需同步修改' }] }])
      checkTrue('DRAFT-S ' + label + ' 不写入不转正', result.status === 'not-saved' && result.error.includes('封装') && pair.plan() === text && pair.state.replacements === 1 && pair.formal().length === 0)
    }
    writeFileSync(pair.planPath, originalPlan, 'utf8')
    const flatEdit = await pair.edit([{ jsonPath: 'groups', value: [{ id: 'G1', reason: '接口与关联文件需同步修改' }] }], pair.checkPath)
    checkTrue('DRAFT-S 改验收指引（编辑验收卷）被拒绝且不写入', flatEdit.status === 'not-saved' && flatEdit.error.includes('请编辑配对方案卷的待修区') && pair.plan() === originalPlan && pair.checklist() === originalCheck && pair.state.replacements === 1 && pair.formal().length === 0)
    writeFileSync(pair.checkPath, originalCheck.replace(/:checklist:[^ ]+/, ':checklist:other-base'), 'utf8')
    const mismatch = await pair.edit([{ jsonPath: 'groups', value: [{ id: 'G1', reason: '接口与关联文件需同步修改' }] }])
    unlinkSync(pair.checkPath)
    const missing = await pair.edit([])
    checkTrue('DRAFT-S 错配或缺卷拒绝，无写入无转正', [mismatch, missing].every((x) => x.status === 'not-saved' && x.error.includes('封装')) && pair.plan() === originalPlan && pair.state.replacements === 1)
    writeFileSync(pair.checkPath, originalCheck, 'utf8')
    // JSON 语法错：写坏 JSON 后 jsonPath 无法修，报错行号须由 JSON 相对行号折算回草稿真实行号。
    const syntaxLines = originalPlan.split('\n')
    const syntaxFenceIndex = syntaxLines.length - 3
    const syntaxBrokenLines = [...syntaxLines.slice(0, syntaxFenceIndex), '  "broken": [1 2],', ...syntaxLines.slice(syntaxFenceIndex)]
    const syntaxBroken = syntaxBrokenLines.join('\n')
    const syntaxBadLine = syntaxFenceIndex + 1
    writeFileSync(pair.planPath, syntaxBroken, 'utf8')
    const syntax = await pair.edit([{ jsonPath: 'groups', value: [{ id: 'G1', reason: '接口与关联文件需同步修改' }] }])
    checkTrue('DRAFT-S JSON 语法未修完也报告折算后的实际行号且零写入', syntax.status === 'not-saved' && syntax.diagnostics.some((d) => d.includes('JSON 语法错误') && d.includes('位置：第 ' + syntaxBadLine + ' 行')) && pair.plan() === syntaxBroken && pair.state.replacements === 1 && pair.sameNames())
    writeFileSync(pair.planPath, originalPlan, 'utf8')
    const partial = await pair.edit([{ jsonPath: 'tasks[0].expectations', value: ['结构修完后的任务级期望'] }])
    checkTrue('DRAFT-S 修复一项后保留未知键、错型与剩余诊断', partial.status === 'saved-with-errors' && partial.error.includes('spec.extra') && partial.error.includes('spec.groups[0].reason') && !partial.error.includes('expectations') && Array.isArray(partial.diagnostics) && partial.diagnostics.length === 0 && JSON.parse(pair.envelope().json).groups[0].reason === 42 && pair.sameNames() && pair.formal().length === 0)
    const unknownKeyStillBlocks = await pair.edit([{ jsonPath: 'groups', value: [{ id: 'G1', reason: '接口及关联文件同步修改' }] }])
    checkTrue('DRAFT-S 未知键无法用 jsonPath 消除，待修区仍不转正', unknownKeyStillBlocks.status === 'saved-with-errors' && unknownKeyStillBlocks.error.includes('spec.extra') && Array.isArray(unknownKeyStillBlocks.diagnostics) && unknownKeyStillBlocks.diagnostics.length === 0 && JSON.parse(pair.envelope().json).extra !== undefined && pair.formal().length === 0 && pair.state.commits === 0)
    // 转正路径用同一 spec 去掉未知键（其余字段逐字一致）：jsonPath 逐项修完即成对转正。
    const cleanSpec = JSON.parse(JSON.stringify(spec))
    delete cleanSpec.extra
    const cleanPair = await openRepairPair(cleanSpec, 'raw-clean')
    const done = await cleanPair.edit([
      { jsonPath: 'tasks[0].expectations', value: ['结构修完后的任务级期望'] },
      { jsonPath: 'groups', value: [{ id: 'G1', reason: '接口及关联文件同步修改' }] },
    ])
    checkTrue('DRAFT-S 结构修完直接成对转正，内部标记不进入正式文件', done.status === 'promoted' && cleanPair.state.commits === 1 && cleanPair.formal().length === 2 && draftNamesOf(cleanPair.dir).length === 0 && done.paths.every((path) => !readFileSync(path, 'utf8').includes('extra-plan:spec-draft')))
  }
  // 摘要按真实格式化后的内容构造精确边界；只增加任务标题一处字符。
  function titlesAtSummaryLimit(spec) {
    const projected = draftRenderOf(spec)
    const base = validateRealSavePlanContract(projected.plan, projected.checklist)
    if (!base.ok) throw new Error('摘要夹具构造失败：' + base.error)
    const exact = spec.tasks[0].title + 'x'.repeat(REAL_SAVE_PLAN_LIMITS.maxSummaryChars - base.summary.summaryCharCount)
    return { exact, over: exact + 'x' }
  }
  {
    const spec = validDraftSpec()
    const { exact, over } = titlesAtSummaryLimit(spec)
    spec.tasks[0].title = over
    const rendered = draftRenderOf(spec)
    const contract = validateRealSavePlanContract(rendered.plan, rendered.checklist)
    checkTrue('DRAFT10 摘要超限夹具自证：结构通过，只触发摘要上限', rendered.diagnostics.length === 0 && contract.ok === false && contract.limitExceeded === true)
    const pair = await openRepairPair(spec, 'summary-at-entry')
    checkTrue('DRAFT11 初次摘要超限留 spec-draft 待修区而无正式产物，保留原诊断', pair.error.startsWith(contract.error) && pair.envelope() !== null && typeof pair.envelope().json === 'string' && JSON.stringify(JSON.parse(pair.envelope().json)) === JSON.stringify(spec) && pair.state.replacements === 1 && pair.formal().length === 0)
    const stillOver = await pair.edit([{ jsonPath: 'tasks[0].title', value: over + 'x' }])
    checkTrue('DRAFT11 正文多次超限仍能保存部分更新并提示继续修', stillOver.status === 'saved-with-errors' && stillOver.error.includes('edit_plan_draft') && stillOver.error.includes('派遣摘要') && stillOver.error.includes('按 jsonPath 修复') && JSON.parse(pair.envelope().json).tasks[0].title === over + 'x' && pair.sameNames() && pair.state.commits === 0)
    const done = await pair.edit([{ jsonPath: 'tasks[0].title', value: exact }])
    const checked = done.status === 'promoted' && validateRealSavePlanContract(...done.paths.map((path) => readFileSync(path, 'utf8')))
    checkTrue('DRAFT11 同对正文剪短至恰好 24000 后双写正式文件', checked?.ok && checked.summary.summaryCharCount === REAL_SAVE_PLAN_LIMITS.maxSummaryChars && pair.state.commits === 1 && draftNamesOf(pair.dir).length === 0)
  }
  // ④ 路径解析失败（落盘目录越界）时仍先返回合同诊断：诊断顺序不因路径问题被替换。
  const draftEscapeRoot = makeWTemp('dsh-plan-draft-escape')
  const draftEscapeTools = draftToolsFor(draftEscapeRoot, join('..', 'plan-draft-escape'))
  let draftEscapeError = ''
  try { await draftEscapeTools.savePlan.execute({ spec: draftInvalidSpec }, draftExecOf(draftEscapeRoot)) } catch (error) { draftEscapeError = error instanceof Error ? error.message : String(error) }
  checkTrue('DRAFT12 落盘目录不可解析(越界)时仍返回 spec 诊断且零正式工件', draftEscapeError.includes('spec 结构规范失败') && draftInvalidPair.diagnostics.every((text) => draftEscapeError.includes(text)) && draftEscapeError.includes('ROOT_ESCAPE') && draftEscapeError.includes('（草稿未写成：无可写目录）') && draftEscapeTools.io.length === 0)
  // ⑤ context 为 null（会话缺工作区路径）时抛原错误：合同通过后不落盘、不写草稿。
  const draftNullRoot = makeWTemp('dsh-plan-draft-null')
  const draftNullTools = draftToolsFor(draftNullRoot, draftSavePlanDir)
  const draftValidPair = g2Pair({ tasks: [g2Task(1, { mainFile: 'g2-synthetic/draft-promote-target.js', fileOperation: '新建' })] })
  const draftValidPlanText = g2Pad(draftValidPair.plan)
  const draftValidChecklistText = g2Pad(draftValidPair.checklist)
  // spec 夹具用新建操作：不需要锚点反查，会话缺 cwd 时仍能渲染出可过合同的正文。
  const draftNullSpec = {
    backupFolder: 'draft-null-backup-20261213233049',
    dispatchNote: '上下文缺失：合法 spec',
    reviewNote: '上下文缺失：验收侧逐项复核',
    tasks: [{ title: '上下文缺失任务', group: 'G1', expectations: ['上下文缺失分支的新建产物可复核'], selfChecks: ['核对上下文缺失分支'], prohibitions: ['不得把占位正文当作合法输入'], formalAcceptance: ['check-1'], files: [draftCreateFile('g2-synthetic/draft-promote-target.js')] }],
    checks: [draftCheckSpec('check-1', '上下文')],
  }
  const draftNullRendered = draftRenderOf(draftNullSpec)
  const draftNullContract = validateRealSavePlanContract(draftNullRendered.plan, draftNullRendered.checklist)
  let draftNullError = ''
  try { await draftNullTools.savePlan.execute({ spec: draftNullSpec }, draftExecOf('')) } catch (error) { draftNullError = error instanceof Error ? error.message : String(error) }
  checkTrue('DRAFT13 context 为 null 时抛原错误（缺少工作区路径）且零落盘零 commit', draftNullRendered.diagnostics.length === 0 && draftNullContract.ok === true && draftNullRendered.plan.length > 0 && draftNullRendered.checklist.length > 0 && draftNullError.includes('缺少工作区路径') && draftNullTools.io.length === 0 && !existsSync(join(draftNullRoot, draftSavePlanDir)))
  const draftNullModify = structuredClone(draftNullSpec)
  const draftModifyFile = draftNullModify.tasks[0].files[0]
  draftModifyFile.operation = 'modify'
  draftModifyFile.encoding = 'utf-8'
  draftModifyFile.points[0].anchor = '已有文档标题'
  draftModifyFile.points[0].range = 'L1-1'
  let draftNullModifyError = ''
  try { await draftNullTools.savePlan.execute({ spec: draftNullModify }, draftExecOf('')) } catch (error) { draftNullModifyError = String(error.message) }
  checkTrue('DRAFT13b 修改任务缺 cwd 仍报上下文原错，不要求补手写位置', draftNullModifyError.includes('缺少工作区路径') && !draftNullModifyError.includes('修改位置') && draftNullTools.io.length === 0)
  // ⑥ edit_plan_draft：非白名单路径一律被拒且不创建草稿。
  const draftEditRoot = makeWTemp('dsh-plan-draft-edit')
  const draftEditTools = draftToolsFor(draftEditRoot, draftSavePlanDir)
  const draftEditDir = join(draftEditRoot, draftSavePlanDir, 'draft')
  const draftSavePlanRoot = join(draftEditRoot, draftSavePlanDir)
  const draftEditBase = 'draft-' + String(process.pid)
  mkdirSync(draftEditDir, { recursive: true })
  const draftRejections = [draftSavePlanDir + '/方案-拒绝.md', draftSavePlanDir + '/draft/方案-.md_mid', 'scratch/draft/方案-拒绝.md_mid', draftSavePlanDir + '/draft/notes.md_mid']
  const draftBeforeReject = draftTreeOf(draftEditRoot)
  const draftRejectErrors = []
  for (const requested of draftRejections) {
    let message = ''
    try { await draftEditTools.draft.execute({ path: requested, edits: [{ jsonPath: 'tasks', value: [] }] }, draftExecOf(draftEditRoot)) } catch (error) { message = error instanceof Error ? error.message : String(error) }
    draftRejectErrors.push(message)
  }
  checkTrue('DRAFT14 非白名单路径全部被拒（根目录/空 base/非 draft 目录/缺 方案-验收- 前缀）且零落盘', draftRejectErrors.length === draftRejections.length && draftRejectErrors.every((message) => message.includes('edit_plan_draft') && message.includes('一律拒绝')) && JSON.stringify(draftTreeOf(draftEditRoot)) === JSON.stringify(draftBeforeReject))
  const draftMissing = await draftEditTools.draft.execute({ path: draftSavePlanDir + '/draft/方案-draft-missing.md_mid', edits: [{ jsonPath: 'tasks', value: [] }] }, draftExecOf(draftEditRoot))
  checkTrue('DRAFT15 白名单内但草稿不存在 → not-saved、返回请求路径且不创建文件', draftMissing !== null && typeof draftMissing === 'object' && draftMissing.status === 'not-saved' && Array.isArray(draftMissing.paths) && draftMissing.paths.length === 1 && draftSamePath(draftMissing.paths[0], join(draftEditDir, '方案-draft-missing.md_mid')) && draftMissing.lineCount === 0 && draftEditTools.io.length === 0 && !existsSync(join(draftEditDir, '方案-draft-missing.md_mid')) && !draftNamesOf(draftSavePlanRoot).some((name) => name.endsWith('.md')))
  // ⑦ 行级编辑与旧 Markdown 草稿均不受支持：普通正文草稿带行级 edits 一律 not-saved、零写回、零转正。
  const draftEditOriginal = ['行一', '行二', '行三', '行四']
  const draftEditPlanName = '方案-' + draftEditBase + '.md_mid'
  const draftEditCheckName = '验收-' + draftEditBase + '.md_mid'
  writeFileSync(join(draftEditDir, draftEditPlanName), draftEditOriginal.join('\n') + '\n', 'utf8')
  writeFileSync(join(draftEditDir, draftEditCheckName), '验收占位\n', 'utf8')
  const draftEditOps = [{ line: 2, text: '行二改' }, { line: 4, drop: true }, { line: 3, insert: '插入行' }]
  const draftEditExpected = draftEditOriginal.join('\n') + '\n'
  const draftEditPath = draftSavePlanDir + '/draft/' + draftEditPlanName
  const draftEditResult = await draftEditTools.draft.execute({ path: draftEditPath, edits: draftEditOps }, draftExecOf(draftEditRoot))
  check('DRAFT16 旧格式正文草稿的行级增删改不得写回（正文逐字保留）', readFileSync(join(draftEditDir, draftEditPlanName), 'utf8'), draftEditExpected)
  checkTrue('DRAFT17 旧格式草稿被拒时按磁盘原文回报 lineCount 且状态为 not-saved', draftEditResult !== null && typeof draftEditResult === 'object' && draftEditResult.status === 'not-saved' && draftEditResult.lineCount === draftEditOriginal.length && draftEditResult.error.includes('草稿不是 spec 待修区格式') && draftEditResult.error.includes('请重新调用 save_plan') && draftEditTools.io.length === 0)
  const draftEditBefore = readFileSync(join(draftEditDir, draftEditPlanName), 'utf8')
  let draftOverflowError = ''
  try { await draftEditTools.draft.execute({ path: draftEditPath, edits: [{ line: 1, text: '越界前' }, { line: draftEditOriginal.length + 5, text: '越界' }] }, draftExecOf(draftEditRoot)) } catch (error) { draftOverflowError = error instanceof Error ? error.message : String(error) }
  const draftLegacyJsonPath = await draftEditTools.draft.execute({ path: draftEditPath, edits: [{ jsonPath: 'tasks', value: [] }] }, draftExecOf(draftEditRoot))
  checkTrue('DRAFT18 旧格式草稿连越界行级与 jsonPath 编辑都不生效：不抛错、正文未被改动、零写盘', draftOverflowError === '' && draftLegacyJsonPath.status === 'not-saved' && draftLegacyJsonPath.error.includes('草稿不是 spec 待修区格式') && readFileSync(join(draftEditDir, draftEditPlanName), 'utf8') === draftEditBefore && draftEditTools.io.length === 0)
  // ⑧ 校验不通过：修改保留为 spec-draft JSON、诊断按 spec 字段路径报告（不再有渲染行号）。
  const draftDiagSpec = validDraftSpec()
  draftDiagSpec.tasks[0].expectations = []
  const draftDiagPair = await openRepairPair(draftDiagSpec, 'diag-report')
  const draftDiagResult = await draftDiagPair.edit([{ jsonPath: 'tasks[0].selfChecks', value: ['核对待修区结构'] }])
  checkTrue('DRAFT19 校验不通过 → saved-with-errors、修改已落盘保留、诊断仍指 spec.tasks[0].expectations', draftDiagResult !== null && typeof draftDiagResult === 'object' && draftDiagResult.status === 'saved-with-errors' && draftDiagResult.error.includes('spec.tasks[0].expectations') && draftDiagResult.error.includes('待修区已保存为 JSON 封装，未转正') && JSON.parse(draftDiagPair.envelope().json).tasks[0].selfChecks.join('|') === '核对待修区结构' && draftDiagPair.sameNames() && draftDiagPair.state.commits === 0 && draftDiagPair.formal().length === 0)
  // ⑨ 校验通过：转正到 savePlanDir 根（绝不是 draft 子目录），随后删除两份草稿。
  const draftPromoteSpec = validDraftSpec()
  draftPromoteSpec.tasks[0].expectations = []
  const draftPromotePair = await openRepairPair(draftPromoteSpec, 'promote-report')
  const draftPromoteFixed = JSON.parse(JSON.stringify(draftPromoteSpec))
  draftPromoteFixed.tasks[0].expectations = ['草稿转正后任务级期望成立']
  const draftPromoteRendered = draftRenderOf(draftPromoteFixed)
  const draftPromoteBase = draftPromotePair.planPath.split(/[\\/]/).at(-1).slice('方案-'.length, -'.md_mid'.length)
  const draftPromotedPlan = join(draftPromotePair.root, draftSavePlanDir, '方案-' + draftPromoteBase + '.md')
  const draftPromotedCheck = join(draftPromotePair.root, draftSavePlanDir, '验收-' + draftPromoteBase + '.md')
  const draftPromoteResult = await draftPromotePair.edit([{ jsonPath: 'tasks[0].expectations', value: draftPromoteFixed.tasks[0].expectations }])
  checkTrue('DRAFT20 校验通过 → promoted 且正式工件落在 savePlanDir 根（非 draft 子目录）', draftPromoteRendered.diagnostics.length === 0 && validateRealSavePlanContract(draftPromoteRendered.plan, draftPromoteRendered.checklist).ok === true && draftPromoteResult.status === 'promoted' && Array.isArray(draftPromoteResult.paths) && draftPromoteResult.paths.length === 2 && draftSamePath(draftPromoteResult.paths[0], draftPromotedPlan) && draftSamePath(draftPromoteResult.paths[1], draftPromotedCheck) && draftPromoteResult.error === '' && draftPromotePair.state.commits === 1)
  checkTrue('DRAFT21 转正后两份草稿被删除、正式工件正文含草稿修改', !existsSync(draftPromotePair.planPath) && !existsSync(draftPromotePair.checkPath) && existsSync(draftPromotedPlan) && existsSync(draftPromotedCheck) && readFileSync(draftPromotedPlan, 'utf8') === draftPromoteRendered.plan && readFileSync(draftPromotedCheck, 'utf8') === draftPromoteRendered.checklist)
  // ⑨-2 未探查标记：save_plan 与 edit_plan_draft 共用同一判定与同一时机（合同校验之前），
  //     期望值一律从模块出口 unexploredMarkerOf 与上面已建的合法夹具派生，不写死项目绝对路径。
  const { unexploredMarkerOf: draftMarkerOf } = await import('../../lib/save-tool-factories.js')
  const draftMarkerLine = '【待确认：' + draftEditBase + ' 未探查项】'
  checkTrue('DRAFT21a 未探查标记夹具自证：合法夹具本身不含标记、插入行被模块出口整体识别为标记', draftMarkerOf(draftValidPlanText) === null && draftMarkerOf(draftMarkerLine) === draftMarkerLine)
  // save_plan：命中标记即整批拒绝，草稿落盘与合同失败同款（两份 .md_mid），错误追加标记提示与草稿相对路径。
  const draftMarkerRoot = makeWTemp('dsh-plan-draft-marker')
  const draftMarkerTools = draftToolsFor(draftMarkerRoot, draftSavePlanDir)
  const draftMarkerDir = join(draftMarkerRoot, draftSavePlanDir, 'draft')
  // 标记由 spec 内容带入（任务标题），渲染产物里即出现标记 → 走未探查标记分支；草稿正文=渲染产物。
  const draftMarkerSpec = {
    dispatchNote: '上下文缺失：合法 spec',
    reviewNote: '上下文缺失：验收侧逐项复核',
    tasks: [{ title: '标记夹具任务' + draftMarkerLine, group: 'G1', expectations: ['标记夹具分支的新建产物可复核'], selfChecks: ['核对标记分支'], prohibitions: ['不得把占位正文当作合法输入'], formalAcceptance: ['check-1'], files: [draftCreateFile('g2-synthetic/draft-marker-target.js')] }],
    checks: [draftCheckSpec('check-1', '标记')],
  }
  const draftMarkerPair = draftRenderOf(draftMarkerSpec)
  let draftMarkerError = ''
  try { await draftMarkerTools.savePlan.execute({ spec: draftMarkerSpec }, draftExecOf(draftMarkerRoot)) } catch (error) { draftMarkerError = error instanceof Error ? error.message : String(error) }
  const draftMarkerNames = draftNamesOf(draftMarkerDir)
  const draftMarkerPlanName = draftMarkerNames.find((name) => name.startsWith('方案-'))
  const draftMarkerCheckName = draftMarkerNames.find((name) => name.startsWith('验收-'))
  const draftMarkerDraftPaths = [draftMarkerPlanName, draftMarkerCheckName].filter((name) => name !== undefined).map((name) => draftToPosix(join(draftSavePlanDir, 'draft', name)))
  const draftMarkerBase = draftMarkerPlanName === undefined ? '' : draftMarkerPlanName.slice('方案-'.length, -'.md_mid'.length)
  const draftMarkerDiskPair = draftMarkerPlanName === undefined || draftMarkerCheckName === undefined ? null : readSpecDraftPair(draftMarkerBase, readFileSync(join(draftMarkerDir, draftMarkerPlanName), 'utf8'), readFileSync(join(draftMarkerDir, draftMarkerCheckName), 'utf8'))
  checkTrue('DRAFT21b save_plan 命中未探查标记 → draft 目录仍落两份 .md_mid（spec-draft JSON 封装）、错误含标记提示与 edit_plan_draft 引导且零正式工件', draftMarkerOf(draftMarkerPair.plan) === draftMarkerLine && draftMarkerPair.diagnostics.length === 0 && draftMarkerNames.length === 2 && draftMarkerNames.every((name) => name.endsWith('.md_mid')) && draftMarkerPlanName !== undefined && draftMarkerCheckName !== undefined && draftMarkerDraftPaths.length === 2 && draftMarkerDiskPair !== null && typeof draftMarkerDiskPair.json === 'string' && JSON.stringify(JSON.parse(draftMarkerDiskPair.json)) === JSON.stringify(draftMarkerSpec) && draftMarkerError.startsWith('save_plan:') && draftMarkerError.includes('未探查/待确认标记') && draftMarkerError.includes('edit_plan_draft') && draftMarkerDraftPaths.every((value) => draftMarkerError.includes(value)) && draftMarkerTools.io.filter((entry) => entry.op === 'commit').length === 0)
  // edit_plan_draft：草稿正文本就是能通过校验的合法方案，标记只由本次编辑引入 → 拒绝只可能归因于标记判定。
  const draftMarkerEditRoot = makeWTemp('dsh-plan-draft-marker-edit')
  const draftMarkerEditTools = draftToolsFor(draftMarkerEditRoot, draftSavePlanDir)
  const draftMarkerEditDir = join(draftMarkerEditRoot, draftSavePlanDir, 'draft')
  mkdirSync(draftMarkerEditDir, { recursive: true })
  const draftMarkerEditBase = draftEditBase + '-marker'
  const draftMarkerEditPlanName = '方案-' + draftMarkerEditBase + '.md_mid'
  const draftMarkerEditCheckName = '验收-' + draftMarkerEditBase + '.md_mid'
  const draftMarkerEditSpec = JSON.parse(JSON.stringify(draftNullSpec))
  const draftMarkerEditTexts = encodeSpecDraft(draftMarkerEditBase, draftMarkerEditSpec)
  writeFileSync(join(draftMarkerEditDir, draftMarkerEditPlanName), draftMarkerEditTexts.planText, 'utf8')
  writeFileSync(join(draftMarkerEditDir, draftMarkerEditCheckName), draftMarkerEditTexts.checklistText, 'utf8')
  const draftMarkerEditBefore = readFileSync(join(draftMarkerEditDir, draftMarkerEditPlanName), 'utf8')
  const draftMarkerAttempted = JSON.parse(JSON.stringify(draftMarkerEditSpec))
  draftMarkerAttempted.dispatchNote = draftMarkerAttempted.dispatchNote + draftMarkerLine
  const draftMarkerEditResult = await draftMarkerEditTools.draft.execute({ path: draftSavePlanDir + '/draft/' + draftMarkerEditPlanName, edits: [{ jsonPath: 'dispatchNote', value: draftMarkerAttempted.dispatchNote }] }, draftExecOf(draftMarkerEditRoot))
  const draftMarkerPromotedPlan = join(draftMarkerEditRoot, draftSavePlanDir, '方案-' + draftMarkerEditBase + '.md')
  const draftMarkerPromotedCheck = join(draftMarkerEditRoot, draftSavePlanDir, '验收-' + draftMarkerEditBase + '.md')
  const draftMarkerEditDiagnostics = draftMarkerEditResult !== null && typeof draftMarkerEditResult === 'object' && Array.isArray(draftMarkerEditResult.diagnostics) ? draftMarkerEditResult.diagnostics : []
  checkTrue('DRAFT21c edit_plan_draft 命中未探查标记 → not-saved，候选方案诊断（spec 字段路径）和零写回', draftMarkerOf(draftMarkerAttempted.dispatchNote) === draftMarkerLine && draftMarkerEditResult !== null && typeof draftMarkerEditResult === 'object' && draftMarkerEditResult.status === 'not-saved' && draftMarkerEditResult.lineCount === draftLinesOf(draftMarkerEditBefore).length - 1 && readFileSync(join(draftMarkerEditDir, draftMarkerEditPlanName), 'utf8') === draftMarkerEditBefore && readFileSync(join(draftMarkerEditDir, draftMarkerEditCheckName), 'utf8') === draftMarkerEditTexts.checklistText && draftMarkerEditTools.io.length === 0 && !existsSync(draftMarkerPromotedPlan) && !existsSync(draftMarkerPromotedCheck) && draftMarkerEditDiagnostics.some((text) => text.includes(draftMarkerLine) && text.includes('本次候选方案（未写入）') && text.includes('spec.dispatchNote')) && typeof draftMarkerEditResult.error === 'string' && draftMarkerEditResult.error.includes('未探查/待确认标记'))
  // ⑨-3 未覆盖分支补强（DRAFT23-DRAFT26）：四条各自新建工厂实例，不复用本块既有实例；新增临时根一并纳入 DRAFT22 清理。
  //      期望正文全部由既有合法夹具派生（只改一行正文），不写死项目绝对路径或行号。

  const pairedMarkerOnDisk = '第一行\r第二行\r' + draftMarkerLine
  const pairedMarkerPlanPath = join(draftMarkerEditDir, draftMarkerEditPlanName)
  const pairedMarkerCheckPath = join(draftMarkerEditDir, draftMarkerEditCheckName)
  writeFileSync(pairedMarkerPlanPath, pairedMarkerOnDisk, 'utf8')
  const pairedMarkerResult = await draftMarkerEditTools.draft.execute({ path: pairedMarkerCheckPath, edits: [{ line: 1, text: '不应写入的验收文本' }] }, draftExecOf(draftMarkerEditRoot))
  checkTrue('DRAFT21d 编辑验收稿而配对方案是旧格式正文 → not-saved 且两份磁盘逐字不变', pairedMarkerResult.status === 'not-saved' && pairedMarkerResult.lineCount === draftLinesOf(draftMarkerEditTexts.checklistText).length - 1 && pairedMarkerResult.error.includes('待修区封装损坏、缺卷或两卷不匹配') && readFileSync(pairedMarkerPlanPath, 'utf8') === pairedMarkerOnDisk && readFileSync(pairedMarkerCheckPath, 'utf8') === draftMarkerEditTexts.checklistText && draftMarkerEditTools.io.length === 0)
  {
    const root = makeWTemp('dsh-draft-check-diagnostic')
    const tools = draftToolsFor(root, draftSavePlanDir)
    const dir = join(root, draftSavePlanDir, 'draft')
    const base = draftEditBase + '-check-context'
    const planName = '方案-' + base + '.md_mid'
    const checklistName = '验收-' + base + '.md_mid'
    const text = draftValidChecklistText.replace('- 验收组：R1', '- 验收组：G1')
    const expectedLine = text.split('\n').indexOf('- 验收组：G1') + 1
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, planName), draftValidPlanText, 'utf8')
    writeFileSync(join(dir, checklistName), text, 'utf8')
    const result = await tools.draft.execute({ path: draftToPosix(join(draftSavePlanDir, 'draft', checklistName)), edits: [] }, draftExecOf(root))
    const issue = 'checklist 检查1 字段「验收组」'
    checkTrue('DRAFT-07 旧格式草稿一律 not-saved，诊断仍可由 validator 独立复现、草稿逐字保留', expectedLine > 0 && result.status === 'not-saved'
      && result.error.includes('草稿不是 spec 待修区格式') && result.error.includes('请重新调用 save_plan')
      && validateRealSavePlanContract(draftValidPlanText, text).error.includes(issue)
      && existsSync(join(dir, planName)) && readFileSync(join(dir, checklistName), 'utf8') === text && readFileSync(join(dir, planName), 'utf8') === draftValidPlanText
      && tools.io.length === 0)
  }
  // DRAFT23 配对草稿缺失：只放 方案- 草稿、不建配对 验收- 草稿 → 修改先写回草稿，再返回「配对草稿不存在」，不转正、不建正式工件。
  const draftPairMissingRoot = makeWTemp('dsh-plan-draft-pair-missing')
  const draftPairMissingTools = draftToolsFor(draftPairMissingRoot, draftSavePlanDir)
  const draftPairMissingDir = join(draftPairMissingRoot, draftSavePlanDir, 'draft')
  mkdirSync(draftPairMissingDir, { recursive: true })
  const draftPairMissingBase = draftEditBase + '-pair-missing'
  const draftPairMissingName = '方案-' + draftPairMissingBase + '.md_mid'
  const draftPairMissingCheckName = '验收-' + draftPairMissingBase + '.md_mid'
  const draftPairMissingSpec = validDraftSpec()
  const draftPairMissingTexts = encodeSpecDraft(draftPairMissingBase, draftPairMissingSpec)
  writeFileSync(join(draftPairMissingDir, draftPairMissingName), draftPairMissingTexts.planText, 'utf8')
  const draftPairMissingResult = await draftPairMissingTools.draft.execute({ path: draftSavePlanDir + '/draft/' + draftPairMissingName, edits: [{ jsonPath: 'tasks[0].expectations', value: ['配对卷缺失用例的任务级期望'] }] }, draftExecOf(draftPairMissingRoot))
  checkTrue('DRAFT23 配对草稿缺失 → not-saved 且错误含「封装损坏、缺卷」、方案草稿零写回、无正式工件', draftPairMissingResult !== null && typeof draftPairMissingResult === 'object' && draftPairMissingResult.status === 'not-saved' && String(draftPairMissingResult.error).includes('待修区封装损坏、缺卷或两卷不匹配') && readFileSync(join(draftPairMissingDir, draftPairMissingName), 'utf8') === draftPairMissingTexts.planText && !existsSync(join(draftPairMissingDir, draftPairMissingCheckName)) && draftPairMissingTools.io.length === 0 && draftNamesOf(join(draftPairMissingRoot, draftSavePlanDir)).join('|') === 'draft')
  // DRAFT24 源核实失败：草稿正文的修改点指向不存在的路径，合同校验仍通过 → 源核实失败（草稿已写回保留、不转正）。
  const draftSourceFailRoot = makeWTemp('dsh-plan-draft-source-fail')
  const draftSourceFailTools = draftToolsFor(draftSourceFailRoot, draftSavePlanDir)
  const draftSourceFailDir = join(draftSourceFailRoot, draftSavePlanDir, 'draft')
  mkdirSync(draftSourceFailDir, { recursive: true })
  const draftSourceFailBase = draftEditBase + '-source-fail'
  const draftSourceFailName = '方案-' + draftSourceFailBase + '.md_mid'
  const draftSourceFailCheckName = '验收-' + draftSourceFailBase + '.md_mid'
  const draftSourceFailSpec = validDraftSpec()
  const draftSourceFailTargetPath = draftSourceFailSpec.tasks[0].files[0].path
  mkdirSync(dirname(join(draftSourceFailRoot, draftSourceFailTargetPath)), { recursive: true })
  writeFileSync(join(draftSourceFailRoot, draftSourceFailTargetPath), '已存在的目标', 'utf8')
  const draftSourceFailTexts = encodeSpecDraft(draftSourceFailBase, draftSourceFailSpec)
  writeFileSync(join(draftSourceFailDir, draftSourceFailName), draftSourceFailTexts.planText, 'utf8')
  writeFileSync(join(draftSourceFailDir, draftSourceFailCheckName), draftSourceFailTexts.checklistText, 'utf8')
  const draftSourceFailEditedSpec = JSON.parse(JSON.stringify(draftSourceFailSpec))
  draftSourceFailEditedSpec.tasks[0].files[0].points[0].action = draftSourceFailSpec.tasks[0].files[0].points[0].action + '（源核实失败用例）'
  const draftSourceFailEdited = encodeSpecDraft(draftSourceFailBase, draftSourceFailEditedSpec)
  const draftSourceFailResult = await draftSourceFailTools.draft.execute({ path: draftSavePlanDir + '/draft/' + draftSourceFailName, edits: [{ jsonPath: 'tasks[0].files[0].points[0].action', value: draftSourceFailEditedSpec.tasks[0].files[0].points[0].action }] }, draftExecOf(draftSourceFailRoot))
  checkTrue('DRAFT24 源核实失败 → 返回「源核实失败」且草稿仍为 spec-draft JSON 写回、无正式工件', draftSourceFailResult !== null && typeof draftSourceFailResult === 'object' && draftSourceFailResult.status === 'saved-with-errors' && Array.isArray(draftSourceFailResult.diagnostics) && draftSourceFailResult.diagnostics.length === 0 && !String(draftSourceFailResult.error).includes('edit_plan_draft: edit_plan_draft') && !String(draftSourceFailResult.error).includes('edit_plan_draft: save_plan') && String(draftSourceFailResult.error).includes('源核实失败') && String(draftSourceFailResult.error).includes('新建目标已存在') && readFileSync(join(draftSourceFailDir, draftSourceFailName), 'utf8') === draftSourceFailEdited.planText && readFileSync(join(draftSourceFailDir, draftSourceFailCheckName), 'utf8') === draftSourceFailEdited.checklistText && draftSourceFailTools.io.length === 1 && draftSourceFailTools.io[0].op === 'replace' && draftNamesOf(join(draftSourceFailRoot, draftSavePlanDir)).join('|') === 'draft')
  for (const kind of ['anchor', 'source', 'evidence', 'marker', 'replace-fail', 'commit-fail', 'summary']) {
    const spec = validDraftSpec()
    const summaryTitles = kind === 'summary' ? titlesAtSummaryLimit(spec) : null
    // 待修区是 spec-draft JSON：只能改已存在字段，所以留一条可修的任务级期望诊断作为「最后修复的一项」。
    spec.tasks[0].expectations = []
    if (kind === 'anchor') {
      spec.tasks[0].files[0].operation = 'modify'
      spec.tasks[0].files[0].encoding = 'utf-8'
      spec.tasks[0].files[0].points[0].anchor = '唯一锚点'
      spec.tasks[0].files[0].points[0].range = 'L2-2'
    }
    if (kind === 'evidence' || kind === 'replace-fail') spec.dispatchNote += ' 【探查者已核实】证据来源：missing.md'
    if (kind === 'marker') spec.dispatchNote += ' 【未探查】'
    if (summaryTitles !== null) spec.tasks[0].title = summaryTitles.over
    const pair = await openRepairPair(spec, kind, (deps, state) => {
      if (kind === 'replace-fail') {
        let renames = 0
        deps.atomicReplace = (dir, files, _ops, options) => {
          state.replacements += 1
          return replaceDraftPair(dir, files, { renameSync(from, to) {
            if (++renames === 2) throw new Error('注入第二卷换写失败')
            return renameSync(from, to)
          } }, options)
        }
      }
      if (kind === 'commit-fail') deps.atomicCommit = () => { state.commits += 1; throw new Error('注入正式提交失败') }
    })
    const initial = [pair.plan(), pair.checklist()]
    function writeSource(text) {
      const source = join(pair.root, spec.tasks[0].files[0].path)
      mkdirSync(dirname(source), { recursive: true })
      writeFileSync(source, text, 'utf8')
      return source
    }
    if (kind === 'anchor') writeSource('唯一锚点\n重复锚点\n重复锚点\n')
    const source = kind === 'source' ? writeSource('已存在的目标') : null
    const repair = [{ jsonPath: 'tasks[0].expectations', value: ['修完最后一项后的任务级期望'] }]
    let result = null
    let thrownError = ''
    try { result = await pair.edit(repair) } catch (error) { thrownError = error instanceof Error ? error.message : String(error) }
    if (kind === 'commit-fail') {
      checkTrue('DRAFT-S 正式提交失败，保留已修 JSON 和配对验收且不冒报成功', result.status === 'saved-with-errors' && Array.isArray(result.diagnostics) && result.diagnostics.length === 0 && !result.error.includes('edit_plan_draft: edit_plan_draft') && !result.error.includes('edit_plan_draft: save_plan') && result.error.includes('注入正式提交失败') && pair.state.commits === 1 && JSON.parse(pair.envelope().json).tasks[0].expectations.length === 1 && pair.checklist() === initial[1] && pair.sameNames() && pair.formal().length === 0)
    } else if (['marker', 'replace-fail'].includes(kind)) {
      const expected = { marker: '未探查/待确认标记', 'replace-fail': '注入第二卷换写失败' }[kind]
      const message = kind === 'replace-fail' ? thrownError : String(result === null ? '' : result.error)
      checkTrue('DRAFT-S ' + kind + ' 不转正，两卷原字节保留，无临时残留', message.includes(expected) && (kind === 'replace-fail' ? thrownError.startsWith('edit_plan_draft: 草稿写回失败：') : result.status === 'not-saved') && pair.state.commits === 0 && pair.plan() === initial[0] && pair.checklist() === initial[1] && pair.sameNames() && pair.formal().length === 0)
    } else {
      const expected = { anchor: '修改范围首行 L2 行无该原文', source: '源核实失败', evidence: '证据文件不存在', summary: '派遣摘要' }[kind]
      checkTrue('DRAFT-S ' + kind + ' 结构修完仍复验，保留 spec-draft JSON 并返回新行号', result.status === 'saved-with-errors' && Array.isArray(result.diagnostics) && result.diagnostics.length === 0 && !result.error.includes('edit_plan_draft: edit_plan_draft') && !result.error.includes('edit_plan_draft: save_plan') && result.error.includes(expected) && result.error.includes('按 jsonPath 修复') && result.lineCount === draftLinesOf(pair.plan()).length - 1 && draftSamePath(result.paths[0], pair.planPath) && pair.envelope() !== null && JSON.parse(pair.envelope().json).tasks[0].expectations.length === 1 && pair.sameNames() && pair.state.commits === 0 && pair.formal().length === 0)
      let edits = []
      if (kind === 'anchor') edits = [{ jsonPath: 'tasks[0].files[0].points[0].range', value: 'L1-1' }]
      if (summaryTitles !== null) edits = [{ jsonPath: 'tasks[0].title', value: summaryTitles.exact }]
      if (kind === 'source') unlinkSync(source)
      if (kind === 'evidence') writeFileSync(join(pair.root, 'missing.md'), '# 探查证据报告（夹具）\n', 'utf8')
      const done = await pair.edit(edits)
      checkTrue('DRAFT-S ' + kind + ' 核实后以同 base 双写正式文件', done.status === 'promoted' && pair.state.commits === 1 && Boolean(done.paths.every((path) => [pair.planPath, pair.checkPath].some((old) => draftSamePath(path, join(dirname(pair.dir), old.split(/[\\/]/).at(-1).replace(/\.md_mid$/, '.md')))))) && pair.formal().length === 2 && draftNamesOf(pair.dir).length === 0)
    }
  }
  // DRAFT25 证据核实失败：合法草稿另加一条【探查者已核实】·证据来源指向不存在的报告 → 证据核实失败，
  //      且报错只有单层 edit_plan_draft: 前缀：不出现双重前缀、也不出现 save_plan（任务1 修正后的返回口径）。
  const draftEvidenceRef = 'missing-report.md'
  const draftEvidenceLine = '【探查者已核实】·证据来源：' + draftEvidenceRef
  const draftEvidenceRoot = makeWTemp('dsh-plan-draft-evidence-fail')
  const draftEvidenceTools = draftToolsFor(draftEvidenceRoot, draftSavePlanDir)
  const draftEvidenceDir = join(draftEvidenceRoot, draftSavePlanDir, 'draft')
  mkdirSync(draftEvidenceDir, { recursive: true })
  const draftEvidenceBase = draftEditBase + '-evidence-fail'
  const draftEvidenceName = '方案-' + draftEvidenceBase + '.md_mid'
  const draftEvidenceCheckName = '验收-' + draftEvidenceBase + '.md_mid'
  const draftEvidenceSpec = validDraftSpec()
  draftEvidenceSpec.dispatchNote += ' ' + draftEvidenceLine
  const draftEvidenceTexts = encodeSpecDraft(draftEvidenceBase, draftEvidenceSpec)
  writeFileSync(join(draftEvidenceDir, draftEvidenceName), draftEvidenceTexts.planText, 'utf8')
  writeFileSync(join(draftEvidenceDir, draftEvidenceCheckName), draftEvidenceTexts.checklistText, 'utf8')
  const draftEvidenceEditedSpec = JSON.parse(JSON.stringify(draftEvidenceSpec))
  draftEvidenceEditedSpec.tasks[0].files[0].points[0].action = draftEvidenceSpec.tasks[0].files[0].points[0].action + '（证据核实失败用例）'
  const draftEvidenceEdited = encodeSpecDraft(draftEvidenceBase, draftEvidenceEditedSpec)
  const draftEvidenceResult = await draftEvidenceTools.draft.execute({ path: draftSavePlanDir + '/draft/' + draftEvidenceName, edits: [{ jsonPath: 'tasks[0].files[0].points[0].action', value: draftEvidenceEditedSpec.tasks[0].files[0].points[0].action }] }, draftExecOf(draftEvidenceRoot))
  const draftEvidenceError = draftEvidenceResult !== null && typeof draftEvidenceResult === 'object' && typeof draftEvidenceResult.error === 'string' ? draftEvidenceResult.error : ''
  const draftEvidencePrefixCount = draftEvidenceError.split('edit_plan_draft:').length - 1
  checkTrue('DRAFT25 证据核实失败 → 返回「证据文件不存在」且只带一层标记上下文（无工具名双前缀、无 save_plan）、草稿写回保留、无正式工件', JSON.stringify(extractProbeEvidenceRefs(draftEvidenceSpec.dispatchNote)) === JSON.stringify([draftEvidenceRef]) && draftEvidenceResult !== null && typeof draftEvidenceResult === 'object' && draftEvidenceResult.status === 'saved-with-errors' && Array.isArray(draftEvidenceResult.diagnostics) && draftEvidenceResult.diagnostics.length === 0 && draftEvidenceError.includes('【探查者已核实】证据文件不存在') && draftEvidencePrefixCount === 0 && !draftEvidenceError.includes('edit_plan_draft: edit_plan_draft') && !draftEvidenceError.includes('save_plan:') && readFileSync(join(draftEvidenceDir, draftEvidenceName), 'utf8') === draftEvidenceEdited.planText && readFileSync(join(draftEvidenceDir, draftEvidenceCheckName), 'utf8') === draftEvidenceEdited.checklistText && draftEvidenceTools.io.length === 1 && draftEvidenceTools.io[0].op === 'replace' && draftNamesOf(join(draftEvidenceRoot, draftSavePlanDir)).join('|') === 'draft')
  for (const [kind, reportBody, want] of [
    ['report', '\uFEFF# 探查证据报告（夹具）\r\n', 'promoted'],
    ['clue', '# 探查线索（夹具）\n', 'saved-with-errors'],
  ]) {
    const currentRoot = makeWTemp('dsh-draft-current-title-' + kind)
    const currentTools = draftToolsFor(currentRoot, draftSavePlanDir)
    writeFileSync(join(currentRoot, 'report.md'), reportBody, 'utf8')
    const currentSpec = structuredClone(draftNullSpec)
    currentSpec.dispatchNote += '【探查者已核实】证据来源：report.md'
    const acceptance = currentSpec.tasks[0].files[0].points[0].acceptance
    const rightLocation = acceptance.location
    acceptance.location = '同方案'
    let generateDraftError = ''
    try { await currentTools.savePlan.execute({ spec: currentSpec }, draftExecOf(currentRoot)) } catch (error) { generateDraftError = String(error.message) }
    const currentDraftDir = join(currentRoot, draftSavePlanDir, 'draft')
    const currentDraftNames = draftNamesOf(currentDraftDir)
    const currentChecklistName = currentDraftNames.find((name) => name.startsWith('验收-'))
    const currentPlanName = currentDraftNames.find((name) => name.startsWith('方案-'))
    if (!currentChecklistName || !currentPlanName) throw new Error('未生成当前草稿对：' + generateDraftError)
    const currentBase = currentChecklistName.slice('验收-'.length, -'.md_mid'.length)
    const text = readFileSync(join(currentDraftDir, currentChecklistName), 'utf8')
    const currentPlanState = readSpecDraftPair(currentBase, readFileSync(join(currentDraftDir, currentPlanName), 'utf8'), text)
    const currentPlanSpec = currentPlanState === null || typeof currentPlanState.json !== 'string' ? null : JSON.parse(currentPlanState.json)
    const locationPlaceholder = currentPlanSpec === null ? '' : String(currentPlanSpec.tasks[0].files[0].points[0].acceptance.location)
    const outcome = await currentTools.draft.execute({ path: draftSavePlanDir + '/draft/' + currentPlanName, edits: [{ jsonPath: 'tasks[0].files[0].points[0].acceptance.location', value: rightLocation }] }, draftExecOf(currentRoot))
    const committed = currentTools.io.filter((entry) => entry.op === 'commit').length
    checkTrue('DRAFT25 当前生成的草稿按文首报告类型转正·' + kind, generateDraftError.includes('edit_plan_draft') && locationPlaceholder === '同方案' && outcome.status === want && (kind === 'report' ? committed === 1 : committed === 0 && outcome.error.includes('缺「探查证据报告」标题') && existsSync(join(currentDraftDir, currentChecklistName))))
  }
  for (const [kind, reportBody, expectedError] of [
    ['ok', '# 探查证据报告（夹具）\n', ''],
    ['missing', null, '证据文件不存在'],
    ['clue-only', '# 探查线索（夹具）\n', '缺「探查证据报告」标题'],
  ]) {
    const root = makeWTemp('dsh-draft-spaced-evidence-' + kind)
    const tools = draftToolsFor(root, draftSavePlanDir)
    const ref = '证据 目录/线索-核对.md'
    if (reportBody !== null) {
      mkdirSync(dirname(join(root, ref)), { recursive: true })
      writeFileSync(join(root, ref), reportBody, 'utf8')
    }
    const tick = String.fromCharCode(96)
    const base = draftEditBase + '-spaced-' + kind
    const mid = join(draftSavePlanDir, 'draft', '方案-' + base + '.md_mid')
    const checkMid = join(draftSavePlanDir, 'draft', '验收-' + base + '.md_mid')
    const spacedSpec = validDraftSpec()
    spacedSpec.dispatchNote += ' 【探查者已核实】证据来源：' + tick + ref + tick
    const spacedTexts = encodeSpecDraft(base, spacedSpec)
    mkdirSync(dirname(join(root, mid)), { recursive: true })
    writeFileSync(join(root, mid), spacedTexts.planText, 'utf8')
    writeFileSync(join(root, checkMid), spacedTexts.checklistText, 'utf8')
    const result = await tools.draft.execute({ path: draftToPosix(mid), edits: [{ jsonPath: 'tasks[0].expectations', value: ['含空格证据用例的任务级期望'] }] }, draftExecOf(root))
    const commits = tools.io.filter(({ op }) => op === 'commit')
    if (expectedError === '') {
      check('DRAFT25 含空格证据核实成功后转正', [result.status, commits.length, result.paths.length], ['promoted', 1, 2])
    } else {
      checkTrue('DRAFT25 含空格无效证据保留草稿、不提交：' + kind, result.status === 'saved-with-errors' && String(result.error).includes(expectedError)
        && !String(result.error).includes('edit_plan_draft:') && !String(result.error).includes('save_plan') && commits.length === 0
        && existsSync(join(root, mid)) && existsSync(join(root, checkMid)))
    }
  }
  // DRAFT26 转正落盘失败：注入抛错的 atomicCommit 桩 → 该分支返回 saved-with-errors（plan-draft-tool.js 转正 catch 内，
  //      不是抛错），草稿两份仍在、savePlanDir 根零正式工件；commit 桩确实被调用一次以证明走到了转正落盘。
  const draftPromoteFailRoot = makeWTemp('dsh-plan-draft-promote-fail')
  const draftPromoteFailIo = []
  const draftPromoteFailWriteFiles = (dir, files) => {
    mkdirSync(dir, { recursive: true })
    for (const file of files) writeFileSync(join(dir, file.name), file.content, 'utf8')
  }
  const draftPromoteFailTool = createPlanDraftToolFactories({
    savePlanDir: draftSavePlanDir,
    atomicCommit: (dir, base, files) => { draftPromoteFailIo.push({ op: 'commit', dir, base, files }); throw new Error('注入的转正落盘失败') },
    atomicReplace: (dir, files) => { draftPromoteFailIo.push({ op: 'replace', dir, files }); draftPromoteFailWriteFiles(dir, files) },
    getPathContext: () => createPathContext({ workspaceRoot: draftPromoteFailRoot, hostDataRoot: isolatedDshHome }),
  }).defineEditPlanDraft()
  const draftPromoteFailDir = join(draftPromoteFailRoot, draftSavePlanDir, 'draft')
  const draftPromoteFailRootDir = join(draftPromoteFailRoot, draftSavePlanDir)
  mkdirSync(draftPromoteFailDir, { recursive: true })
  const draftPromoteFailBase = draftEditBase + '-promote-fail'
  const draftPromoteFailName = '方案-' + draftPromoteFailBase + '.md_mid'
  const draftPromoteFailCheckName = '验收-' + draftPromoteFailBase + '.md_mid'
  const draftPromoteFailSpec = validDraftSpec()
  const draftPromoteFailTexts = encodeSpecDraft(draftPromoteFailBase, draftPromoteFailSpec)
  writeFileSync(join(draftPromoteFailDir, draftPromoteFailName), draftPromoteFailTexts.planText, 'utf8')
  writeFileSync(join(draftPromoteFailDir, draftPromoteFailCheckName), draftPromoteFailTexts.checklistText, 'utf8')
  const draftPromoteFailActionPath = 'tasks[0].files[0].points[0].action'
  const draftPromoteFailNextAction = draftPromoteFailSpec.tasks[0].files[0].points[0].action + '（转正落盘失败用例）'
  const draftPromoteFailEditedSpec = JSON.parse(JSON.stringify(draftPromoteFailSpec))
  draftPromoteFailEditedSpec.tasks[0].files[0].points[0].action = draftPromoteFailNextAction
  const draftPromoteFailEdited = encodeSpecDraft(draftPromoteFailBase, draftPromoteFailEditedSpec)
  const draftPromoteFailResult = await draftPromoteFailTool.execute({ path: draftSavePlanDir + '/draft/' + draftPromoteFailName, edits: [{ jsonPath: draftPromoteFailActionPath, value: draftPromoteFailNextAction }] }, draftExecOf(draftPromoteFailRoot))
  checkTrue('DRAFT26 转正落盘失败 → saved-with-errors、精确失败提示、两份草稿保留且无正式工件', draftPromoteFailResult !== null && typeof draftPromoteFailResult === 'object' && draftPromoteFailResult.status === 'saved-with-errors' && draftPromoteFailResult.error === '本次转正失败：注入的转正落盘失败。草稿已保留。' && draftPromoteFailIo.length === 2 && draftPromoteFailIo[0].op === 'replace' && draftPromoteFailIo[1].op === 'commit' && draftSamePath(draftPromoteFailIo[1].dir, draftPromoteFailRootDir) && draftPromoteFailIo.filter((entry) => entry.op === 'commit').length === 1 && readFileSync(join(draftPromoteFailDir, draftPromoteFailName), 'utf8') === draftPromoteFailEdited.planText && readFileSync(join(draftPromoteFailDir, draftPromoteFailCheckName), 'utf8') === draftPromoteFailTexts.checklistText && !existsSync(join(draftPromoteFailRootDir, '方案-' + draftPromoteFailBase + '.md')) && !existsSync(join(draftPromoteFailRootDir, '验收-' + draftPromoteFailBase + '.md')) && draftNamesOf(draftPromoteFailRootDir).join('|') === 'draft')
  const blockedFormalCheck = join(draftPromoteFailRootDir, '验收-' + draftPromoteFailBase + '.md')
  const blockedFormalPlan = join(draftPromoteFailRootDir, '方案-' + draftPromoteFailBase + '.md')
  const blockedDraftPlan = join(draftPromoteFailDir, draftPromoteFailName)
  const olderFormalText = '已经存在的旧验收，不是本次内容'
  writeFileSync(blockedFormalCheck, olderFormalText, 'utf8')
  const collisionDeps = {
    savePlanDir: draftSavePlanDir,
    atomicReplace: draftPromoteFailWriteFiles,
    getPathContext: () => createPathContext({ workspaceRoot: draftPromoteFailRoot }),
  }
  const collisionTool = createPlanDraftToolFactories({ ...collisionDeps, atomicCommit: commitDraftPair }).defineEditPlanDraft()
  const collisionText = draftPromoteFailNextAction + '（完整同名冲突）'
  const collisionSpec = JSON.parse(JSON.stringify(draftPromoteFailSpec))
  collisionSpec.tasks[0].files[0].points[0].action = collisionText
  const collisionDraftTexts = encodeSpecDraft(draftPromoteFailBase, collisionSpec)
  const collisionResult = await collisionTool.execute({ path: blockedDraftPlan, edits: [{ jsonPath: draftPromoteFailActionPath, value: collisionText }] }, draftExecOf(draftPromoteFailRoot))
  const collisionReason = 'atomicCommit: 阶段=准备目标；原始失败=预存目标已存在：' + blockedFormalCheck
  checkTrue('DRAFT26a 实际提交遇到单份旧正式验收：精确原因，正式不覆盖，最新方案仍在草稿', collisionResult.status === 'saved-with-errors' && collisionResult.error === '本次转正失败：' + collisionReason + '。草稿已保留。' && readFileSync(blockedFormalCheck, 'utf8') === olderFormalText && !existsSync(blockedFormalPlan) && readFileSync(blockedDraftPlan, 'utf8') === collisionDraftTexts.planText && readFileSync(join(draftPromoteFailDir, draftPromoteFailCheckName), 'utf8') === collisionDraftTexts.checklistText)
  const missingCommitTool = createPlanDraftToolFactories(collisionDeps).defineEditPlanDraft()
  const missingCommitResult = await missingCommitTool.execute({ path: blockedDraftPlan, edits: [] }, draftExecOf(draftPromoteFailRoot))
  checkTrue('DRAFT26b 缺转正依赖只报原因和草稿保留，维持结构及已写回内容', missingCommitResult.status === 'saved-with-errors' && missingCommitResult.error === '本次转正失败：缺少 atomicCommit 依赖。草稿已保留。' && readFileSync(blockedDraftPlan, 'utf8') === collisionDraftTexts.planText && readFileSync(join(draftPromoteFailDir, draftPromoteFailCheckName), 'utf8') === collisionDraftTexts.checklistText && readFileSync(blockedFormalCheck, 'utf8') === olderFormalText)
  // DRAFT27 真实 output 契约：DRAFT 系列其余用例都用只含 name/description/parameters 的手写桩，从不读 .output；
  // 这里用 createPlanDraftToolFactories 取真实定义（只断言定义、不调 execute，故不传 atomicCommit/atomicReplace/getPathContext）。
  // 断言照 AS4e/AS4f 范式：宿主按数组消费 content，裸字符串会崩 spill-policy/PTC；只锁结构与键集，不锁描述文案（沿用 SCHEMA1 纪律）。
  const draftRealTool = createPlanDraftToolFactories({ savePlanDir: draftSavePlanDir }).defineEditPlanDraft()
  const draftRealOutput = draftRealTool.output !== undefined && draftRealTool.output !== null && typeof draftRealTool.output === 'object' ? draftRealTool.output : null
  const draftRealRenderValue = { status: 'promoted', paths: [draftSavePlanDir + '/方案-x.md', draftSavePlanDir + '/验收-x.md'], lineCount: 12, diagnostics: ['位置：第 3 行 样例行'], error: '' }
  const draftParseContentBlock = (content) => {
    if (!Array.isArray(content) || content.length !== 1) return null
    const block = content[0]
    if (block === null || typeof block !== 'object' || block.type !== 'text' || typeof block.text !== 'string') return null
    try { return JSON.parse(block.text) } catch { return null }
  }
  const draftRealRender = draftRealOutput !== null && typeof draftRealOutput.render === 'function' ? draftRealOutput.render({}, draftRealRenderValue) : null
  checkTrue('DRAFT27 output.render 返回恰一个 text ContentBlock（真实定义非手写桩；宿主按数组消费 content，裸字符串会崩 spill-policy/PTC）', Array.isArray(draftRealRender) && draftRealRender.length === 1 && draftRealRender[0] !== null && typeof draftRealRender[0] === 'object' && draftRealRender[0].type === 'text' && typeof draftRealRender[0].text === 'string')
  check('DRAFT27a output.render 正文是返回值整体 JSON（status/paths/lineCount/diagnostics/error 五字段逐字保真）', draftParseContentBlock(draftRealRender), draftRealRenderValue)
  const draftRealSchema = draftRealOutput !== null && draftRealOutput.schema !== undefined && draftRealOutput.schema !== null && typeof draftRealOutput.schema === 'object' ? draftRealOutput.schema : null
  const draftRealSchemaKeys = draftRealSchema !== null && draftRealSchema.properties !== null && typeof draftRealSchema.properties === 'object' ? Object.keys(draftRealSchema.properties).sort() : []
  const draftRealRequired = draftRealSchema !== null && Array.isArray(draftRealSchema.required) ? draftRealSchema.required.slice().sort() : null
  const draftRealExpectedKeys = ['status', 'paths', 'lineCount', 'diagnostics', 'error'].sort()
  checkTrue('DRAFT27b output.schema 结构契约：properties 键集恰为 status/paths/lineCount/diagnostics/error、required 为同五字段、additionalProperties 为 false（不锁描述文案）', draftRealSchema !== null && JSON.stringify(draftRealSchemaKeys) === JSON.stringify(draftRealExpectedKeys) && draftRealRequired !== null && JSON.stringify(draftRealRequired) === JSON.stringify(draftRealExpectedKeys) && draftRealSchema.additionalProperties === false)
  // DRAFT27c 取值域与类型契约：status 的 enum 恰三值且顺序按源码 STATUS_PROMOTED → STATUS_SAVED_WITH_ERRORS → STATUS_NOT_SAVED；
  // 五字段 type 逐字段对齐源码；仍不锁 description 文案（沿用 SCHEMA1 纪律）。
  const draftRealPropOf = (name) => (draftRealSchema !== null && draftRealSchema.properties !== null && typeof draftRealSchema.properties === 'object' && draftRealSchema.properties[name] !== null && typeof draftRealSchema.properties[name] === 'object' ? draftRealSchema.properties[name] : null)
  const draftRealTypeOf = (name) => { const prop = draftRealPropOf(name); return prop === null || prop.type === undefined ? null : prop.type }
  const draftRealStatusProp = draftRealPropOf('status')
  check('DRAFT27c output.schema 取值域与类型契约（status.enum 恰为 promoted→saved-with-errors→not-saved 三值且顺序与源码一致；status/paths/lineCount/diagnostics/error 的 type 逐字段与源码一致；不锁 description 文案）', {
    statusEnum: draftRealStatusProp !== null && Array.isArray(draftRealStatusProp.enum) ? draftRealStatusProp.enum : null,
    types: { status: draftRealTypeOf('status'), paths: draftRealTypeOf('paths'), lineCount: draftRealTypeOf('lineCount'), diagnostics: draftRealTypeOf('diagnostics'), error: draftRealTypeOf('error') },
  }, {
    statusEnum: ['promoted', 'saved-with-errors', 'not-saved'],
    types: { status: 'string', paths: 'array', lineCount: 'integer', diagnostics: 'array', error: 'string' },
  })
  // DRAFT28 编辑「验收-」草稿（isPlanDraft=false）：与该块既有编辑用例（草稿名全为「方案-」前缀）互补的分支。
  // 必须成对放草稿，否则先命中「配对草稿不存在」；对验收草稿只做不破坏合法性的行级改写（带检查/期望/验收证据前缀的三行加后缀），
  // 该分支 planText 取未编辑的配对方案、checklistText 取编辑后的验收——与 DRAFT21（编辑方案）方向相反；新用例新建工厂实例，不复用本块既有实例。
  const draftCheckEditRoot = makeWTemp('dsh-plan-draft-check-edit')
  const draftCheckEditTools = draftToolsFor(draftCheckEditRoot, draftSavePlanDir)
  const draftCheckEditDir = join(draftCheckEditRoot, draftSavePlanDir, 'draft')
  mkdirSync(draftCheckEditDir, { recursive: true })
  const draftCheckEditBase = draftEditBase + '-check-edit'
  const draftCheckEditPlanName = '方案-' + draftCheckEditBase + '.md_mid'
  const draftCheckEditCheckName = '验收-' + draftCheckEditBase + '.md_mid'
  const draftCheckEditSpec = validDraftSpec()
  const draftCheckEditTexts = encodeSpecDraft(draftCheckEditBase, draftCheckEditSpec)
  writeFileSync(join(draftCheckEditDir, draftCheckEditPlanName), draftCheckEditTexts.planText, 'utf8')
  writeFileSync(join(draftCheckEditDir, draftCheckEditCheckName), draftCheckEditTexts.checklistText, 'utf8')
  const draftCheckEditResult = await draftCheckEditTools.draft.execute({ path: draftSavePlanDir + '/draft/' + draftCheckEditCheckName, edits: [{ jsonPath: 'checks[0].evidence', value: ['草稿验收卷编辑用例'] }] }, draftExecOf(draftCheckEditRoot))
  const draftCheckEditRootDir = join(draftCheckEditRoot, draftSavePlanDir)
  const draftCheckEditPromotedPlan = join(draftCheckEditRootDir, '方案-' + draftCheckEditBase + '.md')
  const draftCheckEditPromotedCheck = join(draftCheckEditRootDir, '验收-' + draftCheckEditBase + '.md')
  checkTrue('DRAFT28 编辑「验收-」草稿 → not-saved 且要求改配对方案卷，两份草稿逐字零写回、零转正', draftCheckEditResult !== null && typeof draftCheckEditResult === 'object' && draftCheckEditResult.status === 'not-saved' && String(draftCheckEditResult.error).includes('请编辑配对方案卷的待修区') && draftCheckEditResult.lineCount === draftLinesOf(draftCheckEditTexts.checklistText).length - 1 && readFileSync(join(draftCheckEditDir, draftCheckEditPlanName), 'utf8') === draftCheckEditTexts.planText && readFileSync(join(draftCheckEditDir, draftCheckEditCheckName), 'utf8') === draftCheckEditTexts.checklistText && draftCheckEditTools.io.length === 0 && !existsSync(draftCheckEditPromotedPlan) && !existsSync(draftCheckEditPromotedCheck))
  // ⑨-4 DRAFT29-DRAFT32：applyEdits 的 XOR/缺操作矩阵、空 edits 契约、save_plan 与 edit_plan_draft 两侧草稿写失败降级。
  // execute 在这些分支上是抛出异常（不是返回失败对象），断言一律 try/catch 捕获 message；四组各自新建工厂实例，
  // 不复用本块既有实例（DRAFT23/24/25 断言 io.length===1、DRAFT26 与 DRAFT28 断言 ===2，复用会互相污染计数）。
  const draftBrokenWriteToolsFor = (root, savePlanDir, failMessage) => {
    const io = []
    const deps = {
      savePlanDir,
      // 本组用例绝不应转正：atomicCommit 只记一次调用并抛出，供断言取证。
      atomicCommit: (dir, base, files) => { io.push({ op: 'commit', dir, base, files }); throw new Error('意外调用 atomicCommit：' + failMessage) },
      // 记录调用即抛：模拟草稿落盘/写回失败，且保证磁盘零变化（不写任何文件）。
      atomicReplace: (dir, files) => { io.push({ op: 'replace', dir, files }); throw new Error(failMessage) },
      getPathContext: () => createPathContext({ workspaceRoot: root, hostDataRoot: isolatedDshHome }),
    }
    return { io, savePlan: createSaveToolFactories(deps).defineSavePlan(), draft: createPlanDraftToolFactories(deps).defineEditPlanDraft() }
  }
  // ① DRAFT29 jsonPath 编辑校验矩阵：执行序仍是「读草稿 → 识别待修区 → 预审整批 → 才写回」，
  //    任一条不合法即整批不生效并返回 not-saved；每条子用例先落一份合法 spec-draft 草稿，避免退化成「草稿不存在」。
  const draftOverlapEdits = [{ jsonPath: 'tasks[0].selfChecks', value: ['换整组'] }, { jsonPath: 'spec.tasks[0].selfChecks[0]', value: '换单项' }]
  const draftOverlapError = 'edit_plan_draft: 字段路径冲突：tasks[0].selfChecks 与 spec.tasks[0].selfChecks[0] 不能同批修改（整批不生效，未写入任何修改）'
  const draftXorCases = [
    { label: 'line 与 jsonPath 并存', fragment: 'line 编辑不支持：请改用 jsonPath 与 value', edits: [{ line: 1, jsonPath: 'checks', value: [] }] },
    { label: '缺 jsonPath', fragment: '缺少 jsonPath：必须给出形如 tasks[0].files[0].points[0].anchor 的字段路径', edits: [{ value: [] }] },
    { label: '缺 value', fragment: '缺少 value：按 jsonPath 写入该字段的新值', edits: [{ jsonPath: 'tasks[0].title' }] },
    { label: 'jsonPath 不合法', fragment: '不是合法的字段路径', edits: [{ jsonPath: 'tasks[0].title[', value: 'x' }] },
    { label: '字段不存在', fragment: '不存在字段 noSuchKey', edits: [{ jsonPath: 'tasks[0].noSuchKey', value: 'x' }] },
    { label: '下标越界', fragment: '下标 [9] 越界', edits: [{ jsonPath: 'tasks[9].title', value: 'x' }] },
    { label: '同字段重复', fragment: '.jsonPath 重复', edits: [{ jsonPath: 'tasks[0].title', value: 'a' }, { jsonPath: 'spec.tasks[0].title', value: 'b' }] },
    { label: '父路径在前', fragment: '字段路径冲突', edits: draftOverlapEdits, exactError: draftOverlapError },
    { label: '子路径在前', fragment: '字段路径冲突', edits: [...draftOverlapEdits].reverse(), exactError: draftOverlapError },
  ]
  const draftXorRoots = []
  for (const draftXorCase of draftXorCases) {
    const draftXorRoot = makeWTemp('dsh-plan-draft-xor-' + draftXorCase.label)
    const draftXorTools = draftToolsFor(draftXorRoot, draftSavePlanDir)
    const draftXorDir = join(draftXorRoot, draftSavePlanDir, 'draft')
    mkdirSync(draftXorDir, { recursive: true })
    const draftXorName = '方案-' + draftEditBase + '-xor.md_mid'
    const draftXorPath = join(draftXorDir, draftXorName)
    const draftXorCheckPath = join(draftXorDir, draftXorName.replace('方案-', '验收-'))
    const draftXorTexts = encodeSpecDraft(draftEditBase + '-xor', validDraftSpec())
    writeFileSync(draftXorPath, draftXorTexts.planText, 'utf8')
    writeFileSync(draftXorCheckPath, draftXorTexts.checklistText, 'utf8')
    const draftXorResult = await draftXorTools.draft.execute({ path: draftSavePlanDir + '/draft/' + draftXorName, edits: draftXorCase.edits }, draftExecOf(draftXorRoot))
    checkTrue('DRAFT29 edits 的 ' + draftXorCase.label + ' → 返回 not-saved 且 error 含「整批不生效」与「' + draftXorCase.fragment + '」（已到 jsonPath 预审，不是更早的「草稿不存在」）、草稿磁盘内容零变化、零写盘', draftXorResult !== null && typeof draftXorResult === 'object' && draftXorResult.status === 'not-saved' && draftXorResult.error.includes('整批不生效') && draftXorResult.error.includes(draftXorCase.fragment) && !draftXorResult.error.includes('草稿不存在') && readFileSync(draftXorPath, 'utf8') === draftXorTexts.planText && draftXorTools.io.length === 0)
    draftXorRoots.push(draftXorRoot)
    if (draftXorCase.exactError !== undefined) {
      checkTrue('DRAFT29 ' + draftXorCase.label + '：单行冲突提示、两卷原字节、零转正', draftXorResult?.error === draftXorCase.exactError && isDeepStrictEqual(draftXorResult.diagnostics, []) && Buffer.from(draftXorTexts.planText).equals(readFileSync(draftXorPath)) && Buffer.from(draftXorTexts.checklistText).equals(readFileSync(draftXorCheckPath)) && draftXorTools.io.length === 0 && !draftNamesOf(join(draftXorRoot, draftSavePlanDir)).some(name => name.endsWith('.md')))
    }
  }
  // ② DRAFT30 空数组 edits 契约：合法且合同本就通过的成对草稿 + edits: [] → 零编辑、直接重跑全套检测并转正；
  //    正式工件逐字等于草稿原文（写回落地的是同一内容，转正取 editedText）。
  const draftEmptyEditsRoot = makeWTemp('dsh-plan-draft-empty-edits')
  const draftEmptyEditsTools = draftToolsFor(draftEmptyEditsRoot, draftSavePlanDir)
  const draftEmptyEditsDir = join(draftEmptyEditsRoot, draftSavePlanDir, 'draft')
  mkdirSync(draftEmptyEditsDir, { recursive: true })
  const draftEmptyEditsBase = draftEditBase + '-empty-edits'
  const draftEmptyEditsPlanName = '方案-' + draftEmptyEditsBase + '.md_mid'
  const draftEmptyEditsCheckName = '验收-' + draftEmptyEditsBase + '.md_mid'
  const draftEmptyEditsSpec = validDraftSpec()
  const draftEmptyEditsTexts = encodeSpecDraft(draftEmptyEditsBase, draftEmptyEditsSpec)
  writeFileSync(join(draftEmptyEditsDir, draftEmptyEditsPlanName), draftEmptyEditsTexts.planText, 'utf8')
  writeFileSync(join(draftEmptyEditsDir, draftEmptyEditsCheckName), draftEmptyEditsTexts.checklistText, 'utf8')
  const draftEmptyEditsRendered = draftRenderOf(draftEmptyEditsSpec)
  const draftEmptyEditsContract = validateRealSavePlanContract(draftEmptyEditsRendered.plan, draftEmptyEditsRendered.checklist)
  const draftEmptyEditsResult = await draftEmptyEditsTools.draft.execute({ path: draftSavePlanDir + '/draft/' + draftEmptyEditsPlanName, edits: [] }, draftExecOf(draftEmptyEditsRoot))
  const draftEmptyEditsRootDir = join(draftEmptyEditsRoot, draftSavePlanDir)
  const draftEmptyEditsPromotedPlan = join(draftEmptyEditsRootDir, '方案-' + draftEmptyEditsBase + '.md')
  const draftEmptyEditsPromotedCheck = join(draftEmptyEditsRootDir, '验收-' + draftEmptyEditsBase + '.md')
  checkTrue('DRAFT30 edits 为空数组 → 零编辑直接重跑检测并 promoted、正式方案/验收逐字等于渲染产物、两份草稿不残留', draftEmptyEditsContract.ok === true && draftEmptyEditsResult !== null && typeof draftEmptyEditsResult === 'object' && draftEmptyEditsResult.status === 'promoted' && draftEmptyEditsResult.error === '' && Array.isArray(draftEmptyEditsResult.paths) && draftEmptyEditsResult.paths.length === 2 && draftSamePath(draftEmptyEditsResult.paths[0], draftEmptyEditsPromotedPlan) && draftSamePath(draftEmptyEditsResult.paths[1], draftEmptyEditsPromotedCheck) && draftEmptyEditsTools.io.length === 1 && draftEmptyEditsTools.io[0].op === 'commit' && draftSamePath(draftEmptyEditsTools.io[0].dir, draftEmptyEditsRootDir) && readFileSync(draftEmptyEditsPromotedPlan, 'utf8') === draftEmptyEditsRendered.plan && readFileSync(draftEmptyEditsPromotedCheck, 'utf8') === draftEmptyEditsRendered.checklist && !existsSync(join(draftEmptyEditsDir, draftEmptyEditsPlanName)) && !existsSync(join(draftEmptyEditsDir, draftEmptyEditsCheckName)))
  // ③ DRAFT31 save_plan 侧 dumpDrafts 写失败降级：注入抛错的 atomicReplace，夹具用非摘要超限的合同失败（draftInvalidPair）；
  //    断言最终抛出的仍是原本的校验失败报错（未被掩盖），末尾恰为该降级说明（带「草稿未写成」与注入错误本身）。
  const draftDumpFailRoot = makeWTemp('dsh-plan-draft-dump-fail')
  const draftDumpFailFailure = 'DRAFT31 注入的草稿写失败（atomicReplace 桩）'
  const draftDumpFailTools = draftBrokenWriteToolsFor(draftDumpFailRoot, draftSavePlanDir, draftDumpFailFailure)
  let draftDumpFailError = ''
  try { await draftDumpFailTools.savePlan.execute({ spec: draftInvalidSpec }, draftExecOf(draftDumpFailRoot)) } catch (error) { draftDumpFailError = error instanceof Error ? error.message : String(error) }
  const draftDumpFailSuffix = draftDumpFailError.endsWith('（草稿未写成：' + draftDumpFailFailure + '）') ? '（草稿未写成：' + draftDumpFailFailure + '）' : ''
  checkTrue('DRAFT31 save_plan 草稿写失败 → 仍抛原校验失败报错（未被掩盖）、末尾恰为「（草稿未写成：注入错误）」（非「未解析到可写的草稿目录」降级）、零 commit 零落盘', draftInvalidPair.diagnostics.length > 0 && draftDumpFailError.startsWith('save_plan: spec 结构规范失败：') && draftInvalidPair.diagnostics.every((text) => draftDumpFailError.includes(text)) && draftDumpFailSuffix === '（草稿未写成：' + draftDumpFailFailure + '）' && !draftDumpFailError.includes('可用 edit_plan_draft') && !draftDumpFailError.includes('草稿：') && draftDumpFailTools.io.length === 1 && draftDumpFailTools.io[0].op === 'replace' && draftDumpFailTools.io.filter((entry) => entry.op === 'commit').length === 0 && draftNamesOf(join(draftDumpFailRoot, draftSavePlanDir)).join('|') === '')
  // ④ DRAFT32 edit 侧草稿写回失败：同样注入抛错的 atomicReplace，对白名单内合法成对草稿执行一次合法 edits。
  const draftWriteBackFailRoot = makeWTemp('dsh-plan-draft-write-back-fail')
  const draftWriteBackFailFailure = 'DRAFT32 注入的草稿写回失败（atomicReplace 桩）'
  const draftWriteBackFailTools = draftBrokenWriteToolsFor(draftWriteBackFailRoot, draftSavePlanDir, draftWriteBackFailFailure)
  const draftWriteBackFailDir = join(draftWriteBackFailRoot, draftSavePlanDir, 'draft')
  mkdirSync(draftWriteBackFailDir, { recursive: true })
  const draftWriteBackFailBase = draftEditBase + '-write-back-fail'
  const draftWriteBackFailPlanName = '方案-' + draftWriteBackFailBase + '.md_mid'
  const draftWriteBackFailCheckName = '验收-' + draftWriteBackFailBase + '.md_mid'
  const draftWriteBackFailSpec = validDraftSpec()
  const draftWriteBackFailTexts = encodeSpecDraft(draftWriteBackFailBase, draftWriteBackFailSpec)
  writeFileSync(join(draftWriteBackFailDir, draftWriteBackFailPlanName), draftWriteBackFailTexts.planText, 'utf8')
  writeFileSync(join(draftWriteBackFailDir, draftWriteBackFailCheckName), draftWriteBackFailTexts.checklistText, 'utf8')
  const draftWriteBackFailNextAction = draftWriteBackFailSpec.tasks[0].files[0].points[0].action + '（草稿写回失败用例）'
  let draftWriteBackFailError = ''
  try { await draftWriteBackFailTools.draft.execute({ path: draftSavePlanDir + '/draft/' + draftWriteBackFailPlanName, edits: [{ jsonPath: 'tasks[0].files[0].points[0].action', value: draftWriteBackFailNextAction }] }, draftExecOf(draftWriteBackFailRoot)) } catch (error) { draftWriteBackFailError = error instanceof Error ? error.message : String(error) }
  checkTrue('DRAFT32 草稿写回失败 → 抛出「edit_plan_draft: 草稿写回失败」且带注入错误、草稿磁盘内容零变化（两份草稿仍在且逐字未变）、无转正工件、零 commit', draftWriteBackFailError.startsWith('edit_plan_draft: 草稿写回失败：') && draftWriteBackFailError.includes(draftWriteBackFailFailure) && draftWriteBackFailTools.io.length === 1 && draftWriteBackFailTools.io[0].op === 'replace' && readFileSync(join(draftWriteBackFailDir, draftWriteBackFailPlanName), 'utf8') === draftWriteBackFailTexts.planText && readFileSync(join(draftWriteBackFailDir, draftWriteBackFailCheckName), 'utf8') === draftWriteBackFailTexts.checklistText && draftNamesOf(draftWriteBackFailDir).length === 2 && draftNamesOf(join(draftWriteBackFailRoot, draftSavePlanDir)).filter((name) => name.endsWith('.md')).length === 0)
  const lineEditBase = 'line-semantics'
  const lineEditName = '方案-' + lineEditBase + '.md_mid'
  const lineEditCheckName = '验收-' + lineEditBase + '.md_mid'
  const lineEditPath = join(draftEditDir, lineEditName)
  const lineEditCheckPath = join(draftEditDir, lineEditCheckName)
  const applyDraftEdit = (edits) => draftEditTools.draft.execute({ path: lineEditPath, edits }, draftExecOf(draftEditRoot))
  // 待修区留一条不修掉的 spec 诊断，保证每次编辑都是「有改动但未通过」→ 写回 + saved-with-errors。
  const lineEditSpec = validDraftSpec()
  lineEditSpec.tasks[0].expectations = []
  const lineEditTexts = encodeSpecDraft(lineEditBase, lineEditSpec)
  writeFileSync(lineEditPath, lineEditTexts.planText, 'utf8')
  writeFileSync(lineEditCheckPath, lineEditTexts.checklistText, 'utf8')
  const lineEditBefore = readFileSync(lineEditPath, 'utf8')
  const rejectedBatches = [
    ['行级删行', [{ line: 2, drop: true }, { jsonPath: 'tasks[0].title', value: '覆盖标题' }], 'line 编辑不支持'],
    ['行级改文本', [{ line: 2, text: '编辑冲突' }, { jsonPath: 'tasks[0].title', value: '覆盖标题' }], 'line 编辑不支持'],
  ]
  for (const [label, eol] of [['LF', '\n'], ['CRLF', '\r\n'], ['CR', '\r']]) {
    for (const field of ['text', 'insert', 'drop']) {
      const edit = field === 'drop' ? { line: 2, drop: true } : { line: 2, [field]: '甲' + eol + '乙' }
      rejectedBatches.push([field + ' 夹带 ' + label, [edit, { jsonPath: 'tasks[0].title', value: '覆盖标题' }], 'line 编辑不支持'])
    }
  }
  for (const [label, edits, fragment] of rejectedBatches) {
    writeFileSync(lineEditPath, lineEditBefore, 'utf8')
    const oldIoCount = draftEditTools.io.length
    const rejected = await applyDraftEdit(edits)
    checkTrue('DRAFT33 ' + label + '：整批拒绝，逐字保留，零写回和转正', rejected.status === 'not-saved' && rejected.error.includes(fragment) && rejected.error.includes('整批不生效') && draftEditTools.io.length === oldIoCount && readFileSync(lineEditPath, 'utf8') === lineEditBefore)
  }
  // DRAFT34：合法 jsonPath 编辑一律由序列化器重排字节——换行统一为 LF、转义交给 JSON.stringify。
  const lineEditSegmentsOf = (jsonPath) => {
    const segments = []
    for (const part of String(jsonPath).split('.')) {
      segments.push(part.split('[')[0])
      for (const match of part.matchAll(/\[(\d+)\]/g)) segments.push(Number(match[1]))
    }
    return segments
  }
  const lineEditExpectedSpec = (edits) => {
    const next = JSON.parse(lineEditTexts.planText.split('\n').slice(3, -3).join('\n'))
    for (const edit of edits) {
      const segments = lineEditSegmentsOf(edit.jsonPath)
      let container = next
      for (const segment of segments.slice(0, -1)) container = container[segment]
      container[segments.at(-1)] = edit.value
    }
    return encodeSpecDraft(lineEditBase, next)
  }
  const mixedEolDraft = lineEditTexts.planText.split('\n').slice(0, -1).map((line, index) => line + (index % 3 === 0 ? '\r\n' : index % 3 === 1 ? '\r' : '\n')).join('')
  const validLineEdits = [
    ['LF 与终止换行', lineEditTexts.planText, [{ jsonPath: 'tasks[0].title', value: '换标题' }]],
    ['CRLF 与终止换行', lineEditTexts.planText.split('\n').join('\r\n'), [{ jsonPath: 'tasks[0].title', value: '换标题' }]],
    ['纯 CR 和终止换行', lineEditTexts.planText.split('\n').join('\r'), [{ jsonPath: 'tasks[0].selfChecks[0]', value: '换自检' }]],
    ['混合换行多字段整批', mixedEolDraft, [{ jsonPath: 'tasks[0].title', value: '换标题' }, { jsonPath: 'tasks[0].files[0].points[0].action', value: '换动作' }]],
    ['标题与自检单项独立编辑', lineEditTexts.planText, [{ jsonPath: 'tasks[0].title', value: '换标题' }, { jsonPath: 'tasks[0].selfChecks[0]', value: '换自检' }]],
    ['值含 CRLF 文本由序列化器转义', lineEditTexts.planText, [{ jsonPath: 'tasks[0].title', value: '甲\r\n乙' }]],
  ]
  for (const [label, original, edits] of validLineEdits) {
    writeFileSync(lineEditPath, original, 'utf8')
    const oldIoCount = draftEditTools.io.length
    const expected = lineEditExpectedSpec(edits)
    const edited = await applyDraftEdit(edits)
    checkTrue('DRAFT34 ' + label + '：落盘字节及回报行数符合预期', edited.status === 'saved-with-errors' && edited.lineCount === draftLinesOf(expected.planText).length - 1 && draftEditTools.io.length === oldIoCount + 1 && draftEditTools.io.at(-1).op === 'replace' && Buffer.from(expected.planText).equals(readFileSync(lineEditPath)))
  }
  writeFileSync(lineEditPath, lineEditTexts.planText, 'utf8')
  const emptyIoCount = draftEditTools.io.length
  const emptyBatch = await applyDraftEdit([])
  checkTrue('DRAFT34 混合换行空批不改字节', emptyBatch.status === 'not-saved' && draftEditTools.io.length === emptyIoCount && readFileSync(lineEditPath, 'utf8') === lineEditTexts.planText)
  const emptyDraftPath = join(draftEditDir, '方案-line-empty.md_mid')
  writeFileSync(emptyDraftPath, '', 'utf8')
  const emptyDraftResult = await draftEditTools.draft.execute({ path: emptyDraftPath, edits: [{ line: 1, insert: '不由 07-05 新增能力' }] }, draftExecOf(draftEditRoot))
  checkTrue('DRAFT35 07-05 暂缓：删空后的第 1 行插入依旧被拒且无写入', emptyDraftResult.status === 'not-saved' && emptyDraftResult.error.includes('草稿不是 spec 待修区格式') && readFileSync(emptyDraftPath).length === 0 && draftEditTools.io.length === emptyIoCount)

  // ⑩ 闭环：一次 save_plan 同时报出 C 类检查签名诊断与锚点反查失败 → 草稿为 spec-draft JSON →
  //    jsonPath 逐项修完即转正；同一份草稿上的行级 line 编辑被拒且零写回。
  const closedLoopRoot = makeWTemp('dsh-plan-draft-closed-loop')
  const closedLoopAnchorFile = 'g2-synthetic/closed-loop-anchor.js'
  mkdirSync(join(closedLoopRoot, 'g2-synthetic'), { recursive: true })
  writeFileSync(join(closedLoopRoot, closedLoopAnchorFile), '唯一闭环锚点\n其他内容\n', 'utf8')
  const closedLoopSpec = validDraftSpec()
  closedLoopSpec.tasks[0].files = [{ path: closedLoopAnchorFile, operation: 'modify', encoding: 'utf-8', points: [{ action: '闭环修复目标文件', range: 'L1-1', anchor: '不存在的闭环锚点', acceptance: { location: '锚点被替换', expectations: ['目标文件存在'] } }] }]
  closedLoopSpec.checks = [draftCheckSpec('check-1', '闭环'), draftCheckSpec('check-2', '闭环')]
  closedLoopSpec.tasks[0].formalAcceptance = ['check-1', 'check-2']
  const closedLoopState = { commits: 0, replacements: 0 }
  const closedLoopDeps = {
    savePlanDir: draftSavePlanDir,
    getPathContext: () => createPathContext({ workspaceRoot: closedLoopRoot, hostDataRoot: isolatedDshHome }),
    atomicReplace: (...args) => { closedLoopState.replacements += 1; return replaceDraftPair(...args) },
    atomicCommit: (...args) => { closedLoopState.commits += 1; return commitDraftPair(...args) },
  }
  let closedLoopError = ''
  try { await createSaveToolFactories(closedLoopDeps).defineSavePlan().execute({ spec: closedLoopSpec }, draftExecOf(closedLoopRoot)) } catch (caught) { closedLoopError = String(caught.message) }
  const closedLoopDir = join(closedLoopRoot, draftSavePlanDir, 'draft')
  const closedLoopNames = draftNamesOf(closedLoopDir)
  const closedLoopBase = closedLoopNames.length === 2 ? closedLoopNames.find((name) => name.startsWith('方案-')).slice('方案-'.length, -'.md_mid'.length) : ''
  const closedLoopPlanPath = join(closedLoopDir, '方案-' + closedLoopBase + '.md_mid')
  const closedLoopPlanText = existsSync(closedLoopPlanPath) ? readFileSync(closedLoopPlanPath, 'utf8') : ''
  const closedLoopState0 = closedLoopBase === '' ? null : readSpecDraftPair(closedLoopBase, closedLoopPlanText, readFileSync(join(closedLoopDir, '验收-' + closedLoopBase + '.md_mid'), 'utf8'))
  checkTrue('DRAFT-CLOSED 一次 save_plan 同轮报出 C 类检查签名诊断与锚点反查失败，且草稿为 spec-draft JSON 封装', closedLoopError.startsWith('save_plan: spec 结构规范失败：') && closedLoopError.includes('不同检查 ID 不得重复定义相同的取证方式') && closedLoopError.includes('锚点反查失败') && closedLoopError.includes('锚点未找到：' + closedLoopAnchorFile) && closedLoopError.indexOf('不同检查 ID 不得重复定义相同的取证方式') < closedLoopError.indexOf('锚点反查失败') && closedLoopNames.length === 2 && closedLoopNames.every((name) => name.endsWith('.md_mid')) && closedLoopPlanText.startsWith('<!-- extra-plan:spec-draft:plan:') && closedLoopState0 !== null && typeof closedLoopState0.json === 'string' && JSON.stringify(JSON.parse(closedLoopState0.json)) === JSON.stringify(closedLoopSpec) && closedLoopState.commits === 0)
  const closedLoopTool = createPlanDraftToolFactories(closedLoopDeps).defineEditPlanDraft()
  const closedLoopLineEdit = await closedLoopTool.execute({ path: closedLoopPlanPath, edits: [{ line: 1, text: '占位文本' }] }, draftExecOf(closedLoopRoot))
  checkTrue('DRAFT-CLOSED 同一份草稿上行级 line 编辑被拒且零写回', closedLoopLineEdit.status === 'not-saved' && closedLoopLineEdit.error.includes('line 编辑不支持') && closedLoopLineEdit.error.includes('整批不生效') && readFileSync(closedLoopPlanPath, 'utf8') === closedLoopPlanText && closedLoopState.replacements === 1 && closedLoopState.commits === 0)
  const closedLoopFixedSpec = JSON.parse(JSON.stringify(closedLoopSpec))
  closedLoopFixedSpec.tasks[0].files[0].points[0].anchor = '唯一闭环锚点'
  closedLoopFixedSpec.checks[1].checks = ['node --check ' + closedLoopAnchorFile]
  const closedLoopDone = await closedLoopTool.execute({ path: closedLoopPlanPath, edits: [
    { jsonPath: 'tasks[0].files[0].points[0].anchor', value: '唯一闭环锚点' },
    { jsonPath: 'checks[1].checks', value: closedLoopFixedSpec.checks[1].checks },
  ] }, draftExecOf(closedLoopRoot))
  const closedLoopPromotedPlan = closedLoopDone.status === 'promoted' && closedLoopDone.paths.length === 2 ? readFileSync(closedLoopDone.paths[0], 'utf8') : ''
  checkTrue('DRAFT-CLOSED jsonPath 编辑修完即转正，正式工件取本轮渲染产物、草稿清理', closedLoopDone.status === 'promoted' && closedLoopDone.paths.length === 2 && draftRenderOf(closedLoopFixedSpec).diagnostics.length === 0 && closedLoopPromotedPlan.includes('唯一闭环锚点') && isDeepStrictEqual(closedLoopPromotedPlan.split('\n').filter((line) => line.startsWith('- 修改位置：')), ['- 修改位置：L1-1']) && existsSync(closedLoopDone.paths[1]) && closedLoopState.commits === 1 && closedLoopState.replacements === 2 && draftNamesOf(closedLoopDir).length === 0 && !existsSync(closedLoopPlanPath))
  const policyRoot = join(draftEditRoot, 'policy-tail')
  const policySibling = join(draftEditRoot, 'policy-tail-sibling')
  mkdirSync(policyRoot)
  mkdirSync(policySibling)
  const policyFile = join(policyRoot, 'notes.md')
  writeFileSync(policyFile, 'authorized', 'utf8')
  for (const spelling of [policyRoot, policyRoot + sep]) {
    const context = createPathContext({ workspaceRoot: spelling })
    const rootRead = validateReadTarget(context, policyRoot, { kind: 'workspace', expectedType: 'directory' })
    const fileRead = validateReadTarget(context, policyFile, { kind: 'workspace' })
    const fileWrite = prepareDraftPolicyWrite(context, policyFile, { kind: 'workspace' })
    const newWrite = prepareDraftPolicyWrite(context, join(policyRoot, 'new.md'), { kind: 'workspace' })
    let rejectCode = ''
    try { resolveWorkspacePath(context, join(policySibling, 'notes.md')) } catch (error) { rejectCode = error.code }
    checkTrue('DRAFT36 授权根' + (spelling.endsWith(sep) ? '有' : '无') + '尾符：读根、读子文件、准备新旧文件，拒绝相似前缀兄弟目录', rootRead.isDirectory && fileRead.isFile && fileWrite.exists && !newWrite.exists && draftSamePath(fileRead.realPath, policyFile) && draftSamePath(newWrite.parentRealPath, policyRoot) && rejectCode === 'ROOT_ESCAPE')
  }
  const volumeRoot = parse(policyRoot).root
  const volumeContext = createPathContext({ workspaceRoot: volumeRoot })
  checkTrue('DRAFT37 保留本机卷根与根内路径的词法含义', resolveWorkspacePath(volumeContext, volumeRoot).path === volumeRoot && resolveWorkspacePath(volumeContext, policyFile).path === policyFile)
  if (process.platform === 'win32') {
    const uncRoot = sep.repeat(2) + ['fixture-server', 'fixture-share', ''].join(sep)
    const uncContext = createPathContext({ workspaceRoot: uncRoot })
    const uncChild = uncRoot + 'notes.md'
    let rejectCode = ''
    try { resolveWorkspacePath(uncContext, uncRoot.replace('fixture-share', 'other-share') + 'notes.md') } catch (error) { rejectCode = error.code }
    checkTrue('DRAFT38 UNC 共享根保持原意并拒绝不同共享（仅词法，不访问网络）', resolveWorkspacePath(uncContext, uncRoot).path === uncRoot && resolveWorkspacePath(uncContext, uncChild).path === uncChild && rejectCode === 'ROOT_ESCAPE')
  } else {
    skip += 1
    output.marker('SKIP', { id: 'DRAFT38', reason: '仅 Windows 执行 UNC 词法检查' })
  }
  // ⑩ 清理本块临时根。
  const draftRoots = [...repairRoots, draftFailRoot, draftEscapeRoot, draftNullRoot, draftEditRoot, draftMarkerRoot, draftMarkerEditRoot, draftPairMissingRoot, draftSourceFailRoot, draftEvidenceRoot, draftPromoteFailRoot, draftCheckEditRoot, ...draftXorRoots, draftEmptyEditsRoot, draftDumpFailRoot, draftWriteBackFailRoot, closedLoopRoot]
  for (const root of draftRoots) rmSync(root, { recursive: true, force: true })
  checkTrue('DRAFT22 测毕清理本块临时工作区根（makeWTemp 各场景目录不再存在）', draftRoots.every((root) => !existsSync(root)))
}

function runDispatchSeries(ev) {
  const cdStart = (name, sid, argsObj) => ({ type: ev.start, data: { rootCallId: 'r1', parentCallId: 'pc1', subCallId: sid, name, arguments: argsObj } })
  const cdEnd = (sid, text, isError = false) => ({ type: ev.end, data: { rootCallId: 'r1', parentCallId: 'pc1', subCallId: sid, name: 'extra_plan_gate', arguments: {}, isError, content: [{ type: 'text', text }] } })
  // 嵌套闸门事件对：dispatch-start 的 arguments 是对象形态且含 gate，dispatch 回传结构化 JSON。
  const cdGate = (sid, payload) => [cdStart('extra_plan_gate', sid, nestedGateArgs(payload.gate)), cdEnd(sid, JSON.stringify(payload))]

// ── F-code 系列:deriveFlowState 识别 run_code 内嵌套的 extra_plan_gate（F1 桥接） ─────────
const fullNestedPlanEvents = [
  um(),
  ...cdGate('fn1', routePayload('plan')),
  ...cdGate('fn2', purposePayload('refine')),
  ...cdGate('fn3', clarifyPayload()),
]
// 嵌套失败结果：闸门拒绝以 isError 信封 + 非 JSON 文本回传（解析失败即不推进，不改动既有字段）。
const FC_DENY_TEXT = 'Error: ' + routeDenyReason('write/edit', { route: 'none' }, gateRuntime)
const fcCancelEnd = (sid) => ({ type: ev.end, data: { rootCallId: 'r1', parentCallId: 'pc1', subCallId: sid, name: 'extra_plan_gate', arguments: {}, isError: true, content: [] } })
const FC = [
  ['FC1 嵌套路由答「主会话执行」→ main', [um(), ...cdGate('n1', routePayload('main'))], FLOW_MAIN],
  ['FC2 嵌套路由答「执行者执行」→ executor', [um(), ...cdGate('n1', routePayload('executor'))], FLOW_EXECUTOR],
  ['FC3 嵌套路由答「规划者分析」→ plan', [um(), ...cdGate('n1', routePayload('plan'))], FLOW_PLAN],
  ['FC4 嵌套路由答「不同意」→ none', [um(), ...cdGate('n1', routePayload('none'))], FLOW_NONE],
  ['FC5 嵌套路由 outcome=skipped → 保持 none', [um(), ...cdGate('n1', routeSkippedPayload())], FLOW_NONE],
  ['FC6 嵌套路由 outcome=cancelled → 清空闸门状态（none）', [um(), ...cdGate('n1', routeFailedPayload('cancelled'))], FLOW_NONE],
  ['FC7 嵌套闸门拒绝（isError + 非 JSON）→ 三字段保持默认', [um(), cdStart('extra_plan_gate', 'n1', nestedGateArgs('route')), cdEnd('n1', FC_DENY_TEXT, true)], FLOW_NONE],
  ['FC8 直呼+嵌套混排互不干扰（后答生效）', [um(), ...cdGate('n1', routePayload('main')), ...gateEvents('a1', routePayload('plan'))], FLOW_PLAN],
  ['FC9 嵌套目的答「完善方案」→ purpose=refine 且 clarified 复位', [um(), ...cdGate('n1', routePayload('plan')), ...cdGate('n2', clarifyPayload()), ...cdGate('n3', purposePayload('refine'))], { route: 'plan', clarified: false, purpose: 'refine' }],
  ['FC10 嵌套完整阶段后重选「主会话执行」→ 清理阶段状态', fullNestedPlanEvents.concat(cdGate('fn5', routePayload('main'))), FLOW_MAIN],
  ['FC11 嵌套完整阶段后取消（outcome=cancelled）→ 阶段状态清空为默认', fullNestedPlanEvents.concat(cdGate('fn5', routeFailedPayload('cancelled'))), FLOW_NONE],
  ['FC12 嵌套完整阶段后闸门拒绝（isError）→ 阶段状态全保留', fullNestedPlanEvents.concat([cdStart('extra_plan_gate', 'fn5', nestedGateArgs('route')), cdEnd('fn5', FC_DENY_TEXT, true)]), { route: 'plan', clarified: true, purpose: 'refine' }],
  ['FC13 嵌套完整阶段后新用户消息 → 默认态', fullNestedPlanEvents.concat([um()]), FLOW_NONE],
]
for (const [name, events, expected] of FC) {
  check(name, deriveFlowState(events, gateRuntime), expected)
}

// ── F-MATRIX：普通 tool/result 与 PTC dispatch 的可表达语义对照（独立期望） ──
// 四种路线（main/executor/plan/none）与四种结果（answered/skipped/cancelled/channel-error）两通道同语义；
// 四个 outcome 的期望各自独立：answered 推进、cancelled 清空、skipped 与 channel-error 不改动既有字段。
function nativePlanFull(prefix = 'mx') {
  return [um(), ...gateEvents(prefix + '-route', routePayload('plan')), ...gateEvents(prefix + '-purpose', purposePayload('refine')), ...gateEvents(prefix + '-clarify', clarifyPayload())]
}
function ptcPlanFull(prefix = 'mx') {
  return [um(), ...ptcGateEvents(prefix + '-route', routePayload('plan')), ...ptcGateEvents(prefix + '-purpose', purposePayload('refine')), ...ptcGateEvents(prefix + '-clarify', clarifyPayload())]
}
const FLOW_FULL = { route: 'plan', clarified: true, purpose: 'refine' }
const STATE_MATRIX = [
  ['main', [um(), ...gateEvents('mx-main', routePayload('main'))], [um(), ...ptcGateEvents('mx-main', routePayload('main'))], FLOW_MAIN],
  ['executor', [um(), ...gateEvents('mx-executor', routePayload('executor'))], [um(), ...ptcGateEvents('mx-executor', routePayload('executor'))], FLOW_EXECUTOR],
  ['plan-refine-clarify', nativePlanFull(), ptcPlanFull(), FLOW_FULL],
  ['disagree', [um(), ...gateEvents('mx-disagree', routePayload('none'))], [um(), ...ptcGateEvents('mx-disagree', routePayload('none'))], FLOW_NONE],
  ['purpose-redo', [um(), ...gateEvents('mx-route', routePayload('plan')), ...gateEvents('mx-purpose', purposePayload('redo'))], [um(), ...ptcGateEvents('mx-route', routePayload('plan')), ...ptcGateEvents('mx-purpose', purposePayload('redo'))], { route: 'plan', clarified: false, purpose: 'redo' }],
  ['purpose-skipped', [um(), ...gateEvents('mx-route', routePayload('plan')), ...gateEvents('mx-purpose', purposeSkippedPayload())], [um(), ...ptcGateEvents('mx-route', routePayload('plan')), ...ptcGateEvents('mx-purpose', purposeSkippedPayload())], FLOW_PLAN],
]
for (const [name, nativeEvents, ptcEvents, expected] of STATE_MATRIX) {
  const nativeState = deriveFlowState(nativeEvents, gateRuntime)
  const ptcState = deriveFlowState(ptcEvents, gateRuntime)
  check('F-MATRIX ' + name + ' 普通通道独立期望', nativeState, expected)
  check('F-MATRIX ' + name + ' PTC通道同语义对照', ptcState, expected)
  check('F-MATRIX ' + name + ' 两通道规范化字段一致', nativeState, ptcState)
}
const deniedNative = nativePlanFull('mx-deny').concat([call('extra_plan_gate', 'mx-deny-route', JSON.stringify({ gate: 'route' })), deny('mx-deny-route', '闸门拒绝')])
const deniedPtc = ptcPlanFull('mx-deny').concat([ptcStart('mx-deny-route', 'extra_plan_gate', nestedGateArgs('route')), ptcEnd('mx-deny-route', FC_DENY_TEXT, true)])
check('F-MATRIX denied 普通拒绝保持既有三字段', deriveFlowState(deniedNative, gateRuntime), FLOW_FULL)
check('F-MATRIX denied PTC文本拒绝保持既有三字段', deriveFlowState(deniedPtc, gateRuntime), FLOW_FULL)
const cancelNative = nativePlanFull('mx-cancel').concat(gateEvents('mx-cancel-route', routeFailedPayload('cancelled')))
const cancelPtc = ptcPlanFull('mx-cancel').concat([ptcStart('mx-cancel-route', 'extra_plan_gate', nestedGateArgs('route')), fcCancelEnd('mx-cancel-route')])
check('F-MATRIX cancel 普通通道 outcome=cancelled → 清空阶段状态（route/purpose/clarified 全复位）', deriveFlowState(cancelNative, gateRuntime), FLOW_NONE)
check('F-MATRIX cancel PTC 无结构化 outcome 的中断信封（isError）→ 不改动既有三字段', deriveFlowState(cancelPtc, gateRuntime), FLOW_FULL)
const nativeChannel = [um(), ...gateEvents('mx-channel', routePayload('main')), ...gateEvents('mx-channel-fail', routeFailedPayload('channel-error', 'NO_PROVIDER'))]
const ptcTextError = [um(), ...ptcGateEvents('mx-channel', routePayload('main')), ptcStart('mx-channel-fail', 'extra_plan_gate', nestedGateArgs('route')), ptcEnd('mx-channel-fail', 'Error: NO_PROVIDER', true)]
check('F-MATRIX native 通道故障 outcome=channel-error 保留 route', deriveFlowState(nativeChannel, gateRuntime), FLOW_MAIN)
check('F-MATRIX PTC 非 JSON 错误文本不推进（与 channel-error 语义同向）', deriveFlowState(ptcTextError, gateRuntime), FLOW_MAIN)
checkTrue('F-MATRIX 两通道失败结果都不推进既有状态', isDeepStrictEqual(deriveFlowState(nativeChannel, gateRuntime), deriveFlowState(ptcTextError, gateRuntime)))
check('F-MATRIX 新 human 消息普通通道重置窗口', deriveFlowState(nativePlanFull('mx-human').concat([um()]), gateRuntime), FLOW_NONE)
check('F-MATRIX 新 human 消息 PTC通道重置窗口', deriveFlowState(ptcPlanFull('mx-human').concat([um()]), gateRuntime), FLOW_NONE)
const badNative = [um(), call('extra_plan_gate', 'mx-bad', JSON.stringify({ gate: 'route' })), { type: 'tool/result', data: { message: { toolCallId: 'mx-bad', isError: false, content: 'bad-shape' } } }, ok('unpaired', JSON.stringify(routePayload('main')))]
const badPtc = [um(), ptcStart('mx-bad', 'extra_plan_gate', { bad: true }), { type: 'tool/ptc-dispatch', data: { subCallId: 'mx-bad', isError: false, content: 'bad-shape' } }, ptcEnd('unpaired', JSON.stringify(routePayload('main')))]
check('F-MATRIX 坏形状/未配对普通事件忽略', deriveFlowState(badNative, gateRuntime), FLOW_NONE)
check('F-MATRIX 坏形状/未配对 PTC事件忽略', deriveFlowState(badPtc, gateRuntime), FLOW_NONE)

// ── CFG-DEFAULT：十二项热读 + 一项宿主行默认、显式 false/空串与角色边界独立期望 ──
// 默认值不在测试内落第二份：插件配置类键与资产 YAML（真源）对拍，设置页独有键与 settings 生成真源对拍；键集合仍显式锁定。
const EXPECTED_SETTINGS_KEYS = ['anchoredBootstrap', 'creativeMode', 'toolPresentationMode', 'runcodeCatchGate', 'crossProviderPlannerModel', 'plannerModel', 'plannerPromptSuffix', 'exploreBudget', 'modelProbeTimeoutSeconds', 'otherAgentModel', 'plannerReasoningEffort', 'otherAgentReasoningEffort', 'reviewerUsesPlannerModel']
const defaultSettingsValues = createDefaultSettings()
checkTrue('CFG-DEFAULT createDefaultSettings 恰十三键（十二项热读 + 一项宿主行）且默认值与资产 YAML/settings 真源对拍', isDeepStrictEqual(Object.keys(defaultSettingsValues).sort(), EXPECTED_SETTINGS_KEYS.slice().sort()) && EXPECTED_SETTINGS_KEYS.every((key) => isDeepStrictEqual(defaultSettingsValues[key], Object.hasOwn(assetExtraPlanConfig, key) ? assetExtraPlanConfig[key] : DEFAULT_SETTINGS[key])))
const explicitSettings = { anchoredBootstrap: false, creativeMode: false, toolPresentationMode: 'ptc', runcodeCatchGate: false, crossProviderPlannerModel: false, plannerModel: '', plannerPromptSuffix: '', exploreBudget: 1, modelProbeTimeoutSeconds: 7, otherAgentModel: '', plannerReasoningEffort: 'explicit-planner-effort', otherAgentReasoningEffort: 'explicit-other-effort', reviewerUsesPlannerModel: false }
let explicitResolved = null
try { explicitResolved = SETTINGS_CONFIG(explicitSettings) } catch {}
const explicitResolvedValues = explicitResolved === null ? null : Object.fromEntries(Object.entries(explicitResolved).map(([key, reference]) => [key, typeof reference?.get === 'function' ? reference.get() : reference]))
check('CFG-DEFAULT 显式 false/空串/力度/ptc/额度1 不被默认覆盖', explicitResolvedValues, explicitSettings)
const EXPECTED_ROLE_IDS = ['extra-plan-executor', 'extra-plan-planner', 'extra-plan-reviewer', 'extra-plan-prober']
const EXPECTED_ROLE_ORDERS = [101, 102, 103, 104]
checkTrue('ROLE-BOUNDARY 角色常量/生成器/preset-sync/agent-runtime 重导出与独立 ID/order 对拍', JSON.stringify([...ROLE_IDS]) === JSON.stringify(EXPECTED_ROLE_IDS) && JSON.stringify([...ROLE_ORDERS]) === JSON.stringify(EXPECTED_ROLE_ORDERS) && roleGenerator.ROLE_IDS === ROLE_IDS && roleGenerator.ROLE_ORDERS === ROLE_ORDERS && PRESET_SYNC_ROLE_IDS === ROLE_IDS && agentRuntime.PLANNER_PRESET_ID === PLANNER_PRESET_ID && PLANNER_PRESET_ID === EXPECTED_ROLE_IDS[1] && PROBER_PRESET_ID === EXPECTED_ROLE_IDS[3] && ROLE_DEFINITION_FILES.length === EXPECTED_ROLE_IDS.length && ROLE_DEFINITION_FILES.every((file, index) => String(file).replaceAll('\\', '/').endsWith('/preset-definition-' + EXPECTED_ROLE_IDS[index] + '.generated.yml')))

// ── C-code/CU-code 系列:toolCallCount / toolCallsSinceUser 计入嵌套调用（F2 桥接） ──
const CC = [
  ['CC1 单 dispatch-start（容器计费）→ 0', [cdStart('read', 'n1', {}), cdEnd('n1', 'ok')], new Set([]), 0],
  ['CC2 直呼×2+dispatch-start×2 → 2（子调用不计）', [call('read', 'c1'), ok('c1', 'r'), call('glob', 'c2'), ok('c2', 'r'), cdStart('pwsh', 'n1', {}), cdEnd('n1', 'ok'), cdStart('read', 'n2', {}), cdEnd('n2', 'ok')], new Set([]), 2],
  ['CC3 skipNames 含 save_plan → 嵌套 save_plan 不计（子调用全部不计）', [cdStart('save_plan', 'n1', {}), cdEnd('n1', 'ok'), cdStart('read', 'n2', {}), cdEnd('n2', 'ok')], new Set(['save_plan']), 0],
  ['CC4 嵌套 skipNames 白名单不含（glob/read）→ 子调用不计（现为 0）', [cdStart('send_message', 'n1', {}), cdEnd('n1', 'ok'), cdStart('glob', 'n2', {}), cdEnd('n2', 'ok'), cdStart('read', 'n3', {}), cdEnd('n3', 'ok')], new Set(['save_plan', 'send_message']), 0],
  ['CC5 dispatch isError 不计（子调用不计）', [cdStart('read', 'n1', {}), cdEnd('n1', 'x', true)], new Set([]), 0],
  ['CC6 start 无 dispatch 不计', [cdStart('read', 'n1', {})], new Set([]), 0],
  ['CC7 容器+子调用混合 → 只计容器 1', [call('read', 'c1'), ok('c1', 'r'), cdStart('read', 'n1', {}), cdEnd('n1', 'ok')], new Set([]), 1],
]
for (const [name, events, skip, expected] of CC) {
  check(name, toolCallCount(events, skip), expected)
}

const CUCODE = [
  ['CUC1 kind=user 锚点后嵌套计数（子调用不计）→ 0', [umk('user'), cdStart('read', 'n1', {}), cdEnd('n1', 'ok'), cdStart('glob', 'n2', {}), cdEnd('n2', 'ok')], new Set([]), 0],
  ['CUC2 锚点后直呼+嵌套混合 → 只计直呼 1', [umk('user'), call('read', 'a1'), ok('a1', 'r'), cdStart('pwsh', 'n1', {}), cdEnd('n1', 'ok')], new Set([]), 1],
]
for (const [name, events, skip, expected] of CUCODE) {
  check(name, toolCallsSinceUser(events, skip), expected)
}

}
runDispatchSeries({ start: 'tool/ptc-dispatch-start', end: 'tool/ptc-dispatch' })

// ── IS 系列:isRunCodeSubCall 子调用语义判定（容器计费 / 实例上限） ──────────
const IS = [
  ['IS1 parent 定义 → true', { parent: Symbol('p') }, true],
  ['IS2 sub:true 合成成员 → true', { sub: true }, true],
  ['IS3 普通 exec → false', { name: 'read' }, false],
]
for (const [name, exec, expected] of IS) {
  check(name, isRunCodeSubCall(exec), expected)
}

// ── SCD 系列:runCodeSiteCount 静态调用点计数（单实例上限快路径） ───────────
const SCD = [
  ['SCD1 2 调用 → 2', "await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })", 2],
  ['SCD2 只计两个根站点，不展开参数源码', String.raw`await tools.run_code({ "code": "await tools.read({ file_path: 'a' })\nawait tools.read({ file_path: 'b' })" })\nawait tools.read({ file_path: 'c' })`, 2],
  ['SCD3 空串 → 0', '', 0],
  ['SCD4 undefined → 0', undefined, 0],
]
for (const [name, code, expected] of SCD) {
  check(name, runCodeSiteCount(code), expected)
}

// ── CLC 系列:catalogIsCollapsed（ptc 折叠目录判定，F4 桥接） ───────────────
const CLC = [
  ['CLC1 [{name:run_code}] → true(ptc 折叠形态)', [{ name: 'run_code' }], true],
  ['CLC2 [run_code] → true(字符串形状折叠)', ['run_code'], true],
  ['CLC3 [{name:read}] → false', [{ name: 'read' }], false],
  ['CLC4 [{name:run_code},{name:read}] → false(混合目录不折叠；both 已退出，保留为历史形态对照)', [{ name: 'run_code' }, { name: 'read' }], false],
  ['CLC5 [write,edit] → false', ['write', 'edit'], false],
]
for (const [name, tools, expected] of CLC) {
  check(name, catalogIsCollapsed(tools), expected)
}

// ── H 系列:codeMutationHints（F7' run_code 静态扫描误杀调优） ──────────────
const H = [
  ['H1 writeFileSync → 命中 fs-write', "await writeFileSync('/tmp/x', 'data')", ['fs-write']],
  ['H2 require(child_process)+spawn → 命中两项', "require('child_process').spawn('ls')", ['child-process-import', 'child-process-call']],
  ['H3 eval → 命中 eval-function', "eval('1+1')", ['eval-function']],
  ['H4 process.binding → 命中', "process.binding('fs')", ['process-binding']],
  ['H5 require node:vm → 命中', "require('node:vm')", ['node-vm']],
  ['H6 纯只读代码 → 不命中', "const fs = require('node:fs'); fs.readFileSync('x', 'utf8')", []],
  ['H7 空串/非字符串 → 不命中', '', []],
  ['H8 node:fs 只读方法族（readFile/readdir/stat/access）→ 不命中（白名单例外）', "await readFile('x'); await readdir('d'); await stat('x')", []],
  ['H9 code 缺失（undefined）→ 不命中', undefined, []],
  ["H10 进程模块只导入 → 保留提示","const moduleRef = require('node:child_process')",["child-process-import"]],
  ["H11 模块位置允许块注释和行注释","const moduleRef = require(/* source */ 'node:net' // trailing )",["net-http-server"]],
  ["H12 普通静态 import 来源","import net, { Socket } from 'node:net'",["net-http-server"]],
  ["H13 export from 无需执行也可识别","export * as example from 'node:vm'",["node-vm"]],
  ["H14 Unicode 绑定和原模块白名单","import 网络 from/*source*/ 'http'",["net-http-server"]],
  ["H15 多族去重并按原先顺序而非位置","import cp from 'child_process'; import http from 'node:http'; const vm = require('node:vm'); import net from 'net'",["child-process-import","net-http-server","node-vm"]],
  ["H16 注释提到模块不命中","// import x from 'node:net'\n/* require('node:vm') */",[]],
  ["H17 字符串与正则中的普通文字不命中","const label = \"require('node:net')\"; const pattern = /import x from 'node:vm'/",[]],
  ["H18 真实普通模块和同名对象方法不命中","import fs from 'node:fs'; catalog.require('node:net')",[]],
  ["H19 对话里的 from 不是模块来源","const from = 'node:http'; const value = 'node:vm'",[]],
  ["H20 模块与方法命中同一分类仍只记一次","import net from 'node:net'; net.createServer()",["net-http-server"]],
]
for (const [name, code, expected] of H) {
  check(name, codeMutationHints(code), expected)
}

// 03-09：直接核对单次解析所得值及拒绝条件，不执行参数源码。
const STATIC_LITERAL_VALUES = [
  ["JSON 嵌套值","{\"file_path\":\"example.txt\",\"options\":[null,true,{\"limit\":2.5e1}]}",{"file_path":"example.txt","options":[null,true,{"limit":25}]}],
  ["宽松字面量","{file_path:'example.txt', options:[null,true,{limit:25},],}",{"file_path":"example.txt","options":[null,true,{"limit":25}]}],
  ["JSON 转义与 Unicode","\"line\\u0020break\\n\\t\"","line break\n\t"],
  ["空数组和对象","[[],{}]",[[],{}]],
  ["JSON 标量","false",false],
]
for (const [name, input, value] of STATIC_LITERAL_VALUES) {
  check('SL 值 ' + name, parseStaticLiteral(input), { ok: true, value })
}
const STATIC_LITERAL_REJECTS = [
  ["重复键","{\"limit\":1,\"limit\":2}"],
  ["转义后重复键","{\"limit\":1,\"l\\u0069mit\":2}"],
  ["禁止的原型键","{\"__proto__\":{}}"],
  ["嵌套禁止键","[{\"constructor\":1}]"],
  ["非有限数","1e999"],
  ["完整消费","{\"limit\":1} extra"],
  ["无输入",""],
]
for (const [name, input] of STATIC_LITERAL_REJECTS) {
  check('SL 拒绝 ' + name, parseStaticLiteral(input), { ok: false, value: undefined })
}
checkTrue('SL JSON 负零原样保留', Object.is(parseStaticLiteral('-0').value, -0))

// ── ASK 系列:主会话组判定不做 ask 静态返回链证明（裸调用/赋值/消费/包装/别名/动态访问一律放行） ─────
// 当前口径：裸 await / 只赋值 / .then 包装 / 别名 / 动态 tools[var] 均不静态拒绝，组判定返回 null（放行）。
const ASK_PASSTHROUGH = [
  ['AR1 裸 await ask → 返回 null（放行）', 'await tools.ask_user_question({})'],
  ['AR2 只赋值不返回 → 返回 null（放行）', 'const q = await tools.ask_user_question({})'],
  ['AR3 .then 包装 → 返回 null（放行）', 'return await tools.ask_user_question({}).then((x) => x)'],
  ['AR4 工具别名 → 返回 null（放行）', 'const ask = tools.ask_user_question; return await ask({})'],
  ['AR5 动态 tools[var] → 返回 null（放行）', "const name = 'ask_user_question'; return await tools[name]({})"],
]
for (const [name, code] of ASK_PASSTHROUGH) {
  const got = runCodeGroupDenyReason({ route: 'none', clarified: false, purpose: 'none' }, { arguments: { code } }, { kind: 'main' }, { gateRuntime })
  const okResult = got === null
  if (okResult) { pass += 1 } else { fail += 1 }
  output.assertion(okResult, name, null, got)
}

// ── I 系列:runCodeGroupDenyReason 主会话组判定（F7' v4:拆解 → 组判定 → 聚合） ──
const readOnlyCodeFx = "await readFileSync('x', 'utf8')"
const writeCodeFx = "await writeFileSync('x', '1')"
const noneStateFx = { route: 'none', clarified: false, purpose: 'none' }
const planStateFx = { route: 'plan', clarified: true, purpose: 'refine' }
// 原「已批准执行」在四值 route 枚举下即 executor（阶段态随路线重置）。
const executorStateFx = { route: 'executor', clarified: false, purpose: 'none' }
  const mainGroupReason = (state, code) => runCodeGroupDenyReason(state, { arguments: { code } }, { kind: 'main' }, { gateRuntime })
const I = [
  ['I1 主会话 none+纯只读 → 放行(null)', readOnlyCodeFx, noneStateFx, null],
  ['I2 主会话 none+裸写 → 聚合含 routeDenyReason(write/edit,{route:none}) 全文', writeCodeFx, noneStateFx, [routeDenyReason('write/edit', { route: 'none' }, gateRuntime)]],
  ['I3 主会话 plan+裸写 → 聚合含 routeDenyReason(write/edit,{route:plan}) 全文（含「规划态下主会话不可写文件」）', writeCodeFx, planStateFx, [routeDenyReason('write/edit', { route: 'plan' }, gateRuntime)]],
  ['I4 主会话 executor+纯只读 → 放行(null)（v4:组空全过，ptc 死锁解除）', readOnlyCodeFx, executorStateFx, null],
  ['I5 主会话 executor+裸写 → 聚合含 routeDenyReason(write/edit,{route:executor}) 全文（非 main 即拒）', writeCodeFx, executorStateFx, [routeDenyReason('write/edit', { route: 'executor' }, gateRuntime)]],
  ['I6 主会话 executor+tools.subagent(run_in_background:true) → 放行(null)', "await tools.subagent({ task: 'x', run_in_background: true })", executorStateFx, null],
  ['I7 主会话 none+裸写+subagent_plan → 聚合同时含两条子文案', "await writeFileSync('x', '1'); await tools.subagent_plan({ task: '规划', run_in_background: true })", noneStateFx, [routeDenyReason('write/edit', { route: 'none' }, gateRuntime), planDenyReason('subagent_plan', { route: 'none' }, gateRuntime)]],
  ['I8 模块导入提示送入现有主会话写闸门', "const moduleRef = require('node:vm')", noneStateFx, [routeDenyReason('write/edit', { route: 'none' }, gateRuntime)]],
  ['I9 普通模块与注释不触发主会话写闸门', "const fs = require('node:fs'); // require('node:vm')", noneStateFx, null],
]
for (const [name, code, state, expected] of I) {
  const got = mainGroupReason(state, code)
  const okResult = expected === null ? got === null : typeof got === 'string' && expected.every((s) => got.includes(s))
  if (okResult) { pass += 1 } else { fail += 1 }
  output.assertion(okResult, name, expected, got)
}

const moduleHintMember = decomposeRunCode("await tools.read({}); const moduleRef = require('node:vm')")
check('I10 模块提示伪成员排在普通工具之后', moduleHintMember.members.map(member => member.name), ['read', 'write'])
check('I11 模块提示伪成员保留现有形状', moduleHintMember.members[1], { kind: 'bare-write', name: 'write', hints: ['node-vm'] })
check('I12 注释提到模块时仍无组成员', decomposeRunCode("// require('node:vm')").members, [])

// ── ASK-G 系列:主会话组判定与 runcodeCatchGate 解耦，ask 无返回链硬闸门 ─────
checkTrue('AG1 main 裸 await ask → 组判定返回 null（放行）', mainGroupReason(noneStateFx, 'await tools.ask_user_question({})') === null)
checkTrue('AG2 main 动态 tools[name] 调用 → 组判定返回 null（放行）', mainGroupReason(noneStateFx, "const name = 'ask_user_question'; await tools[name]({})") === null)

// ── J 系列:decomposeRunCode 拆解器（F7' v4 静态预审，返回 {members,dynamic} 全文） ──
const J = [
  ['J1 单工具 await 提取（JSON 参数可解析）', "await tools.read({ \"file_path\": \"x\" })", { members: [{ kind: 'tool', name: 'read', argsParsed: true, args: { file_path: 'x' }, argsText: '{ "file_path": "x" }' }], dynamic: false }],
  ['J2 多工具+多行嵌套参数', "await tools.read({ \"file_path\": \"x\" })\nawait tools.glob({ \"pattern\": \"**/*.md\" })", { members: [{ kind: 'tool', name: 'read', argsParsed: true, args: { file_path: 'x' }, argsText: '{ "file_path": "x" }' }, { kind: 'tool', name: 'glob', argsParsed: true, args: { pattern: '**/*.md' }, argsText: '{ "pattern": "**/*.md" }' }], dynamic: false }],
   ['J3 参数内括号字符串不干扰配平（安全 JS literal 单引号可解析）', "await tools.read({ path: 'a)(' })", { members: [{ kind: 'tool', name: 'read', argsParsed: true, args: { path: 'a)(' }, argsText: "{ path: 'a)(' }" }], dynamic: false }],
  ['J4 字符串内 tools.read 不提取', "const s = 'tools.read({ file_path: 1 })'", { members: [], dynamic: false }],
  ['J5 注释内 tools.write 不提取', "// tools.write({})\nreadFileSync('x')", { members: [], dynamic: false }],
  ['J6 同名同参去重→1 项', "tools.read({ \"file_path\": \"x\" }); tools.read({ \"file_path\": \"x\" })", { members: [{ kind: 'tool', name: 'read', argsParsed: true, args: { file_path: 'x' }, argsText: '{ "file_path": "x" }' }], dynamic: false }],
  ['J7 同名不同参保留→2 项', "tools.read({ \"file_path\": \"x\" }); tools.read({ \"file_path\": \"y\" })", { members: [{ kind: 'tool', name: 'read', argsParsed: true, args: { file_path: 'x' }, argsText: '{ "file_path": "x" }' }, { kind: 'tool', name: 'read', argsParsed: true, args: { file_path: 'y' }, argsText: '{ "file_path": "y" }' }], dynamic: false }],
  ['J8 参数不可解析（变量）→argsParsed:false', 'tools.read(args)', { members: [{ kind: 'tool', name: 'read', argsParsed: false, args: null, argsText: 'args' }], dynamic: false }],
  ['J9 裸写 writeFileSync→{kind:bare-write,name:write,hints:[fs-write]}', "await writeFileSync('x', '1')", { members: [{ kind: 'bare-write', name: 'write', hints: ['fs-write'] }], dynamic: false }],
  ['J10 工具+裸写同现→2 项且裸写排末尾', "tools.read({ \"file_path\": \"x\" }); writeFileSync('x', '1')", { members: [{ kind: 'tool', name: 'read', argsParsed: true, args: { file_path: 'x' }, argsText: '{ "file_path": "x" }' }, { kind: 'bare-write', name: 'write', hints: ['fs-write'] }], dynamic: false }],
  ['J11 tools[\'write\'] 字面量方括号→静态名 write', "await tools['write']({ \"file_path\": \"x\", \"content\": \"1\" })", { members: [{ kind: 'tool', name: 'write', argsParsed: true, args: { file_path: 'x', content: '1' }, argsText: '{ "file_path": "x", "content": "1" }' }], dynamic: false }],
  ['J-MCP1 单引号连字符名→真实成员', "tools['mcp__chrome-devtools-mcp__list_pages']({})", { members: [{ kind: 'tool', name: 'mcp__chrome-devtools-mcp__list_pages', argsParsed: true, args: {}, argsText: '{}' }], dynamic: false }],
  ['J-MCP2 双引号/右括号后注释→真实成员', 'tools["mcp__chrome-devtools-mcp__list_pages"] /* comment */ ({})', { members: [{ kind: 'tool', name: 'mcp__chrome-devtools-mcp__list_pages', argsParsed: true, args: {}, argsText: '{}' }], dynamic: false }],
  ['J-MCP3 动态参数对象保留真实name且argsParsed=false', 'tools["mcp__chrome-devtools-mcp__take_snapshot"]({ query: args })', { members: [{ kind: 'tool', name: 'mcp__chrome-devtools-mcp__take_snapshot', argsParsed: false, args: null, argsText: '{ query: args }' }], dynamic: false }],
  ['J-MCP4 同名同参连字符调用去重→1项', "tools['mcp__chrome-devtools-mcp__list_pages']({}); tools['mcp__chrome-devtools-mcp__list_pages']({})", { members: [{ kind: 'tool', name: 'mcp__chrome-devtools-mcp__list_pages', argsParsed: true, args: {}, argsText: '{}' }], dynamic: false }],
  ['J-MCP5 方括号拼接名→dynamic=true', "tools['mcp__chrome-' + 'devtools-mcp__list_pages']({})", { members: [], dynamic: true }],
  ['J12 tools[name](...)→members=[] 且 dynamic=true', "const name = 'read'; tools[name]({ file_path: 'x' })", { members: [], dynamic: true }],
  ['J13 空 code→{members:[],dynamic:false}', '', { members: [], dynamic: false }],
  ['J14 纯只读裸代码→空组', "await readFileSync('x', 'utf8')", { members: [], dynamic: false }],
]
for (const [name, code, expected] of J) {
  check(name, decomposeRunCode(code), expected)
}
const escapedMcpCode = 'tools["mcp__chrome' + String.fromCharCode(92) + 'x2ddevtools-mcp__list_pages"]({})'
const escapedMcpResult = decomposeRunCode(escapedMcpCode)
checkTrue('J-MCP6 转义连字符名保持动态且不生成假成员', escapedMcpResult.members.length === 0 && escapedMcpResult.dynamic === true)

// ── J-LITERAL：安全 JS literal 子集正反矩阵（A10/A11 静态参数合同） ───────
const J_LITERAL = [
  ['对象单引号/标识符键/尾逗号', "tools.read({ file_path: 'x', enabled: true, })", true],
  ['数组/布尔/null/有限数字/尾逗号', "tools.read({ values: [true, false, null, -2.5e3,] })", true],
  ['变量', 'tools.read(args)', false],
  ['简写', 'tools.read({ args })', false],
  ['spread', 'tools.read({ ...args })', false],
  ['computed key', 'tools.read({ [key]: 1 })', false],
  ['getter', 'tools.read({ get value() { return 1 } })', false],
  ['setter', 'tools.read({ set value(next) {} })', false],
  ['method', 'tools.read({ value() {} })', false],
  ['调用', 'tools.read({ value: makeValue() })', false],
  ['成员访问', 'tools.read({ value: args.value })', false],
  ['模板插值', 'tools.read({ value: ' + String.fromCharCode(96) + '${value}' + String.fromCharCode(96) + ' })', false],
  ['正则', 'tools.read({ value: /x/ })', false],
  ['undefined', 'tools.read({ value: undefined })', false],
  ['NaN', 'tools.read({ value: NaN })', false],
  ['Infinity', 'tools.read({ value: Infinity })', false],
  ['BigInt', 'tools.read({ value: 1n })', false],
  ['重复键', 'tools.read({ value: 1, value: 2 })', false],
  ['__proto__', "tools.read({ '__proto__': 1 })", false],
  ['constructor', 'tools.read({ constructor: 1 })', false],
  ['prototype', 'tools.read({ prototype: 1 })', false],
]
for (const [label, code, expected] of J_LITERAL) {
  const result = decomposeRunCode(code)
  const member = result.members[0]
  checkTrue('J-LITERAL ' + label + ' → ' + (expected ? 'argsParsed=true' : 'argsParsed=false'), member !== undefined && member.argsParsed === expected && (expected || typeof member.argsText === 'string'))
}

// ── RC 系列:拆分后静态模块边界与静态 helper 直接回归 ─────────────────
{
  const draftSource = readFileSync(new URL('../../lib/plan-draft-tool.js', import.meta.url), 'utf8')
  const sharedSource = readFileSync(new URL('../../lib/save-source-verification.js', import.meta.url), 'utf8')
  const factorySource = readFileSync(new URL('../../lib/save-tool-factories.js', import.meta.url), 'utf8')
  checkTrue('RC-SAVE1 共享准备只单向依赖，无反向入口或二次工厂构造',
    draftSource.includes('./save-source-verification.js') && draftSource.includes('./save-tool-factories.js')
      && draftSource.includes('preparePlanDocuments(') && !draftSource.includes('createSaveToolFactories(')
      && !factorySource.includes('./plan-draft-tool.js') && !factorySource.includes('../index.js')
      && !['save-tool-factories.js', 'plan-draft-tool.js', 'save-persistence.js', '../index.js'].some(path => sharedSource.includes(path)))
  const legacy = await import('../../lib/save-tool-factories.js')
  const shared = await import('../../lib/save-source-verification.js')
  const names = ['cwdOf', 'pathContextOf', 'unexploredMarkerOf', 'verifyPlanSources', 'verifyProbeEvidenceRef']
  checkTrue('RC-SAVE2 保存工厂兼容导出五个同源函数',
    names.every(name => typeof shared[name] === 'function' && legacy[name] === shared[name]))
}

{
  const validation = await import('../../lib/save-plan-validation.js')
  const parser = await import('../../lib/save-plan-markdown-parser.js')
  const names = ['CONTRACT_ERROR_PREFIX', 'parseCheckRefs', 'parseDependencies', 'parseResources', 'parseTaskDocument', 'pathIssue', 'validateSavePlanContract']
  checkTrue('RC-PLAN1 校验入口保留七项导出并兼容转发同一个解析函数',
    isDeepStrictEqual(Object.keys(validation), names) && typeof parser.parseTaskDocument === 'function'
      && validation.parseTaskDocument === parser.parseTaskDocument)
  const parserSource = readFileSync(new URL('../../lib/save-plan-markdown-parser.js', import.meta.url), 'utf8')
  const diagnosticSource = readFileSync(new URL('../../lib/save-plan-validation-diagnostics.js', import.meta.url), 'utf8')
  const importsOf = source => source.split('\n').map(line => line.trim()).filter(line => line.startsWith('import '))
  checkTrue('RC-PLAN2 解析器只依赖共享诊断，诊断无反向依赖',
    isDeepStrictEqual(importsOf(parserSource), ["import { makeDiagnostic } from './save-plan-validation-diagnostics.js'"])
      && importsOf(diagnosticSource).length === 0 && !parserSource.includes('import(') && !diagnosticSource.includes('import('))
}

const rcL1Code = [
  "const one = 'tools.write({ path: " + String.fromCharCode(92) + "'x" + String.fromCharCode(92) + "' })';",
  "const two = " + JSON.stringify('tools.edit({ file_path: "x" })') + ";",
  "const tpl = " + String.fromCharCode(96) + "tools.write({}) " + String.fromCharCode(36) + "{tools.edit({})}" + String.fromCharCode(96) + ";",
  'tools.read({ "file_path": "ok" })',
].join('\n')
const rcL1Masked = maskCodeLiteralsAndComments(rcL1Code)
const rcL1Result = decomposeRunCode(rcL1Code)
checkTrue('RC-L1 模板纯文本 write 忽略、${tools.edit(...)} 计入并与后续 read 共2成员', rcL1Masked.length === rcL1Code.length && rcL1Result.dynamic === false && rcL1Result.members.length === 2 && rcL1Result.members.map((member) => member.name).join('|') === 'edit|read')
const rcL1NestedTemplateCode = 'const nested = ' + String.fromCharCode(96) + 'outer ' + String.fromCharCode(36) + '{' + String.fromCharCode(96) + 'inner ' + String.fromCharCode(36) + '{tools.edit({})}' + String.fromCharCode(96) + '}' + String.fromCharCode(96)
check('RC-L1 嵌套模板插值实际调用计入', decomposeRunCode(rcL1NestedTemplateCode).members.map((member) => member.name), ['edit'])

const rcL2Code = "// tools.write({})\r\n/* tools.edit({}) */\r\ntools.read({})"
const rcL2Masked = maskCodeLiteralsAndComments(rcL2Code)
const rcL2Result = decomposeRunCode(rcL2Code)
const rcL2UnclosedString = "const s = 'tools.write({})\r\ntools.read({})"
const rcL2UnclosedBlock = "/* tools.edit({})\r\ntools.read({})"
checkTrue('RC-L2 行/块注释与 CRLF 保留且遮蔽区不产生成员', rcL2Masked.length === rcL2Code.length && rcL2Masked.includes('\r\n') && rcL2Result.members.length === 1 && rcL2Result.members[0].name === 'read')
checkTrue('RC-L2 未闭合字符串/块注释等长遮蔽并保留换行', maskCodeLiteralsAndComments(rcL2UnclosedString).length === rcL2UnclosedString.length && maskCodeLiteralsAndComments(rcL2UnclosedString).includes('\r\n') && decomposeRunCode(rcL2UnclosedString).members.length === 0 && maskCodeLiteralsAndComments(rcL2UnclosedBlock).length === rcL2UnclosedBlock.length && maskCodeLiteralsAndComments(rcL2UnclosedBlock).includes('\r\n') && decomposeRunCode(rcL2UnclosedBlock).members.length === 0)
for (const [label, units] of [['LF', [10]], ['CRLF', [13, 10]], ['CR', [13]], ['LS', [0x2028]], ['PS', [0x2029]]]) {
  const ending = String.fromCharCode(...units)
  const declaration = 'const value = 7;'
  const lineComment = '//'
  const blockBefore = '/* '
  const blockAfter = ' */'
  for (const [kind, source, expected] of [
    ['line', lineComment + ending + declaration, ' '.repeat(lineComment.length) + ending + declaration],
    ['block', blockBefore + ending + blockAfter + declaration, ' '.repeat(blockBefore.length) + ending + ' '.repeat(blockAfter.length) + declaration],
  ]) {
    check('RC-L2 ' + label + '/' + kind + ' 保留行结束和普通声明的精确偏移', maskCodeLiteralsAndComments(source), expected)
  }
}

const rcL3Text = "tools.read({ nested: [1, { ok: (true) }] }) tail"
const rcL3Paren = rcL3Text.indexOf('(')
const rcL3Slice = sliceBalancedArgs(maskCodeLiteralsAndComments(rcL3Text), rcL3Text, rcL3Paren)
check('RC-L3 嵌套括号配平返回原始 innerText', rcL3Slice, { closeIdx: rcL3Text.lastIndexOf(')'), innerText: '{ nested: [1, { ok: (true) }] }' })
const rcL4Text = "tools.read({ nested: [1, { ok: true }]"
const rcL4Paren = rcL4Text.indexOf('(')
const rcL4Slice = sliceBalancedArgs(maskCodeLiteralsAndComments(rcL4Text), rcL4Text, rcL4Paren)
check('RC-L4 未配平 closeIdx=末尾且保留尾部 innerText', rcL4Slice, { closeIdx: rcL4Text.length - 1, innerText: rcL4Text.slice(rcL4Paren + 1) })

const rcD1Code = "const name = 'read'; tools[name]({ file_path: 'x' })"
const rcD1Result = decomposeRunCode(rcD1Code)
const rcD1Sites = plugin.decisions.collectRunCodeSites(rcD1Code, maskCodeLiteralsAndComments(rcD1Code))
const rcD1NonCallCode = 'const name = tools[name]'
const rcD1NonCallSites = plugin.decisions.collectRunCodeSites(rcD1NonCallCode, maskCodeLiteralsAndComments(rcD1NonCallCode))
checkTrue('RC-D1 tools[name](...) dynamic=true、site.name=undefined，非调用不计 site', rcD1Result.dynamic === true && rcD1Result.members.length === 0 && rcD1Sites.length === 1 && rcD1Sites[0].name === undefined && rcD1NonCallSites.length === 0)
const rcMcpCode = 'return await tools[\"mcp__chrome-devtools-mcp__list_pages\"]({})'
const rcMcpResult = decomposeRunCode(rcMcpCode)
const rcMcpSites = plugin.decisions.collectRunCodeSites(rcMcpCode, maskCodeLiteralsAndComments(rcMcpCode))
checkTrue('RC-D2 MCP静态双引号真实name、dynamic=false且单站点', rcMcpResult.dynamic === false && rcMcpResult.members.length === 1 && rcMcpResult.members[0].name === 'mcp__chrome-devtools-mcp__list_pages' && rcMcpSites.length === 1 && rcMcpSites[0].name === 'mcp__chrome-devtools-mcp__list_pages')

const rcN1Inner = 'await tools.write({})'
const rcN1Code = 'await tools.run_code({ "code": ' + JSON.stringify(rcN1Inner) + ' })'
const rcN1Result = decomposeRunCode(rcN1Code)
const rcN1FlattenReason = runCodeGroupDenyReason(noneStateFx, { name: 'run_code', arguments: { code: rcN1Code } }, { kind: 'main' }, { gateRuntime })
const rcN1UnparsedCode = 'await tools.run_code({ code: nested })'
const rcN1UnparsedResult = decomposeRunCode(rcN1UnparsedCode)
const rcN1UnparsedReason = runCodeGroupDenyReason(noneStateFx, { name: 'run_code', arguments: { code: rcN1UnparsedCode } }, { kind: 'main' }, { gateRuntime })
const rcN2Code = "await tools.run_code({ code: 'await tools.write({})', description: 'nested', })"
const rcN2Result = decomposeRunCode(rcN2Code)
const rcN2Reason = runCodeGroupDenyReason(noneStateFx, { name: 'run_code', arguments: { code: rcN2Code } }, { kind: 'main' }, { gateRuntime })
const rcN3Code = 'await tools.run_code({ code: nested, })'
const rcN3Result = decomposeRunCode(rcN3Code)
const rcN3Reason = runCodeGroupDenyReason(noneStateFx, { name: 'run_code', arguments: { code: rcN3Code } }, { kind: 'main' }, { gateRuntime })
const rcNestedUnsupported = (reason) => typeof reason === 'string' && reason.includes('run_code 不支持脚本套脚本') && !reason.includes('- write:')
checkTrue('RC-N2 JS literal 保留根参数，内层不展开', rcN2Result.members.length === 1 && rcN2Result.members[0].argsParsed === true && rcNestedUnsupported(rcN2Reason))
checkTrue('RC-N3 不可解析参数保留 argsText，已识别内层仍拒绝', rcN3Result.members.length === 1 && rcN3Result.members[0].argsParsed === false && rcN3Result.members[0].argsText.includes('nested') && rcNestedUnsupported(rcN3Reason))
checkTrue('RC-N1 JSON 根成员保留，参数可解析和不可解析均不支持内层', rcN1Result.dynamic === false && rcN1Result.members.length === 1 && rcN1Result.members[0].name === 'run_code' && rcN1Result.members[0].argsParsed === true && rcNestedUnsupported(rcN1FlattenReason) && rcN1UnparsedResult.members.length === 1 && rcN1UnparsedResult.members[0].name === 'run_code' && rcN1UnparsedResult.members[0].argsParsed === false && rcNestedUnsupported(rcN1UnparsedReason))

const rcP1Result = decomposeRunCode('tools.read({ "file_path": "x" }); tools.read({ "file_path": "y" })')
checkTrue('RC-P1 同名不同 JSON 参数保留两个成员', rcP1Result.members.length === 2 && rcP1Result.members[0].name === 'read' && rcP1Result.members[1].name === 'read' && rcP1Result.members[0].args.file_path === 'x' && rcP1Result.members[1].args.file_path === 'y')



const rcAgReason = runCodeGroupDenyReason(undefined, { name: 'run_code', arguments: { code: 'await tools.write({})\nawait tools.subagent_probe({})' } }, { kind: 'planner' }, {})
checkTrue('RC-AG1 planner write+subagent_probe 聚合 2 项且保持成员顺序', typeof rcAgReason === 'string' && rcAgReason.includes('工具组共 2 项（去重后），2 项触发闸门') && rcAgReason.includes('规划子代理只读') && rcAgReason.includes('仅主会话可用') && rcAgReason.indexOf('- write:') < rcAgReason.indexOf('- subagent_probe:'))

// ── K 系列:子代理角色组判定（F7' v4;role = {kind:'planner'}/{kind:'child',readOnly,probe}） ──
// 预算耗尽白名单 fixture：18 个成功配对使用 18/18，与 step-04 的 budgetEvents 一致。
const kBudgetFx = 18
const budgetEventsFx = [um(), ...Array.from({ length: kBudgetFx }, (_, i) => [call('read', 'b' + i), ok('b' + i, 'ok')]).flat()]
const K = [
  ['K1 planner+裸写 → 聚合含「只读角色仅允许只读探查」与「命中」', { kind: 'planner' }, writeCodeFx, ['只读角色仅允许只读探查', '命中']],
  ['K2 planner+tools.write → 聚合含「规划子代理只读」', { kind: 'planner' }, "await tools.write({ file_path: 'x', content: '1' })", ['规划子代理只读']],
  ['K3 planner+纯只读 → 放行(null)', { kind: 'planner' }, readOnlyCodeFx, null],
  ['K4 child-probe+裸写 → 聚合含「只读角色仅允许只读探查」', { kind: 'child', readOnly: true, probe: true }, writeCodeFx, ['只读角色仅允许只读探查']],
  ['K5 child-probe+tools.write → 聚合含「探查者只读」', { kind: 'child', readOnly: true, probe: true }, "await tools.write({ file_path: 'x', content: '1' })", ['探查者只读']],
  ['K6 child-reviewer+tools.write → 聚合含「验收复核者只读」', { kind: 'child', readOnly: true, probe: false }, "await tools.write({ file_path: 'x', content: '1' })", ['验收复核者只读']],
  ['K7 执行者+裸写 → 放行(null)', { kind: 'child', readOnly: false, probe: false }, writeCodeFx, null],
  ['K8 执行者+tools.write → 放行(null)', { kind: 'child', readOnly: false, probe: false }, "await tools.write({ file_path: 'x', content: '1' })", null],
  ['K9 planner+预算耗尽+仅 save_plan 成员 → 放行(null)', { kind: 'planner' }, 'await tools.save_plan({ "plan": "p", "checklist": "c" })', null, { events: budgetEventsFx, exploreBudget: kBudgetFx }],
  ['K10 planner+预算耗尽+read 成员 → 拒绝且结构化 used/total=上限/上限 + 仅可调用 save_plan', { kind: 'planner' }, "await tools.read({ file_path: 'x' })", (got) => typeof got === 'string' && [...String(got).matchAll(/(\d+)\s*\/\s*(\d+)/gu)].some((matched) => Number(matched[1]) === kBudgetFx && Number(matched[2]) === kBudgetFx) && got.includes('仅可调用 save_plan'), { events: budgetEventsFx, exploreBudget: kBudgetFx }],
  ['K11 main+MCP静态只读成员 → 放行(null)且不误判ask', { kind: 'main' }, "try { await tools['mcp__chrome-devtools-mcp__list_pages']({}) } catch (e) {}", null],
]
for (const [name, role, code, expected, gateCtx] of K) {
  const got = runCodeGroupDenyReason(undefined, { arguments: { code } }, role, Object.assign({}, gateCtx !== undefined ? gateCtx : {}, { gateRuntime }))
  // expected 可为 null（放行）／字符串片段数组（文案片段）／谓词函数（结构化判据，如 used/total）。
  const okResult = expected === null ? got === null : typeof expected === 'function' ? expected(got) === true : typeof got === 'string' && expected.every((s) => got.includes(s))
  if (okResult) { pass += 1 } else { fail += 1 }
  output.assertion(okResult, name, expected, got)
}
// ── CONTROL-GATE：FREE_TOOLS 与全角色控制工具矩阵（子代理硬拒、主会话对照） ──
check('CONTROL1 FREE_TOOLS 恰为 save_plan 与 edit_plan_draft', [...FREE_TOOLS], ['save_plan', 'edit_plan_draft'])
const controlRoles = [
  ['planner', { kind: 'planner' }],
  ['readOnly', { kind: 'child', readOnly: true, probe: true }],
  ['executor', { kind: 'child', readOnly: false, probe: false }],
  ['unknown-child', { kind: 'child', readOnly: false, probe: false }],
]
for (const [roleName, role] of controlRoles) {
  const directReason = runCodeGroupDenyReason(undefined, { name: 'run_code', arguments: { code: 'await tools.send_message({})' } }, role, { gateRuntime })
  checkTrue('CONTROL2 ' + roleName + ' send_message 直呼与组内 → deny', typeof childControlGateReason({ name: 'send_message' }) === 'string' && typeof directReason === 'string' && directReason.includes('send_message'))
  const nestedCode = 'await tools.run_code({ "code": ' + JSON.stringify('await tools.send_message({})') + ' })'
  const nestedReason = runCodeGroupDenyReason(undefined, { name: 'run_code', arguments: { code: nestedCode } }, role, { gateRuntime })
  checkTrue('CONTROL3 ' + roleName + ' 静态内层只报不支持，不伪造控制命中', rcNestedUnsupported(nestedReason) && !nestedReason.includes('子代理禁止调用 send_message'))
}
check('CONTROL4 main send_message 无 child 硬拒', mainGateReason(noneStateFx, { name: 'send_message', arguments: {} }, { gateRuntime }), null)
check('CONTROL5 main send_message group 对照不命中', runCodeGroupDenyReason(noneStateFx, { name: 'run_code', arguments: { code: 'await tools.send_message({})' } }, { kind: 'main' }, { gateRuntime }), null)
const mcpWriteReason = runCodeGroupDenyReason(noneStateFx, { name: 'run_code', arguments: { code: "try { await tools['mcp__chrome-devtools-mcp__list_pages']({}) } catch (e) {}\nawait tools.write({ file_path: 'x', content: '1' })" } }, { kind: 'main' }, { gateRuntime })
checkTrue('K12 MCP独立catch+受阻write混合组只报write', typeof mcpWriteReason === 'string' && mcpWriteReason.includes('路由未确认：write/edit'))

// ── GW 系列：YAML 单一来源、prompt variable 契约、严格校验与动态词表 ────────
const GATE_FIELD_NAMES = ['routeMain', 'routeExecutor', 'routePlan', 'routeDisagree', 'purposeRefine', 'purposeRedo']
const GATE_VARIABLE_NAMES = ['extra_plan_route_main', 'extra_plan_route_executor', 'extra_plan_route_plan', 'extra_plan_route_disagree', 'extra_plan_purpose_refine', 'extra_plan_purpose_redo']
const factoryValuesPattern = new RegExp(GATE_FIELD_NAMES.map((field) => assetGateWords[field]).join('|'))

// GWY1-GWY3：YAML 六键布局 / 字段元数据契约（迁移叶 locator 已随搬迁链删除，不再断言）
check('GWY1 资产 YAML config.gateWords 直属键恰为 6 个闸门字段', Object.keys(assetGateWords), GATE_FIELD_NAMES)
check('GWY2 GATE_WORD_FIELDS 恰 6 项且每项只含 field/variable 元数据', GATE_WORD_FIELDS.map((item) => Object.keys(item).sort().join('+')), GATE_FIELD_NAMES.map(() => 'field+variable'))
check('GWY3 GATE_WORD_FIELDS 的 field/variable 与 YAML 键一一对应', GATE_WORD_FIELDS.map((item) => [item.field, item.variable]), GATE_FIELD_NAMES.map((field, index) => [field, GATE_VARIABLE_NAMES[index]]))

// GWY5-GWY7：persona prefix-only（正文仅 prefix 键）、6 个变量引用、无值字面量（persona 文案属 2b 文档层，尚未改名）
const personaRow = assetRowsAll.find((row) => row.id === 'persona')
const personaText = personaRow.config.prefix
check('GWY5 persona config 正文键集合恰为 [prefix]（prefix-only，不含旧 text 兼容键）', Object.keys(personaRow.config), ['prefix'])
check('GWY6 persona 正文引用的变量集合恰为 6 个', Array.from(new Set(personaText.match(/\{\{extra_plan_[a-z_]+\}\}/g) || [])).sort(), GATE_VARIABLE_NAMES.map((name) => '{{' + name + '}}').sort())
check('GWY7 persona 正文不含任何闸门值字面量', factoryValuesPattern.test(personaText), false)

// GWY8：宿主严格 renderPrompt 对 prefix-only 路径完成替换
let hostSystemPromptUrl = null
try { hostSystemPromptUrl = import.meta.resolve('@deepseek-ai/dsh-system-prompt') } catch {}
const explicitRoot = typeof process.env.DSH_INSTALL_ROOT === 'string' ? process.env.DSH_INSTALL_ROOT.trim() : ''
const hostSystemPromptEntry = hostSystemPromptUrl !== null && hostSystemPromptUrl.startsWith('file:') ? fileURLToPath(hostSystemPromptUrl) : null
const normalizedHostRoot = explicitRoot.replace(/[\\/]+$/, '').replaceAll('/', '\\').toLowerCase()
const normalizedHostEntry = hostSystemPromptEntry === null ? '' : hostSystemPromptEntry.replaceAll('/', '\\').toLowerCase()
const hostSystemPromptInRoot = explicitRoot !== '' && hostSystemPromptEntry !== null && existsSync(hostSystemPromptEntry) && (normalizedHostEntry === normalizedHostRoot || normalizedHostEntry.startsWith(normalizedHostRoot + '\\'))
const hostRenderPrompt = hostSystemPromptInRoot ? (await import(hostSystemPromptUrl)).renderPrompt : null
const renderedPrefix = typeof hostRenderPrompt === 'function' ? hostRenderPrompt({ sections: [{ name: 'deployment:persona', text: personaText }], contexts: [], variables: gateRuntime.variables }) : ''
checkTrue('GWY8 宿主严格 renderPrompt 对 prefix 完成全部变量替换且含 6 个当前值', typeof hostRenderPrompt === 'function' && !renderedPrefix.includes('{{') && GATE_FIELD_NAMES.every((field) => renderedPrefix.includes(assetGateWords[field])))

// GWV 系列：validator 非法矩阵（表驱动，全部必须抛同一前缀）
const cloneWords = (patch) => Object.assign({}, gateRuntime.words, patch)
const dropField = (field) => { const out = Object.assign({}, gateRuntime.words); delete out[field]; return out }
const GWV = [
  ['非对象 undefined', undefined],
  ['null', null],
  ['数组', [gateRuntime.words.routeMain]],
  ['整组缺失（空对象）', {}],
  ['单键缺失 routePlan', dropField('routePlan')],
  ['额外键', cloneWords({ extraKey: 'x' })],
  ['非字符串（数字）', cloneWords({ routeMain: 42 })],
  ['空串', cloneWords({ routeMain: '' })],
  ['首尾空白', cloneWords({ routeMain: ' ' + gateRuntime.words.routeMain })],
  ['CR/LF', cloneWords({ routeMain: gateRuntime.words.routeMain + String.fromCharCode(10) })],
  ['重复值', cloneWords({ routeExecutor: gateRuntime.words.routeMain })],
  ['保留后缀 (Recommended)', cloneWords({ routeMain: gateRuntime.words.routeMain + ' (Recommended)' })],
  ['保留后缀 （Recommended）', cloneWords({ routeMain: gateRuntime.words.routeMain + '（Recommended）' })],
  ['保留后缀 (推荐)', cloneWords({ routeMain: gateRuntime.words.routeMain + '(推荐)' })],
  ['保留后缀 （推荐）', cloneWords({ routeMain: gateRuntime.words.routeMain + '（推荐）' })],
]
let validatorMatrixOk = true
for (const [label, raw] of GWV) {
  let message = null
  try { validateGateWords(raw) } catch (error) { message = error instanceof Error ? error.message : String(error) }
  if (message === null || !message.startsWith('extra-plan: config.gateWords')) {
    validatorMatrixOk = false
    output.error('     validator 矩阵未按前缀抛错: ' + label + ' -> ' + String(message))
  }
}
checkTrue('GWV1 非法配置矩阵（15 例）全部抛出以 extra-plan: config.gateWords 开头的错误', validatorMatrixOk)
const frozenWords = validateGateWords(Object.assign({}, gateRuntime.words))
checkTrue('GWV2 合法六词返回冻结副本（非同一引用）', Object.isFrozen(frozenWords) && frozenWords !== gateRuntime.words && frozenWords.routeMain === gateRuntime.words.routeMain)
let noArgMessage = null
try { createGateRuntime(undefined) } catch (error) { noArgMessage = error instanceof Error ? error.message : String(error) }
checkTrue('GWV3 createGateRuntime 无参不存在默认词表（抛错）', noArgMessage !== null && noArgMessage.startsWith('extra-plan: config.gateWords'))

// GWC 系列：定制六词正例（与出厂词无子串重叠）+ 词表隔离
const CUSTOM_WORDS = { routeMain: '甲直行', routeExecutor: '丁批准', routePlan: '乙规划', routeDisagree: '丙否决', purposeRefine: '己完整', purposeRedo: '庚重做' }
const customRuntime = createGateRuntime(CUSTOM_WORDS)
const customValues = GATE_FIELD_NAMES.map((field) => CUSTOM_WORDS[field])
checkTrue('GWC0 定制六词与出厂六词无子串重叠且不含出厂词（静默失效检测前置）', !factoryValuesPattern.test(customValues.join('|')) && customValues.every((value) => !GATE_FIELD_NAMES.some((field) => value.includes(assetGateWords[field]) || assetGateWords[field].includes(value))))
check('GWC1 定制 runtime 四路线词按枚举顺序派生（main/executor/plan/none）', [...customRuntime.route], [CUSTOM_WORDS.routeMain, CUSTOM_WORDS.routeExecutor, CUSTOM_WORDS.routePlan, CUSTOM_WORDS.routeDisagree])
check('GWC2 定制 runtime 两目的词按枚举顺序派生（refine/redo）', [...customRuntime.purpose], [CUSTOM_WORDS.purposeRefine, CUSTOM_WORDS.purposeRedo])
checkTrue('GWC3 定制 runtime confirm 文案插值定制四路线词', customRuntime.confirm.route.includes('「' + CUSTOM_WORDS.routeMain + '」「' + CUSTOM_WORDS.routeExecutor + '」「' + CUSTOM_WORDS.routePlan + '」「' + CUSTOM_WORDS.routeDisagree + '」'))
checkTrue('GWC4 定制 runtime confirm 文案插值定制两目的词', customRuntime.confirm.purpose.includes('「' + CUSTOM_WORDS.purposeRefine + '」「' + CUSTOM_WORDS.purposeRedo + '」'))
checkTrue('GWC8 定制词 deny 文案由当前词表插值（路由确认句含定制四词）', routeDenyReason('write/edit', { route: 'none' }, customRuntime).includes('「' + CUSTOM_WORDS.routeMain + '」「' + CUSTOM_WORDS.routeExecutor + '」「' + CUSTOM_WORDS.routePlan + '」「' + CUSTOM_WORDS.routeDisagree + '」'))
checkTrue('GWC9 定制词 deny 文案（路由/规划/执行三类）不含任何出厂词', !factoryValuesPattern.test(routeDenyReason('write/edit', { route: 'none' }, customRuntime) + planDenyReason('subagent_plan', { route: 'none' }, customRuntime) + executorDenyReason('subagent', { route: 'none' }, customRuntime)))
check('GWC10 定制词 deriveFlowState 全链（闸门驱动）→ plan/redo/clarified', deriveFlowState([um(), ...gateEvents('gw1', routePayload('plan')), ...gateEvents('gw2', purposePayload('redo')), ...gateEvents('gw3', clarifyPayload())], customRuntime), { route: 'plan', clarified: true, purpose: 'redo' })
const gwcIsolationEvents = [um(), ...gateEvents('gw9', routePayload('plan')), ...gateEvents('gw10', purposePayload('refine'))]
checkTrue('GWC11 定制 runtime 与出厂 runtime 对同一结构化结果推进完全一致（词值不参与状态推断）', isDeepStrictEqual(deriveFlowState(gwcIsolationEvents, customRuntime), deriveFlowState(gwcIsolationEvents, gateRuntime)))

// ── M8：直接消费者补证（真实换行/嵌参写/定制词包含/W-H公共统计） ─────────
{
  const m8StaticEols = [['LF', '\n'], ['CRLF', '\r\n']]
  for (const [label, eol] of m8StaticEols) {
    const m8Code = [
      'const literal = "tools.write({})"',
      '// tools.edit({})',
      '/* tools.write({}) */',
      'await tools.read({ file_path: "x" })',
    ].join(eol)
    const m8Masked = maskCodeLiteralsAndComments(m8Code)
    const m8Sites = runCodeScanner.collectRunCodeSites(m8Code, m8Masked)
    checkTrue('M8 ' + label + ' 真实换行/注释遮蔽保真且只留真实read站点', m8Masked.length === m8Code.length && m8Masked.includes(eol) && m8Sites.map((site) => site.name).join('|') === 'read')
  }
  const m8StaticKeyEols = [['LF', String.fromCharCode(10)], ['CRLF', String.fromCharCode(13, 10)]]
  const m8StaticKeyNames = ['read', 'mcp__chrome-devtools-mcp__list_pages']
  const m8StaticKeyQuotes = [["single", "'"], ["double", '"']]
  const m8StaticKeyPositions = ['before', 'after']
  for (const [eolLabel, eol] of m8StaticKeyEols) {
    for (const [quoteLabel, quote] of m8StaticKeyQuotes) {
      for (const position of m8StaticKeyPositions) {
        for (const toolName of m8StaticKeyNames) {
          const key = quote + toolName + quote
          const m8KeyCode = position === 'before'
            ? 'tools[// key-before' + eol + key + ']({})'
            : 'tools[' + key + '// key-after' + eol + ']({})'
          const m8KeyMasked = maskCodeLiteralsAndComments(m8KeyCode)
          const m8KeySites = runCodeScanner.collectRunCodeSites(m8KeyCode, m8KeyMasked)
          const m8KeyDynamic = runCodeScanner.hasDynamicRunCodeAccess(m8KeyCode, m8KeyMasked)
          const m8KeyDecomposed = decomposeRunCode(m8KeyCode)
          const m8KeySite = m8KeySites[0]
          const m8KeyMember = m8KeyDecomposed.members[0]
          checkTrue('M8 M13 ' + eolLabel + '/' + position + '/' + quoteLabel + '/' + toolName + '真实静态键边界与同源拆解', m8KeyMasked.length === m8KeyCode.length && m8KeyMasked.includes(eol) && m8KeySites.length === 1 && m8KeySite !== undefined && m8KeySite.name === toolName && m8KeySite.calleeEnd === m8KeyCode.indexOf('(') && m8KeySite.end === m8KeyCode.lastIndexOf(')') && m8KeyDynamic === false && m8KeyDecomposed.dynamic === false && m8KeyMember !== undefined && m8KeyMember.name === toolName)
        }
      }
    }
  }
  const m8MixedCommentsCode = [
    'tools[/* before block */"read"/* after block */] /* between callee and paren */({}) /* after right paren */',
    "tools[/* before block */'mcp__chrome-devtools-mcp__list_pages']({}) /* after right paren */",
  ].join(String.fromCharCode(13, 10))
  const m8MixedCommentsMasked = maskCodeLiteralsAndComments(m8MixedCommentsCode)
  const m8MixedCommentsSites = runCodeScanner.collectRunCodeSites(m8MixedCommentsCode, m8MixedCommentsMasked)
  const m8MixedCommentsDynamic = runCodeScanner.hasDynamicRunCodeAccess(m8MixedCommentsCode, m8MixedCommentsMasked)
  const m8MixedCommentsDecomposed = decomposeRunCode(m8MixedCommentsCode)
  checkTrue('M8 M13 混合块注释/右括号后注释仍保留两个真实静态站点与区间', m8MixedCommentsMasked.length === m8MixedCommentsCode.length && m8MixedCommentsMasked.includes(String.fromCharCode(13, 10)) && m8MixedCommentsSites.map((site) => site.name).join('|') === 'read|mcp__chrome-devtools-mcp__list_pages' && m8MixedCommentsSites.every((site) => site.calleeEnd === m8MixedCommentsCode.indexOf('(', site.start) && site.end === m8MixedCommentsCode.indexOf(')', site.calleeEnd)) && m8MixedCommentsDynamic === false && m8MixedCommentsDecomposed.dynamic === false && m8MixedCommentsDecomposed.members.map((member) => member.name).join('|') === 'read|mcp__chrome-devtools-mcp__list_pages')
  const m8ConservativeCases = [
    ['反斜杠+n文字', "tools[// literal" + String.fromCharCode(92) + "n'read']({})", true],
    ['EOF未换行', "tools[// eof 'read']({})", true],
    ['拼接键', "tools['re' + 'ad']({})", true],
    ['转义键', "tools['rea" + String.fromCharCode(92) + "d']({})", true],
    ['动态键', "const key = 'read'; tools[key]({})", true],
    ['非宿主obj.tools', "obj.tools.read({})", false],
  ]
  for (const [label, code, expectedDynamic] of m8ConservativeCases) {
    const masked = maskCodeLiteralsAndComments(code)
    const sites = runCodeScanner.collectRunCodeSites(code, masked)
    const dynamic = runCodeScanner.hasDynamicRunCodeAccess(code, masked)
    const decomposed = decomposeRunCode(code)
    checkTrue('M8 M13 保守反例 ' + label + ' 不伪造静态成员', sites.every((site) => site.name === undefined) && dynamic === expectedDynamic && decomposed.dynamic === expectedDynamic && decomposed.members.length === 0)
  }
  const m8NestedCode = "await tools.read({ file_path: 'x', offset: tools.write({ file_path: 'y', content: 'z' }) })"
  const m8Nested = decomposeRunCode(m8NestedCode)
  const m8NestedReason = runCodeGroupDenyReason(noneStateFx, { name: 'run_code', arguments: { code: m8NestedCode } }, { kind: 'main' }, { gateRuntime })
  checkTrue('M8 嵌参写由同一静态入口保留内外站点且生产预审拒绝写成员', m8Nested.members.map((member) => member.name).join('|') === 'read|write' && typeof m8NestedReason === 'string' && m8NestedReason.includes('- write'))
  const m8PreExecute = askHarness['tools/pre-execute'][0]
  let m8NestedNextCalls = 0
  let m8NestedMemberCalls = 0
  const m8NestedNextSpy = () => {
    m8NestedNextCalls += 1
    m8NestedMemberCalls += m8Nested.members.length
    return { kind: 'allow' }
  }
  const m8NestedDeniedDirect = m8PreExecute({ agent: askMainAgent, name: 'run_code', arguments: { code: m8NestedCode } }, m8NestedNextSpy)
  checkTrue('M8 嵌参写真实预审拒绝且next/member执行计数为0', m8NestedDeniedDirect !== null && m8NestedDeniedDirect.kind === 'deny' && m8NestedNextCalls === 0 && m8NestedMemberCalls === 0)
  const m8BareCode = "await writeFileSync('x', '1')"
  const m8Bare = decomposeRunCode(m8BareCode)
  const m8BareReason = runCodeGroupDenyReason(noneStateFx, { name: 'run_code', arguments: { code: m8BareCode } }, { kind: 'main' }, { gateRuntime })
  let m8NextCalls = 0
  let m8BareMemberCalls = 0
  const m8NextSpy = () => {
    m8NextCalls += 1
    m8BareMemberCalls += m8Bare.members.length
    return { kind: 'allow' }
  }
  const m8DeniedDirect = m8PreExecute({ agent: askMainAgent, name: 'run_code', arguments: { code: m8BareCode } }, m8NextSpy)
  checkTrue('M8 裸写实际预审拒绝且next/member执行计数为0', m8Bare.members.length === 1 && m8Bare.members[0].kind === 'bare-write' && typeof m8BareReason === 'string' && m8BareReason.includes('- write') && m8DeniedDirect !== null && m8DeniedDirect.kind === 'deny' && m8NextCalls === 0 && m8BareMemberCalls === 0)
  const m8ContainingWords = { routeMain: '甲', routeExecutor: '丁批准', routePlan: '甲规划', routeDisagree: '丙', purposeRefine: '己完整', purposeRedo: '庚重做' }
  const m8ContainingRuntime = createGateRuntime(m8ContainingWords)
  checkTrue('M8 定制词存在包含关系时整组仍严格合法（只按整值判重复，不做子串判等）', Object.isFrozen(m8ContainingRuntime.words) && m8ContainingRuntime.words.routeMain === '甲' && m8ContainingRuntime.words.routePlan === '甲规划' && m8ContainingRuntime.route.length === 4)
  const { resolveWorkspacePath, resolveHostPath } = await import('../../lib/path-policy.js')
  const m8WorkspaceRoot = makeWTemp('dsh-m8-workspace-root')
  const m8HostRoot = makeWTemp('dsh-m8-host-root')
  const m8Relative = join('ledger-input', 'extra-plan-usage-ledger.jsonl')
  const m8WLedger = join(m8WorkspaceRoot, m8Relative)
  mkdirSync(dirname(m8WLedger), { recursive: true })
  writeFileSync(m8WLedger, JSON.stringify(archiveRow({ sessionId: 'm8-public-w', role: 'main', agentPreset: '', delegationDepth: 0, rootSessionId: 'm8-public-w' })) + '\n', 'utf8')
  const m8NoHostContext = createPathContext({ workspaceRoot: m8WorkspaceRoot })
  const m8WithHostContext = createPathContext({ workspaceRoot: m8WorkspaceRoot, hostDataRoot: m8HostRoot })
  const m8NoHostStats = usageStats.statLedger(m8Relative, { pathContext: m8NoHostContext })
  const m8WithHostStats = usageStats.statLedger(m8Relative, { pathContext: m8WithHostContext })
  checkTrue('M8 M14 relative 无Host根/有独立Host根均精确返回W物理目标且不进入H观察', m8NoHostStats.archivePath === m8WLedger && m8WithHostStats.archivePath === m8WLedger && m8NoHostStats.groups.length === 1 && m8WithHostStats.groups.length === 1 && m8NoHostStats.observation === undefined && m8WithHostStats.observation === undefined)
  const m8WTarget = resolveWorkspacePath(m8WithHostContext, m8WLedger, { purpose: 'ledger-read' })
  const m8WAbsolute = join(m8WorkspaceRoot, 'absolute-input', 'extra-plan-usage-ledger.jsonl')
  mkdirSync(dirname(m8WAbsolute), { recursive: true })
  writeFileSync(m8WAbsolute, JSON.stringify(archiveRow({ sessionId: 'm8-public-w-absolute', role: 'main', agentPreset: '', delegationDepth: 0, rootSessionId: 'm8-public-w-absolute' })) + '\n', 'utf8')
  const m8WAbsoluteTarget = resolveWorkspacePath(m8WithHostContext, m8WAbsolute, { purpose: 'ledger-read' })
  const m8WAbsoluteStats = usageStats.statLedger(m8WAbsolute, { pathContext: m8WithHostContext, target: m8WAbsoluteTarget })
  checkTrue('M8 M14 纯W absolute经公开resolver进入W且物理路径精确', m8WAbsoluteStats.archivePath === m8WAbsolute && m8WAbsoluteStats.groups.length === 1 && m8WAbsoluteStats.observation === undefined && m8WAbsoluteTarget.kind === 'workspace')
  const m8HostLedger = join(m8HostRoot, 'extra-plan-usage-ledger.jsonl')
  writeFileSync(m8HostLedger, JSON.stringify(archiveRow({ sessionId: 'm8-public-h', role: 'main', agentPreset: '', delegationDepth: 0, rootSessionId: 'm8-public-h' })) + '\n', 'utf8')
  const m8HostTarget = resolveHostPath(m8WithHostContext, m8HostLedger, { purpose: 'ledger-read' })
  const m8HostMaintenance = { workspaceRoot: m8WorkspaceRoot, pathContext: m8WithHostContext, hostAccess: 'read-only', ledger: { mode: 'stats', target: m8HostTarget } }
  const m8OtherRoot = makeWTemp('dsh-m8-other-root')
  const m8Other = join(m8OtherRoot, 'ledger-v2.jsonl')
  const m8HostIo = { writes: [], reads: [], stats: [] }
  const m8OverlapRoot = join(m8WorkspaceRoot, 'overlap-host-root')
  mkdirSync(m8OverlapRoot, { recursive: true })
  const m8TrackedRoots = [m8WorkspaceRoot, m8HostRoot, m8OverlapRoot, m8OtherRoot]
  const m8IsTrackedPath = (value) => {
    const text = String(value)
    return m8TrackedRoots.some((root) => text === root || text.startsWith(root + String.fromCharCode(92)) || text.startsWith(root + '/'))
  }
  const m8IoCounts = () => ({ read: m8HostIo.reads.length, stat: m8HostIo.stats.length, write: m8HostIo.writes.length })
  const m8IoDelta = (before) => ({ read: m8HostIo.reads.length - before.read, stat: m8HostIo.stats.length - before.stat, write: m8HostIo.writes.length - before.write })
  const m8HostFsOps = {
    readFileSync: (...args) => { if (m8IsTrackedPath(args[0])) m8HostIo.reads.push(String(args[0])); return readFileSync(...args) },
    statSync: (...args) => { if (m8IsTrackedPath(args[0])) m8HostIo.stats.push(String(args[0])); return statSync(...args) },
    mkdirSync: (...args) => { if (m8IsTrackedPath(args[0])) m8HostIo.writes.push('mkdir:' + String(args[0])); return mkdirSync(...args) },
    writeFileSync: (...args) => { if (m8IsTrackedPath(args[0])) m8HostIo.writes.push('write:' + String(args[0])); return writeFileSync(...args) },
    rmSync: (...args) => { if (m8IsTrackedPath(args[0])) m8HostIo.writes.push('remove:' + String(args[0])); return rmSync(...args) },
    renameSync: (...args) => { if (m8IsTrackedPath(args[0]) || m8IsTrackedPath(args[1])) m8HostIo.writes.push('rename:' + String(args[0]) + '->' + String(args[1])); return renameSync(...args) },
    unlinkSync: (...args) => { if (m8IsTrackedPath(args[0])) m8HostIo.writes.push('unlink:' + String(args[0])); return unlinkSync(...args) },
  }
  const { default: m8OverlapNodeFs } = await import('node:fs')
  const { syncBuiltinESMExports: m8OverlapSyncBuiltinESMExports } = await import('node:module')
  const m8OverlapOriginalReaddirSync = m8OverlapNodeFs.readdirSync
  const m8OverlapReaddirIo = { workspace: { readdir: [], blocked: [] }, host: { readdir: [], blocked: [] } }
  let m8OverlapReaddirWindow = null
  const m8OverlapInstallReaddirObserver = (window) => {
    m8OverlapReaddirWindow = window
    m8OverlapNodeFs.readdirSync = (...args) => {
      const path = String(args[0])
      m8OverlapReaddirIo[m8OverlapReaddirWindow].readdir.push(path)
      m8OverlapReaddirIo[m8OverlapReaddirWindow].blocked.push(path)
      const error = new Error('overlap direct readdir blocked before actual enumeration: ' + path)
      error.code = 'overlap-direct-readdir'
      throw error
    }
    m8OverlapSyncBuiltinESMExports()
  }
  const m8OverlapRestoreReaddirObserver = () => {
    m8OverlapNodeFs.readdirSync = m8OverlapOriginalReaddirSync
    m8OverlapReaddirWindow = null
    m8OverlapSyncBuiltinESMExports()
  }
  const m8HostBefore = readFileSync(m8HostLedger, 'utf8')
  const m8HostBeforeStat = statSync(m8HostLedger)
  const m8HostBeforeEntries = readdirSync(m8HostRoot).sort().join('\n')
  const m8HostStats = usageStats.statLedger(m8HostLedger, { pathContext: m8WithHostContext, target: m8HostTarget, maintenanceContext: m8HostMaintenance, fsOps: m8HostFsOps })
  const m8AuthorizedHReads = m8HostIo.reads.slice()
  const m8AuthorizedHStats = m8HostIo.stats.slice()
  const m8AuthorizedHWrites = m8HostIo.writes.slice()
  const m8HostAfterEntries = readdirSync(m8HostRoot).sort().join('\n')
  checkTrue('M8 M14 授权H absolute只读：输出/观察物理路径精确、最多两次稳定观察且H零写', m8HostStats.groups.length === 1 && m8HostStats.archivePath === m8HostLedger && m8HostStats.observation !== undefined && m8HostStats.observation.scope === 'host' && m8HostStats.observation.level === 'stable-read-only' && m8HostStats.observation.attempts <= 2 && m8HostStats.observation.archivePath === m8HostLedger && m8HostIo.reads.length > 0 && m8HostIo.reads.every((path) => path === m8HostLedger) && m8HostIo.stats.every((path) => path === m8HostLedger) && m8HostIo.writes.length === 0 && readFileSync(m8HostLedger, 'utf8') === m8HostBefore && statSync(m8HostLedger).mtimeMs === m8HostBeforeStat.mtimeMs && m8HostAfterEntries === m8HostBeforeEntries && !existsSync((m8HostLedger + '.lock')))

  const batch05HOptions = { pathContext: m8WithHostContext, target: m8HostTarget, maintenanceContext: m8HostMaintenance }
  const batch05ObserveHost = (test, invoke) => {
    const trace = []
    let stats = 0
    let reads = 0
    const fsOps = {
      ...m8HostFsOps,
      statSync: (file) => {
        trace.push('stat')
        const original = m8HostFsOps.statSync(file)
        return test === 'metadata' && ++stats > 2 ? { ...original, ino: String(original.ino) + '-changed' } : original
      },
      readFileSync: (file) => {
        trace.push('read')
        const original = m8HostFsOps.readFileSync(file)
        return test === 'bytes' && ++reads > 1 ? Buffer.concat([original, Buffer.from(' ')]) : original
      },
    }
    const before = m8IoCounts()
    let value, error
    try { value = invoke({ ...batch05HOptions, fsOps }) } catch (cause) { error = cause }
    return { trace, value, error, io: m8IoDelta(before) }
  }
  const batch05TwoRounds = 'stat,read,stat,stat,read,stat'
  const batch05Stable = batch05ObserveHost('stable', (options) => usageStats.statLedger(m8HostLedger, options))
  checkTrue('第五批 M8 稳态精确两轮观察且不写', batch05Stable.value?.observation.attempts === 2 && batch05Stable.trace.join(',') === batch05TwoRounds && batch05Stable.io.write === 0, batch05Stable.trace)
  for (const [kind, diagnostic] of [['metadata', '两轮间archive元数据变化'], ['bytes', '两次读取字节不一致']]) {
    const analysis = batch05ObserveHost(kind, (options) => usageStats.statLedger(m8HostLedger, options))
    const cli = batch05ObserveHost(kind, (options) => m8CaptureMain([m8HostLedger], options))
    checkTrue('第五批 M8 跨轮 ' + kind + ' 归类 INCOMPLETE、退出1且零写', analysis.error?.code === 'incomplete' && cli.value?.exit === 1
      && cli.value.lines.some((line) => line.includes(diagnostic) && line.includes('INCOMPLETE'))
      && analysis.trace.join(',') === batch05TwoRounds && cli.trace.join(',') === batch05TwoRounds && analysis.io.write === 0 && cli.io.write === 0, { analysis: analysis.trace, cli: cli.value })
  }
  checkTrue('第五批 M8 注入前后源账本字节、mtime 与目录不变', readFileSync(m8HostLedger, 'utf8') === m8HostBefore && statSync(m8HostLedger).mtimeMs === m8HostBeforeStat.mtimeMs && readdirSync(m8HostRoot).sort().join('\n') === m8HostBeforeEntries && !existsSync(m8HostLedger + '.lock'))

  const m8OverlapContext = createPathContext({ workspaceRoot: m8WorkspaceRoot, hostDataRoot: m8OverlapRoot })
  const m8OverlapRelative = join('overlap-host-root', 'extra-plan-usage-ledger.jsonl')
  const m8OverlapLedger = join(m8OverlapRoot, 'extra-plan-usage-ledger.jsonl')
  writeFileSync(m8OverlapLedger, JSON.stringify(archiveRow({ sessionId: 'm8-public-overlap', role: 'main', agentPreset: '', delegationDepth: 0, rootSessionId: 'm8-public-overlap' })) + '\n', 'utf8')
  const m8OverlapDefaultBefore = readFileSync(m8OverlapLedger, 'utf8')
  const m8OverlapDefaultBeforeStat = statSync(m8OverlapLedger)
  const m8OverlapDefaultBeforeEntries = readdirSync(m8OverlapRoot).sort().join('\n')
  const m8OverlapDefaultBeforeLock = existsSync(m8OverlapLedger + '.lock')
  const m8OverlapDefaultIoBefore = m8IoCounts()
  let m8OverlapDefaultStats
  m8OverlapInstallReaddirObserver('workspace')
  try {
    m8OverlapDefaultStats = usageStats.statLedger(m8OverlapRelative, { pathContext: m8OverlapContext, fsOps: m8HostFsOps })
  } finally {
    m8OverlapRestoreReaddirObserver()
  }
  const m8OverlapDefaultIo = m8IoDelta(m8OverlapDefaultIoBefore)
  const m8OverlapDefaultReads = m8HostIo.reads.slice(m8OverlapDefaultIoBefore.read)
  const m8OverlapDefaultStatPaths = m8HostIo.stats.slice(m8OverlapDefaultIoBefore.stat)
  const m8OverlapDefaultWritePaths = m8HostIo.writes.slice(m8OverlapDefaultIoBefore.write)
  const m8OverlapDefaultAfterEntries = readdirSync(m8OverlapRoot).sort().join('\n')
  // W/H 重叠账本有两个合法物理身份：workspace 侧解析与 host 侧解析（本夹具下重叠为同一文件）；读点只能落在这两者上。
  const m8OverlapDefaultWReadPath = resolveWorkspacePath(m8OverlapContext, m8OverlapRelative, { purpose: 'ledger-read' }).path
  const m8OverlapHostTarget = resolveHostPath(m8OverlapContext, m8OverlapLedger, { purpose: 'ledger-read' })
  const m8OverlapDefaultAfter = readFileSync(m8OverlapLedger, 'utf8')
  const m8OverlapDefaultAfterStat = statSync(m8OverlapLedger)
  const m8OverlapDefaultAfterLock = existsSync(m8OverlapLedger + '.lock')
  const m8OverlapDefaultEvidence = {
    scope: 'workspace',
    target: m8OverlapDefaultWReadPath,
    targetKind: 'workspace',
    io: { read: m8OverlapDefaultReads, stat: m8OverlapDefaultStatPaths, write: m8OverlapDefaultWritePaths, readdir: m8OverlapReaddirIo.workspace.readdir, blocked: m8OverlapReaddirIo.workspace.blocked },
    before: { bytes: Buffer.byteLength(m8OverlapDefaultBefore, 'utf8'), sha256: sha256Text(m8OverlapDefaultBefore), mtimeMs: m8OverlapDefaultBeforeStat.mtimeMs, directoryEntries: m8OverlapDefaultBeforeEntries, lock: m8OverlapDefaultBeforeLock },
    after: { bytes: Buffer.byteLength(m8OverlapDefaultAfter, 'utf8'), sha256: sha256Text(m8OverlapDefaultAfter), mtimeMs: m8OverlapDefaultAfterStat.mtimeMs, directoryEntries: m8OverlapDefaultAfterEntries, lock: m8OverlapDefaultAfterLock },
  }
  checkTrue('M8 M14 W/H重叠relative默认W：fsOps仅触及W单账本，Host根零stat/write且字节/mtime/目录/lock不变', m8OverlapDefaultStats.archivePath === m8OverlapLedger && m8OverlapDefaultStats.groups.length === 1 && m8OverlapDefaultStats.observation === undefined && m8OverlapDefaultIo.read > 0 && m8OverlapDefaultReads.length > 0 && m8OverlapDefaultReads.every((path) => path === m8OverlapDefaultWReadPath) && m8OverlapDefaultIo.stat === 0 && m8OverlapDefaultIo.write === 0 && m8OverlapReaddirIo.workspace.readdir.length === 0 && m8OverlapReaddirIo.workspace.blocked.length === 0 && m8OverlapDefaultBeforeLock === m8OverlapDefaultAfterLock && !m8OverlapDefaultAfterLock && readFileSync(m8OverlapLedger, 'utf8') === m8OverlapDefaultBefore && statSync(m8OverlapLedger).mtimeMs === m8OverlapDefaultBeforeStat.mtimeMs && m8OverlapDefaultAfterEntries === m8OverlapDefaultBeforeEntries && !existsSync((m8OverlapLedger + '.lock')))
  const m8OverlapHostMaintenance = { workspaceRoot: m8WorkspaceRoot, pathContext: m8OverlapContext, hostAccess: 'read-only', ledger: { mode: 'stats', target: m8OverlapHostTarget } }
  const m8OverlapBefore = readFileSync(m8OverlapLedger, 'utf8')
  const m8OverlapBeforeStat = statSync(m8OverlapLedger)
  const m8OverlapBeforeEntries = readdirSync(m8OverlapRoot).sort().join('\n')
  const m8OverlapBeforeLock = existsSync(m8OverlapLedger + '.lock')
  const m8OverlapHostDirectIo = { read: [], stat: [], write: [], blocked: [] }
  const m8OverlapHostDirectPath = (kind, value, allowTarget = false) => {
    const path = String(value)
    m8OverlapHostDirectIo[kind].push(path)
    if (!allowTarget || path !== m8OverlapHostTarget.path) {
      m8OverlapHostDirectIo.blocked.push(kind + ':' + path)
      const error = new Error('overlap H direct IO outside exact fixture target: ' + path)
      error.code = 'overlap-direct-outside'
      throw error
    }
    return path
  }
  const m8OverlapHostDirectFsOps = {
    readFileSync: (...args) => { m8OverlapHostDirectPath('read', args[0], true); return readFileSync(...args) },
    statSync: (...args) => { m8OverlapHostDirectPath('stat', args[0], true); return statSync(...args) },
    mkdirSync: (...args) => m8OverlapHostDirectPath('write', 'mkdir:' + String(args[0])),
    writeFileSync: (...args) => m8OverlapHostDirectPath('write', 'write:' + String(args[0])),
    rmSync: (...args) => m8OverlapHostDirectPath('write', 'remove:' + String(args[0])),
    renameSync: (...args) => m8OverlapHostDirectPath('write', 'rename:' + String(args[0]) + '->' + String(args[1])),
    unlinkSync: (...args) => m8OverlapHostDirectPath('write', 'unlink:' + String(args[0])),
  }
  const m8OverlapHostDirectWindowBefore = { read: m8OverlapHostDirectIo.read.length, stat: m8OverlapHostDirectIo.stat.length, write: m8OverlapHostDirectIo.write.length, blocked: m8OverlapHostDirectIo.blocked.length }
  let m8OverlapHostStats
  m8OverlapInstallReaddirObserver('host')
  try {
    m8OverlapHostStats = usageStats.statLedger(m8OverlapLedger, { pathContext: m8OverlapContext, target: m8OverlapHostTarget, maintenanceContext: m8OverlapHostMaintenance, fsOps: m8OverlapHostDirectFsOps })
  } finally {
    m8OverlapRestoreReaddirObserver()
  }
  const m8OverlapHostDirectWindow = {
    read: m8OverlapHostDirectIo.read.slice(m8OverlapHostDirectWindowBefore.read),
    stat: m8OverlapHostDirectIo.stat.slice(m8OverlapHostDirectWindowBefore.stat),
    write: m8OverlapHostDirectIo.write.slice(m8OverlapHostDirectWindowBefore.write),
    blocked: m8OverlapHostDirectIo.blocked.slice(m8OverlapHostDirectWindowBefore.blocked),
  }
  const m8OverlapAfterEntries = readdirSync(m8OverlapRoot).sort().join('\n')
  const m8OverlapAfter = readFileSync(m8OverlapLedger, 'utf8')
  const m8OverlapAfterStat = statSync(m8OverlapLedger)
  const m8OverlapAfterLock = existsSync(m8OverlapLedger + '.lock')
  const m8OverlapHostEvidence = {
    scope: 'host',
    target: m8OverlapHostTarget.path,
    targetKind: m8OverlapHostTarget.kind,
    io: { read: m8OverlapHostDirectWindow.read, stat: m8OverlapHostDirectWindow.stat, write: m8OverlapHostDirectWindow.write, readdir: m8OverlapReaddirIo.host.readdir, blocked: [...m8OverlapHostDirectWindow.blocked, ...m8OverlapReaddirIo.host.blocked] },
    before: { bytes: Buffer.byteLength(m8OverlapBefore, 'utf8'), sha256: sha256Text(m8OverlapBefore), mtimeMs: m8OverlapBeforeStat.mtimeMs, directoryEntries: m8OverlapBeforeEntries, lock: m8OverlapBeforeLock },
    after: { bytes: Buffer.byteLength(m8OverlapAfter, 'utf8'), sha256: sha256Text(m8OverlapAfter), mtimeMs: m8OverlapAfterStat.mtimeMs, directoryEntries: m8OverlapAfterEntries, lock: m8OverlapAfterLock },
  }
  const m8OverlapDirectEvidence = { workspace: m8OverlapDefaultEvidence, host: m8OverlapHostEvidence }
  checkTrue('M8 M14 W/H重叠：relative默认W而明确Host只读target优先H', m8OverlapDefaultStats.archivePath === m8OverlapLedger && m8OverlapDefaultStats.groups.length === 1 && m8OverlapDefaultStats.observation === undefined && m8OverlapHostTarget.kind === 'host' && m8OverlapHostStats.archivePath === m8OverlapLedger && m8OverlapHostStats.observation !== undefined && m8OverlapHostStats.observation.scope === 'host' && m8OverlapHostStats.observation.attempts <= 2 && m8OverlapHostDirectWindow.read.length > 0 && m8OverlapHostDirectWindow.read.every((path) => path === m8OverlapHostTarget.path) && m8OverlapHostDirectWindow.stat.length > 0 && m8OverlapHostDirectWindow.stat.every((path) => path === m8OverlapHostTarget.path) && m8OverlapHostDirectWindow.write.length === 0 && m8OverlapHostDirectWindow.blocked.length === 0 && m8OverlapReaddirIo.host.readdir.length === 0 && m8OverlapReaddirIo.host.blocked.length === 0 && m8OverlapBeforeLock === m8OverlapAfterLock && !m8OverlapAfterLock && m8HostIo.writes.length === 0 && readFileSync(m8OverlapLedger, 'utf8') === m8OverlapBefore && statSync(m8OverlapLedger).mtimeMs === m8OverlapBeforeStat.mtimeMs && m8OverlapAfterEntries === m8OverlapBeforeEntries && !existsSync((m8OverlapLedger + '.lock')))
  const m8UnauthorizedHostBefore = readFileSync(m8HostLedger, 'utf8')
  const m8UnauthorizedHostBeforeStat = statSync(m8HostLedger)
  const m8UnauthorizedHostBeforeEntries = readdirSync(m8HostRoot).sort().join('\n')
  const m8UnauthorizedHostIoBefore = m8IoCounts()
  let m8UnauthorizedHostError = null
  try { usageStats.statLedger(m8HostLedger, { pathContext: m8NoHostContext, fsOps: m8HostFsOps }) } catch (error) { m8UnauthorizedHostError = error }
  const m8UnauthorizedHostIo = m8IoDelta(m8UnauthorizedHostIoBefore)
  checkTrue('M8 M14 未授权H absolute拒绝且目标/目录/lock/mtime零read/stat/write', m8UnauthorizedHostError !== null && typeof m8UnauthorizedHostError.code === 'string' && m8UnauthorizedHostIo.read === 0 && m8UnauthorizedHostIo.stat === 0 && m8UnauthorizedHostIo.write === 0 && readFileSync(m8HostLedger, 'utf8') === m8UnauthorizedHostBefore && statSync(m8HostLedger).mtimeMs === m8UnauthorizedHostBeforeStat.mtimeMs && readdirSync(m8HostRoot).sort().join('\n') === m8UnauthorizedHostBeforeEntries && !existsSync((m8HostLedger + '.lock')))
  const m8OtherBeforeEntries = readdirSync(m8OtherRoot).sort().join('\n')
  const m8OtherIoBefore = m8IoCounts()
  let m8OtherError = null
  try { usageStats.statLedger(m8Other, { pathContext: m8WithHostContext, fsOps: m8HostFsOps }) } catch (error) { m8OtherError = error }
  const m8OtherIo = m8IoDelta(m8OtherIoBefore)
  checkTrue('M8 M14 Other绝对目标拒绝且目录/目标/lock零read/stat/write', m8OtherError !== null && typeof m8OtherError.code === 'string' && m8OtherIo.read === 0 && m8OtherIo.stat === 0 && m8OtherIo.write === 0 && !existsSync(m8Other) && readdirSync(m8OtherRoot).sort().join('\n') === m8OtherBeforeEntries && !existsSync((m8Other + '.lock')))
  function m8CaptureMain(argv, options) {
    const lines = []
    const oldLog = console.log
    const oldError = console.error
    let exit
    try {
      console.log = (...args) => lines.push(args.map(String).join(' '))
      console.error = (...args) => lines.push(args.map(String).join(' '))
      exit = usageStats.main(argv, options)
    } finally {
      console.log = oldLog
      console.error = oldError
    }
    return { exit, lines }
  }
  const m8WMaintenance = { workspaceRoot: m8WorkspaceRoot, pathContext: m8WithHostContext, hostAccess: 'read-only', ledger: { mode: 'stats', target: m8WTarget } }
  const m8WMainIoBefore = m8IoCounts()
  const m8WMain = m8CaptureMain([m8WLedger], { maintenanceContext: m8WMaintenance, pathContext: m8WithHostContext, target: m8WTarget, fsOps: m8HostFsOps })
  const m8WMainIo = m8IoDelta(m8WMainIoBefore)
  const m8WMainReads = m8HostIo.reads.slice(m8WMainIoBefore.read)
  const m8WMainStats = m8HostIo.stats.slice(m8WMainIoBefore.stat)
  checkTrue('M8 M14 公共main W入口使用明确maintenanceContext并返回精确W路径且实际IO逐项命中W账本', m8WMain.exit === 0 && m8WMain.lines.some((line) => line.includes(m8WLedger) && line.includes(m8WTarget.path)) && m8WMainIo.read > 0 && m8WMainReads.every((path) => path === m8WTarget.path) && m8WMainStats.every((path) => path === m8WTarget.path))
  const m8UnauthorizedHostMaintenance = { workspaceRoot: m8WorkspaceRoot, pathContext: m8NoHostContext, hostAccess: 'none', ledger: { mode: 'stats' } }
  const m8UnauthorizedHostMainIoBefore = m8IoCounts()
  const m8UnauthorizedHostMain = m8CaptureMain([m8HostLedger], { maintenanceContext: m8UnauthorizedHostMaintenance, pathContext: m8NoHostContext, fsOps: m8HostFsOps })
  const m8UnauthorizedHostMainIo = m8IoDelta(m8UnauthorizedHostMainIoBefore)
  checkTrue('M8 M14 公共main 未授权H absolute拒绝且目标/目录/lock/mtime零read/stat/write', m8UnauthorizedHostMain.exit === 1 && m8UnauthorizedHostMain.lines.some((line) => line.includes('失败')) && m8UnauthorizedHostMainIo.read === 0 && m8UnauthorizedHostMainIo.stat === 0 && m8UnauthorizedHostMainIo.write === 0 && readFileSync(m8HostLedger, 'utf8') === m8UnauthorizedHostBefore && statSync(m8HostLedger).mtimeMs === m8UnauthorizedHostBeforeStat.mtimeMs && readdirSync(m8HostRoot).sort().join('\n') === m8UnauthorizedHostBeforeEntries && !existsSync((m8HostLedger + '.lock')))
  const m8OverlapWTarget = resolveWorkspacePath(m8OverlapContext, m8OverlapLedger, { purpose: 'ledger-read' })
  const m8OverlapWMaintenance = { workspaceRoot: m8WorkspaceRoot, pathContext: m8OverlapContext, hostAccess: 'read-only', ledger: { mode: 'stats', target: m8OverlapWTarget } }
  const m8OverlapMainWBefore = readFileSync(m8OverlapLedger, 'utf8')
  const m8OverlapMainWBeforeStat = statSync(m8OverlapLedger)
  const m8OverlapMainWBeforeEntries = readdirSync(m8OverlapRoot).sort().join('\n')
  const m8OverlapMainWIoBefore = m8IoCounts()
  const m8OverlapMainW = m8CaptureMain([m8OverlapRelative], { maintenanceContext: m8OverlapWMaintenance, pathContext: m8OverlapContext, target: m8OverlapWTarget, fsOps: m8HostFsOps })
  const m8OverlapMainWIo = m8IoDelta(m8OverlapMainWIoBefore)
  const m8OverlapMainWReads = m8HostIo.reads.slice(m8OverlapMainWIoBefore.read)
  const m8OverlapMainWStats = m8HostIo.stats.slice(m8OverlapMainWIoBefore.stat)
  // 同一重叠账本的 W 目标（m8OverlapWTarget）与其 H 目标（m8OverlapHostTarget）是两个合法物理身份，读点越出即失败。
  checkTrue('M8 M14 公共main W/H重叠relative默认W且Host根零stat/write', m8OverlapMainW.exit === 0 && m8OverlapMainW.lines.some((line) => line.includes(m8OverlapLedger)) && m8OverlapMainWIo.read > 0 && m8OverlapMainWReads.length > 0 && m8OverlapMainWReads.every((path) => path === m8OverlapWTarget.path) && m8OverlapMainWIo.stat === 0 && m8OverlapMainWStats.every((path) => path === m8OverlapWTarget.path) && m8OverlapMainWIo.write === 0 && readFileSync(m8OverlapLedger, 'utf8') === m8OverlapMainWBefore && statSync(m8OverlapLedger).mtimeMs === m8OverlapMainWBeforeStat.mtimeMs && readdirSync(m8OverlapRoot).sort().join('\n') === m8OverlapMainWBeforeEntries && !existsSync((m8OverlapLedger + '.lock')))
  const m8OverlapMainHBefore = readFileSync(m8OverlapLedger, 'utf8')
  const m8OverlapMainHBeforeStat = statSync(m8OverlapLedger)
  const m8OverlapMainHBeforeEntries = readdirSync(m8OverlapRoot).sort().join('\n')
  const m8OverlapMainHIoBefore = m8IoCounts()
  const m8OverlapMainH = m8CaptureMain([m8OverlapLedger], { maintenanceContext: m8OverlapHostMaintenance, pathContext: m8OverlapContext, target: m8OverlapHostTarget, fsOps: m8HostFsOps })
  const m8OverlapMainHIo = m8IoDelta(m8OverlapMainHIoBefore)
  const m8OverlapMainHReads = m8HostIo.reads.slice(m8OverlapMainHIoBefore.read)
  const m8OverlapMainHStats = m8HostIo.stats.slice(m8OverlapMainHIoBefore.stat)
  checkTrue('M8 M14 公共main W/H重叠明确Host target优先H且只读无写', m8OverlapMainH.exit === 0 && m8OverlapMainH.lines.some((line) => line.includes(m8OverlapLedger)) && m8OverlapMainHIo.read > 0 && m8OverlapMainHReads.length > 0 && m8OverlapMainHReads.every((path) => path === m8OverlapHostTarget.path) && m8OverlapMainHIo.stat > 0 && m8OverlapMainHStats.length > 0 && m8OverlapMainHStats.every((path) => path === m8OverlapHostTarget.path) && m8OverlapMainHIo.write === 0 && readFileSync(m8OverlapLedger, 'utf8') === m8OverlapMainHBefore && statSync(m8OverlapLedger).mtimeMs === m8OverlapMainHBeforeStat.mtimeMs && readdirSync(m8OverlapRoot).sort().join('\n') === m8OverlapMainHBeforeEntries && !existsSync((m8OverlapLedger + '.lock')))
  const m8HostMainIoBefore = m8IoCounts()
  const m8HostMain = m8CaptureMain([m8HostLedger], { maintenanceContext: m8HostMaintenance, pathContext: m8WithHostContext, target: m8HostTarget, fsOps: m8HostFsOps })
  const m8HostMainIo = m8IoDelta(m8HostMainIoBefore)
  const m8HostMainReads = m8HostIo.reads.slice(m8HostMainIoBefore.read)
  const m8HostMainStats = m8HostIo.stats.slice(m8HostMainIoBefore.stat)
  const m8HostAfterMainEntries = readdirSync(m8HostRoot).sort().join('\n')
  checkTrue('M8 M14 公共main H入口只读返回、物理路径准确且H零写', m8HostMain.exit === 0 && m8HostMain.lines.some((line) => line.includes(m8HostLedger)) && m8HostMainIo.read > 0 && m8HostMainReads.every((path) => path === m8HostLedger) && m8HostMainStats.every((path) => path === m8HostLedger) && m8HostMainIo.write === 0 && readFileSync(m8HostLedger, 'utf8') === m8HostBefore && statSync(m8HostLedger).mtimeMs === m8HostBeforeStat.mtimeMs && m8HostAfterMainEntries === m8HostBeforeEntries && !existsSync((m8HostLedger + '.lock')))
  const m8OtherMaintenance = { workspaceRoot: m8WorkspaceRoot, pathContext: m8WithHostContext, hostAccess: 'read-only', ledger: { mode: 'stats' } }
  const m8OtherMainBeforeEntries = readdirSync(m8OtherRoot).sort().join('\n')
  const m8OtherMainIoBefore = m8IoCounts()
  const m8OtherMain = m8CaptureMain([m8Other], { maintenanceContext: m8OtherMaintenance, pathContext: m8WithHostContext, fsOps: m8HostFsOps })
  const m8OtherMainIo = m8IoDelta(m8OtherMainIoBefore)
  checkTrue('M8 M14 公共main Other入口拒绝且无目标read/stat/write', m8OtherMain.exit === 1 && m8OtherMain.lines.some((line) => line.includes('失败')) && m8OtherMainIo.read === 0 && m8OtherMainIo.stat === 0 && m8OtherMainIo.write === 0 && !existsSync(m8Other) && readdirSync(m8OtherRoot).sort().join('\n') === m8OtherMainBeforeEntries && !existsSync((m8Other + '.lock')))
  const m8ArchiveIo = []
  const m8ArchiveFsOps = {
    readFileSync: (...args) => { m8ArchiveIo.push('read'); return readFileSync(...args) },
    statSync: (...args) => { m8ArchiveIo.push('stat'); return statSync(...args) },
    mkdirSync: (...args) => { m8ArchiveIo.push('mkdir'); return mkdirSync(...args) },
    writeFileSync: (...args) => { m8ArchiveIo.push('write'); return writeFileSync(...args) },
    rmSync: (...args) => { m8ArchiveIo.push('remove'); return rmSync(...args) },
    renameSync: (...args) => { m8ArchiveIo.push('rename'); return renameSync(...args) },
    unlinkSync: (...args) => { m8ArchiveIo.push('unlink'); return unlinkSync(...args) },
  }
  const m8ArchiveBefore = readFileSync(m8WLedger, 'utf8')
  const m8ArchiveBeforeStat = statSync(m8WLedger)
  const m8ArchiveBeforeEntries = readdirSync(m8WorkspaceRoot).sort().join('\n')
  const m8ArchiveMissing = m8CaptureMain(['--archive'], { maintenanceContext: m8WMaintenance, pathContext: m8WithHostContext, target: m8WTarget, fsOps: m8ArchiveFsOps })
  checkTrue('M8 M14 main 裸 --archive 报缺值且目标IO=0', m8ArchiveMissing.exit === 1 && m8ArchiveMissing.lines.some((line) => line.includes('MISSING_VALUE') && line.includes('--archive')) && m8ArchiveIo.length === 0)
  const m8ArchiveMain = m8CaptureMain(['--archive', 'audit-placeholder.jsonl'], { maintenanceContext: m8WMaintenance, pathContext: m8WithHostContext, target: m8WTarget, fsOps: m8ArchiveFsOps })
  checkTrue('M8 M14 main --archive提前usage-removed且目标IO=0', m8ArchiveMain.exit === 1 && m8ArchiveMain.lines.some((line) => line.includes('--archive 不提供')) && !m8ArchiveMain.lines.some((line) => line.includes('MISSING_VALUE')) && m8ArchiveIo.length === 0 && readFileSync(m8WLedger, 'utf8') === m8ArchiveBefore && statSync(m8WLedger).mtimeMs === m8ArchiveBeforeStat.mtimeMs && readdirSync(m8WorkspaceRoot).sort().join('\n') === m8ArchiveBeforeEntries && !existsSync((m8WLedger + '.lock')))

  // M10：CLI 对拍只用工作区 W 账本与本地 H 形态夹具；扫描目录严格按 sessions/<ws>/<sid>/session.v4.jsonl.zstd 构造。
  const m8CliFixtureDir = join(step00Fixture.root, 'm10-cli-w')
  const m8CliLedger = join(m8CliFixtureDir, STEP00_ARCHIVE_FILE_NAME)
  const m8CliRelativeLedger = relative(step00Fixture.workspaceRoot, m8CliLedger).split(sep).join('/')
  const m8CliHostRoot = makeWTemp('dsh-g3-m10-cli-host')
  const m8CliSessionId = '6d2f4c8a-1f11-4b2c-8e5a-000000000002'
  const m8CliLog = join(m8CliHostRoot, 'sessions', 'm8-cli-workspace', 'session-' + m8CliSessionId, 'session.v4.jsonl.zstd')
  const m8CliTokenRow = { inputTokens: 11, cacheReadTokens: 12, cacheWriteTokens: 13, outputTokens: 14 }
  const m8CliLedgerRow = archiveRow({
    ts: '2026-10-22T00:00:01.000Z',
    sessionId: m8CliSessionId,
    parentSessionId: '',
    rootSessionId: m8CliSessionId,
    agentPreset: 'extra-plan-executor',
    delegationDepth: 0,
    role: 'main',
    model: 'm8-cli-model',
    provider: 'm8-cli-provider',
    ...m8CliTokenRow,
    seq: 1,
  })
  const m8CliEvents = [
    { type: 'session', version: 4, id: m8CliSessionId, cwd: 'm8-cli-workspace', createdAt: Date.UTC(2026, 9, 22), agentPreset: '', delegationDepth: 0, parentSession: '', origin: '' },
    { type: 'agent-preset/selected', agentPreset: 'extra-plan-executor', time: Date.UTC(2026, 9, 22, 0, 0, 1) },
    { type: 'assistant/message', seq: 1, time: Date.UTC(2026, 9, 22, 0, 0, 1), data: { usage: m8CliTokenRow, message: { source: { model: 'm8-cli-model', provider: 'm8-cli-provider' } } } },
  ]
  const m8CliIo = { reads: [], stats: [], writes: [] }
  const m8CliIoCounts = () => ({ read: m8CliIo.reads.length, stat: m8CliIo.stats.length, write: m8CliIo.writes.length })
  const m8CliIoDelta = (before) => ({ read: m8CliIo.reads.length - before.read, stat: m8CliIo.stats.length - before.stat, write: m8CliIo.writes.length - before.write })
  const m8CliFsOps = {
    readFileSync: (...args) => { m8CliIo.reads.push(String(args[0])); return readFileSync(...args) },
    statSync: (...args) => { m8CliIo.stats.push(String(args[0])); return statSync(...args) },
    mkdirSync: (...args) => { m8CliIo.writes.push('mkdir:' + String(args[0])); return mkdirSync(...args) },
    writeFileSync: (...args) => { m8CliIo.writes.push('write:' + String(args[0])); return writeFileSync(...args) },
    rmSync: (...args) => { m8CliIo.writes.push('remove:' + String(args[0])); return rmSync(...args) },
    renameSync: (...args) => { m8CliIo.writes.push('rename:' + String(args[0]) + '->' + String(args[1])); return renameSync(...args) },
    unlinkSync: (...args) => { m8CliIo.writes.push('unlink:' + String(args[0])); return unlinkSync(...args) },
  }
  const { default: m8NodeFs } = await import('node:fs')
  const { syncBuiltinESMExports } = await import('node:module')
  const m8OriginalFsReadFileSync = m8NodeFs.readFileSync
  const m8OriginalFsStatSync = m8NodeFs.statSync
  const m8OriginalFsReaddirSync = m8NodeFs.readdirSync
  const m8CliSessionsRoot = join(m8CliHostRoot, 'sessions')
  const m8CliScanWorkspaceRoot = join(m8CliSessionsRoot, 'm8-cli-workspace')
  const m8CliMaintenanceRoot = process.cwd()
  const m8CliPreflightRoot = join(m8CliMaintenanceRoot, 'pe-test')
  // 包已上提到维护根：包根即维护根，结构锚改为根 manifest 与 index.js/cordis.patch.yml，维护根下不再有独立包子目录。
  const m8CliPluginRoot = m8CliMaintenanceRoot
  const m8CliPackageManifestFile = join(m8CliPluginRoot, 'package.json')
  const m8CliRejectedScanExpectedReads = [m8CliPackageManifestFile]
  const m8CliRejectedScanExpectedStats = [m8CliPreflightRoot, join(m8CliPluginRoot, 'index.js'), join(m8CliPluginRoot, 'cordis.patch.yml')]
  const m8CliScanAllowedPaths = new Set([m8CliMaintenanceRoot, m8CliPreflightRoot, m8CliPluginRoot, ...m8CliRejectedScanExpectedStats, ...m8CliRejectedScanExpectedReads, m8CliHostRoot, m8CliSessionsRoot, m8CliScanWorkspaceRoot, m8CliLog, m8CliLedger])
  const m8CliRejectedScanAllowedStatPaths = new Set(m8CliRejectedScanExpectedStats)
  const m8CliRejectedScanAllowedReadPaths = new Set(m8CliRejectedScanExpectedReads)
  let m8ScanWindow = 'positive'
  const m8ScanIo = { read: [], stat: [], readdir: [], blocked: [] }
  const m8ScanIoCounts = () => ({ read: m8ScanIo.read.length, stat: m8ScanIo.stat.length, readdir: m8ScanIo.readdir.length, blocked: m8ScanIo.blocked.length })
  const m8ScanIoDelta = (before) => ({ read: m8ScanIo.read.length - before.read, stat: m8ScanIo.stat.length - before.stat, readdir: m8ScanIo.readdir.length - before.readdir, blocked: m8ScanIo.blocked.length - before.blocked })
  const m8ScanPathOrBlock = (kind, value) => {
    const path = String(value)
    m8ScanIo[kind].push(path)
    const allowed = m8ScanWindow === 'rejected'
      ? (kind === 'stat' && m8CliRejectedScanAllowedStatPaths.has(path)) || (kind === 'read' && m8CliRejectedScanAllowedReadPaths.has(path))
      : m8CliScanAllowedPaths.has(path)
    if (!allowed) {
      m8ScanIo.blocked.push(path)
      const error = new Error('fixture scan path outside allowed W/H fixture: ' + path)
      error.code = 'fixture-scan-outside'
      throw error
    }
    return path
  }
  const m8InstallScanObserver = (window = 'positive') => {
    m8ScanWindow = window
    m8NodeFs.readFileSync = (...args) => { m8ScanPathOrBlock('read', args[0]); return m8OriginalFsReadFileSync(...args) }
    m8NodeFs.statSync = (...args) => { m8ScanPathOrBlock('stat', args[0]); return m8OriginalFsStatSync(...args) }
    m8NodeFs.readdirSync = (...args) => { m8ScanPathOrBlock('readdir', args[0]); return m8OriginalFsReaddirSync(...args) }
    syncBuiltinESMExports()
  }
  const m8RestoreScanObserver = () => {
    m8NodeFs.readFileSync = m8OriginalFsReadFileSync
    m8NodeFs.statSync = m8OriginalFsStatSync
    m8NodeFs.readdirSync = m8OriginalFsReaddirSync
    m8ScanWindow = 'positive'
    syncBuiltinESMExports()
  }
  try {
    mkdirSync(dirname(m8CliLedger), { recursive: true })
    mkdirSync(dirname(m8CliLog), { recursive: true })
    archiveWriteRows(m8CliLedger, [m8CliLedgerRow])
    writeFileSync(m8CliLog, zstdCompressSync(Buffer.from(m8CliEvents.map((event) => JSON.stringify(event)).join('\n') + '\n', 'utf8')))
    const m8CliLedgerBefore = readFileSync(m8CliLedger)
    const m8CliLedgerBeforeStat = statSync(m8CliLedger)
    const m8CliWBeforeEntries = readdirSync(m8CliFixtureDir).sort().join('\n')
    const m8CliHBeforeEntries = readdirSync(m8CliHostRoot).sort().join('\n')
    const m8CliEqualIoBefore = m8CliIoCounts()
    const m8CliLogBefore = readFileSync(m8CliLog)
    const m8CliLogBeforeStat = statSync(m8CliLog)
    const m8CliLogBeforeEntries = readdirSync(dirname(m8CliLog)).sort().join('\n')
    const m8CliEqualScanBefore = m8ScanIoCounts()
    let m8CliEqualScanTrace
    let m8CliEqual
    m8InstallScanObserver()
    try {
      m8CliEqual = m8CaptureMain(['--compare', '--host-root', m8CliHostRoot, m8CliRelativeLedger], { fsOps: m8CliFsOps })
      m8CliEqualScanTrace = { read: m8ScanIo.read.slice(m8CliEqualScanBefore.read), stat: m8ScanIo.stat.slice(m8CliEqualScanBefore.stat), readdir: m8ScanIo.readdir.slice(m8CliEqualScanBefore.readdir), blocked: m8ScanIo.blocked.slice(m8CliEqualScanBefore.blocked) }
    } finally {
      m8RestoreScanObserver()
    }
    const m8CliEqualIo = m8CliIoDelta(m8CliEqualIoBefore)
    const m8CliEqualReads = m8CliIo.reads.slice(m8CliEqualIoBefore.read)
    const m8CliEqualStats = m8CliIo.stats.slice(m8CliEqualIoBefore.stat)
    const m8CliLogAfter = readFileSync(m8CliLog)
    const m8CliLogAfterStat = statSync(m8CliLog)
    const m8CliLogAfterEntries = readdirSync(dirname(m8CliLog)).sort().join('\n')
    const m8CliEqualAfterText = readFileSync(m8CliLedger, 'utf8')
    const m8CliEqualAfterStat = statSync(m8CliLedger)
    const m8CliEqualAfterWEntries = readdirSync(m8CliFixtureDir).sort().join('\n')
    const m8CliEqualAfterHEntries = readdirSync(m8CliHostRoot).sort().join('\n')
    checkTrue('M10 CLI --compare显式host-root加一个W目标：相对账本先解析为绝对、差异0且确定性PASS exit0', m8CliEqual.exit === 0 && m8CliEqual.lines.some((line) => line.includes('=== 对拍上下文：账本 ' + m8CliLedger) && line.includes('现场扫描根 ' + m8CliHostRoot)) && m8CliEqual.lines.some((line) => line.includes('存在差异的 role→model 数: 0 / 1')) && m8CliEqual.lines.some((line) => line.includes('① 扫描两次输出逐字一致（确定性）: PASS')) && m8CliEqualIo.read > 0 && m8CliEqualReads.every((path) => path === m8CliLedger) && m8CliEqualStats.every((path) => path === m8CliLedger) && m8CliEqualIo.write === 0 && m8CliEqualScanTrace.blocked.length === 0 && m8CliEqualScanTrace.read.filter((path) => path === m8CliLog).length === 2 && m8CliEqualScanTrace.read.filter((path) => path === m8CliLedger).length === 1 && m8CliEqualScanTrace.read.every((path) => m8CliScanAllowedPaths.has(path)) && m8CliEqualScanTrace.readdir.length >= 2 && m8CliEqualScanTrace.readdir.every((path) => m8CliScanAllowedPaths.has(path)) && m8CliEqualScanTrace.stat.every((path) => m8CliScanAllowedPaths.has(path)) && readFileSync(m8CliLog).equals(m8CliLogBefore) && statSync(m8CliLog).mtimeMs === m8CliLogBeforeStat.mtimeMs && readdirSync(dirname(m8CliLog)).sort().join('\n') === m8CliLogBeforeEntries && readFileSync(m8CliLedger).equals(m8CliLedgerBefore) && statSync(m8CliLedger).mtimeMs === m8CliLedgerBeforeStat.mtimeMs && readdirSync(m8CliFixtureDir).sort().join('\n') === m8CliWBeforeEntries && readdirSync(m8CliHostRoot).sort().join('\n') === m8CliHBeforeEntries && !existsSync(m8CliLedger + '.lock'))

    let m8CliMissingRoot
    let m8CliMissingTarget
    let m8CliUnauthorized
    let m8CliRejectedScanTrace
    let m8CliMissingRootRejectedTrace
    let m8CliMissingTargetRejectedTrace
    let m8CliUnauthorizedRejectedTrace
    const m8CliRejectedScanWindowBefore = m8ScanIoCounts()
    const m8CliRejectedExpectedStats = {
      missingRoot: [],
      missingTarget: [],
      unauthorized: m8CliRejectedScanExpectedStats,
    }
    const m8CliSnapshot = () => {
      const ledger = readFileSync(m8CliLedger)
      const log = readFileSync(m8CliLog)
      const ledgerStat = statSync(m8CliLedger)
      const logStat = statSync(m8CliLog)
      return {
        ledger: { bytes: ledger.length, sha256: sha256Text(ledger.toString('utf8')), mtimeMs: ledgerStat.mtimeMs, lock: existsSync(m8CliLedger + '.lock') },
        log: { bytes: log.length, sha256: sha256Text(log.toString('utf8')), mtimeMs: logStat.mtimeMs, lock: existsSync(m8CliLog + '.lock') },
        fixtureEntries: readdirSync(m8CliFixtureDir).sort().join('\n'),
        hostEntries: readdirSync(m8CliHostRoot).sort().join('\n'),
        logDirectoryEntries: readdirSync(dirname(m8CliLog)).sort().join('\n'),
      }
    }
    const m8CliRejectedTraceFor = (scanBefore, io, result, beforeSnapshot, afterSnapshot) => ({
      exit: result.exit,
      io,
      scan: { read: m8ScanIo.read.slice(scanBefore.read), stat: m8ScanIo.stat.slice(scanBefore.stat), readdir: m8ScanIo.readdir.slice(scanBefore.readdir), blocked: m8ScanIo.blocked.slice(scanBefore.blocked) },
      snapshots: { before: beforeSnapshot, after: afterSnapshot },
      reason: result.lines.filter((line) => line.includes('失败') || line.includes('必须显式提供')),
    })
    const m8CliRejectedScanMatches = (trace, expectedStats, expectedReads = []) => trace.read.length === expectedReads.length && trace.read.every((path) => expectedReads.includes(path)) && trace.readdir.length === 0 && trace.blocked.length === 0 && trace.stat.length === expectedStats.length && trace.stat.every((path) => expectedStats.includes(path)) && expectedStats.every((path) => trace.stat.includes(path))
    const m8CliSnapshotsStable = (trace) => JSON.stringify(trace.snapshots.before) === JSON.stringify(trace.snapshots.after)
    m8InstallScanObserver('rejected')
    try {
      m8RestoreScanObserver()
      const m8CliMissingRootBeforeSnapshot = m8CliSnapshot()
      m8InstallScanObserver('rejected')
      const m8CliMissingRootIoBefore = m8CliIoCounts()
      const m8CliMissingRootScanBefore = m8ScanIoCounts()
      m8CliMissingRoot = m8CaptureMain(['--compare', m8CliRelativeLedger], { fsOps: m8CliFsOps })
      const m8CliMissingRootIo = m8CliIoDelta(m8CliMissingRootIoBefore)
      const m8CliMissingRootScanIo = m8ScanIoDelta(m8CliMissingRootScanBefore)
      m8RestoreScanObserver()
      const m8CliMissingRootAfterSnapshot = m8CliSnapshot()
      m8CliMissingRootRejectedTrace = m8CliRejectedTraceFor(m8CliMissingRootScanBefore, m8CliMissingRootIo, m8CliMissingRoot, m8CliMissingRootBeforeSnapshot, m8CliMissingRootAfterSnapshot)
      checkTrue('M10 CLI --compare缺少显式host-root时确定性FAIL非零且W/H零IO零扫描', m8CliMissingRoot.exit === 1 && m8CliMissingRoot.lines.some((line) => line.includes('必须显式提供 --host-root 和一个精确账本路径')) && m8CliMissingRootIo.read === 0 && m8CliMissingRootIo.stat === 0 && m8CliMissingRootIo.write === 0 && m8CliMissingRootScanIo.read === 0 && m8CliMissingRootScanIo.readdir === 0 && m8CliRejectedScanMatches(m8CliMissingRootRejectedTrace.scan, m8CliRejectedExpectedStats.missingRoot) && m8CliSnapshotsStable(m8CliMissingRootRejectedTrace))

      const m8CliMissingTargetBeforeSnapshot = m8CliSnapshot()
      m8InstallScanObserver('rejected')
      const m8CliMissingTargetIoBefore = m8CliIoCounts()
      const m8CliMissingTargetScanBefore = m8ScanIoCounts()
      m8CliMissingTarget = m8CaptureMain(['--compare', '--host-root', m8CliHostRoot], { fsOps: m8CliFsOps })
      const m8CliMissingTargetIo = m8CliIoDelta(m8CliMissingTargetIoBefore)
      const m8CliMissingTargetScanIo = m8ScanIoDelta(m8CliMissingTargetScanBefore)
      m8RestoreScanObserver()
      const m8CliMissingTargetAfterSnapshot = m8CliSnapshot()
      m8CliMissingTargetRejectedTrace = m8CliRejectedTraceFor(m8CliMissingTargetScanBefore, m8CliMissingTargetIo, m8CliMissingTarget, m8CliMissingTargetBeforeSnapshot, m8CliMissingTargetAfterSnapshot)
      checkTrue('M10 CLI --compare缺少唯一目标时拒绝且零账本IO零扫描', m8CliMissingTarget.exit === 1 && m8CliMissingTarget.lines.some((line) => line.includes('必须显式提供 --host-root 和一个精确账本路径')) && m8CliMissingTargetIo.read === 0 && m8CliMissingTargetIo.stat === 0 && m8CliMissingTargetIo.write === 0 && m8CliMissingTargetScanIo.read === 0 && m8CliMissingTargetScanIo.readdir === 0 && m8CliRejectedScanMatches(m8CliMissingTargetRejectedTrace.scan, m8CliRejectedExpectedStats.missingTarget) && m8CliSnapshotsStable(m8CliMissingTargetRejectedTrace))

      const m8CliUnauthorizedBeforeSnapshot = m8CliSnapshot()
      const m8CliUnauthorizedLedger = join(dirname(m8CliMaintenanceRoot), parse(m8CliMaintenanceRoot).base + '-m10-unauthorized', 'extra-plan-usage-ledger.jsonl')
      m8InstallScanObserver('rejected')
      const m8CliUnauthorizedIoBefore = m8CliIoCounts()
      const m8CliUnauthorizedScanBefore = m8ScanIoCounts()
      m8CliUnauthorized = m8CaptureMain(['--compare', '--host-root', m8CliHostRoot, m8CliUnauthorizedLedger], { fsOps: m8CliFsOps })
      const m8CliUnauthorizedIo = m8CliIoDelta(m8CliUnauthorizedIoBefore)
      const m8CliUnauthorizedScanIo = m8ScanIoDelta(m8CliUnauthorizedScanBefore)
      m8RestoreScanObserver()
      const m8CliUnauthorizedAfterSnapshot = m8CliSnapshot()
      m8CliUnauthorizedRejectedTrace = m8CliRejectedTraceFor(m8CliUnauthorizedScanBefore, m8CliUnauthorizedIo, m8CliUnauthorized, m8CliUnauthorizedBeforeSnapshot, m8CliUnauthorizedAfterSnapshot)
      checkTrue('M10 CLI --compare无授权目标拒绝且不读取W/H数据、不进入扫描', m8CliUnauthorized.exit === 1 && m8CliUnauthorized.lines.some((line) => line.includes('失败')) && m8CliUnauthorizedIo.read === 0 && m8CliUnauthorizedIo.stat === 0 && m8CliUnauthorizedIo.write === 0 && m8CliUnauthorizedScanIo.readdir === 0 && m8CliUnauthorizedScanIo.blocked === 0 && m8CliRejectedScanMatches(m8CliUnauthorizedRejectedTrace.scan, m8CliRejectedExpectedStats.unauthorized, m8CliRejectedScanExpectedReads) && m8CliSnapshotsStable(m8CliUnauthorizedRejectedTrace))
      const m8CliRejectedLogStatCounterexample = { ...m8CliMissingTargetRejectedTrace.scan, stat: [...m8CliMissingTargetRejectedTrace.scan.stat, m8CliLog] }
      checkTrue('M10 拒绝窗口多一次夹具日志stat对照使允许谓词失效', !m8CliRejectedScanMatches(m8CliRejectedLogStatCounterexample, m8CliRejectedExpectedStats.missingTarget))
      m8CliRejectedScanTrace = {
        read: m8ScanIo.read.slice(m8CliRejectedScanWindowBefore.read),
        stat: m8ScanIo.stat.slice(m8CliRejectedScanWindowBefore.stat),
        readdir: m8ScanIo.readdir.slice(m8CliRejectedScanWindowBefore.readdir),
        blocked: m8ScanIo.blocked.slice(m8CliRejectedScanWindowBefore.blocked),
        byCase: {
          missingRoot: m8CliMissingRootRejectedTrace,
          missingTarget: m8CliMissingTargetRejectedTrace,
          unauthorized: m8CliUnauthorizedRejectedTrace,
        },
      }
    } finally {
      m8RestoreScanObserver()
    }

    archiveWriteRows(m8CliLedger, [archiveRow({ ...m8CliLedgerRow, inputTokens: 99 })])
    const m8CliDiff = m8CaptureMain(['--compare', '--host-root', m8CliHostRoot, m8CliRelativeLedger], { fsOps: m8CliFsOps })
    checkTrue('M10 CLI --compare差异报数不替代确定性结果：差异非零仍exit0', m8CliDiff.exit === 0 && m8CliDiff.lines.some((line) => line.includes('存在差异的 role→model 数: 1 / 1')) && m8CliDiff.lines.some((line) => line.includes('① 扫描两次输出逐字一致（确定性）: PASS')))

    // 本地读注入只改 W 夹具：第一次扫描读完目标日志后恢复写入新字节，第二次扫描得到不同结果；不靠时钟竞争。
    const m8InjectedEvents = m8CliEvents.map((event) => event.type === 'assistant/message' ? { ...event, data: { ...event.data, usage: { ...event.data.usage, inputTokens: 22 } } } : event)
    let m8ReadInjectionDone = false
    m8NodeFs.readFileSync = (...args) => {
      const value = m8OriginalFsReadFileSync(...args)
      if (!m8ReadInjectionDone && String(args[0]) === m8CliLog) {
        m8ReadInjectionDone = true
        writeFileSync(m8CliLog, zstdCompressSync(Buffer.from(m8InjectedEvents.map((event) => JSON.stringify(event)).join('\n') + '\n', 'utf8')))
      }
      return value
    }
    syncBuiltinESMExports()
    let m8CliDeterministic
    try {
      m8CliDeterministic = m8CaptureMain(['--compare', '--host-root', m8CliHostRoot, m8CliRelativeLedger], { fsOps: m8CliFsOps })
    } finally {
      m8NodeFs.readFileSync = m8OriginalFsReadFileSync
      syncBuiltinESMExports()
    }
    checkTrue('M10 CLI --compare局部读注入触发确定性FAIL且exit非零（与一般差异分离）', m8ReadInjectionDone && m8CliDeterministic.exit === 1 && m8CliDeterministic.lines.some((line) => line.includes('① 扫描两次输出逐字一致（确定性）: FAIL')))

    const m8CliCleanText = usageArchiveModule.SCHEMA_DOC_LINE + '\n' + JSON.stringify(m8CliLedgerRow) + '\n'
    const m8CliMixedText = m8CliCleanText + JSON.stringify({ ...m8CliLedgerRow, calls: 1 }) + '\n'
    const m8CliKnownTokenLine = '11 | 12 | 13 | 14 | 12 | 24 | 14 | 50'
    writeFileSync(m8CliLedger, m8CliCleanText, 'utf8')
    const m8CliCleanIoBefore = m8CliIoCounts()
    const m8CliClean = m8CaptureMain([m8CliRelativeLedger], { fsOps: m8CliFsOps })
    const m8CliCleanIo = m8CliIoDelta(m8CliCleanIoBefore)
    writeFileSync(m8CliLedger, m8CliMixedText, 'utf8')
    const m8CliMixedIoBefore = m8CliIoCounts()
    const m8CliMixed = m8CaptureMain([m8CliRelativeLedger], { fsOps: m8CliFsOps })
    const m8CliMixedIo = m8CliIoDelta(m8CliMixedIoBefore)
    checkTrue('M10 公开CLI干净账本：已知有效token总量与状态独立正确、非法V2为0', m8CliClean.exit === 0 && m8CliClean.lines.some((line) => line.includes(m8CliKnownTokenLine)) && m8CliClean.lines.some((line) => line.includes('V2 记录（去重后）: 1')) && m8CliClean.lines.some((line) => line.includes('字段非法V2行（已跳过，不计入统计）: 0')) && m8CliCleanIo.read > 0 && m8CliCleanIo.write === 0)
    checkTrue('M10 公开CLI混合账本：坏V2单列、有效token总量/输出/状态不受污染', m8CliMixed.exit === 0 && m8CliMixed.lines.some((line) => line.includes(m8CliKnownTokenLine)) && m8CliMixed.lines.some((line) => line.includes('V2 记录（去重后）: 1')) && m8CliMixed.lines.some((line) => line.includes('字段非法V2行（已跳过，不计入统计）: 1')) && m8CliMixedIo.read > 0 && m8CliMixedIo.write === 0)

    const b5Missing = m8CaptureMain([join(m8CliFixtureDir, 'b05-missing.jsonl')], { fsOps: m8CliFsOps })
    const b5EmptyPath = join(m8CliFixtureDir, 'b05-empty.jsonl')
    writeFileSync(b5EmptyPath, '', 'utf8')
    const b5Empty = m8CaptureMain([b5EmptyPath], { fsOps: m8CliFsOps })
    const b5ZeroRows = (result, state) => result.exit === 0 && result.lines.some((line) => line.includes('账本状态: ' + state) && line.includes('V2 记录（去重后）: 0'))
    checkTrue('第五批 M10 缺失与已存在的空账本可区分，均无统计行', b5ZeroRows(b5Missing, '缺失') && b5ZeroRows(b5Empty, '存在'), { b5Missing, b5Empty })

    const b5AsBytes = (events) => zstdCompressSync(Buffer.from(events.map((event) => JSON.stringify(event)).join('\n') + '\n', 'utf8'))
    const b5WithUsage = (id, model, usage) => m8CliEvents.map((event) => event.type === 'session' ? { ...event, id }
      : event.type === 'assistant/message' ? { ...event, data: { ...event.data, usage, message: { source: { model, provider: 'm8-cli-provider' } } } } : event)
    const b5Rows = Array.from({ length: 22 }, (_, index) => {
      const id = '6d2f4c8a-1f11-4b2c-8e5a-0000000100' + String(index).padStart(2, '0')
      const model = 'b5-model-' + String(index).padStart(2, '0')
      const file = join(m8CliScanWorkspaceRoot, 'session-' + id, 'session.v4.jsonl.zstd')
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, b5AsBytes(b5WithUsage(id, model, m8CliTokenRow)))
      return { id, model, file }
    })
    const b5Zero = { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
    writeFileSync(m8CliLog, b5AsBytes(b5WithUsage(m8CliSessionId, 'b5-zero-model', b5Zero)))
    const b5LedgerRows = [...b5Rows.map(({ id, model }) => archiveRow({ ...m8CliLedgerRow, sessionId: id, rootSessionId: id, model })), archiveRow({ ...m8CliLedgerRow, model: 'b5-zero-model' })]
    archiveWriteRows(m8CliLedger, b5LedgerRows)
    const b5Last = b5Rows.at(-1)
    const b5Files = [m8CliLedger, m8CliLog, ...b5Rows.map((row) => row.file)]
    const b5Snapshot = () => b5Files.map((file) => [sha256Text(readFileSync(file).toString('base64')), statSync(file).mtimeMs])
    const b5Before = JSON.stringify(b5Snapshot())
    const b5IoBefore = m8CliIoCounts()
    const b5CompareArgs = ['--compare', '--host-root', m8CliHostRoot, m8CliRelativeLedger]
    const [b5NormalFull, b5NormalCompact, b5CompareFull, b5CompareCompact] = [
      [m8CliRelativeLedger], ['--compact', m8CliRelativeLedger], b5CompareArgs, ['--compact', ...b5CompareArgs],
    ].map((args) => m8CaptureMain(args, { fsOps: m8CliFsOps }))
    const b5Text = (result) => result.lines.join('\n')
    checkTrue('第五批 M10 现存零用量日志没有聚合行，存在性未知而非已删除', [b5CompareFull, b5CompareCompact].every((result) => {
      const text = b5Text(result)
      return result.exit === 0 && text.includes('扫描聚合行: 22 | 日志文件: 23 | 会话: 23') && text.includes('无聚合行 1 个（这些会话的日志存在性未知）') && !text.includes('日志已删')
    }), [b5CompareFull.exit, b5CompareCompact.exit, b5Text(b5CompareCompact).split('\n').filter((line) => line.includes('扫描聚合行') || line.includes('无聚合行'))])
    checkTrue('第五批 M10 compact 省略明细不改变完整对拍与总量', [b5NormalFull, b5NormalCompact].every((result) => result.exit === 0 && b5Text(result).includes('V2 记录（去重后）: 23'))
      && [b5NormalFull, b5CompareFull].every((result) => b5Text(result).includes(b5Last.model))
      && [b5NormalCompact, b5CompareCompact].every((result) => !b5Text(result).includes(b5Last.model) && b5Text(result).includes('明细省略: 3 / 23'))
      && [b5CompareFull, b5CompareCompact].every((result) => b5Text(result).includes('存在差异的 role→model 数: 1 / 23') && b5Text(result).includes('① 扫描两次输出逐字一致（确定性）: PASS')),
      [b5NormalFull, b5NormalCompact, b5CompareFull, b5CompareCompact].map((result) => [result.exit, b5Text(result).split('\n').filter((line) => /明细省略|存在差异的|V2 记录/.test(line))]))
    const b5HiddenChange = b5AsBytes(b5WithUsage(b5Last.id, b5Last.model, { ...m8CliTokenRow, inputTokens: 29 }))
    const b5Inject = (flags) => {
      let reads = 0
      m8NodeFs.readFileSync = (...args) => {
        const value = m8OriginalFsReadFileSync(...args)
        return String(args[0]) === b5Last.file && ++reads === 2 ? b5HiddenChange : value
      }
      syncBuiltinESMExports()
      try { return { outcome: m8CaptureMain([...flags, ...b5CompareArgs], { fsOps: m8CliFsOps }), reads } }
      finally { m8NodeFs.readFileSync = m8OriginalFsReadFileSync; syncBuiltinESMExports() }
    }
    const b5Determinism = [b5Inject([]), b5Inject(['--compact'])]
    checkTrue('第五批 M10 显示窗口之外变化在两模式仍使确定性失败', b5Determinism.every(({ outcome, reads }) => reads === 2 && outcome.exit === 1
      && b5Text(outcome).includes('① 扫描两次输出逐字一致（确定性）: FAIL')), b5Determinism.map(({ outcome, reads }) => [outcome.exit, reads]))
    checkTrue('第五批 M10 两种输出、确定性失败均不改账本和合成日志', b5Before === JSON.stringify(b5Snapshot()) && m8CliIoDelta(b5IoBefore).write === 0 && !existsSync(m8CliLedger + '.lock'))

    let evidencePhase = '验证报告父目录'
    let evidencePath = runnerReportsDir
    let m8CliEvidenceDir
    try {
      const resolveReports = () => resolveEvidencePath('reports', { evidenceRoot: 'pe-test' })
      const reportsDir = resolveReports()
      evidencePhase = '创建报告父目录'
      mkdirSync(reportsDir, { recursive: true })
      evidencePhase = '创建本次采证目录'
      m8CliEvidenceDir = mkdtempSync(join(resolveReports(), 'task3-g3-m10-cli-io-'))
      const m8CliEvidencePath = join(m8CliEvidenceDir, 'io.json')
      evidencePath = m8CliEvidencePath
      evidencePhase = '写入 io.json'
      writeFileSync(m8CliEvidencePath, JSON.stringify({
        command: 'DSH_INSTALL_ROOT=C:/Users/Administrator/AppData/Roaming/npm node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-00-全流程回归.mjs --output-mode=full',
        target: fileURLToPath(new URL('./step-00-全流程回归.mjs', import.meta.url)),
        evidencePath: m8CliEvidencePath,
        targetSha256: sha256Text(readFileSync(fileURLToPath(new URL('./step-00-全流程回归.mjs', import.meta.url)), 'utf8')),
        dshInstallRoot: process.env.DSH_INSTALL_ROOT || '',
        io: {
          authorizedH: { reads: m8AuthorizedHReads, stats: m8AuthorizedHStats, writes: m8AuthorizedHWrites },
          authorizedWMain: { reads: m8WMainReads, stats: m8WMainStats, counts: m8WMainIo },
          authorizedHMain: { reads: m8HostMainReads, stats: m8HostMainStats, counts: m8HostMainIo },
          cliLedger: { reads: m8CliIo.reads, stats: m8CliIo.stats, writes: m8CliIo.writes },
          overlapDirect: m8OverlapDirectEvidence,
          equalScan: m8CliEqualScanTrace,
          rejectedScan: m8CliRejectedScanTrace,
        },
        snapshots: {
          cliEqualBefore: { sha256: sha256Text(m8CliLedgerBefore.toString('utf8')), bytes: m8CliLedgerBefore.length, mtimeMs: m8CliLedgerBeforeStat.mtimeMs, wEntries: m8CliWBeforeEntries, hEntries: m8CliHBeforeEntries },
          cliEqualAfter: { sha256: sha256Text(m8CliEqualAfterText), bytes: Buffer.byteLength(m8CliEqualAfterText, 'utf8'), mtimeMs: m8CliEqualAfterStat.mtimeMs, wEntries: m8CliEqualAfterWEntries, hEntries: m8CliEqualAfterHEntries },
          scanLogBefore: { sha256: sha256Text(m8CliLogBefore.toString('utf8')), bytes: m8CliLogBefore.length, mtimeMs: m8CliLogBeforeStat.mtimeMs, entries: m8CliLogBeforeEntries },
          scanLogAfter: { sha256: sha256Text(m8CliLogAfter.toString('utf8')), bytes: m8CliLogAfter.length, mtimeMs: m8CliLogAfterStat.mtimeMs, entries: m8CliLogAfterEntries },
        },
        cliStatuses: { equal: m8CliEqual.exit, missingRoot: m8CliMissingRoot.exit, missingTarget: m8CliMissingTarget.exit, unauthorized: m8CliUnauthorized.exit, difference: m8CliDiff.exit, deterministicFailure: m8CliDeterministic.exit, clean: m8CliClean.exit, mixed: m8CliMixed.exit },
        cliOutputs: { clean: m8CliClean.lines, mixed: m8CliMixed.lines, unauthorized: m8CliUnauthorized.lines },
      }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
      console.log('M10 IO evidence: ' + m8CliEvidencePath)
    } catch (error) {
      let cleanupFailure = null
      if (m8CliEvidenceDir !== undefined) {
        try {
          rmSync(m8CliEvidenceDir, { recursive: true, force: true })
        } catch (cleanupError) {
          cleanupFailure = { path: m8CliEvidenceDir, error: cleanupError?.stack ?? String(cleanupError) }
        }
      }
      check('M10 IO 证据落盘', { phase: evidencePhase, path: evidencePath, error: error?.stack ?? String(error), cleanupFailure }, '成功写入 io.json')
    }
  } finally {
    rmSync(m8CliFixtureDir, { recursive: true, force: true })
  }
}

// spec 诊断折叠渲染回归：比对原始诊断字符串与格式化输出。
{
  const prefix = 'spec 结构规范失败：\n'
  const undeclared = '未声明字段，删除或改名后重提'
  checkTrue('折叠01 单条原样', specDiagnosticsMessage(['spec.tasks[0].title：任务标题不能为空']) === prefix + '- spec.tasks[0].title：任务标题不能为空')
  checkTrue('折叠02 同父多字段合并且字段保序', specDiagnosticsMessage(['spec.tasks[0].foo：' + undeclared, 'spec.tasks[0].bar：' + undeclared]) === prefix + '- ' + undeclared + '（2 处）：\n  spec.tasks[0]：foo、bar')
  checkTrue('折叠03 并列下标合并与标题说明', specDiagnosticsMessage(['spec.tasks[0].files[0].expectations：' + undeclared, 'spec.tasks[0].files[1].expectations：' + undeclared]) === prefix + '- ' + undeclared + '（2 处，方括号内为并列的多个下标，逐个各一条）：\n  spec.tasks[0].files[0,1]：expectations')
  checkTrue('折叠04 字段列表不同不并集但同组', specDiagnosticsMessage(['spec.tasks[0].files[0].path：' + undeclared, 'spec.tasks[0].files[1].path：' + undeclared, 'spec.tasks[0].files[2].action：' + undeclared]) === prefix + '- ' + undeclared + '（3 处，方括号内为并列的多个下标，逐个各一条）：\n  spec.tasks[0].files[0,1]：path\n  spec.tasks[0].files[2]：action')
  checkTrue('折叠05 末段是下标整组退回逐条原样', specDiagnosticsMessage(['spec.tasks[0].dependsOn[1]：依赖任务不得重复：1', 'spec.tasks[1].dependsOn[1]：依赖任务不得重复：1']) === prefix + '- spec.tasks[0].dependsOn[1]：依赖任务不得重复：1\n- spec.tasks[1].dependsOn[1]：依赖任务不得重复：1')
  checkTrue('折叠06 父路径为根spec整组退回逐条原样', specDiagnosticsMessage(['spec.dispatchNote：值类型必须是 string', 'spec.tasks[0].title：值类型必须是 string']) === prefix + '- spec.dispatchNote：值类型必须是 string\n- spec.tasks[0].title：值类型必须是 string')
  checkTrue('折叠07 首次出现保序', specDiagnosticsMessage(['spec.tasks[0].title：任务标题不能为空', 'spec.checks[0].title：检查标题不能为空', 'spec.tasks[1].title：任务标题不能为空']) === prefix + '- 任务标题不能为空（2 处，方括号内为并列的多个下标，逐个各一条）：\n  spec.tasks[0,1]：title\n- spec.checks[0].title：检查标题不能为空')
  checkTrue('折叠08 说明含全角冒号按第一个冒号切分', specDiagnosticsMessage(['spec.checks[0].id：检查 id 重复：C1', 'spec.checks[1].id：检查 id 重复：C1']) === prefix + '- 检查 id 重复：C1（2 处，方括号内为并列的多个下标，逐个各一条）：\n  spec.checks[0,1]：id')
  checkTrue('折叠09 空数组只返回前缀加一个换行', specDiagnosticsMessage([]) === prefix)
  const withUnknownKeys = schema3BehaviorSpec()
  Object.assign(withUnknownKeys.tasks[0], { 'extra.part': true, 'mode：hint': true, foo: true })
  Object.assign(withUnknownKeys.tasks[0].files[0], { 'extra.part': true, 'range[1]': true })
  const knownDiagnostics = normalizeSavePlanSpec(withUnknownKeys)
  const knownMessage = specDiagnosticsMessage(knownDiagnostics.diagnostics)
  checkTrue('折叠10 规范化未知键保留原诊断且按真实父路径显示字面键', knownDiagnostics.draftKind === 'spec' && knownDiagnostics.diagnostics.includes('spec.tasks[0].mode：hint：' + undeclared) && knownDiagnostics.diagnostics.includes('spec.tasks[0].files[0].extra.part：' + undeclared) && knownMessage.includes('  spec.tasks[0]："extra.part"、"mode：hint"、foo') && knownMessage.includes('  spec.tasks[0].files[0]："extra.part"、"range[1]"') && !knownMessage.includes('spec.tasks[0].extra：'))
}


// ── GS 系列:闸门状态重置提醒(deriveFlowStateResetChange / deriveFlowStateChanges / gateStateNoticeTextsForEvents / gateStateNoticeMessage) ──
// 口径:真人新消息开启新状态窗,上一窗口末态复位为初始态(route=none、purpose=none、clarified=false);
// 提醒只列实际变化字段,按 route、purpose、clarified 顺序合并为一条文本,上一窗口已为初始态时不注入;
// deriveFlowStateChanges 的逐结果差量单测保留并带『逐结果差量』标签,与通知口径区分。
const GS_PREFIX = '闸门状态更新：'
const GS_INITIAL_TEXT = GS_PREFIX + 'route=none、purpose=none、clarified=false'
const gsChangesOf = (events) => deriveFlowStateChanges(events, gateRuntime)
const gsTextsOf = (events) => gateStateNoticeTextsForEvents(events, gateRuntime)
const gsFullStateEvents = (prefix) => [
  um(),
  ...gateEvents(prefix + '-route', routePayload('plan')),
  ...gateEvents(prefix + '-purpose', purposePayload('refine')),
  ...gateEvents(prefix + '-clarify', clarifyPayload()),
]
{
  const events = [um(), ...gateEvents('gs1-1', routePayload('plan'))]
  const changes = gsChangesOf(events)
  check('GS1 上一窗口末态 route=plan 的复位提醒只报 route', gsTextsOf(events), [GS_PREFIX + 'route=none'])
  check('GS1b 逐结果差量：状态差量只含 route 且 resultIndex 指向结果事件', { count: changes.length, fields: changes.map((change) => change.changedFields), resultIndex: changes.map((change) => change.resultIndex), after: changes.map((change) => change.after) }, { count: 1, fields: [['route']], resultIndex: [2], after: [{ route: 'plan', purpose: 'none', clarified: false }] })
}
{
  const events = [um(), ...gateEvents('gs2-1', routePayload('plan')), ...gateEvents('gs2-2', purposePayload('refine'))]
  check('GS2 上一窗口末态 route=plan、purpose=refine 的复位提醒合并一条', gsTextsOf(events), [GS_PREFIX + 'route=none、purpose=none'])
}
{
  const events = [um(), ...gateEvents('gs3-1', routePayload('plan')), ...gateEvents('gs3-2', purposePayload('refine')), ...gateEvents('gs3-3', clarifyPayload())]
  check('GS3 完整阶段态复位提醒合并三项', gsTextsOf(events), [GS_INITIAL_TEXT])
  check('GS3b 逐结果差量：clarified 结果只记录 clarified 字段', gsChangesOf(events)[2].changedFields, ['clarified'])
}
for (const route of ['main', 'executor', 'none']) {
  const events = gsFullStateEvents('gs4-' + route).concat(gateEvents('gs4-' + route + '-switch', routePayload(route)))
  const changes = gsChangesOf(events)
  const last = changes[changes.length - 1]
  check('GS4 逐结果差量：route 由 plan 全阶段态改为 ' + route + ' 时单条变化含三项（隐式复位 purpose/clarified）', { fields: last.changedFields, after: last.after, outcome: last.outcome }, { fields: ['route', 'purpose', 'clarified'], after: { route, purpose: 'none', clarified: false }, outcome: 'answered' })
  check('GS4 route→' + route + ' 的复位提醒只看上一窗口末态', gsTextsOf(events), route === 'none' ? [] : [GS_PREFIX + 'route=none'])
}
{
  // 隐式复位:重选 plan 时 route 不变,只报告被阶段态清理影响的 purpose 与 clarified。
  const events = gsFullStateEvents('gs4-reset').concat(gateEvents('gs4-reset-switch', routePayload('plan')))
  const changes = gsChangesOf(events)
  const last = changes[changes.length - 1]
  check('GS4e 逐结果差量：重选 plan 隐式复位 purpose/clarified 且不报告未变化的 route', { fields: last.changedFields, after: last.after }, { fields: ['purpose', 'clarified'], after: { route: 'plan', purpose: 'none', clarified: false } })
  check('GS4e 复位提醒按上一窗口末态只报 route', gsTextsOf(events), [GS_PREFIX + 'route=none'])
}
{
  const noChange = [um(), ...gateEvents('gs5-none', purposePayload('refine'))]
  const skipped = [um(), ...gateEvents('gs5-skip', routeSkippedPayload())]
  const channelError = [um(), ...gateEvents('gs5-channel', routeFailedPayload('channel-error', 'NO_PROVIDER'))]
  const cancelledEmpty = [um(), ...gateEvents('gs5-cancel-empty', routeFailedPayload('cancelled'))]
  check('GS5 上一窗口无状态变化时不注入', gsTextsOf(noChange), [])
  check('GS5 上一窗口 skipped 不注入', gsTextsOf(skipped), [])
  check('GS5 上一窗口 channel-error 不注入', gsTextsOf(channelError), [])
  check('GS5 上一窗口三项原本全空的取消不注入', gsTextsOf(cancelledEmpty), [])
  check('GS5 以上四类均无状态差量记录', [noChange, skipped, channelError, cancelledEmpty].map((events) => gsChangesOf(events).length), [0, 0, 0, 0])
  const repeated = [um(), ...gateEvents('gs5-1', routePayload('main')), ...gateEvents('gs5-2', routePayload('main'))]
  check('GS5 逐结果差量：同态复答只记录首次变化；复位提醒按末态一条', { count: gsChangesOf(repeated).length, firstResultIndex: gsChangesOf(repeated)[0].resultIndex, texts: gsTextsOf(repeated) }, { count: 1, firstResultIndex: 2, texts: [GS_PREFIX + 'route=none'] })
}
{
  const fullState = gsFullStateEvents('gs6')
  check('GS6 复位提醒把多项复位合并一条且按 route、purpose、clarified 顺序用『、』分隔', gsTextsOf(fullState), [GS_INITIAL_TEXT])
  const events = fullState.concat(gateEvents('gs6-switch', routePayload('main')))
  const changes = gsChangesOf(events)
  check('GS6b 逐结果差量：合并结果 changedFields 固定字段顺序', changes[changes.length - 1].changedFields, ['route', 'purpose', 'clarified'])
  check('GS6c 复位提醒按上一窗口末态只报 route', gsTextsOf(events), [GS_PREFIX + 'route=none'])
}
{
  const events = gsFullStateEvents('gs7').concat(gateEvents('gs7-cancel', routeFailedPayload('cancelled')))
  const changes = gsChangesOf(events)
  const texts = gsTextsOf(events)
  const lastChange = changes[changes.length - 1]
  check('GS7 上一窗口以取消回到初始态时不注入复位提醒', texts, [])
  check('GS7b 逐结果差量：取消差量含三项且 before 为完整阶段态', { fields: lastChange.changedFields, outcome: lastChange.outcome, before: lastChange.before }, { fields: ['route', 'purpose', 'clarified'], outcome: 'cancelled', before: { route: 'plan', purpose: 'refine', clarified: true } })
  checkTrue('GS7c 复位提醒不生成 cancelled/已清空文案', texts.every((text) => !text.includes('cancelled') && !text.includes('已清空')))
}
{
  const base = [um(), ...gateEvents('gs8-1', routePayload('plan'))]
  const firstTexts = gsTextsOf(base)
  check('GS8 上一窗口末态 route=plan 的复位提醒可用于持久化事件', firstTexts, [GS_PREFIX + 'route=none'])
  const notified = base.concat([{ type: 'user/message', data: gateStateNoticeMessage(firstTexts[0]) }])
  check('GS8 本插件通知事件不是真人消息,不开启新状态窗,提醒不变', gsTextsOf(notified), [GS_PREFIX + 'route=none'])
  const afterHuman = notified.concat([um()])
  check('GS8 新真人消息开启新状态窗后不再按旧窗口末态提醒', gsTextsOf(afterHuman), [])
}
{
  const message = gateStateNoticeMessage(GS_PREFIX + 'route=plan')
  check('GS9 通知消息 source/role/content 精确', { role: message.role, source: message.source, content: message.content }, { role: 'user', source: { kind: 'plugin:dsh-extra-plan' }, content: [{ type: 'text', text: GS_PREFIX + 'route=plan' }] })
}
{
  const events = [um(), ...ptcGateEvents('gs10-1', routePayload('plan'))]
  const changes = gsChangesOf(events)
  check('GS10 run_code 嵌套闸门结果参与上一窗口末态', gsTextsOf(events), [GS_PREFIX + 'route=none'])
  check('GS10b 逐结果差量：run_code 嵌套结果差量指向嵌套结果事件', { count: changes.length, resultIndex: changes[0].resultIndex, fields: changes[0].changedFields, after: changes[0].after }, { count: 1, resultIndex: 2, fields: ['route'], after: { route: 'plan', purpose: 'none', clarified: false } })
}

// ── SD 系列:共享事件 DTO 归一化(两形态入参、按原始数组引用缓存、输入不改) ──
{
  const notArray = eventDtosOf(null)
  check('SD1 非数组入参返回空数组', [notArray, eventDtosOf(undefined), eventDtosOf('user/message'), eventDtosOf({ length: 1, 0: um() })], [[], [], [], []])
}
{
  const dtos = [{ kind: 'user', index: 0 }, { kind: 'tool-call', index: 1 }]
  checkTrue('SD2 合法 DTO 序列原样返回同一数组引用', eventDtosOf(dtos) === dtos)
}
{
  const raw = [um(), call('extra_plan_gate', 'sd3-1', '{"gate":"route"}'), ok('sd3-1', '{}')]
  const first = eventDtosOf(raw)
  const second = eventDtosOf(raw)
  check('SD3 原始宿主事件数组归一化为 DTO 序列', first.map((dto) => [dto.kind, dto.index]), [['user', 0], ['tool-call', 1], ['tool-result', 2]])
  checkTrue('SD3b 同一数组引用第二次调用命中缓存返回同一序列', second === first)
}
{
  const raw = [um(), call('extra_plan_gate', 'sd4-1', '{"gate":"route"}')]
  const before = JSON.stringify(raw)
  const dtos = eventDtosOf(raw)
  check('SD4 归一化不修改输入数组，结果序列与输入元素分离', { length: raw.length, serialized: JSON.stringify(raw), dtosDetached: dtos !== raw && dtos[0] !== raw[0] }, { length: 2, serialized: before, dtosDetached: true })
}

// ── B07-E：兼容工具结果与闸门、预算口径 ──
{
  const firstText = JSON.stringify(routePayload('main'))
  const content = [
    null, [], { type: 'text', text: 1 }, { type: 'tool-result', toolCallId: 42 },
    { type: 'tool-result', toolCallId: 'z-gate', isError: true },
    { type: 'text', text: firstText },
    { type: 'tool-result', toolCallId: 'a-read', isError: 1 },
    { type: 'tool-result', toolCallId: 'a-read', isError: true },
    { type: 'text', text: JSON.stringify(routePayload('executor')) },
  ]
  const eventsOf = (message, error) => [
    um(), call('extra_plan_gate', 'z-gate', JSON.stringify({ gate: 'route' })), call('read', 'a-read'),
    { type: 'tool/result', data: { message: { content, ...message }, ...(error === undefined ? {} : { error }) } },
  ]
  const observedOf = (events) => ({
    flow: deriveFlowState(events, gateRuntime),
    count: toolCallCount(events, FREE_TOOLS),
    sinceUser: toolCallsSinceUser(events, FREE_TOOLS),
  })
  const compatible = eventsOf({ isError: false })
  const expected = {
    kind: 'tool-result', index: 3, callRef: 'z-gate', succeeded: false, isError: false, refused: false,
    results: [{ callRef: 'z-gate', succeeded: false }, { callRef: 'a-read', succeeded: true }, { callRef: 'a-read', succeeded: false }],
    text: firstText, errorText: '',
  }
  check('B07-E1 兼容多块过滤、保序、保留重复并取失败首项摘要', eventDtosOf(compatible).at(-1), expected)
  check('B07-E2 闸门用首项和首个合法文本，预算仍计后项成功', observedOf(compatible), { flow: FLOW_MAIN, count: 1, sinceUser: 1 })
  const single = { toolCallId: 'z-gate', isError: true }
  check('B07-E3 信封字符串 ID 优先于兼容块', eventDtosOf(eventsOf(single)).at(-1), { ...expected, isError: true, results: [{ callRef: 'z-gate', succeeded: false }] })
  const refused = eventsOf(single, { message: '故障' })
  check('B07-E4 事件级拒绝清空结果与摘要但保留独立诊断字段', { dto: eventDtosOf(refused).at(-1), ...observedOf(refused) }, {
    dto: { ...expected, callRef: null, isError: true, refused: true, results: [], errorText: '故障' },
    flow: FLOW_NONE, count: 0, sinceUser: 0,
  })
}

output.summary(pass, fail, { skip })
process.exitCode = fail === 0 ? 0 : 1
